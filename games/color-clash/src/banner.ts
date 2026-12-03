import {
  BANNER_POINT,
  formatBreakBanner,
  formatCountdownBanner,
  formatMatchOverBanner,
  formatSuddenDeathBanner,
  formatWinsBanner,
  soleWinnerTag,
} from '@shared/engine/arbiter';
import {
  PHASE_COUNTDOWN,
  PHASE_MATCH_OVER,
  PHASE_OVERTIME,
  PHASE_PRACTICE,
  PHASE_ROUND_ACTIVE,
  PHASE_ROUND_END,
} from './constants.ts';
import { isSuddenDeath, SCORE_LAYOUT, targetScoreForState } from './scoreboard.ts';

export function matchWinnerTag(
  state: Float32Array,
  names: readonly string[],
  win?: number,
): string | undefined {
  return soleWinnerTag(state, SCORE_LAYOUT, names, win ?? targetScoreForState(state));
}

export function bannerCopy(state: Float32Array, names: readonly string[]): string {
  const phase = state[1] ?? PHASE_COUNTDOWN;
  const timer = state[2] ?? 0;
  const sudden = isSuddenDeath(state);
  const winner = matchWinnerTag(state, names);

  if (phase === PHASE_MATCH_OVER) {
    return formatMatchOverBanner(winner);
  }
  if (phase === PHASE_ROUND_END) {
    if (winner !== undefined && winner !== '') return formatWinsBanner(winner);
    if (sudden) return formatSuddenDeathBanner();
    return BANNER_POINT;
  }
  if (phase === PHASE_PRACTICE && timer > 0) {
    return sudden ? formatSuddenDeathBanner(timer) : formatBreakBanner(timer);
  }
  if (phase === PHASE_COUNTDOWN && timer > 0) {
    return sudden ? formatSuddenDeathBanner(timer) : formatCountdownBanner(timer);
  }
  if (phase === PHASE_OVERTIME) {
    return 'OVERTIME — CLAIM GOLDEN TILE';
  }
  if (phase === PHASE_ROUND_ACTIVE && timer > 0) {
    return formatCountdownBanner(timer);
  }
  return '';
}
