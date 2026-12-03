import type { SimInstance } from '@shared/engine/contracts';

export interface CyberSimOptions {
  readonly debugFlowField?: boolean;
}

export interface CyberRosterMeta {
  readonly botMask?: Uint8Array;
  readonly botLevels?: Uint8Array;
}

export interface CyberCitadelSimulation extends SimInstance {
  readonly state: Float32Array;
  readonly auxState: Uint8Array;
  startMatch(
    slots: number[],
    seedOrRoster?: number | CyberRosterMeta,
    rosterOrSeed?: CyberRosterMeta | number,
  ): void;
  setConnectedMask(mask: number): void;
  getSquadWeight(): number;
  getMatchWon(): boolean;
  getDebugStats(): {
    activeEnemies: number;
    queuedEnemies: number;
    activeBarricades: number;
    squadDamage: number;
    waveRespawnSpent: number;
    flowRebuildCount: number;
  };
  // Deterministic test helpers (never called on runtime hot path)
  jumpToWave(wave: number): void;
  clearSpawnQueueForTest(): void;
  spawnEnemyForTest(
    type: number,
    x: number,
    y: number,
    heading?: number,
    hpOverride?: number,
  ): number;
  damageEnemyForTest(enemyIdx: number, damage: number): void;
  clearAllEnemiesForTest(): void;
  downPlayerForTest(slot: number): void;
}

export interface Vec2Out {
  x: number;
  y: number;
}

export interface BarricadeRayHitOut {
  dist: number;
  barIdx: number;
}

export type { FlowField2D as FlowField } from '@shared/physics/2d';
