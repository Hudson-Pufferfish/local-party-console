import {
  COLOR_CLASH_CONSTANTS as C,
  FLAG_ACTIVE,
  PHASE_COUNTDOWN,
  PHASE_MATCH_OVER,
  PHASE_OVERTIME,
  PHASE_PRACTICE,
  PHASE_ROUND_ACTIVE,
  PHASE_ROUND_END,
} from './constants.ts';
import {
  activeSlotCount,
  buildScoreboardRows,
  hasSoleLeader,
  isLeaderTie,
  maxSlotScore,
  placementScoreRules,
  thresholdHeader,
  type ArbiterSlotLayout,
} from '@shared/engine/arbiter';
import {
  disambiguateTags,
  scaledTargetScore,
  shortTag,
  type ScorePlayerStatus,
  type ScoreRow,
  type ScoreRuleRow,
  type ScoreRules,
} from '@shared';

export type { RoundRankRow, RoundRankingView, RoundStage } from '@shared';

const TICK = 0;
const PHASE = 1;
const TIMER = 2;
const PLAYER = 8;
const STRIDE = 10;
const SLOTS = 8;

const COLOR_CLASH_GUIDE: readonly string[] = [
  'STEER TO PAINT THE FLOOR',
  'BOOST: WIDE PAINT FOR 3S, 8S RECHARGE',
  'MOST FLOOR AT THE BELL WINS THE ROUND',
  'TIE AT THE BELL: GOLDEN TILE OVERTIME',
];

export const SCORE_LAYOUT: ArbiterSlotLayout = {
  slots: SLOTS,
  includeSlot: shouldIncludeSlot,
  scoreAt: (state, slot) => state[PLAYER + slot * STRIDE + 9] ?? 0,
};

export function targetScoreForCount(playerCount: number): number {
  return scaledTargetScore(playerCount, C.targetMultiplier, C.minTargetScore);
}

export function activePlayerCount(state: Float32Array): number {
  return activeSlotCount(state, SCORE_LAYOUT);
}

export function targetScoreForState(state: Float32Array): number {
  return targetScoreForCount(activePlayerCount(state));
}

export function maxScoreForState(state: Float32Array): number {
  return maxSlotScore(state, SCORE_LAYOUT);
}

export function isSuddenDeath(state: Float32Array, win?: number): boolean {
  return isLeaderTie(state, SCORE_LAYOUT, win ?? targetScoreForState(state));
}

export function hasUniqueWinner(state: Float32Array, win?: number): boolean {
  return hasSoleLeader(state, SCORE_LAYOUT, win ?? targetScoreForState(state));
}

export { disambiguateTags, shortTag };
export type { ScorePlayerStatus, ScoreRow, ScoreRuleRow, ScoreRules };

function formatClock(seconds: number): string {
  const clamped = seconds > 0 ? Math.ceil(seconds) : 0;
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  const mm = mins < 10 ? `0${mins}` : `${mins}`;
  const ss = secs < 10 ? `0${secs}` : `${secs}`;
  return `${mm}:${ss}`;
}

export function scoreboardHeader(state: Float32Array): string {
  const phase = state[PHASE] ?? 0;
  if (phase === PHASE_OVERTIME) {
    return `OVERTIME ${formatClock(state[TIMER] ?? 0)}`;
  }
  const count = activePlayerCount(state);
  const target = targetScoreForCount(count);
  return thresholdHeader(count, target, isSuddenDeath(state, target));
}

export function scoreRules(state: Float32Array): ScoreRules | null {
  const count = activePlayerCount(state);
  const target = targetScoreForCount(count);
  return placementScoreRules(count, COLOR_CLASH_GUIDE, isSuddenDeath(state, target));
}

export function shouldIncludeSlot(state: Float32Array, index: number): boolean {
  const base = PLAYER + index * STRIDE;
  const flags = state[base + 8] ?? 0;
  const score = state[base + 9] ?? 0;
  const x = state[base] ?? 0;
  const y = state[base + 1] ?? 0;
  if ((flags & FLAG_ACTIVE) === 0 && score === 0 && x === 0 && y === 0) return false;
  return true;
}

export function scoreboardRows(
  state: Float32Array,
  names: readonly string[],
  players?: readonly ScorePlayerStatus[],
): ScoreRow[] {
  return buildScoreboardRows(state, SCORE_LAYOUT, names, players);
}
