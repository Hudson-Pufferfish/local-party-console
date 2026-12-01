import {
  BANNER_MATCH_OVER,
  BANNER_POINT,
  formatBreakBanner,
  formatCountdownBanner,
  formatSuddenDeathBanner,
  formatWinsBanner,
} from '@shared/engine/arbiter';
import {
  LAMP_FLAG,
  LIGHT_HEADER as H,
  LIGHT_PHASE as P,
} from './constants.ts';
import { isSuddenDeath, shortTag } from './scoreboard.ts';

export function bannerCopy(state: Float32Array, names: readonly string[]): string {
  const phase = state[H.phase] ?? P.countdown;
  const timer = state[H.phaseTimer] ?? 0;
  const lampFlags = (state[H.lampFlags] ?? 0) | 0;
  const winnerSlot = Math.round(state[H.winnerSlot] ?? -1);
  const sudden = isSuddenDeath(state);

  if (phase === P.matchOver) {
    if (winnerSlot >= 0 && winnerSlot < 8) {
      return formatWinsBanner(shortTag(names[winnerSlot] ?? '', winnerSlot, names));
    }
    return BANNER_MATCH_OVER;
  }

  if (phase === P.roundEnd) {
    if ((lampFlags & LAMP_FLAG.voidRound) !== 0) return 'NO LOCK';
    if (winnerSlot >= 0 && winnerSlot < 8) {
      return formatWinsBanner(shortTag(names[winnerSlot] ?? '', winnerSlot, names));
    }
    if (sudden) return formatSuddenDeathBanner();
    return BANNER_POINT;
  }

  if (phase === P.practice && timer > 0) {
    return formatBreakBanner(timer);
  }

  if (phase === P.countdown && timer > 0) {
    return sudden ? formatSuddenDeathBanner(timer) : formatCountdownBanner(timer);
  }

  // FR-1: Strictly no clock or banner text during ROUND_ACTIVE.
  return '';
}
