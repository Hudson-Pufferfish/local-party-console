import type { GridArenaConfig } from '@shared/physics/2d';
import {
  FUSE_BOX_CONSTANTS as C,
  FUSE_FLAG,
  FUSE_HEADER,
  FUSE_PLAYER_BASE,
  FUSE_PLAYER_OFFSET,
  FUSE_PLAYER_STRIDE,
} from './constants.ts';

const CARRY_SHIFT = 7;
const CARRY_MASK = 0x07 << CARRY_SHIFT;
const MAX_BOMB_SHIFT = 10;
const MAX_BOMB_MASK = 0x07 << MAX_BOMB_SHIFT;
const RANGE_SHIFT = 13;
const RANGE_MASK = 0x0f << RANGE_SHIFT;
const SPEED_SHIFT = 17;
const SPEED_MASK = 0x03 << SPEED_SHIFT;
// Death stamp (only meaningful while the alive bit is clear): place - 1 in bits 19-21, closing-wall flag in bit 22.
// Bit 23 stays free. A float32 holds integers exactly up to 2^24, so flags must stay below 1 << 24.
const DEATH_PLACE_SHIFT = 19;
const DEATH_PLACE_MASK = 0x07 << DEATH_PLACE_SHIFT;
const DEATH_WALL_BIT = 1 << 22;

export interface FuseGridBand {
  readonly gridSize: number;
  readonly cellSize: number;
  readonly softDensity: number;
}

export function gridBandForCount(totalPlayers: number): FuseGridBand {
  if (totalPlayers <= 3) {
    return { gridSize: 13, cellSize: C.arenaSize / 13, softDensity: 0.6 };
  }
  if (totalPlayers <= 5) {
    return { gridSize: 15, cellSize: C.arenaSize / 15, softDensity: 0.6 };
  }
  if (totalPlayers <= 7) {
    return { gridSize: 17, cellSize: C.arenaSize / 17, softDensity: 0.5 };
  }
  return { gridSize: 19, cellSize: C.arenaSize / 19, softDensity: 0.5 };
}

export function makeGridConfig(gridSize: number): GridArenaConfig {
  const safeSize = gridSize >= 13 ? gridSize : 13;
  return {
    cols: safeSize,
    rows: safeSize,
    cellSize: C.arenaSize / safeSize,
    halfArena: C.halfArena,
  };
}

export function playerBase(slot: number): number {
  return FUSE_PLAYER_BASE + slot * FUSE_PLAYER_STRIDE;
}

export function packPlayerStats(
  baseFlags: number,
  bombCarry: number,
  bombMax: number,
  flameRange: number,
  speedStep: number,
  deathPlace = 0,
  deathByWall = false,
): number {
  return (
    (baseFlags & 0x7f)
    | ((bombCarry & 0x07) << CARRY_SHIFT)
    | ((bombMax & 0x07) << MAX_BOMB_SHIFT)
    | ((flameRange & 0x0f) << RANGE_SHIFT)
    | ((speedStep & 0x03) << SPEED_SHIFT)
    | (deathPlace >= 1 ? (((deathPlace - 1) & 0x07) << DEATH_PLACE_SHIFT) | (deathByWall ? DEATH_WALL_BIT : 0) : 0)
  );
}

/** Place (1 to 8) a knocked-out player fills. Players knocked out on the same tick share it. Only valid when the alive bit is clear for a contender; a sitting-out player also reads as 1. */
export function readDeathPlace(flags: number): number {
  return (((flags | 0) & DEATH_PLACE_MASK) >>> DEATH_PLACE_SHIFT) + 1;
}

/** True when the closing wall knocked the player out. Only valid when the alive bit is clear. */
export function readDeathByWall(flags: number): boolean {
  return ((flags | 0) & DEATH_WALL_BIT) !== 0;
}

export function readBombCarry(flags: number): number {
  return ((flags | 0) & CARRY_MASK) >>> CARRY_SHIFT;
}

export function readBombMax(flags: number): number {
  return ((flags | 0) & MAX_BOMB_MASK) >>> MAX_BOMB_SHIFT;
}

export function readFlameRange(flags: number): number {
  return ((flags | 0) & RANGE_MASK) >>> RANGE_SHIFT;
}

export function readSpeedStep(flags: number): number {
  return ((flags | 0) & SPEED_MASK) >>> SPEED_SHIFT;
}

export function readAliveMask(state: Float32Array): number {
  let mask = 0;
  for (let slot = 0; slot < C.maxPlayers; slot += 1) {
    const flags = (state[playerBase(slot) + FUSE_PLAYER_OFFSET.flags] ?? 0) | 0;
    if ((flags & FUSE_FLAG.alive) !== 0) mask |= 1 << slot;
  }
  return mask;
}

export function readJoinedMask(state: Float32Array): number {
  let mask = 0;
  for (let slot = 0; slot < C.maxPlayers; slot += 1) {
    const flags = (state[playerBase(slot) + FUSE_PLAYER_OFFSET.flags] ?? 0) | 0;
    if ((flags & FUSE_FLAG.joined) !== 0) mask |= 1 << slot;
  }
  return mask;
}

export function readShieldMask(state: Float32Array): number {
  let mask = 0;
  for (let slot = 0; slot < C.maxPlayers; slot += 1) {
    const flags = (state[playerBase(slot) + FUSE_PLAYER_OFFSET.flags] ?? 0) | 0;
    if ((flags & FUSE_FLAG.shielded) !== 0) mask |= 1 << slot;
  }
  return mask;
}

export function readScoresArray(state: Float32Array): number[] {
  const scores: number[] = [];
  for (let slot = 0; slot < C.maxPlayers; slot += 1) {
    scores.push(Math.round(state[playerBase(slot) + FUSE_PLAYER_OFFSET.score] ?? 0));
  }
  return scores;
}

export function readGridSize(state: Float32Array): number {
  const n = Math.round(state[FUSE_HEADER.gridSize] ?? 13);
  return n >= 13 && n <= 19 ? n : 13;
}
