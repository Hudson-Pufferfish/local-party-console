import { expect, test } from 'vitest';
import { shortTag } from './scoreboard.ts';

test('shortTag keeps the first 6 letters or digits, uppercased, and drops other characters', () => {
  expect(shortTag('Hudson123', 0)).toBe('HUDSON');
  expect(shortTag('Hudson Nguyen', 0)).toBe('HUDSON');
  expect(shortTag('ada-01!', 0)).toBe('ADA01');
  expect(shortTag('abcdefg', 1)).toBe('ABCDEF');
  expect(shortTag('p1', 4)).toBe('P1');
});

test('shortTag falls back to P{slot+1} when no letters or digits remain', () => {
  expect(shortTag('!!!', 2)).toBe('P3');
  expect(shortTag('  ', 2)).toBe('P3');
  expect(shortTag('', 0)).toBe('P1');
  expect(shortTag('--', 7)).toBe('P8');
});
