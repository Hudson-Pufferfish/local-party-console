import {
  LEVEL_SCALE,
  assignBotLevels,
  clampAxis,
  clampLevel,
  levelsForMask,
  type LevelRng,
} from '@shared';
import {
  GRID_DIR_DX,
  GRID_DIR_DY,
  GRID_TERRAIN,
  gridCellIndex,
  gridCellToWorld,
  gridReadAuxPayload,
  gridReadAuxTerrain,
  gridWalkCrossRays,
  gridWorldToCell,
  type GridTerrain,
} from '@shared/physics/2d';
import {
  FUSE_BOX_CONSTANTS as C,
  FUSE_BUTTON,
  FUSE_CELL_PAYLOAD,
  FUSE_FLAG,
  FUSE_HEADER,
  FUSE_PHASE,
  FUSE_PLAYER_OFFSET,
  FUSE_ROUND_FLAG,
} from './constants.ts';
import {
  playerBase,
  readBombCarry,
  readFlameRange,
  readGridSize,
  readSpeedStep,
} from './state.ts';

export { LEVEL_SCALE, assignBotLevels, levelsForMask };
export type { LevelRng };

const DEFAULT_LEVEL = 50;
const MAX_CELLS = C.maxGridCells;

// Danger levels for path planning. A BFS never enters a tile above its cap.
const DANGER_NONE = 0;
const DANGER_RAY = 1; // inside a pending blast ray
const DANGER_SOON = 2; // blast ray about to fire, bomb tile, or an urgent ring telegraph
const DANGER_FLAME = 3; // active flame: never path through it

const MAX_BOMB_SPOT_TRIES = 6;
const ESCAPE_MARGIN_S = 0.7;
const CENTER_EPS_PX = 3;

// Pre-allocated scratch buffers (zero heap allocation in hot path)
const dangerMap = new Uint8Array(MAX_CELLS);
// Tiles on the ring that closes next while it is only a warning: not danger,
// but never a goal. While the ring is urgent they become DANGER_SOON instead.
const ringAvoid = new Uint8Array(MAX_CELLS);
const terrainBuf = new Uint8Array(MAX_CELLS);
const payloadBuf = new Uint8Array(MAX_CELLS);
const bfsDist = new Int16Array(MAX_CELLS);
const bfsFirstDir = new Int8Array(MAX_CELLS);
const bfsQueue = new Uint16Array(MAX_CELLS);
const hypRay = new Uint8Array(MAX_CELLS);
const spotTried = new Uint8Array(MAX_CELLS);
const escDist = new Int16Array(MAX_CELLS);
const escFirstDir = new Int8Array(MAX_CELLS);
const goalIdx = new Int16Array(C.maxPlayers).fill(-1);
const enemyCol = new Int16Array(C.maxPlayers);
const enemyRow = new Int16Array(C.maxPlayers);
// Last tick each slot made a decision. The shared bot fill only calls writers on
// even ticks, so the cadence must not depend on tick parity.
const lastDecisionTick = new Int32Array(C.maxPlayers).fill(-1);

let enemyCount = 0;

let rayN = 13;
let rayFuseByte = 255;
let rayMyCol = 0;
let rayMyRow = 0;
let rayMinFuse = 255;

const rayTerrain = (c: number, r: number): GridTerrain =>
  terrainBuf[gridCellIndex(c, r, rayN)] as GridTerrain;

const rayOnTile = (c: number, r: number): void => {
  const idx = gridCellIndex(c, r, rayN);
  const lvl = rayFuseByte < 80 ? DANGER_SOON : DANGER_RAY;
  if (dangerMap[idx]! < lvl) dangerMap[idx] = lvl;
  if (c === rayMyCol && r === rayMyRow && rayFuseByte < rayMinFuse) {
    rayMinFuse = rayFuseByte;
  }
};

const hypOnTile = (c: number, r: number): void => {
  hypRay[gridCellIndex(c, r, rayN)] = 1;
};

export function standbyBotLevel(state: Float32Array, slot: number): number {
  if (slot !== (slot | 0) || slot < 0 || slot >= C.maxPlayers) return 0;
  const flags = (state[playerBase(slot) + FUSE_PLAYER_OFFSET.flags] ?? 0) | 0;
  const away = (flags & FUSE_FLAG.joined) !== 0
    && (flags & FUSE_FLAG.isBot) === 0
    && (flags & FUSE_FLAG.disconnected) !== 0;
  return away ? C.standbyBotLevel : 0;
}

