import {
  LAMP_FLAG,
  LAST_LIGHT_CONSTANTS as C,
  LIGHT_FLAG,
  LIGHT_HEADER as H,
} from './constants.ts';
import { readPlayerFlags, readPlayerScore } from './state.ts';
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

const SLOTS = C.maxPlayers;

export const SCORE_LAYOUT: ArbiterSlotLayout = {
  slots: SLOTS,
  includeSlot: shouldIncludeSlot,
  scoreAt: readPlayerScore,
};

export type { RoundRankRow, RoundRankingView, RoundStage } from '@shared';

const LIGHT_GUIDE: readonly string[] = [
  'TAP TO LOCK IN',
  'LATEST TAP BEFORE THE BLOWOUT WINS',
  'NEVER TAPPED? YOU ARE OUT',
];

export function targetScoreForCount(playerCount: number): number {
  return scaledTargetScore(playerCount, C.targetMultiplier, C.minTargetScore);
}

export function shouldIncludeSlot(state: Float32Array, index: number): boolean {
  return (readPlayerFlags(state, index) & LIGHT_FLAG.joined) !== 0;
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
  if ((state[H.winnerSlot] ?? -1) >= 0) return false;
  if ((((state[H.lampFlags] ?? 0) | 0) & LAMP_FLAG.suddenDeath) !== 0) return true;
  return isLeaderTie(state, SCORE_LAYOUT, win ?? targetScoreForState(state));
}

export function hasUniqueWinner(state: Float32Array, win?: number): boolean {
  if ((state[H.winnerSlot] ?? -1) >= 0) return true;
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
  return placementScoreRules(count, LIGHT_GUIDE, isSuddenDeath(state, target));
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
