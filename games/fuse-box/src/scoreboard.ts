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
import {
  FUSE_BOX_CONSTANTS as C,
  FUSE_FLAG,
  FUSE_HEADER,
  FUSE_PLAYER_BASE,
  FUSE_PLAYER_OFFSET,
  FUSE_PLAYER_STRIDE,
  FUSE_ROUND_FLAG,
} from './constants.ts';

export const SCORE_LAYOUT: ArbiterSlotLayout = {
  slots: C.maxPlayers,
  includeSlot: shouldIncludeSlot,
  scoreAt: (state, slot) => state[FUSE_PLAYER_BASE + slot * FUSE_PLAYER_STRIDE + FUSE_PLAYER_OFFSET.score] ?? 0,
};

export type { RoundRankRow, RoundRankingView, RoundStage } from '@shared';

const FUSE_GUIDE: readonly string[] = [
  'DROP BOMBS, KICK DOWN LANES',
  'DASH TO DODGE, SHIELD TO BLOCK',
  'BOX SHRINKS RING BY RING',
  'LAST ONE STANDING WINS',
];

export function shouldIncludeSlot(state: Float32Array, index: number): boolean {
  const base = FUSE_PLAYER_BASE + index * FUSE_PLAYER_STRIDE;
  const flags = (state[base + FUSE_PLAYER_OFFSET.flags] ?? 0) | 0;
  return (flags & FUSE_FLAG.joined) !== 0;
}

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
  const target = win ?? targetScoreForState(state);
  if (hasSoleLeader(state, SCORE_LAYOUT, target)) return false;
  const roundFlags = (state[FUSE_HEADER.roundFlags] ?? 0) | 0;
  if ((roundFlags & FUSE_ROUND_FLAG.suddenDeath) !== 0) return true;
  return isLeaderTie(state, SCORE_LAYOUT, target);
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
  return placementScoreRules(count, FUSE_GUIDE, isSuddenDeath(state, target));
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
