import type { SimInstance } from '@shared/engine/contracts';
import type { FUSE_PHASE, FUSE_POWERUP } from './constants.ts';

export type FusePhase = (typeof FUSE_PHASE)[keyof typeof FUSE_PHASE];
export type FusePowerUp = (typeof FUSE_POWERUP)[keyof typeof FUSE_POWERUP];

export interface FuseStartRoster {
  readonly botMask?: Uint8Array;
  readonly botLevels?: Uint8Array;
  readonly seed?: number;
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
