import { expect, test } from 'vitest';
import { scaledTargetScore } from './podium.ts';

test('scaledTargetScore uses max((playerCount - 1) * multiplier, minTargetScore) via a > ternary', () => {
  expect(scaledTargetScore(2, 3, 3)).toBe(3);
  expect(scaledTargetScore(3, 3, 3)).toBe(6);
  expect(scaledTargetScore(4, 3, 3)).toBe(9);
  expect(scaledTargetScore(8, 3, 3)).toBe(21);
});

test('scaledTargetScore returns minTargetScore when the scaled value is less than or equal to the minimum', () => {
  expect(scaledTargetScore(0, 3, 3)).toBe(3);
  expect(scaledTargetScore(1, 3, 3)).toBe(3);
  expect(scaledTargetScore(4, 2, 10)).toBe(10);
  expect(scaledTargetScore(6, 2, 10)).toBe(10);
  expect(scaledTargetScore(7, 2, 10)).toBe(12);
});
