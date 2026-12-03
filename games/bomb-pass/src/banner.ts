import {
  BANNER_POINT,
  formatBreakBanner,
  formatCountdownBanner,
  formatMatchOverBanner,
  formatSuddenDeathBanner,
  formatWinsBanner,
  soleWinnerTag,
} from '@shared/engine/arbiter';
import { BOMB_HEADER as H, BOMB_PHASE as P } from './constants.ts';
import {
  isRoundSuddenDeath,
  isSuddenDeath,
  SCORE_LAYOUT,
  targetScoreForState,
} from './scoreboard.ts';

export function matchWinnerTag(
  state: Float32Array,
  names: readonly string[],
  win?: number,
): string | undefined {
  if (isRoundSuddenDeath(state)) return undefined;
  return soleWinnerTag(state, SCORE_LAYOUT, names, win ?? targetScoreForState(state));
}

export function formatFuseSeconds(seconds: number): string {
  const clamped = seconds > 0 && Number.isFinite(seconds) ? seconds : 0;
  return clamped.toFixed(1).padStart(4, '0');
}

export function bannerCopy(state: Float32Array, names: readonly string[]): string {
  const phase = state[H.phase] ?? 0;
  const timer = state[H.phaseTimer] ?? 0;
  const sudden = isSuddenDeath(state);
  const winner = matchWinnerTag(state, names);

  if (phase === P.matchOver) {
    return formatMatchOverBanner(winner);
  }
  if (phase === P.roundEnd) {
    if (isRoundSuddenDeath(state)) return formatSuddenDeathBanner();
    if (winner !== undefined && winner !== '') return formatWinsBanner(winner);
    if (sudden) return formatSuddenDeathBanner();
    return BANNER_POINT;
  }
  if (phase === P.practice && timer > 0) {
    return sudden ? formatSuddenDeathBanner(timer) : formatBreakBanner(timer);
  }
  if (phase === P.countdown && timer > 0) {
    return sudden ? formatSuddenDeathBanner(timer) : formatCountdownBanner(timer);
  }
  if (phase === P.active) {
    const holder = Math.round(state[H.bombHolder] ?? -1);
    if (holder < 0) return 'BOOM!';
    return `BOMB ${formatFuseSeconds(state[H.bombTimer] ?? 0)}`;
  }
  return '';
}
