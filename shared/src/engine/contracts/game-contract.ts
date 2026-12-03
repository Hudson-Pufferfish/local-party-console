import type { Envelope } from '../net/index.ts';
import type { PlayerSlot } from './manifest.ts';
import type {
  RoundRankRow,
  RoundRankingView,
  RoundStage,
  ScoreRules,
} from '../arbiter/index.ts';
import type {
  BotLevels,
  StandbyBotLevel,
  WriteBotInput,
} from '../participants/index.ts';

export type {
  BotLevels,
  RoundRankRow,
  RoundRankingView,
  RoundStage,
  StandbyBotLevel,
  WriteBotInput,
};

/** Read-only arena renderer mounted on the 800x800 host canvas. */
export interface ArenaRenderer {
  draw(): void;
  destroy(): void;
}

/**
 * Headless simulation surface returned by `ScreenGameRuntime.createSim` and
 * driven by `screen/src/host-loop.ts` (#83 Section 5 Rule 1). Implementations
 * must not import phaser, three, solid-js, or touch DOM globals.
 */
export interface SimInstance {
  readonly state: Float32Array;
  readonly auxState?: Uint8Array;
  applyInput(playerIndex: number, buttons: number, axisX: number, axisY: number): void;
  step(dt: number): void;
  startMatch(slots: number[], ...args: any[]): void;
  setConnectedMask?(mask: number): void;
  getMatchTarget?(): number;
}

/**
 * Scoreboard row used by the TV HUD. This is a distinct type from the
 * arbiter `ScoreRow` in `shared/src/engine/arbiter/scoreboard.ts` (optional
 * `name` / `score`, plus `text` and `incoming`). Do not merge the two.
 */
export interface ScoreRow {
  readonly slot: number;
  readonly color: string;
  readonly name?: string;
  readonly score?: number | string;
  readonly text?: string;
  readonly status?: 'LIVE' | 'AWAY';
  readonly ratio?: number;
  readonly incoming?: number;
}

export interface RoundRankingAdapter {
  read(state: Float32Array, names: readonly string[], players?: readonly PlayerSlot[]): RoundRankingView | null;
}

/** Host-side game runtime hooks used by the screen shell. */
export interface ScreenGameRuntime {
  createSim(): SimInstance;
  eventsFromHeaderDiff?: (prev: Float32Array, next: Float32Array, matchTarget?: number) => Envelope[];
  rehydrateEvent?: (state: Float32Array) => Envelope | null;
  rehydrateEvents?: (state: Float32Array, slot: number) => Envelope[];
  createRenderer?: (canvas: HTMLCanvasElement, readState: () => Float32Array, readAux?: () => Uint8Array | null) => ArenaRenderer;
  writeBotInput?: WriteBotInput;
  botLevels?: BotLevels;
  standbyBotLevel?: StandbyBotLevel;
  scoreboardHeader?: (state: Float32Array) => string;
  scoreboardRows?: (
    state: Float32Array,
    names: readonly string[],
    players?: readonly PlayerSlot[],
  ) => ScoreRow[];
  scoreRules?: (state: Float32Array) => ScoreRules | null;
  bannerCopy?: (state: Float32Array, names: readonly string[]) => string;
  rematchEventType?: string;
  createRoundRanking?: () => RoundRankingAdapter;
}