function steerDir(dir: number, slot: number, axisX: Int8Array, axisY: Int8Array): void {
  if (dir < 0 || dir > 3) {
    axisX[slot] = 0;
    axisY[slot] = 0;
    return;
  }
  axisX[slot] = clampAxis(GRID_DIR_DX[dir]! * 127);
  axisY[slot] = clampAxis(GRID_DIR_DY[dir]! * 127);
}

function steerToCenter(offX: number, offY: number, slot: number, axisX: Int8Array, axisY: Int8Array): boolean {
  const ax = Math.abs(offX);
  const ay = Math.abs(offY);
  if (ax <= CENTER_EPS_PX && ay <= CENTER_EPS_PX) {
    axisX[slot] = 0;
    axisY[slot] = 0;
    return true;
  }
  if (ax >= ay) {
    axisX[slot] = offX > 0 ? -127 : 127;
    axisY[slot] = 0;
  } else {
    axisX[slot] = 0;
    axisY[slot] = offY > 0 ? -127 : 127;
  }
  return false;
}

// BFS over empty, bomb-free tiles whose danger does not exceed maxDanger.
// The start tile is always allowed (the danger cap does not apply to it).
function runBfs(
  startCol: number,
  startRow: number,
  n: number,
  maxDanger: number,
  dist: Int16Array,
  firstDir: Int8Array,
): void {
  const cells = n * n;
  dist.fill(-1, 0, cells);
  firstDir.fill(-1, 0, cells);

  const startIdx = gridCellIndex(startCol, startRow, n);
  dist[startIdx] = 0;
  let head = 0;
  let tail = 0;
  bfsQueue[tail++] = startIdx;

  while (head < tail) {
    const cur = bfsQueue[head++]!;
    const curCol = cur % n;
    const curRow = (cur / n) | 0;
    const nextDist = dist[cur]! + 1;

    for (let d = 0; d < 4; d += 1) {
      const nc = curCol + GRID_DIR_DX[d]!;
      const nr = curRow + GRID_DIR_DY[d]!;
      if (nc < 0 || nc >= n || nr < 0 || nr >= n) continue;
      const nIdx = gridCellIndex(nc, nr, n);
      if (dist[nIdx] !== -1) continue;
      if (terrainBuf[nIdx] !== GRID_TERRAIN.empty) continue;
      if ((payloadBuf[nIdx]! & FUSE_CELL_PAYLOAD.hasBomb) !== 0) continue;
      if (dangerMap[nIdx]! > maxDanger) continue;

      dist[nIdx] = nextDist;
      firstDir[nIdx] = cur === startIdx ? d : firstDir[cur]!;
      bfsQueue[tail++] = nIdx;
    }
  }
}

// First step from (col, row) to a tile that is safe from both the current board
// and the hypothetical blast of a new bomb dropped on (col, row), reachable
// within maxTiles steps. Returns -1 when no such tile exists.
function escapeDirFrom(col: number, row: number, n: number, range: number, maxTiles: number): number {
  const cells = n * n;
  hypRay.fill(0, 0, cells);
  hypRay[gridCellIndex(col, row, n)] = 1;
  rayN = n;
  gridWalkCrossRays(col, row, range, n, n, rayTerrain, null, hypOnTile);
  runBfs(col, row, n, DANGER_NONE, escDist, escFirstDir);
  let best = -1;
  let bestDist = maxTiles + 1;
  for (let i = 0; i < cells; i += 1) {
    const d = escDist[i]!;
    if (d <= 0 || d >= bestDist) continue;
    if (dangerMap[i] !== DANGER_NONE || hypRay[i] !== 0 || ringAvoid[i] !== 0) continue;
    best = i;
    bestDist = d;
  }
  return best < 0 ? -1 : escFirstDir[best]!;
}

// A tile is worth bombing if it is next to a soft block, or (at skill >= 40)
// a living enemy shares its row or column within 2 tiles.
function isBombSpot(i: number, n: number, skill: number): boolean {
  const c = i % n;
  const r = (i / n) | 0;
  for (let d = 0; d < 4; d += 1) {
    const nc = c + GRID_DIR_DX[d]!;
    const nr = r + GRID_DIR_DY[d]!;
    if (nc < 0 || nc >= n || nr < 0 || nr >= n) continue;
    if (terrainBuf[gridCellIndex(nc, nr, n)] === GRID_TERRAIN.soft) return true;
  }
  if (skill >= 40) {
    for (let e = 0; e < enemyCount; e += 1) {
      const ec = enemyCol[e]!;
      const er = enemyRow[e]!;
      if ((ec === c && Math.abs(er - r) <= 2) || (er === r && Math.abs(ec - c) <= 2)) return true;
    }
  }
  return false;
}

