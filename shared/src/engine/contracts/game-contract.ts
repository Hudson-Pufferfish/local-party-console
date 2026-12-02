import type { BotDifficulty } from '../../bot-difficulty.ts';
import type { Envelope } from '../../types/envelope.ts';
import type { PlayerSlot } from '../../types/game.ts';
import type {
  RoundRankRow,
  RoundRankingView,
  RoundStage,
  ScoreRules,
} from '../arbiter/index.ts';

export type { RoundRankRow, RoundRankingView, RoundStage };

/** Read-only arena renderer mounted on the 800x800 host canvas. */
export interface ArenaRenderer {
  draw(): void;
  destroy(): void;
}

/**
 * Host simulation surface returned by `ScreenGameRuntime.createSim`.
 * This is the structural twin of `screen/src/host-loop.ts`'s `ScreenSim`.
 * Keep that file's interface in place; do not import from `screen`.
 */
export interface GameSim {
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

/**
 * Structural copy of `WriteBotInput` from `screen/src/bot-fill.ts`.
 * Do not move `bot-fill.ts` in this step (that is a later #83 step).
 */
export type WriteBotInput = (
  state: Float32Array,
  botIndex: number,
  axisX: Int8Array,
  axisY: Int8Array,
  buttons: Uint8Array,
  level?: number,
  auxState?: Uint8Array,
) => void;

/** Structural copy of `BotLevels` from `screen/src/bot-fill.ts`. */
export type BotLevels = (mask: Uint8Array, difficulty?: BotDifficulty) => Uint8Array;

/** Structural copy of `StandbyBotLevel` from `screen/src/bot-fill.ts`. */
export type StandbyBotLevel = (state: Float32Array, slot: number) => number;

/** Host-side game runtime hooks used by the screen shell. */
export interface ScreenGameRuntime {
  createSim(): GameSim;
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
