import {
  BANNER_POINT,
  formatBreakBanner,
  formatCountdownBanner,
  formatMatchOverBanner,
  formatSuddenDeathBanner,
  formatWinsBanner,
  soleWinnerTag,
} from '@shared/engine/arbiter';
import { FUSE_BOX_CONSTANTS as C, FUSE_HEADER, FUSE_PHASE, FUSE_ROUND_FLAG } from './constants.ts';
import { shrinkBannerText } from './ring-schedule.ts';
import { SCORE_LAYOUT, isSuddenDeath, targetScoreForState } from './scoreboard.ts';

export function matchWinnerTag(
  state: Float32Array,
  names: readonly string[],
  win?: number,
): string | undefined {
  return soleWinnerTag(state, SCORE_LAYOUT, names, win ?? targetScoreForState(state));
}

export function bannerCopy(
  state: Float32Array,
  names: readonly string[],
  matchTarget?: number,
): string {
  const roundFlags = (state[FUSE_HEADER.roundFlags] ?? 0) | 0;
  if ((roundFlags & FUSE_ROUND_FLAG.paused) !== 0) {
    return 'PAUSED — ALL PLAYERS AWAY';
  }
  const phase = state[FUSE_HEADER.phaseEnum] ?? FUSE_PHASE.countdown;
  const timer = state[FUSE_HEADER.phaseTimer] ?? 0;
  const target = matchTarget ?? targetScoreForState(state);
  const sudden = isSuddenDeath(state, target);
  const winner = matchWinnerTag(state, names, target);

  if (phase === FUSE_PHASE.matchOver) {
    return formatMatchOverBanner(winner);
  }
  if (phase === FUSE_PHASE.roundEnd) {
    if (winner !== undefined && winner !== '') return formatWinsBanner(winner);
    if (sudden) return formatSuddenDeathBanner();
    return BANNER_POINT;
  }
  if (phase === FUSE_PHASE.practice && timer > 0) {
    return sudden ? formatSuddenDeathBanner(timer) : formatBreakBanner(timer);
  }
  if (phase === FUSE_PHASE.countdown && timer > 0) {
    return sudden ? formatSuddenDeathBanner(timer) : formatCountdownBanner(timer);
  }
  if (phase === FUSE_PHASE.active) {
    const nextIn = state[FUSE_HEADER.nextRingIn] ?? 0;
    if (nextIn > 0 && nextIn <= C.ringBannerSeconds) return shrinkBannerText(nextIn);
  }
  return '';
}
