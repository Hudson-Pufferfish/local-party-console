import { SNAPSHOT_FLOATS } from '@shared/platform/memory';

export const SUMO_CONSTANTS = {
  r0: 400,
  rMin: 110,
  rMinHold: 4,
  suddenRate: 36,
  rFloor: 26,
  shrinkHold: 5,
  shrinkRate: 14,
  previewLead: 3,
  rSpawn: 240,
  puckRadius: 28,
  mass: 1,
  aMove: 1800,
  mu: 4.2,
  vMax: 420,
  dashSpeed: 920,
  dashActive: 0.18,
  dashCooldown: 1.5,
  stunTime: 0.22,
  steerDash: 0.3,
  steerStun: 0.4,
  restitution: 0.85,
  ramMultiplier: 1.75,
  mutualDash: 1.4,
  hitStopFrames: 3,
  minTargetScore: 3,
  targetMultiplier: 3,
  countdown: 3,
  practiceInitial: 30,
  practiceBreak: 20,
  roundEnd: 0.5,
  angleBlend: 12,
  deadzone: 0.12,
  maxPlayers: 8,
  stateFloats: SNAPSHOT_FLOATS,
} as const;

export const SUMO_FLAG_ALIVE = 1;
export const SUMO_FLAG_STUNNED = 2;
export const SUMO_FLAG_IS_BOT = 4;
export const SUMO_FLAG_CONTENDER = 8;
// Set when an eliminated contender is revived for the mid-match practice break,
// cleared when the next round's countdown starts.
export const SUMO_FLAG_BREAK_REVIVED = 16;
// Death stamp (only valid while SUMO_FLAG_ALIVE is clear for a contender): place - 1 in bits 19-21.
// Flags must stay below 1 << 24 so Float32Array keeps them exact.
export const SUMO_DEATH_PLACE_SHIFT = 19;
export const SUMO_DEATH_PLACE_MASK = 0x07 << SUMO_DEATH_PLACE_SHIFT;

export function stampSumoDeathPlace(flags: number, place: number): number {
  if (place < 1) return (flags | 0) & ~SUMO_DEATH_PLACE_MASK;
  return ((flags | 0) & ~SUMO_DEATH_PLACE_MASK) | (((place - 1) & 0x07) << SUMO_DEATH_PLACE_SHIFT);
}

export function readSumoDeathPlace(flags: number): number {
  return (((flags | 0) & SUMO_DEATH_PLACE_MASK) >>> SUMO_DEATH_PLACE_SHIFT) + 1;
}
