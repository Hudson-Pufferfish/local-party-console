import { SUMO_CONSTANTS } from './constants';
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

const PLAYER = 8;
const STRIDE = 10;
const SLOTS = 8;

export const SCORE_LAYOUT: ArbiterSlotLayout = {
  slots: SLOTS,
  includeSlot: shouldIncludeSlot,
  scoreAt: (state, slot) => state[PLAYER + slot * STRIDE + 9] ?? 0,
};

export type { RoundRankRow, RoundRankingView, RoundStage } from '@shared';

const SUMO_GUIDE: readonly string[] = [
  'STEER TO STAY IN THE RING',
  'DASH TO RAM, 1.5S RECHARGE',
  'THE RING SHRINKS',
  'LAST ONE IN WINS THE ROUND',
];

export function shouldIncludeSlot(state: Float32Array, index: number): boolean {
  const base = PLAYER + index * STRIDE;
  const flags = state[base + 8] ?? 0;
  const score = state[base + 9] ?? 0;
  const x = state[base] ?? 0;
  const y = state[base + 1] ?? 0;
  return !((flags & 1) === 0 && score === 0 && x === 0 && y === 0);
}

export function targetScoreForCount(playerCount: number): number {
  return scaledTargetScore(playerCount, SUMO_CONSTANTS.targetMultiplier, SUMO_CONSTANTS.minTargetScore);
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

export function scoreboardHeader(state: Float32Array): string {
  const count = activePlayerCount(state);
  const target = targetScoreForCount(count);
  return thresholdHeader(count, target, isSuddenDeath(state, target));
}

export function scoreRules(state: Float32Array): ScoreRules | null {
  const count = activePlayerCount(state);
  const target = targetScoreForCount(count);
  return placementScoreRules(count, SUMO_GUIDE, isSuddenDeath(state, target));
}

export { disambiguateTags, shortTag };
export type { ScorePlayerStatus, ScoreRow, ScoreRuleRow, ScoreRules };

export function scoreboardRows(
  state: Float32Array,
  names: readonly string[],
  players?: readonly ScorePlayerStatus[],
): ScoreRow[] {
  return buildScoreboardRows(state, SCORE_LAYOUT, names, players);
}

export function scoreboardLine(
  state: Float32Array,
  names: readonly string[],
): string {
  return scoreboardRows(state, names).map((row) => `${row.name} ${row.score}`).join('  ');
}
