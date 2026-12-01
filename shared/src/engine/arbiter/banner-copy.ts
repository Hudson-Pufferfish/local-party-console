export const BANNER_POINT = 'POINT';
export const BANNER_MATCH_OVER = 'MATCH OVER';
export const BANNER_SUDDEN_DEATH = 'SUDDEN DEATH';

export function formatWinsBanner(tag: string): string {
  return `${tag.toUpperCase()} WINS`;
}

export function formatMatchOverBanner(tag?: string): string {
  return tag !== undefined && tag !== '' ? formatWinsBanner(tag) : BANNER_MATCH_OVER;
}

export function formatCountdownBanner(seconds: number): string {
  return String(Math.ceil(seconds));
}

export function formatBreakBanner(seconds: number): string {
  return `BREAK ${Math.ceil(seconds)}`;
}

export function formatSuddenDeathBanner(seconds?: number): string {
  if (seconds === undefined) return BANNER_SUDDEN_DEATH;
  return `${BANNER_SUDDEN_DEATH} ${Math.ceil(seconds)}`;
}
