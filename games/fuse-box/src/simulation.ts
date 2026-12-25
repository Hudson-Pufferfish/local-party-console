import { createStickVec2, decodeStick } from '@shared/engine/input';
import { hasSoleLeader, isLeaderTie, scaledTargetScore, type ArbiterSlotLayout } from '@shared/engine/arbiter';
import {
  GRID_DIR,
  GRID_DIR_DX,
  GRID_DIR_DY,
  GRID_TERRAIN,
  gridBuildSpawnPockets,
  gridCellIndex,
  gridCellToWorld,
  gridCreateRng,
  gridGenerateBoard,
  gridMoveAlongLane,
  gridPackAux,
  gridShuffle,
  gridWalkCrossRays,
  gridWorldToCell,
  type GridCardinalDir,
  type GridLaneMoveOut,
  type GridRayHitReason,
  type GridSpawnPocket,
  type GridTerrain,
} from '@shared/physics/2d';
import {
  FUSE_BOX_CONSTANTS as C,
  FUSE_BUTTON,
  FUSE_CELL_PAYLOAD,
  FUSE_FLAG,
  FUSE_HEADER,
  FUSE_PHASE,
  FUSE_PLAYER_BASE,
  FUSE_PLAYER_OFFSET,
  FUSE_PLAYER_STRIDE,
  FUSE_POWERUP,
  FUSE_ROUND_FLAG,
} from './constants.ts';
import {
  gridBandForCount,
  makeGridConfig,
  packPlayerStats,
  playerBase,
} from './state.ts';
import {
  firstRingCloseAt,
  ringCount,
  ringFirstTile,
  ringGapAfter,
  ringTileCount,
  ringTilesDue,
} from './ring-schedule.ts';
import type { FuseRoundSetupContext, FuseSimulation, FuseStartRoster } from './types.ts';

interface InputChannel {
  axisX: number;
  axisY: number;
  buttons: number;
  edge: number;
}

interface BombSlot {
  active: boolean;
  owner: number;
  col: number;
  row: number;
  x: number;
  y: number;
  fuse: number;
  range: number;
  sliding: boolean;
  slideDir: GridCardinalDir;
  ignited: boolean;
}

function createChannel(): InputChannel {
  return { axisX: 0, axisY: 0, buttons: 0, edge: 0 };
}

function createBombSlot(): BombSlot {
  return {
    active: false,
    owner: 0,
    col: 0,
    row: 0,
    x: 0,
    y: 0,
    fuse: 0,
    range: 2,
    sliding: false,
    slideDir: GRID_DIR.north,
    ignited: false,
  };
}

const LAYOUT: ArbiterSlotLayout = {
  slots: C.maxPlayers,
  includeSlot: (state, slot) => ((state[playerBase(slot) + FUSE_PLAYER_OFFSET.flags] ?? 0) & FUSE_FLAG.joined) !== 0,
  scoreAt: (state, slot) => state[playerBase(slot) + FUSE_PLAYER_OFFSET.score] ?? 0,
};

function randomMatchSeed(): number {
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    return crypto.getRandomValues(new Uint32Array(1))[0]!;
  }
  return C.defaultSeed;
}

