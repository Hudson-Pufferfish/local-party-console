import { expect, test } from 'vitest';
import {
  BANNER_MATCH_OVER,
  BANNER_POINT,
  BANNER_SUDDEN_DEATH,
  formatBreakBanner,
  formatCountdownBanner,
  formatMatchOverBanner,
  formatSuddenDeathBanner,
  formatWinsBanner,
} from './banner-copy.ts';

test('formatWinsBanner uppercases the tag and appends WINS', () => {
  expect(formatWinsBanner('Hudson')).toBe('HUDSON WINS');
  expect(formatWinsBanner('HUDSON')).toBe('HUDSON WINS');
  expect(formatWinsBanner('p2')).toBe('P2 WINS');
  expect(formatWinsBanner('BEAU')).toBe('BEAU WINS');
});

test('formatMatchOverBanner uses the wins line when a tag is present, otherwise MATCH OVER', () => {
  expect(formatMatchOverBanner('HUDSON')).toBe('HUDSON WINS');
  expect(formatMatchOverBanner('Hudson')).toBe('HUDSON WINS');
  expect(formatMatchOverBanner(undefined)).toBe(BANNER_MATCH_OVER);
  expect(formatMatchOverBanner('')).toBe('MATCH OVER');
  expect(BANNER_MATCH_OVER).toBe('MATCH OVER');
});

test('formatCountdownBanner and formatBreakBanner use Math.ceil', () => {
  expect(formatCountdownBanner(2.1)).toBe('3');
  expect(formatCountdownBanner(0.2)).toBe('1');
  expect(formatCountdownBanner(15)).toBe('15');
  expect(formatBreakBanner(19.2)).toBe('BREAK 20');
  expect(formatBreakBanner(7.2)).toBe('BREAK 8');
  expect(formatBreakBanner(0.2)).toBe('BREAK 1');
});

test('formatSuddenDeathBanner is bare SUDDEN DEATH, or includes a ceiled timer when given one', () => {
  expect(formatSuddenDeathBanner()).toBe(BANNER_SUDDEN_DEATH);
  expect(formatSuddenDeathBanner()).toBe('SUDDEN DEATH');
  expect(formatSuddenDeathBanner(2.2)).toBe('SUDDEN DEATH 3');
  expect(formatSuddenDeathBanner(19.2)).toBe('SUDDEN DEATH 20');
  expect(BANNER_POINT).toBe('POINT');
});
