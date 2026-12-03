import {
  BOMB_CONSTANTS as C,
  BOMB_FLAG_ALIVE,
  BOMB_FLAG_EXPLODED,
  BOMB_FLAG_SD_CONTENDER,
  BOMB_HEADER as H,
  BOMB_PLAYER_BASE as PLAYER,
  BOMB_PLAYER_STRIDE as STRIDE,
  BOMB_ROUND_FLAG as RF,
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

const SLOTS = C.maxPlayers;
const ACTIVE_FLAGS = BOMB_FLAG_ALIVE | BOMB_FLAG_EXPLODED | BOMB_FLAG_SD_CONTENDER;

export const SCORE_LAYOUT: ArbiterSlotLayout = {
  slots: SLOTS,
  includeSlot: shouldIncludeSlot,
  scoreAt: (state, slot) => state[PLAYER + slot * STRIDE + 9] ?? 0,
};

export type { RoundRankRow, RoundRankingView, RoundStage } from '@shared';

const BOMB_GUIDE: readonly string[] = [
  'TOUCH A PLAYER TO PASS THE BOMB',
  'DASH, 1.5S RECHARGE',
  'THE HOLDER BLOWS UP WHEN THE FUSE ENDS',
  'LAST ONE ALIVE WINS THE ROUND',
];

export function targetScoreForCount(playerCount: number): number {
  return scaledTargetScore(playerCount, C.targetMultiplier, C.minTargetScore);
}

export function shouldIncludeSlot(state: Float32Array, index: number): boolean {
  const base = PLAYER + index * STRIDE;
  const flags = state[base + 8] ?? 0;
  const score = state[base + 9] ?? 0;
  const x = state[base] ?? 0;
  const y = state[base + 1] ?? 0;
  return !((flags & ACTIVE_FLAGS) === 0 && score === 0 && x === 0 && y === 0);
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

export function isMatchSuddenDeath(state: Float32Array, win?: number): boolean {
  if ((((state[H.roundFlags] ?? 0) | 0) & RF.matchSuddenDeath) !== 0) return true;
  return isLeaderTie(state, SCORE_LAYOUT, win ?? targetScoreForState(state));
}

export function isRoundSuddenDeath(state: Float32Array): boolean {
  return ((((state[H.roundFlags] ?? 0) | 0) & RF.roundSuddenDeath) !== 0);
}

export function isSuddenDeath(state: Float32Array, win?: number): boolean {
  return isRoundSuddenDeath(state) || isMatchSuddenDeath(state, win);
}

export function hasUniqueWinner(state: Float32Array, win?: number): boolean {
  if (isRoundSuddenDeath(state)) return false;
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
  return placementScoreRules(count, BOMB_GUIDE, isMatchSuddenDeath(state, target));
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
