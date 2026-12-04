import type { SimInstance } from '@shared/engine/contracts';
import type { GridCardinalDir } from '@shared/physics/2d';
import type { FUSE_PHASE, FUSE_POWERUP } from './constants.ts';

export type FusePhase = (typeof FUSE_PHASE)[keyof typeof FUSE_PHASE];
export type FusePowerUp = (typeof FUSE_POWERUP)[keyof typeof FUSE_POWERUP];

export interface FuseRoundSetupContext {
  readonly roundIndex: number;
  readonly suddenDeath: boolean;
  readonly gridSize: number;
  readonly terrain: Uint8Array;
  readonly powerUpAt: Uint8Array;
  setPlayerTile(slot: number, col: number, row: number, facing?: GridCardinalDir): void;
  setScore(slot: number, score: number): void;
}

export interface FuseStartRoster {
  readonly botMask?: Uint8Array;
  readonly botLevels?: Uint8Array;
  readonly seed?: number;
  /** @internal test seam */
  readonly onRoundStart?: (ctx: FuseRoundSetupContext) => void;
}

export interface FuseSimulation extends SimInstance {
  readonly state: Float32Array;
  readonly auxState: Uint8Array;
  startMatch(slots: number[], roster?: FuseStartRoster): void;
  setConnectedMask(mask: number): void;
  getMatchTarget(): number;
}

export interface FuseControlMessage {
  readonly type: string;
  readonly payload: unknown;
}
