import { expect, test } from 'vitest';
import { createSteerVec2, steerSeek2d } from './steer-seek-2d.ts';

test('steerSeek2d writes a unit vector toward the target and returns Math.hypot distance', () => {
  const out = createSteerVec2();
  expect(steerSeek2d(0, 0, 3, 4, out)).toBe(5);
  expect(out.x).toBe(3 / 5);
  expect(out.y).toBe(4 / 5);
  expect(steerSeek2d(10, 10, 10, 15, out)).toBe(5);
  expect(out.x).toBe(0);
  expect(out.y).toBe(1);
  expect(steerSeek2d(2, 2, 2 - 3, 2 - 4, out)).toBe(5);
  expect(out.x).toBe(-3 / 5);
  expect(out.y).toBe(-4 / 5);
});

test('coincident points write (0, 0) and return 0', () => {
  const out = createSteerVec2();
  out.x = 9;
  out.y = 9;
  expect(steerSeek2d(1.5, -4, 1.5, -4, out)).toBe(0);
  expect(out.x).toBe(0);
  expect(out.y).toBe(0);
});

test('steerSeek2d mutates the same out object and does not allocate a result vector', () => {
  const out = createSteerVec2();
  const same = out;
  steerSeek2d(0, 0, 1, 0, out);
  expect(same).toEqual({ x: 1, y: 0 });
  expect(steerSeek2d(0, 0, 8, 0, out)).toBe(8);
  expect(out.x).toBe(1);
  expect(out.y).toBe(0);
});