export function createFuseBoxSimulation(): FuseSimulation {
  const state = new Float32Array(C.stateFloats);
  const auxState = new Uint8Array(C.auxBytes);

  const terrain = new Uint8Array(C.maxGridCells);
  const cellPayload = new Uint8Array(C.maxGridCells);
  const flameTimer = new Float32Array(C.maxGridCells);
  const powerUpAt = new Uint8Array(C.maxGridCells);
  const softBreakThisTick = new Uint8Array(C.maxGridCells);
  const bombAtCell = new Int16Array(C.maxGridCells);
  const spiralCols = new Uint8Array(C.maxGridCells);
  const spiralRows = new Uint8Array(C.maxGridCells);

  const bombs: BombSlot[] = Array.from({ length: C.maxBombs }, createBombSlot);
  const inputs: InputChannel[] = Array.from({ length: C.maxPlayers }, createChannel);

  const joined = new Uint8Array(C.maxPlayers);
  const isBot = new Uint8Array(C.maxPlayers);
  const contender = new Uint8Array(C.maxPlayers);
  const alive = new Uint8Array(C.maxPlayers);
  const bombCarry = new Uint8Array(C.maxPlayers);
  const bombMax = new Uint8Array(C.maxPlayers);
  const flameRange = new Uint8Array(C.maxPlayers);
  const speedStep = new Uint8Array(C.maxPlayers);
  const shieldTimer = new Float32Array(C.maxPlayers);
  const dashTimer = new Float32Array(C.maxPlayers);
  const dashDir = new Int8Array(C.maxPlayers);
  const dashStartX = new Float32Array(C.maxPlayers);
  const dashStartY = new Float32Array(C.maxPlayers);
  const dashTargetX = new Float32Array(C.maxPlayers);
  const dashTargetY = new Float32Array(C.maxPlayers);
  const prevX = new Float32Array(C.maxPlayers);
  const prevY = new Float32Array(C.maxPlayers);
  const eliminatedTick = new Int32Array(C.maxPlayers);
  const wallKilled = new Uint8Array(C.maxPlayers); // 1 when the closing wall knocked the player out
  const deathPlace = new Uint8Array(C.maxPlayers); // place the player fills (1 to 8), 0 while alive; same tick = same place
  const spawnIndices = [0, 1, 2, 3, 4, 5, 6, 7];

  const kickBombIdx = new Int16Array(C.maxPlayers);
  const kickDirs = new Int8Array(C.maxPlayers);
  // Seconds left on a buffered KICK press that found no bomb yet (retried each tick).
  const kickBuffer = new Float32Array(C.maxPlayers);
  const waveIdx = new Int16Array(C.maxBombs);
  const inWave = new Uint8Array(C.maxBombs);

  const scratchStick = createStickVec2();
  const moveOut: GridLaneMoveOut = { x: 0, y: 0, facing: GRID_DIR.south, moved: false };
  const gridCfg = { cols: 13, rows: 13, cellSize: C.arenaSize / 13, halfArena: C.halfArena };

  let waveCount = 0;
  let anyDetonated = false;
  let rayN = 13;

  const rayTerrain = (c: number, r: number): GridTerrain =>
    terrain[gridCellIndex(c, r, rayN)] as GridTerrain;

  const rayIsBomb = (c: number, r: number): boolean =>
    bombAtCell[gridCellIndex(c, r, rayN)]! >= 0;

  const rayOnTile = (col: number, row: number, reason: GridRayHitReason): void => {
    const idx = gridCellIndex(col, row, rayN);
    flameTimer[idx] = C.flameDuration;
    powerUpAt[idx] = FUSE_POWERUP.none;
    if (reason === 'soft') {
      softBreakThisTick[idx] = 1;
    } else if (reason === 'stopper') {
      const hitBomb = bombAtCell[idx]!;
      if (hitBomb >= 0 && bombs[hitBomb]!.active && inWave[hitBomb] === 0 && !bombs[hitBomb]!.ignited) {
        bombs[hitBomb]!.ignited = true;
        anyDetonated = true;
      }
    }
  };

  let joinedCount = 0;
  let joinedHumanMask = 0;
  let connectedMask = 0xff;
  let matchTarget: number = C.minTargetScore;
  let baseGridSize = 13;
  let baseSoftDensity = 0.6;
  let currentGridSize = 13;
  let spiralLength = 0;
  let spiralCursor = 0;
  let ringsStarted = 0;      // rings whose sweep has started (0..ringCount)
  let sweepEndTile = 0;      // spiral index just after the ring being swept
  let sweepStartAt = 0;      // roundElapsed when the last ring started
  let nextRingAt = -1;       // roundElapsed when the next ring starts, -1 when none is pending
  let warnFromAt = 0;        // roundElapsed when the next ring becomes outlined
  let roundIndex = 0;
  let roundTick = 0;
  let matchSeed: number = C.defaultSeed;
  let rng = gridCreateRng(matchSeed);
  let suddenDeathActive = false;
  let onRoundStartHook: ((ctx: FuseRoundSetupContext) => void) | undefined;

  function buildSpiralOrder(n: number): void {
    spiralLength = 0;
    let left = 1;
    let right = n - 2;
    let top = 1;
    let bottom = n - 2;
    while (left <= right && top <= bottom) {
      for (let c = left; c <= right; c += 1) {
        spiralCols[spiralLength] = c;
        spiralRows[spiralLength] = top;
        spiralLength += 1;
      }
      top += 1;
      for (let r = top; r <= bottom; r += 1) {
        spiralCols[spiralLength] = right;
        spiralRows[spiralLength] = r;
        spiralLength += 1;
      }
      right -= 1;
      if (top <= bottom) {
        for (let c = right; c >= left; c -= 1) {
          spiralCols[spiralLength] = c;
          spiralRows[spiralLength] = bottom;
          spiralLength += 1;
        }
        bottom -= 1;
      }
      if (left <= right) {
        for (let r = bottom; r >= top; r -= 1) {
          spiralCols[spiralLength] = left;
          spiralRows[spiralLength] = r;
          spiralLength += 1;
        }
        left += 1;
      }
    }
  }

  function syncPlayerFlags(slot: number): void {
    let baseFlags = 0;
    if (alive[slot] === 1) baseFlags |= FUSE_FLAG.alive;
    if (shieldTimer[slot]! > 0) baseFlags |= FUSE_FLAG.shielded;
    if (dashTimer[slot]! > 0) baseFlags |= FUSE_FLAG.dashing;
    if (isBot[slot] === 1) baseFlags |= FUSE_FLAG.isBot;
    if (joined[slot] === 1 && isBot[slot] === 0 && (connectedMask & (1 << slot)) === 0) {
      baseFlags |= FUSE_FLAG.disconnected;
    }
    if (contender[slot] === 1) baseFlags |= FUSE_FLAG.contender;
    if (joined[slot] === 1) baseFlags |= FUSE_FLAG.joined;

    state[playerBase(slot) + FUSE_PLAYER_OFFSET.flags] = packPlayerStats(
      baseFlags,
      bombCarry[slot]!,
      bombMax[slot]!,
      flameRange[slot]!,
      speedStep[slot]!,
      alive[slot] === 1 ? 0 : deathPlace[slot]!,
      wallKilled[slot] === 1,
    );
  }

  function syncAuxState(): void {
    const n = currentGridSize;
    const cells = n * n;
    cellPayload.fill(0, 0, cells);

    for (let i = 0; i < cells; i += 1) {
      let p = 0;
      if (flameTimer[i]! > 0) p |= FUSE_CELL_PAYLOAD.flame;
      const pu = powerUpAt[i] ?? 0;
      if (pu !== 0) p |= (pu & 0x03) << FUSE_CELL_PAYLOAD.powerUpShift;
      cellPayload[i] = p;
    }

    // Telegraph: tiles of the ring that is sweeping (still open), and the next ring during its warning.
    // Only one ring is ever outlined: the next warning starts when the sweep ends.
    const roundElapsed = state[FUSE_HEADER.roundElapsed] ?? 0;
    for (let k = spiralCursor; k < sweepEndTile; k += 1) {
      const idx = gridCellIndex(spiralCols[k]!, spiralRows[k]!, n);
      cellPayload[idx] = (cellPayload[idx] ?? 0) | FUSE_CELL_PAYLOAD.telegraph;
    }
    // The next ring is also outlined as soon as a finished sweep frees the outline,
    // which can be a few ticks before warnFromAt (the last tile closes before 1.0 s).
    const sweepDone = ringsStarted > 0 && spiralCursor >= sweepEndTile;
    if (nextRingAt >= 0 && (roundElapsed >= warnFromAt || sweepDone)) {
      const first = ringFirstTile(n, ringsStarted);
      const end = first + ringTileCount(n, ringsStarted);
      for (let k = first; k < end; k += 1) {
        const idx = gridCellIndex(spiralCols[k]!, spiralRows[k]!, n);
        cellPayload[idx] = (cellPayload[idx] ?? 0) | FUSE_CELL_PAYLOAD.telegraph;
      }
    }

    let activeBombs = 0;
    for (let i = 0; i < C.maxBombs; i += 1) {
      const b = bombs[i]!;
      if (!b.active) continue;
      const idx = gridCellIndex(b.col, b.row, n);
      cellPayload[idx] =
        (cellPayload[idx] ?? 0)
        | FUSE_CELL_PAYLOAD.hasBomb
        | ((b.owner & 0x07) << FUSE_CELL_PAYLOAD.bombOwnerShift);

      const outBase = C.auxBombListOffset + activeBombs * C.auxBombStride;
      auxState[outBase] = b.owner & 0x07;
      auxState[outBase + 1] = Math.max(0, Math.min(255, Math.round((b.fuse / C.bombFuse) * 255)));
      auxState[outBase + 2] = Math.max(0, Math.min(255, Math.round(((b.x + C.halfArena) / C.arenaSize) * 255)));
      auxState[outBase + 3] = Math.max(0, Math.min(255, Math.round(((b.y + C.halfArena) / C.arenaSize) * 255)));
      auxState[outBase + 4] = b.range;
      activeBombs += 1;
    }
    auxState[C.auxBombCountOffset] = activeBombs;
    gridPackAux(terrain, cellPayload, auxState, 2, 0, cells);
  }

  function isCellWalkBlocked(col: number, row: number, fromCol: number, fromRow: number): boolean {
    const idx = gridCellIndex(col, row, currentGridSize);
    if (terrain[idx] !== GRID_TERRAIN.empty) return true;
    // Rule 5: player on a bomb tile may walk off, but cannot walk onto an occupied bomb tile
    if ((col !== fromCol || row !== fromRow) && bombAtCell[idx] >= 0) return true;
    return false;
  }

  function isCellSolidOrBomb(col: number, row: number): boolean {
    const idx = gridCellIndex(col, row, currentGridSize);
    if (terrain[idx] !== GRID_TERRAIN.empty) return true;
    if (bombAtCell[idx] >= 0) return true;
    return false;
  }

  function hasLivingPlayerOnTile(col: number, row: number): boolean {
    const n = currentGridSize;
    for (let slot = 0; slot < C.maxPlayers; slot += 1) {
      if (alive[slot] !== 1) continue;
      const base = playerBase(slot);
      const pc = gridWorldToCell(state[base + FUSE_PLAYER_OFFSET.x]!, C.halfArena, gridCfg.cellSize, n);
      const pr = gridWorldToCell(state[base + FUSE_PLAYER_OFFSET.y]!, C.halfArena, gridCfg.cellSize, n);
      if (pc === col && pr === row) return true;
    }
    return false;
  }

  function countAliveContenders(): number {
    let count = 0;
    for (let slot = 0; slot < C.maxPlayers; slot += 1) {
      if (contender[slot] === 1 && alive[slot] === 1) count += 1;
    }
    return count;
  }

  function clearChannel(slot: number): void {
    const ch = inputs[slot]!;
    ch.axisX = 0;
    ch.axisY = 0;
    ch.buttons = 0;
    ch.edge = 0;
    kickBuffer[slot] = 0;
  }

  function clearMotion(slot: number): void {
    const ch = inputs[slot]!;
    ch.axisX = 0;
    ch.axisY = 0;
    ch.edge = 0;
    kickBuffer[slot] = 0;
  }

  function beginRound(suddenDeath: boolean): void {
    suddenDeathActive = suddenDeath;
    roundIndex += 1;
    roundTick = 0;
    spiralCursor = 0;

    currentGridSize = suddenDeath ? 13 : baseGridSize;
    const density = suddenDeath ? 0.5 : baseSoftDensity;
    gridCfg.cols = currentGridSize;
    gridCfg.rows = currentGridSize;
    gridCfg.cellSize = C.arenaSize / currentGridSize;

    let maxScore = 0;
    for (let slot = 0; slot < C.maxPlayers; slot += 1) {
      if (joined[slot] === 1) {
        const sc = state[playerBase(slot) + FUSE_PLAYER_OFFSET.score] ?? 0;
        if (sc > maxScore) maxScore = sc;
      }
    }

    const contenderSlots: number[] = [];
    for (let slot = 0; slot < C.maxPlayers; slot += 1) {
      if (joined[slot] === 0) {
        contender[slot] = 0;
        alive[slot] = 0;
        continue;
      }
      const sc = state[playerBase(slot) + FUSE_PLAYER_OFFSET.score] ?? 0;
      if (!suddenDeath || (sc >= matchTarget && sc === maxScore)) {
        contender[slot] = 1;
        contenderSlots.push(slot);
      } else {
        contender[slot] = 0;
        alive[slot] = 0;
      }
    }

    const pockets: GridSpawnPocket[] = gridBuildSpawnPockets(
      currentGridSize,
      currentGridSize,
      contenderSlots.length,
    );
    const roundSeed = (matchSeed ^ Math.imul(roundIndex, 0x9e3779b9)) >>> 0;
    rng = gridCreateRng(roundSeed);
    gridGenerateBoard(currentGridSize, currentGridSize, density, pockets, roundSeed, terrain);
    buildSpiralOrder(currentGridSize);

    flameTimer.fill(0);
    powerUpAt.fill(0);
    softBreakThisTick.fill(0);
    bombAtCell.fill(-1);
    for (let i = 0; i < C.maxBombs; i += 1) bombs[i]!.active = false;

    const shuffledOrder = spawnIndices.slice(0, pockets.length);
    gridShuffle(shuffledOrder, rng);

    for (let i = 0; i < contenderSlots.length; i += 1) {
      const slot = contenderSlots[i]!;
      const pocket = pockets[shuffledOrder[i]!]!;
      const base = playerBase(slot);
      const wx = gridCellToWorld(pocket.col, C.halfArena, gridCfg.cellSize);
      const wy = gridCellToWorld(pocket.row, C.halfArena, gridCfg.cellSize);
      state[base + FUSE_PLAYER_OFFSET.x] = wx;
      state[base + FUSE_PLAYER_OFFSET.y] = wy;
      state[base + FUSE_PLAYER_OFFSET.vx] = 0;
      state[base + FUSE_PLAYER_OFFSET.vy] = 0;
      state[base + FUSE_PLAYER_OFFSET.facing] = pocket.facing;
      state[base + FUSE_PLAYER_OFFSET.dashCooldown] = 0;
      state[base + FUSE_PLAYER_OFFSET.shieldCooldown] = 0;
      state[base + FUSE_PLAYER_OFFSET.kickCooldown] = 0;

      alive[slot] = 1;
      bombCarry[slot] = C.startBombs;
      bombMax[slot] = C.startBombs;
      flameRange[slot] = C.startRange;
      speedStep[slot] = 0;
      shieldTimer[slot] = 0;
      dashTimer[slot] = 0;
      eliminatedTick[slot] = -1;
      wallKilled[slot] = 0;
      deathPlace[slot] = 0;
      clearChannel(slot);
      syncPlayerFlags(slot);
    }

    for (let slot = 0; slot < C.maxPlayers; slot += 1) {
      if (contender[slot] === 0) {
        const base = playerBase(slot);
        state[base + FUSE_PLAYER_OFFSET.x] = 0;
        state[base + FUSE_PLAYER_OFFSET.y] = 0;
        state[base + FUSE_PLAYER_OFFSET.vx] = 0;
        state[base + FUSE_PLAYER_OFFSET.vy] = 0;
        state[base + FUSE_PLAYER_OFFSET.dashCooldown] = 0;
        state[base + FUSE_PLAYER_OFFSET.shieldCooldown] = 0;
        state[base + FUSE_PLAYER_OFFSET.kickCooldown] = 0;
        bombCarry[slot] = C.startBombs;
        bombMax[slot] = C.startBombs;
        flameRange[slot] = C.startRange;
        speedStep[slot] = 0;
        shieldTimer[slot] = 0;
        dashTimer[slot] = 0;
        eliminatedTick[slot] = -1;
        wallKilled[slot] = 0;
        deathPlace[slot] = 0;
        clearChannel(slot);
        syncPlayerFlags(slot);
      }
    }

    state[FUSE_HEADER.phaseEnum] = FUSE_PHASE.countdown;
    state[FUSE_HEADER.phaseTimer] = C.countdown;
    state[FUSE_HEADER.gridSize] = currentGridSize;
    ringsStarted = 0;
    sweepEndTile = 0;
    sweepStartAt = 0;
    nextRingAt = firstRingCloseAt(currentGridSize, suddenDeath);
    warnFromAt = Math.max(0, nextRingAt - C.ringFirstWarnSeconds); // sudden death: 0
    state[FUSE_HEADER.nextRingIn] = nextRingAt;
    state[FUSE_HEADER.roundElapsed] = 0;
    let rFlags = suddenDeath ? FUSE_ROUND_FLAG.suddenDeath : 0;
    if (suddenDeath) rFlags |= FUSE_ROUND_FLAG.closingWallsActive;
    state[FUSE_HEADER.roundFlags] = rFlags;
    let sdMask = 0;
    if (suddenDeath) {
      for (const s of contenderSlots) sdMask |= 1 << s;
    }
    state[FUSE_HEADER.suddenDeathMask] = sdMask;
    if (onRoundStartHook !== undefined) {
      onRoundStartHook({
        roundIndex,
        suddenDeath,
        gridSize: currentGridSize,
        terrain,
        powerUpAt,
        setPlayerTile(slot: number, col: number, row: number, facing?: GridCardinalDir) {
          if (slot < 0 || slot >= C.maxPlayers || joined[slot] !== 1) return;
          const base = playerBase(slot);
          state[base + FUSE_PLAYER_OFFSET.x] = gridCellToWorld(col, C.halfArena, gridCfg.cellSize);
          state[base + FUSE_PLAYER_OFFSET.y] = gridCellToWorld(row, C.halfArena, gridCfg.cellSize);
          if (facing !== undefined) state[base + FUSE_PLAYER_OFFSET.facing] = facing;
        },
        setScore(slot: number, score: number) {
          if (slot < 0 || slot >= C.maxPlayers) return;
          state[playerBase(slot) + FUSE_PLAYER_OFFSET.score] = score;
        },
      });
    }
    syncAuxState();
  }

  function startMatch(slots: number[], roster?: FuseStartRoster): void {
    state.fill(0);
    auxState.fill(0);
    joined.fill(0);
    isBot.fill(0);
    contender.fill(0);
    alive.fill(0);
    joinedCount = 0;
    joinedHumanMask = 0;
    roundIndex = 0;
    matchSeed = (roster?.seed ?? randomMatchSeed()) >>> 0;
    onRoundStartHook = roster?.onRoundStart;

    for (const slot of slots) {
      if (!Number.isInteger(slot) || slot < 0 || slot >= C.maxPlayers || joined[slot] === 1) continue;
      joined[slot] = 1;
      joinedCount += 1;
      if ((roster?.botMask?.[slot] ?? 0) === 1) {
        isBot[slot] = 1;
      } else {
        joinedHumanMask |= 1 << slot;
      }
    }

    const band = gridBandForCount(joinedCount);
    baseGridSize = band.gridSize;
    baseSoftDensity = band.softDensity;
    matchTarget = scaledTargetScore(joinedCount, C.targetMultiplier, C.minTargetScore);
    beginRound(false);
  }

  function setConnectedMask(mask: number): void {
    connectedMask = mask & 0xff;
    for (let slot = 0; slot < C.maxPlayers; slot += 1) {
      if (joined[slot] === 1) syncPlayerFlags(slot);
    }
  }

  function applyInput(playerIndex: number, buttons: number, axisX: number, axisY: number): void {
    if (playerIndex !== (playerIndex | 0) || playerIndex < 0 || playerIndex >= C.maxPlayers) return;
    if (joined[playerIndex] === 0) return;

    const phase = state[FUSE_HEADER.phaseEnum] ?? FUSE_PHASE.countdown;
    if (phase !== FUSE_PHASE.active || alive[playerIndex] === 0) {
      const ch = inputs[playerIndex]!;
      ch.axisX = 0;
      ch.axisY = 0;
      ch.edge = 0;
      ch.buttons = buttons;
      return;
    }

    decodeStick(axisX, axisY, scratchStick, C.deadzone);
    const ch = inputs[playerIndex]!;
    const rising = buttons & ~ch.buttons;
    ch.edge |= rising;
    ch.buttons = buttons;
    ch.axisX = scratchStick.x;
    ch.axisY = scratchStick.y;
  }

  function allocateBomb(owner: number, col: number, row: number): void {
    for (let i = 0; i < C.maxBombs; i += 1) {
      const b = bombs[i]!;
      if (b.active) continue;
      b.active = true;
      b.owner = owner;
      b.col = col;
      b.row = row;
      b.x = gridCellToWorld(col, C.halfArena, gridCfg.cellSize);
      b.y = gridCellToWorld(row, C.halfArena, gridCfg.cellSize);
      b.fuse = C.bombFuse;
      b.range = flameRange[owner]!;
      b.sliding = false;
      b.slideDir = GRID_DIR.north;
      b.ignited = false;
      bombAtCell[gridCellIndex(col, row, currentGridSize)] = i;
      return;
    }
  }

  function destroyBombAtIndex(bombIdx: number): void {
    const b = bombs[bombIdx]!;
    if (!b.active) return;
    const idx = gridCellIndex(b.col, b.row, currentGridSize);
    if (bombAtCell[idx] === bombIdx) bombAtCell[idx] = -1;
    b.active = false;
    // Rule 18: refill carry count even if owner is eliminated
    if (bombCarry[b.owner]! < bombMax[b.owner]!) {
      bombCarry[b.owner] = bombCarry[b.owner]! + 1;
      syncPlayerFlags(b.owner);
    }
  }

  function knockOutPlayer(slot: number, byWall = false): void {
    if (alive[slot] !== 1) return;
    alive[slot] = 0;
    wallKilled[slot] = byWall ? 1 : 0;
    shieldTimer[slot] = 0;
    dashTimer[slot] = 0;
    eliminatedTick[slot] = roundTick;
    const base = playerBase(slot);
    state[base + FUSE_PLAYER_OFFSET.vx] = 0;
    state[base + FUSE_PLAYER_OFFSET.vy] = 0;
    syncPlayerFlags(slot);
  }

  function stepActive(dt: number): void {
    roundTick += 1;
    const n = currentGridSize;
    const cellSize = gridCfg.cellSize;
    const cells = n * n;

    // Decrement timers & decay existing flames
    for (let i = 0; i < cells; i += 1) {
      if (flameTimer[i]! > 0) {
        const nextFlame = flameTimer[i]! - dt;
        flameTimer[i] = nextFlame > 0 ? nextFlame : 0;
      }
      softBreakThisTick[i] = 0;
    }

    for (let slot = 0; slot < C.maxPlayers; slot += 1) {
      if (contender[slot] !== 1) continue;
      const base = playerBase(slot);
      const dc = state[base + FUSE_PLAYER_OFFSET.dashCooldown]!;
      if (dc > 0) state[base + FUSE_PLAYER_OFFSET.dashCooldown] = Math.max(0, dc - dt);
      const sc = state[base + FUSE_PLAYER_OFFSET.shieldCooldown]!;
      if (sc > 0) state[base + FUSE_PLAYER_OFFSET.shieldCooldown] = Math.max(0, sc - dt);
      const kc = state[base + FUSE_PLAYER_OFFSET.kickCooldown]!;
      if (kc > 0) state[base + FUSE_PLAYER_OFFSET.kickCooldown] = Math.max(0, kc - dt);
      if (kickBuffer[slot]! > 0) kickBuffer[slot] = Math.max(0, kickBuffer[slot]! - dt);
      if (shieldTimer[slot]! > 0) {
        shieldTimer[slot] = Math.max(0, shieldTimer[slot]! - dt);
      }
    }

    // Phase 2: Ability activations (1. SHIELD, 2. DASH, 3. KICK, 4. BOMB)
    kickBombIdx.fill(-1);
    kickDirs.fill(-1);

    for (let slot = 0; slot < C.maxPlayers; slot += 1) {
      if (alive[slot] !== 1) continue;
      const ch = inputs[slot]!;
      const edge = ch.edge;
      ch.edge = 0;
      const base = playerBase(slot);
      const px = state[base + FUSE_PLAYER_OFFSET.x]!;
      const py = state[base + FUSE_PLAYER_OFFSET.y]!;
      prevX[slot] = px;
      prevY[slot] = py;

      // Update facing from stick if not mid-dash
      if (dashTimer[slot]! <= 0 && (ch.axisX !== 0 || ch.axisY !== 0)) {
        const ax = Math.abs(ch.axisX);
        const ay = Math.abs(ch.axisY);
        state[base + FUSE_PLAYER_OFFSET.facing] =
          ax >= ay
            ? (ch.axisX > 0 ? GRID_DIR.east : GRID_DIR.west)
            : (ch.axisY > 0 ? GRID_DIR.south : GRID_DIR.north);
      }
      const facing = (state[base + FUSE_PLAYER_OFFSET.facing]! | 0) as GridCardinalDir;
      const startCol = gridWorldToCell(px, C.halfArena, cellSize, n);
      const startRow = gridWorldToCell(py, C.halfArena, cellSize, n);

      // 2.1 SHIELD (allowed even mid-dash)
      if ((edge & FUSE_BUTTON.shield) !== 0 && state[base + FUSE_PLAYER_OFFSET.shieldCooldown]! <= 0) {
        shieldTimer[slot] = C.shieldDuration;
        state[base + FUSE_PLAYER_OFFSET.shieldCooldown] = C.shieldCooldown;
      }

      const midDash = dashTimer[slot]! > 0;

      // 2.2 DASH (rejected if mid-dash or blocked on tile 1)
      if (!midDash && (edge & FUSE_BUTTON.dash) !== 0 && state[base + FUSE_PLAYER_OFFSET.dashCooldown]! <= 0) {
        const dx = GRID_DIR_DX[facing]!;
        const dy = GRID_DIR_DY[facing]!;
        let travelTiles = 0;
        for (let step = 1; step <= C.dashDistanceTiles; step += 1) {
          const tc = startCol + dx * step;
          const tr = startRow + dy * step;
          if (tc < 0 || tc >= n || tr < 0 || tr >= n || isCellSolidOrBomb(tc, tr)) break;
          travelTiles = step;
        }
        // Rule 16: blocked on tile 1 -> fails and does NOT start cooldown
        if (travelTiles >= 1) {
          dashTimer[slot] = C.dashDuration;
          dashDir[slot] = facing;
          dashStartX[slot] = px;
          dashStartY[slot] = py;
          dashTargetX[slot] = gridCellToWorld(startCol + dx * travelTiles, C.halfArena, cellSize);
          dashTargetY[slot] = gridCellToWorld(startRow + dy * travelTiles, C.halfArena, cellSize);
          state[base + FUSE_PLAYER_OFFSET.dashCooldown] = C.dashCooldown;
        }
      }

      // 2.3 KICK (judged from tick-start position; rejected if mid-dash at tick start)
      //     A press that finds no bomb stays buffered for C.kickBuffer seconds and is retried,
      //     so pressing B just before reaching the bomb still kicks it.
      //     The bomb on the player's own tile is kicked first, then the adjacent facing tile.
      //     A still-sliding bomb can be kicked. A blocked destination starts no cooldown;
      //     the buffered press retries on a later tick.
      const kickPressed = (edge & FUSE_BUTTON.kick) !== 0;
      if (!midDash && (kickPressed || kickBuffer[slot]! > 0) && state[base + FUSE_PLAYER_OFFSET.kickCooldown]! <= 0) {
        let kicked = false;
        const ownIdx = gridCellIndex(startCol, startRow, n);
        let bIdx = bombAtCell[ownIdx]!;
        const adjCol = startCol + GRID_DIR_DX[facing]!;
        const adjRow = startRow + GRID_DIR_DY[facing]!;
        if (bIdx < 0 && adjCol >= 0 && adjCol < n && adjRow >= 0 && adjRow < n) {
          bIdx = bombAtCell[gridCellIndex(adjCol, adjRow, n)]!;
        }
        if (bIdx >= 0) {
          const bomb = bombs[bIdx]!;
          const destCol = bomb.col + GRID_DIR_DX[facing]!;
          const destRow = bomb.row + GRID_DIR_DY[facing]!;
          const blocked =
            destCol < 0
            || destCol >= n
            || destRow < 0
            || destRow >= n
            || isCellSolidOrBomb(destCol, destRow)
            || hasLivingPlayerOnTile(destCol, destRow);
          if (!blocked) {
            kickBombIdx[slot] = bIdx;
            kickDirs[slot] = facing;
            state[base + FUSE_PLAYER_OFFSET.kickCooldown] = C.kickCooldown;
            kicked = true;
          }
        }
        if (kicked) kickBuffer[slot] = 0;
        else if (kickPressed) kickBuffer[slot] = C.kickBuffer;
      }

      // 2.4 BOMB (rejected if mid-dash or tile already has a bomb)
      if (!midDash && (edge & FUSE_BUTTON.bomb) !== 0 && bombCarry[slot]! > 0) {
        const idx = gridCellIndex(startCol, startRow, n);
        if (bombAtCell[idx] < 0 && terrain[idx] === GRID_TERRAIN.empty) {
          allocateBomb(slot, startCol, startRow);
          bombCarry[slot] = bombCarry[slot]! - 1;
        }
      }
    }

    // Phase 3: Movement (walking + dash travel)
    for (let slot = 0; slot < C.maxPlayers; slot += 1) {
      if (alive[slot] !== 1) continue;
      const base = playerBase(slot);
      if (dashTimer[slot]! > 0) {
        dashTimer[slot] = Math.max(0, dashTimer[slot]! - dt);
        const progress = 1 - dashTimer[slot]! / C.dashDuration;
        const nx = dashStartX[slot]! + (dashTargetX[slot]! - dashStartX[slot]!) * progress;
        const ny = dashStartY[slot]! + (dashTargetY[slot]! - dashStartY[slot]!) * progress;
        state[base + FUSE_PLAYER_OFFSET.vx] = (nx - state[base + FUSE_PLAYER_OFFSET.x]!) / dt;
        state[base + FUSE_PLAYER_OFFSET.vy] = (ny - state[base + FUSE_PLAYER_OFFSET.y]!) / dt;
        state[base + FUSE_PLAYER_OFFSET.x] = nx;
        state[base + FUSE_PLAYER_OFFSET.y] = ny;
      } else {
        const ch = inputs[slot]!;
        const walkSpeed = (C.baseWalkTilesPerSec + speedStep[slot]! * C.speedStepTilesPerSec) * cellSize;
        moveOut.facing = (state[base + FUSE_PLAYER_OFFSET.facing]! | 0) as GridCardinalDir;
        gridMoveAlongLane(
          state[base + FUSE_PLAYER_OFFSET.x]!,
          state[base + FUSE_PLAYER_OFFSET.y]!,
          ch.axisX,
          ch.axisY,
          walkSpeed,
          dt,
          gridCfg,
          isCellWalkBlocked,
          moveOut,
        );
        state[base + FUSE_PLAYER_OFFSET.vx] = (moveOut.x - state[base + FUSE_PLAYER_OFFSET.x]!) / dt;
        state[base + FUSE_PLAYER_OFFSET.vy] = (moveOut.y - state[base + FUSE_PLAYER_OFFSET.y]!) / dt;
        state[base + FUSE_PLAYER_OFFSET.x] = moveOut.x;
        state[base + FUSE_PLAYER_OFFSET.y] = moveOut.y;
        state[base + FUSE_PLAYER_OFFSET.facing] = moveOut.facing;
      }
    }

    // Phase 4: Bomb slides (resolve simultaneous kicks first - Rule 10).
    // A kick may start a slide or redirect a bomb that is already sliding.
    for (let i = 0; i < C.maxBombs; i += 1) {
      const b = bombs[i]!;
      if (!b.active) continue;
      let agreedDir = -1;
      let conflict = false;
      let anyKick = false;
      for (let slot = 0; slot < C.maxPlayers; slot += 1) {
        if (kickBombIdx[slot] !== i) continue;
        anyKick = true;
        const d = kickDirs[slot]!;
        if (agreedDir === -1) {
          agreedDir = d;
        } else if (agreedDir !== d) {
          conflict = true;
          break;
        }
      }
      if (!anyKick) continue;
      if (conflict) {
        b.sliding = false;
      } else {
        b.sliding = true;
        b.slideDir = agreedDir as GridCardinalDir;
      }
    }

    const slideDist = C.kickSlideTilesPerSec * cellSize * dt;
    for (let i = 0; i < C.maxBombs; i += 1) {
      const b = bombs[i]!;
      if (!b.active || !b.sliding) continue;
      const dx = GRID_DIR_DX[b.slideDir]!;
      const dy = GRID_DIR_DY[b.slideDir]!;
      const nextX = b.x + dx * slideDist;
      const nextY = b.y + dy * slideDist;
      const curCenterX = gridCellToWorld(b.col, C.halfArena, cellSize);
      const curCenterY = gridCellToWorld(b.row, C.halfArena, cellSize);

      // Check if bomb would move past current tile centre into next tile
      const crossingAhead =
        (dx > 0 && nextX > curCenterX)
        || (dx < 0 && nextX < curCenterX)
        || (dy > 0 && nextY > curCenterY)
        || (dy < 0 && nextY < curCenterY);

      if (crossingAhead) {
        const nc = b.col + dx;
        const nr = b.row + dy;
        const blocked =
          nc < 0
          || nc >= n
          || nr < 0
          || nr >= n
          || isCellSolidOrBomb(nc, nr)
          || hasLivingPlayerOnTile(nc, nr);

        if (blocked) {
          b.x = curCenterX;
          b.y = curCenterY;
          b.sliding = false;
          continue;
        }
      }

      b.x = nextX;
      b.y = nextY;
      const newCol = gridWorldToCell(b.x, C.halfArena, cellSize, n);
      const newRow = gridWorldToCell(b.y, C.halfArena, cellSize, n);
      if (newCol !== b.col || newRow !== b.row) {
        const oldIdx = gridCellIndex(b.col, b.row, n);
        if (bombAtCell[oldIdx] === i) bombAtCell[oldIdx] = -1;
        b.col = newCol;
        b.row = newRow;
        bombAtCell[gridCellIndex(newCol, newRow, n)] = i;
      }
    }

    // Phase 5 & 6: Fuse countdown + order-independent same-tick chain waves
    anyDetonated = false;
    for (let i = 0; i < C.maxBombs; i += 1) {
      const b = bombs[i]!;
      if (!b.active) continue;
      b.fuse -= dt;
      if (b.fuse <= 0) {
        b.ignited = true;
        anyDetonated = true;
      }
    }

    while (anyDetonated) {
      anyDetonated = false;
      waveCount = 0;
      for (let i = 0; i < C.maxBombs; i += 1) {
        const b = bombs[i]!;
        if (!b.active || !b.ignited) continue;
        b.ignited = false;
        inWave[i] = 1;
        waveIdx[waveCount++] = i;
      }
      rayN = n;
      for (let k = 0; k < waveCount; k += 1) {
        const b = bombs[waveIdx[k]!]!;
        gridWalkCrossRays(b.col, b.row, b.range, n, n, rayTerrain, rayIsBomb, rayOnTile);
      }
      for (let k = 0; k < waveCount; k += 1) {
        const i = waveIdx[k]!;
        const b = bombs[i]!;
        const originIdx = gridCellIndex(b.col, b.row, n);
        flameTimer[originIdx] = C.flameDuration;
        // Rule 22: flames destroy power-ups already on the floor
        powerUpAt[originIdx] = FUSE_POWERUP.none;
        inWave[i] = 0;
        destroyBombAtIndex(i);
      }
    }

    // Phase 7: Damage (flames vs unshielded living players, including tick-start dash tile)
    for (let slot = 0; slot < C.maxPlayers; slot += 1) {
      if (alive[slot] !== 1) continue;
      if (shieldTimer[slot]! > 0) continue; // Rule 19: SHIELD blocks all flames
      const base = playerBase(slot);
      const curCol = gridWorldToCell(state[base + FUSE_PLAYER_OFFSET.x]!, C.halfArena, cellSize, n);
      const curRow = gridWorldToCell(state[base + FUSE_PLAYER_OFFSET.y]!, C.halfArena, cellSize, n);
      let hit = flameTimer[gridCellIndex(curCol, curRow, n)]! > 0;

      if (!hit) {
        const pCol = gridWorldToCell(prevX[slot]!, C.halfArena, cellSize, n);
        const pRow = gridWorldToCell(prevY[slot]!, C.halfArena, cellSize, n);
        if ((pCol !== curCol || pRow !== curRow) && flameTimer[gridCellIndex(pCol, pRow, n)]! > 0) {
          hit = true;
        }
      }

      if (hit) {
        knockOutPlayer(slot);
      }
    }

    // Phase 8: Soft blocks & power-up reveal (after flames clear for newly broken blocks)
    for (let i = 0; i < cells; i += 1) {
      if (softBreakThisTick[i] !== 1) continue;
      terrain[i] = GRID_TERRAIN.empty;
      if (rng() < C.powerUpDropChance) {
        const roll = rng();
        if (roll < C.powerUpBombWeight) {
          powerUpAt[i] = FUSE_POWERUP.bomb;
        } else if (roll < C.powerUpBombWeight + C.powerUpRangeWeight) {
          powerUpAt[i] = FUSE_POWERUP.range;
        } else {
          powerUpAt[i] = FUSE_POWERUP.speed;
        }
      }
    }

    // Phase 9: Pickups (simultaneous tie grants upgrade to all living players on that tile)
    for (let slot = 0; slot < C.maxPlayers; slot += 1) {
      if (alive[slot] !== 1) continue;
      const base = playerBase(slot);
      const col = gridWorldToCell(state[base + FUSE_PLAYER_OFFSET.x]!, C.halfArena, cellSize, n);
      const row = gridWorldToCell(state[base + FUSE_PLAYER_OFFSET.y]!, C.halfArena, cellSize, n);
      const pu = powerUpAt[gridCellIndex(col, row, n)] ?? 0;
      if (pu === FUSE_POWERUP.bomb && bombMax[slot]! < C.maxBombsPerPlayer) {
        bombMax[slot] = bombMax[slot]! + 1;
        bombCarry[slot] = bombCarry[slot]! + 1;
      } else if (pu === FUSE_POWERUP.range && flameRange[slot]! < C.maxRange) {
        flameRange[slot] = flameRange[slot]! + 1;
      } else if (pu === FUSE_POWERUP.speed && speedStep[slot]! < C.maxSpeedSteps) {
        speedStep[slot] = speedStep[slot]! + 1;
      }
    }
    for (let slot = 0; slot < C.maxPlayers; slot += 1) {
      if (alive[slot] !== 1) continue;
      const base = playerBase(slot);
      const col = gridWorldToCell(state[base + FUSE_PLAYER_OFFSET.x]!, C.halfArena, cellSize, n);
      const row = gridWorldToCell(state[base + FUSE_PLAYER_OFFSET.y]!, C.halfArena, cellSize, n);
      powerUpAt[gridCellIndex(col, row, n)] = FUSE_POWERUP.none;
    }

    // Phase 10: Closing rings (ring-by-ring schedule, see ring-schedule.ts)
    const roundElapsed = (state[FUSE_HEADER.roundElapsed] ?? 0) + dt;
    state[FUSE_HEADER.roundElapsed] = roundElapsed;
    if (nextRingAt >= 0 && roundElapsed >= nextRingAt) {
      const ring = ringsStarted;
      ringsStarted += 1;
      sweepStartAt = nextRingAt; // use the scheduled time, not roundElapsed, so gaps never drift
      sweepEndTile = ringFirstTile(n, ring) + ringTileCount(n, ring);
      // The gap is decided now. A later change in alive count never shortens it.
      nextRingAt =
        ringsStarted < ringCount(n)
          ? sweepStartAt + ringGapAfter(ring, suddenDeathActive, countAliveContenders())
          : -1;
      warnFromAt = sweepStartAt + C.ringSweepSeconds;
      state[FUSE_HEADER.roundFlags] = (state[FUSE_HEADER.roundFlags] ?? 0) | FUSE_ROUND_FLAG.closingWallsActive;
    }
    if (spiralCursor < sweepEndTile) {
      const ring = ringsStarted - 1;
      const first = ringFirstTile(n, ring);
      const count = ringTileCount(n, ring);
      const targetClosed = first + ringTilesDue(count, roundElapsed - sweepStartAt);
      while (spiralCursor < targetClosed) {
        const wc = spiralCols[spiralCursor]!;
        const wr = spiralRows[spiralCursor]!;
        const idx = gridCellIndex(wc, wr, n);
        spiralCursor += 1;
        terrain[idx] = GRID_TERRAIN.closedWall;
        flameTimer[idx] = 0;
        powerUpAt[idx] = FUSE_POWERUP.none;
        const bIdx = bombAtCell[idx]!;
        if (bIdx >= 0) {
          destroyBombAtIndex(bIdx);
        }
        for (let slot = 0; slot < C.maxPlayers; slot += 1) {
          if (alive[slot] !== 1) continue;
          const base = playerBase(slot);
          const pc = gridWorldToCell(state[base + FUSE_PLAYER_OFFSET.x]!, C.halfArena, cellSize, n);
          const pr = gridWorldToCell(state[base + FUSE_PLAYER_OFFSET.y]!, C.halfArena, cellSize, n);
          if (pc === wc && pr === wr) {
            knockOutPlayer(slot, true);
          }
        }
      }
    }
    let flags = (state[FUSE_HEADER.roundFlags] ?? 0) | 0;
    flags = spiralCursor < sweepEndTile ? flags | FUSE_ROUND_FLAG.ringSweeping : flags & ~FUSE_ROUND_FLAG.ringSweeping;
    state[FUSE_HEADER.roundFlags] = flags;
    state[FUSE_HEADER.nextRingIn] = nextRingAt >= 0 ? Math.max(0, nextRingAt - roundElapsed) : 0;

    // Knock out any living player occupying a closedWall tile (covers dashing into a newly closed tile)
    for (let slot = 0; slot < C.maxPlayers; slot += 1) {
      if (alive[slot] !== 1) continue;
      const base = playerBase(slot);
      const pc = gridWorldToCell(state[base + FUSE_PLAYER_OFFSET.x]!, C.halfArena, cellSize, n);
      const pr = gridWorldToCell(state[base + FUSE_PLAYER_OFFSET.y]!, C.halfArena, cellSize, n);
      if (terrain[gridCellIndex(pc, pr, n)] === GRID_TERRAIN.closedWall) {
        knockOutPlayer(slot, true);
      }
    }

    // Stamp the place of everyone knocked out this tick. All of this tick's deaths are done, so they share one place.
    let aliveAfterTick = 0;
    for (let slot = 0; slot < C.maxPlayers; slot += 1) {
      if (contender[slot] === 1 && alive[slot] === 1) aliveAfterTick += 1;
    }
    for (let slot = 0; slot < C.maxPlayers; slot += 1) {
      if (contender[slot] === 1 && alive[slot] !== 1 && deathPlace[slot] === 0) deathPlace[slot] = aliveAfterTick + 1;
    }

    for (let slot = 0; slot < C.maxPlayers; slot += 1) {
      if (contender[slot] === 1) syncPlayerFlags(slot);
    }

    // Phase 11: Round end check
    let aliveCount = 0;
    let contenderCount = 0;
    for (let slot = 0; slot < C.maxPlayers; slot += 1) {
      if (contender[slot] === 1) {
        contenderCount += 1;
        if (alive[slot] === 1) aliveCount += 1;
      }
    }

    if (aliveCount <= 1) {
      if (!suddenDeathActive) {
        for (let slot = 0; slot < C.maxPlayers; slot += 1) {
          if (contender[slot] !== 1) continue;
          let better = 0;
          const myAlive = alive[slot] === 1;
          const myElim = eliminatedTick[slot]!;
          for (let other = 0; other < C.maxPlayers; other += 1) {
            if (other === slot || contender[other] !== 1) continue;
            if (alive[other] === 1) {
              if (!myAlive) better += 1;
            } else if (!myAlive && eliminatedTick[other]! > myElim) {
              better += 1;
            }
          }
          // Players the closing wall knocked out on the same tick split the points of the places they fill
          let tied = 1;
          if (!myAlive && wallKilled[slot] === 1) {
            for (let other = 0; other < C.maxPlayers; other += 1) {
              if (other !== slot && contender[other] === 1 && alive[other] !== 1 && wallKilled[other] === 1 && eliminatedTick[other] === myElim) tied += 1;
            }
          }
          const pts = Math.max(0, Math.floor(contenderCount - 1 - better - (tied - 1) / 2));
          state[playerBase(slot) + FUSE_PLAYER_OFFSET.score] += pts;
        }
      } else if (aliveCount === 1) {
        for (let slot = 0; slot < C.maxPlayers; slot += 1) {
          if (contender[slot] === 1 && alive[slot] === 1) {
            state[playerBase(slot) + FUSE_PLAYER_OFFSET.score] += 1;
          }
        }
      }

      nextRingAt = -1; // cancel the countdown, banner and outline; nothing closes after the round ends
      sweepEndTile = spiralCursor; // stop a sweep that is in progress
      state[FUSE_HEADER.nextRingIn] = 0;
      let endFlags = (state[FUSE_HEADER.roundFlags] ?? 0) & ~FUSE_ROUND_FLAG.ringSweeping;
      if (hasSoleLeader(state, LAYOUT, matchTarget)) {
        endFlags &= ~FUSE_ROUND_FLAG.suddenDeath;
      }
      state[FUSE_HEADER.roundFlags] = endFlags;
      state[FUSE_HEADER.phaseEnum] = FUSE_PHASE.roundEnd;
      state[FUSE_HEADER.phaseTimer] = suddenDeathActive ? C.roundEndSuddenDeath : C.roundEnd;
    }

    syncAuxState();
  }

  function step(dt: number): void {
    const safeDt = Number.isFinite(dt) && dt > 0 ? dt : 1 / C.stepHz;
    const phase = state[FUSE_HEADER.phaseEnum] ?? FUSE_PHASE.countdown;

    // Rule 30: Pause when all human slots are AWAY
    if (
      joinedHumanMask !== 0
      && (connectedMask & joinedHumanMask) === 0
      && (phase === FUSE_PHASE.countdown || phase === FUSE_PHASE.active)
    ) {
      state[FUSE_HEADER.roundFlags] = (state[FUSE_HEADER.roundFlags] ?? 0) | FUSE_ROUND_FLAG.paused;
      return;
    }
    state[FUSE_HEADER.roundFlags] = (state[FUSE_HEADER.roundFlags] ?? 0) & ~FUSE_ROUND_FLAG.paused;
    state[FUSE_HEADER.tickId] = (state[FUSE_HEADER.tickId] ?? 0) + 1;

    if (phase === FUSE_PHASE.countdown) {
      for (let slot = 0; slot < C.maxPlayers; slot += 1) clearMotion(slot);
      const nextTimer = (state[FUSE_HEADER.phaseTimer] ?? 0) - safeDt;
      if (nextTimer <= 0) {
        state[FUSE_HEADER.phaseEnum] = FUSE_PHASE.active;
        state[FUSE_HEADER.phaseTimer] = 0;
      } else {
        state[FUSE_HEADER.phaseTimer] = nextTimer;
      }
      return;
    }

    if (phase === FUSE_PHASE.active) {
      stepActive(safeDt);
      return;
    }

    if (phase === FUSE_PHASE.roundEnd) {
      for (let slot = 0; slot < C.maxPlayers; slot += 1) clearMotion(slot);
      const nextTimer = (state[FUSE_HEADER.phaseTimer] ?? 0) - safeDt;
      if (nextTimer > 0) {
        state[FUSE_HEADER.phaseTimer] = nextTimer;
        return;
      }
      if (hasSoleLeader(state, LAYOUT, matchTarget)) {
        state[FUSE_HEADER.roundFlags] = (state[FUSE_HEADER.roundFlags] ?? 0) & ~FUSE_ROUND_FLAG.suddenDeath;
        state[FUSE_HEADER.phaseEnum] = FUSE_PHASE.matchOver;
        state[FUSE_HEADER.phaseTimer] = 0;
        return;
      }
      const tie = isLeaderTie(state, LAYOUT, matchTarget);
      beginRound(tie);
    }
  }

  function getMatchTarget(): number {
    return matchTarget;
  }

  return {
    state,
    auxState,
    applyInput,
    step,
    startMatch,
    setConnectedMask,
    getMatchTarget,
  };
}
