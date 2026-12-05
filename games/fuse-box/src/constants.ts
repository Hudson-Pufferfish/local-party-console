import { SNAPSHOT_FLOATS } from '@shared/platform/memory';

export const FUSE_BOX_CONSTANTS = {
  arenaSize: 800,
  halfArena: 400,
  stepHz: 120,
  maxPlayers: 8,
  stateFloats: SNAPSHOT_FLOATS,
  maxGridSize: 19,
  maxGridCells: 19 * 19,
  maxBombs: 48,
  auxBombCountOffset: 19 * 19 * 2,
  auxBombListOffset: 19 * 19 * 2 + 2,
  auxBombStride: 5,
  auxBytes: 19 * 19 * 2 + 2 + 48 * 5,
  countdown: 3.0,
  roundEnd: 1.4,
  roundEndSuddenDeath: 1.8,
  minTargetScore: 3,
  targetMultiplier: 3,
  deadzone: 0.12,
  bombFuse: 2.5,
  flameDuration: 0.5,
  baseWalkTilesPerSec: 4,
  speedStepTilesPerSec: 0.75,
  maxSpeedSteps: 3,
  dashDistanceTiles: 2,
  dashDuration: 0.2,
  dashCooldown: 4.0,
  kickCooldown: 1.0,
  kickBuffer: 0.15,
  kickSlideTilesPerSec: 9,
  shieldDuration: 1.0,
  shieldCooldown: 10.0,
  // Ring-by-ring shrink schedule (seconds of roundElapsed)
  ringSweepSeconds: 1.0,
  ringFirstWarnSeconds: 10.0,
  ringBannerSeconds: 3.0,
  ringDuelGapCapSeconds: 8.0,
  ringFirstCloseSeconds: [30, 33, 37, 40], // index = (gridSize - 13) / 2
  ringGapSeconds: [15, 13, 11, 9, 8, 7, 6], // gap after ring k = ringGapSeconds[min(k, 6)]
  suddenDeathFirstCloseSeconds: 10.0,
  suddenDeathGapSeconds: 8.0,
  standbyBotLevel: 40,
  startBombs: 1,
  maxBombsPerPlayer: 6,
  startRange: 2,
  maxRange: 8,
  powerUpDropChance: 0.3,
  powerUpBombWeight: 0.4,
  powerUpRangeWeight: 0.4,
  defaultSeed: 0xf05eb075,
} as const;

export const FUSE_HEADER = {
  tickId: 0,
  phaseEnum: 1,
  phaseTimer: 2,
  gridSize: 3,
  nextRingIn: 4, // seconds until the next ring starts closing, 0 if none
  roundElapsed: 5,
  roundFlags: 6,
  suddenDeathMask: 7,
} as const;

export const FUSE_PHASE = {
  countdown: 0,
  active: 1,
  roundEnd: 2,
  matchOver: 3,
  practice: 4,
} as const;

export const FUSE_ROUND_FLAG = {
  suddenDeath: 1 << 0,
  paused: 1 << 1,
  closingWallsActive: 1 << 2,
  ringSweeping: 1 << 3, // a ring is closing right now
} as const;

export const FUSE_PLAYER_BASE = 8;
export const FUSE_PLAYER_STRIDE = 10;

export const FUSE_PLAYER_OFFSET = {
  x: 0,
  y: 1,
  vx: 2,
  vy: 3,
  facing: 4,
  dashCooldown: 5,
  shieldCooldown: 6,
  kickCooldown: 7,
  flags: 8,
  score: 9,
} as const;

export const FUSE_FLAG = {
  alive: 1 << 0,
  shielded: 1 << 1,
  dashing: 1 << 2,
  isBot: 1 << 3,
  disconnected: 1 << 4,
  contender: 1 << 5,
  joined: 1 << 6,
} as const;

export const FUSE_BUTTON = {
  bomb: 1 << 0,
  kick: 1 << 1,
  dash: 1 << 2,
  shield: 1 << 3,
} as const;

export const FUSE_POWERUP = {
  none: 0,
  bomb: 1,
  range: 2,
  speed: 3,
} as const;

export const FUSE_CELL_PAYLOAD = {
  flame: 0x01,
  telegraph: 0x02,
  powerUpShift: 2,
  powerUpMask: 0x0c,
  hasBomb: 0x10,
  bombOwnerShift: 5,
  bombOwnerMask: 0xe0,
} as const;
