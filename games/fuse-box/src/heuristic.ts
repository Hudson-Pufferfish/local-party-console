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
} from './constants.ts';
import {
  playerBase,
  readBombCarry,
  readGridSize,
} from './state.ts';

export { LEVEL_SCALE, assignBotLevels, levelsForMask };
export type { LevelRng };

const DEFAULT_LEVEL = 50;
const MAX_CELLS = C.maxGridCells;

// Pre-allocated scratch buffers (zero heap allocation in hot path)
const dangerMap = new Uint8Array(MAX_CELLS);
const terrainBuf = new Uint8Array(MAX_CELLS);
const payloadBuf = new Uint8Array(MAX_CELLS);
const bfsDist = new Int16Array(MAX_CELLS);
const bfsFirstDir = new Int8Array(MAX_CELLS);
const bfsQueue = new Uint16Array(MAX_CELLS);

let rayN = 13;
let rayFuseByte = 255;
let rayMyCol = 0;
let rayMyRow = 0;
let rayMinFuse = 255;

const rayTerrain = (c: number, r: number): GridTerrain =>
  terrainBuf[gridCellIndex(c, r, rayN)] as GridTerrain;

const rayOnTile = (c: number, r: number): void => {
  const idx = gridCellIndex(c, r, rayN);
  if (dangerMap[idx]! < 2) dangerMap[idx] = rayFuseByte < 80 ? 2 : 1;
  if (c === rayMyCol && r === rayMyRow && rayFuseByte < rayMinFuse) {
    rayMinFuse = rayFuseByte;
  }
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

function runBfsFrom(startCol: number, startRow: number, n: number): void {
  const cells = n * n;
  bfsDist.fill(-1, 0, cells);
  bfsFirstDir.fill(-1, 0, cells);

  const startIdx = gridCellIndex(startCol, startRow, n);
  bfsDist[startIdx] = 0;
  let head = 0;
  let tail = 0;
  bfsQueue[tail++] = startIdx;

  while (head < tail) {
    const cur = bfsQueue[head++]!;
    const curCol = cur % n;
    const curRow = (cur / n) | 0;
    const nextDist = bfsDist[cur]! + 1;

    for (let d = 0; d < 4; d += 1) {
      const nc = curCol + GRID_DIR_DX[d]!;
      const nr = curRow + GRID_DIR_DY[d]!;
      if (nc < 0 || nc >= n || nr < 0 || nr >= n) continue;
      const nIdx = gridCellIndex(nc, nr, n);
      if (bfsDist[nIdx] !== -1) continue;
      if (terrainBuf[nIdx] !== GRID_TERRAIN.empty) continue;
      if ((payloadBuf[nIdx]! & FUSE_CELL_PAYLOAD.hasBomb) !== 0) continue;

      bfsDist[nIdx] = nextDist;
      bfsFirstDir[nIdx] = cur === startIdx ? d : bfsFirstDir[cur]!;
      bfsQueue[tail++] = nIdx;
    }
  }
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
    return;
  }

  const skill = clampLevel(level);
  const tick = (state[FUSE_HEADER.tickId] ?? 0) | 0;
  // Reaction cadence scales with skill (120Hz -> every 1..8 ticks)
  const cadence = Math.max(1, Math.round(8 - (skill / LEVEL_SCALE) * 7));
  if (tick % cadence !== botIndex % cadence && (flags & FUSE_FLAG.dashing) === 0) {
    buttons[botIndex] = 0;
    return;
  }

  const n = readGridSize(state);
  const cells = n * n;
  const cellSize = C.arenaSize / n;
  dangerMap.fill(0, 0, cells);

  for (let i = 0; i < cells; i += 1) {
    const t = gridReadAuxTerrain(auxState, i, 2, 0);
    const p = gridReadAuxPayload(auxState, i, 2, 0);
    terrainBuf[i] = t;
    payloadBuf[i] = p;
    if (
      t === GRID_TERRAIN.closedWall
      || (p & FUSE_CELL_PAYLOAD.flame) !== 0
      || (p & FUSE_CELL_PAYLOAD.telegraph) !== 0
    ) {
      dangerMap[i] = 2;
    }
  }

  // Mark bomb blast rays on dangerMap
  let minFuseOnMyTile = 255;
  const myX = state[base + FUSE_PLAYER_OFFSET.x]!;
  const myY = state[base + FUSE_PLAYER_OFFSET.y]!;
  const myCol = gridWorldToCell(myX, C.halfArena, cellSize, n);
  const myRow = gridWorldToCell(myY, C.halfArena, cellSize, n);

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
    dangerMap[bIdx] = 2;
    if (bc === myCol && br === myRow && fuseByte < minFuseOnMyTile) {
      minFuseOnMyTile = fuseByte;
    }
    rayFuseByte = fuseByte;
    rayMinFuse = minFuseOnMyTile;
    gridWalkCrossRays(bc, br, bombRange, n, n, rayTerrain, null, rayOnTile);
    minFuseOnMyTile = rayMinFuse;
  }

  runBfsFrom(myCol, myRow, n);
  const myIdx = gridCellIndex(myCol, myRow, n);
  let btn = 0;

  // 1. If in danger, move to nearest safe tile (or shield/dash if fuse critical)
  if (dangerMap[myIdx]! > 0) {
    let bestIdx = -1;
    let bestDist = 9999;
    for (let i = 0; i < cells; i += 1) {
      if (dangerMap[i] === 0 && bfsDist[i]! > 0 && bfsDist[i]! < bestDist) {
        bestDist = bfsDist[i]!;
        bestIdx = i;
      }
    }
    if (bestIdx < 0) {
      // Fallback: move to furthest reachable tile from current tile
      let maxDist = 0;
      for (let i = 0; i < cells; i += 1) {
        if (bfsDist[i]! > maxDist) {
          maxDist = bfsDist[i]!;
          bestIdx = i;
        }
      }
    }
    if (bestIdx >= 0) {
      const dir = bfsFirstDir[bestIdx]!;
      steerDir(dir, botIndex, axisX, axisY);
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

  // 2. Look for nearest safe power-up
  let targetIdx = -1;
  let targetDist = 9999;
  for (let i = 0; i < cells; i += 1) {
    if (dangerMap[i] === 0 && (payloadBuf[i]! & FUSE_CELL_PAYLOAD.powerUpMask) !== 0) {
      if (bfsDist[i]! > 0 && bfsDist[i]! < targetDist) {
        targetDist = bfsDist[i]!;
        targetIdx = i;
      }
    }
  }
  if (targetIdx >= 0) {
    steerDir(bfsFirstDir[targetIdx]!, botIndex, axisX, axisY);
    buttons[botIndex] = 0;
    return;
  }

  // 3. Consider dropping a bomb if adjacent to soft block or near an enemy & has safe escape
  const carry = readBombCarry(flags);
  if (carry > 0) {
    let hasEscape = false;
    for (let i = 0; i < cells; i += 1) {
      if (dangerMap[i] === 0 && bfsDist[i]! >= 2) {
        const ic = i % n;
        const ir = (i / n) | 0;
        if (ic !== myCol && ir !== myRow) {
          hasEscape = true;
          break;
        }
      }
    }
    if (hasEscape) {
      let nearTarget = false;
      for (let d = 0; d < 4; d += 1) {
        const nc = myCol + GRID_DIR_DX[d]!;
        const nr = myRow + GRID_DIR_DY[d]!;
        if (nc >= 0 && nc < n && nr >= 0 && nr < n) {
          if (terrainBuf[gridCellIndex(nc, nr, n)] === GRID_TERRAIN.soft) {
            nearTarget = true;
            break;
          }
        }
      }
      if (!nearTarget && skill >= 40) {
        for (let other = 0; other < C.maxPlayers; other += 1) {
          if (other === botIndex) continue;
          const oBase = playerBase(other);
          if (((state[oBase + FUSE_PLAYER_OFFSET.flags] ?? 0) & FUSE_FLAG.alive) === 0) continue;
          const oc = gridWorldToCell(state[oBase + FUSE_PLAYER_OFFSET.x]!, C.halfArena, cellSize, n);
          const or = gridWorldToCell(state[oBase + FUSE_PLAYER_OFFSET.y]!, C.halfArena, cellSize, n);
          if (Math.abs(oc - myCol) + Math.abs(or - myRow) <= 3) {
            nearTarget = true;
            break;
          }
        }
      }
      if (nearTarget) {
        btn |= FUSE_BUTTON.bomb;
      }
    }
  }

  // 4. Steer toward center or nearest safe tile near enemy/soft block
  let bestExploreIdx = -1;
  let bestExploreScore = 9999;
  for (let i = 0; i < cells; i += 1) {
    if (dangerMap[i] !== 0 || bfsDist[i]! <= 0) continue;
    const ic = i % n;
    const ir = (i / n) | 0;
    const centerDist = Math.abs(gridCellToWorld(ic, C.halfArena, cellSize)) + Math.abs(gridCellToWorld(ir, C.halfArena, cellSize));
    const score = bfsDist[i]! * 40 + centerDist * 0.25;
    if (score < bestExploreScore) {
      bestExploreScore = score;
      bestExploreIdx = i;
    }
  }
  if (bestExploreIdx >= 0) {
    steerDir(bfsFirstDir[bestExploreIdx]!, botIndex, axisX, axisY);
  } else {
    axisX[botIndex] = 0;
    axisY[botIndex] = 0;
  }
  buttons[botIndex] = btn;
}