export function writeHeuristic(
  state: Float32Array,
  botIndex: number,
  axisX: Int8Array,
  axisY: Int8Array,
  buttons: Uint8Array,
  level = DEFAULT_LEVEL,
  auxState?: Uint8Array | null,
): void {
  if (botIndex !== (botIndex | 0) || botIndex < 0 || botIndex >= C.maxPlayers) return;

  const base = playerBase(botIndex);
  const flags = (state[base + FUSE_PLAYER_OFFSET.flags] ?? 0) | 0;
  const phase = state[FUSE_HEADER.phaseEnum] ?? FUSE_PHASE.countdown;

  if (phase !== FUSE_PHASE.active || (flags & FUSE_FLAG.alive) === 0 || auxState == null) {
    axisX[botIndex] = 0;
    axisY[botIndex] = 0;
    buttons[botIndex] = 0;
    goalIdx[botIndex] = -1;
    return;
  }

  const skill = clampLevel(level);
  const tick = (state[FUSE_HEADER.tickId] ?? 0) | 0;
  // Reaction cadence scales with skill (120Hz -> every 1..8 ticks). The shared
  // bot fill calls writers only on even ticks, so decide from the tick of the
  // last decision, never from tick parity.
  const cadence = Math.max(1, Math.round(8 - (skill / LEVEL_SCALE) * 7));
  const last = lastDecisionTick[botIndex]!;
  const due = last < 0 || tick < last || tick - last >= cadence;
  if (!due && (flags & FUSE_FLAG.dashing) === 0) {
    buttons[botIndex] = 0;
    return;
  }
  lastDecisionTick[botIndex] = tick;

  const n = readGridSize(state);
  const cells = n * n;
  const cellSize = C.arenaSize / n;
  dangerMap.fill(0, 0, cells);

  // Ring urgency: a ring that is sweeping, or starts within the banner
  // window, is real danger. A ring that is only outlined is avoided as a
  // goal but is still safe to cross.
  const roundFlags = (state[FUSE_HEADER.roundFlags] ?? 0) | 0;
  const nextRingIn = state[FUSE_HEADER.nextRingIn] ?? 0;
  const ringUrgent = (roundFlags & FUSE_ROUND_FLAG.ringSweeping) !== 0
    || (nextRingIn > 0 && nextRingIn <= C.ringBannerSeconds);
  ringAvoid.fill(0, 0, cells);

  for (let i = 0; i < cells; i += 1) {
    const t = gridReadAuxTerrain(auxState, i, 2, 0);
    const p = gridReadAuxPayload(auxState, i, 2, 0);
    terrainBuf[i] = t;
    payloadBuf[i] = p;
    if (t === GRID_TERRAIN.closedWall || (p & FUSE_CELL_PAYLOAD.flame) !== 0) {
      dangerMap[i] = DANGER_FLAME;
    } else if ((p & FUSE_CELL_PAYLOAD.telegraph) !== 0) {
      if (ringUrgent) dangerMap[i] = DANGER_SOON;
      else ringAvoid[i] = 1;
    }
  }

  const myX = state[base + FUSE_PLAYER_OFFSET.x]!;
  const myY = state[base + FUSE_PLAYER_OFFSET.y]!;
  const myCol = gridWorldToCell(myX, C.halfArena, cellSize, n);
  const myRow = gridWorldToCell(myY, C.halfArena, cellSize, n);
  const myIdx = gridCellIndex(myCol, myRow, n);
  const offX = myX - gridCellToWorld(myCol, C.halfArena, cellSize);
  const offY = myY - gridCellToWorld(myRow, C.halfArena, cellSize);

  // Cache living enemy tiles once per decision
  enemyCount = 0;
  for (let other = 0; other < C.maxPlayers; other += 1) {
    if (other === botIndex) continue;
    const oBase = playerBase(other);
    const oFlags = (state[oBase + FUSE_PLAYER_OFFSET.flags] ?? 0) | 0;
    if ((oFlags & FUSE_FLAG.alive) === 0) continue;
    enemyCol[enemyCount] = gridWorldToCell(state[oBase + FUSE_PLAYER_OFFSET.x]!, C.halfArena, cellSize, n);
    enemyRow[enemyCount] = gridWorldToCell(state[oBase + FUSE_PLAYER_OFFSET.y]!, C.halfArena, cellSize, n);
    enemyCount += 1;
  }

  // Mark bomb blast rays on dangerMap
  let minFuseOnMyTile = 255;
  rayN = n;
  rayMyCol = myCol;
  rayMyRow = myRow;
  const bombCount = Math.min(C.maxBombs, auxState[C.auxBombCountOffset] ?? 0);
  for (let i = 0; i < bombCount; i += 1) {
    const bBase = C.auxBombListOffset + i * C.auxBombStride;
    const fuseByte = auxState[bBase + 1] ?? 255;
    const bx = ((auxState[bBase + 2] ?? 128) / 255) * C.arenaSize - C.halfArena;
    const by = ((auxState[bBase + 3] ?? 128) / 255) * C.arenaSize - C.halfArena;
    const bombRange = auxState[bBase + 4] || C.startRange;
    const bc = gridWorldToCell(bx, C.halfArena, cellSize, n);
    const br = gridWorldToCell(by, C.halfArena, cellSize, n);
    const bIdx = gridCellIndex(bc, br, n);
    if (dangerMap[bIdx]! < DANGER_SOON) dangerMap[bIdx] = DANGER_SOON;
    if (bc === myCol && br === myRow && fuseByte < minFuseOnMyTile) {
      minFuseOnMyTile = fuseByte;
    }
    rayFuseByte = fuseByte;
    rayMinFuse = minFuseOnMyTile;
    gridWalkCrossRays(bc, br, bombRange, n, n, rayTerrain, null, rayOnTile);
    minFuseOnMyTile = rayMinFuse;
  }

  let btn = 0;

  // 1. If in danger, escape to the nearest fully safe tile. The escape path may
  // cross a pending ray but never an active flame.
  if (dangerMap[myIdx]! > DANGER_NONE) {
    runBfs(myCol, myRow, n, DANGER_SOON, bfsDist, bfsFirstDir);
    let bestIdx = -1;
    let bestDist = 9999;
    for (let i = 0; i < cells; i += 1) {
      if (dangerMap[i] === DANGER_NONE && bfsDist[i]! > 0 && bfsDist[i]! < bestDist) {
        bestDist = bfsDist[i]!;
        bestIdx = i;
      }
    }
    // Keep the previous goal if it is still fully safe and not farther away
    const prevGoal = goalIdx[botIndex]!;
    if (
      prevGoal >= 0
      && prevGoal < cells
      && dangerMap[prevGoal] === DANGER_NONE
      && bfsDist[prevGoal]! > 0
      && bfsDist[prevGoal]! <= bestDist
    ) {
      bestIdx = prevGoal;
      bestDist = bfsDist[prevGoal]!;
    }
    if (bestIdx < 0) {
      // Fallback: move to the furthest reachable tile from the current tile
      let maxDist = 0;
      for (let i = 0; i < cells; i += 1) {
        if (bfsDist[i]! > maxDist) {
          maxDist = bfsDist[i]!;
          bestIdx = i;
        }
      }
    }
    goalIdx[botIndex] = bestIdx;
    if (bestIdx >= 0) {
      steerDir(bfsFirstDir[bestIdx]!, botIndex, axisX, axisY);
      if (minFuseOnMyTile < 50 && state[base + FUSE_PLAYER_OFFSET.dashCooldown]! <= 0 && bestDist >= 2) {
        btn |= FUSE_BUTTON.dash;
      }
    } else {
      axisX[botIndex] = 0;
      axisY[botIndex] = 0;
    }
    if (minFuseOnMyTile < 35 && state[base + FUSE_PLAYER_OFFSET.shieldCooldown]! <= 0) {
      btn |= FUSE_BUTTON.shield;
    }
    buttons[botIndex] = btn;
    return;
  }

  // All later planning stays on fully safe tiles only
  runBfs(myCol, myRow, n, DANGER_NONE, bfsDist, bfsFirstDir);

  // 2. Look for the nearest safe power-up
  let targetIdx = -1;
  let targetDist = 9999;
  for (let i = 0; i < cells; i += 1) {
    if (dangerMap[i] === DANGER_NONE && ringAvoid[i] === 0 && (payloadBuf[i]! & FUSE_CELL_PAYLOAD.powerUpMask) !== 0) {
      if (bfsDist[i]! > 0 && bfsDist[i]! < targetDist) {
        targetDist = bfsDist[i]!;
        targetIdx = i;
      }
    }
  }
  if (targetIdx >= 0) {
    goalIdx[botIndex] = targetIdx;
    steerDir(bfsFirstDir[targetIdx]!, botIndex, axisX, axisY);
    buttons[botIndex] = 0;
    return;
  }

  // 3. Bomb spots: worth bombing and with a real escape the bot can reach
  // before the fuse ends. Try up to MAX_BOMB_SPOT_TRIES nearest spots.
  const carry = readBombCarry(flags);
  if (carry > 0) {
    spotTried.fill(0, 0, cells);
    const range = readFlameRange(flags) || C.startRange;
    const tilesPerSec = C.baseWalkTilesPerSec + readSpeedStep(flags) * C.speedStepTilesPerSec;
    const maxEscapeTiles = Math.max(1, Math.floor((C.bombFuse - ESCAPE_MARGIN_S) * tilesPerSec));
    let spotIdx = -1;
    let spotEscDir = -1;
    for (let attempt = 0; attempt < MAX_BOMB_SPOT_TRIES; attempt += 1) {
      let cand = -1;
      let candDist = 9999;
      if (attempt === 0) {
        const prevGoal = goalIdx[botIndex]!;
        if (
          prevGoal >= 0
          && prevGoal < cells
          && spotTried[prevGoal] === 0
          && dangerMap[prevGoal] === DANGER_NONE
          && ringAvoid[prevGoal] === 0
          && bfsDist[prevGoal]! >= 0
          && isBombSpot(prevGoal, n, skill)
        ) {
          cand = prevGoal;
          candDist = bfsDist[prevGoal]!;
        }
      }
      if (cand < 0) {
        for (let i = 0; i < cells; i += 1) {
          if (spotTried[i] !== 0 || dangerMap[i] !== DANGER_NONE || ringAvoid[i] !== 0) continue;
          if (bfsDist[i]! < 0 || bfsDist[i]! >= candDist) continue;
          if (!isBombSpot(i, n, skill)) continue;
          cand = i;
          candDist = bfsDist[i]!;
        }
      }
      if (cand < 0) break;
      spotTried[cand] = 1;
      const escDir = escapeDirFrom(cand % n, (cand / n) | 0, n, range, maxEscapeTiles);
      if (escDir >= 0) {
        spotIdx = cand;
        spotEscDir = escDir;
        break;
      }
    }
    if (spotIdx >= 0) {
      goalIdx[botIndex] = spotIdx;
      if (spotIdx === myIdx) {
        // Drop the bomb and steer the escape direction in the same decision
        btn |= FUSE_BUTTON.bomb;
        steerDir(spotEscDir, botIndex, axisX, axisY);
      } else {
        steerDir(bfsFirstDir[spotIdx]!, botIndex, axisX, axisY);
      }
      buttons[botIndex] = btn;
      return;
    }
  }

  // 4. Wander: the reachable safe tile (the current tile counts) with the
  // lowest score: 10 * distance to nearest living enemy + BFS distance.
  // Keep the previous goal between decisions so the bot does not flip
  // between two equal targets.
  let bestIdx = -1;
  let bestScore = 999999;
  for (let i = 0; i < cells; i += 1) {
    if (dangerMap[i] !== DANGER_NONE || ringAvoid[i] !== 0 || bfsDist[i]! < 0) continue;
    const ic = i % n;
    const ir = (i / n) | 0;
    let nearestEnemy = 9999;
    for (let e = 0; e < enemyCount; e += 1) {
      const d = Math.abs(enemyCol[e]! - ic) + Math.abs(enemyRow[e]! - ir);
      if (d < nearestEnemy) nearestEnemy = d;
    }
    const score = 10 * nearestEnemy + bfsDist[i]!;
    if (score < bestScore) {
      bestScore = score;
      bestIdx = i;
    }
  }
  const prevGoal = goalIdx[botIndex]!;
  if (prevGoal >= 0 && prevGoal < cells && dangerMap[prevGoal] === DANGER_NONE && ringAvoid[prevGoal] === 0 && bfsDist[prevGoal]! >= 0) {
    const pc = prevGoal % n;
    const pr = (prevGoal / n) | 0;
    let nearestEnemy = 9999;
    for (let e = 0; e < enemyCount; e += 1) {
      const d = Math.abs(enemyCol[e]! - pc) + Math.abs(enemyRow[e]! - pr);
      if (d < nearestEnemy) nearestEnemy = d;
    }
    if (10 * nearestEnemy + bfsDist[prevGoal]! <= bestScore) {
      bestIdx = prevGoal;
    }
  }
  if (bestIdx < 0) {
    axisX[botIndex] = 0;
    axisY[botIndex] = 0;
  } else if (bestIdx === myIdx) {
    steerToCenter(offX, offY, botIndex, axisX, axisY);
  } else {
    steerDir(bfsFirstDir[bestIdx]!, botIndex, axisX, axisY);
  }
  if (bestIdx >= 0) goalIdx[botIndex] = bestIdx;
  buttons[botIndex] = btn;
}
