import {
  BANNER_POINT,
  formatBreakBanner,
  formatCountdownBanner,
  formatMatchOverBanner,
  formatSuddenDeathBanner,
  formatWinsBanner,
  soleWinnerTag,
} from '@shared/engine/arbiter';
import { SCORE_LAYOUT, targetScoreForState } from './scoreboard';

export function matchWinnerTag(
  state: Float32Array,
  names: readonly string[],
  win?: number,
): string | undefined {
  return soleWinnerTag(state, SCORE_LAYOUT, names, win ?? targetScoreForState(state));
}

export function bannerCopy(
  phase: number,
  timer: number,
  winner?: string,
  suddenDeath = false,
): string {
  if (phase === 3) {
    return formatMatchOverBanner(winner);
  }
  if (phase === 2) {
    if (winner !== undefined && winner !== '') return formatWinsBanner(winner);
    if (suddenDeath) return formatSuddenDeathBanner();
    return BANNER_POINT;
  }
  if (phase === 4 && timer > 0) {
    return suddenDeath ? formatSuddenDeathBanner(timer) : formatBreakBanner(timer);
  }
  if (phase === 0 && timer > 0) {
    return suddenDeath ? formatSuddenDeathBanner(timer) : formatCountdownBanner(timer);
  }
  return '';
}
