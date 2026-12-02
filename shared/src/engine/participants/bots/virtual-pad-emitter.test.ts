import { expect, test } from 'vitest';
import { clampAxis } from './virtual-pad-emitter.ts';

test('clampAxis passes through in-range integers, including the -127 and 127 bounds and 0', () => {
  expect(clampAxis(0)).toBe(0);
  expect(clampAxis(1)).toBe(1);
  expect(clampAxis(-1)).toBe(-1);
  expect(clampAxis(64)).toBe(64);
  expect(clampAxis(-64)).toBe(-64);
  expect(clampAxis(126)).toBe(126);
  expect(clampAxis(-126)).toBe(-126);
  expect(clampAxis(127)).toBe(127);
  expect(clampAxis(-127)).toBe(-127);
});

test('clampAxis uses Math.round (half toward +Infinity) before clamping', () => {
  expect(clampAxis(0.4)).toBe(0);
  expect(clampAxis(0.5)).toBe(1);
  expect(clampAxis(1.5)).toBe(2);
  expect(clampAxis(126.4)).toBe(126);
  expect(clampAxis(126.5)).toBe(127);
  expect(clampAxis(-0.4)).toBe(-0);
  expect(Object.is(clampAxis(-0.4), -0)).toBe(true);
  expect(clampAxis(-0.5)).toBe(-0);
  expect(Object.is(clampAxis(-0.5), -0)).toBe(true);
  expect(clampAxis(-1.5)).toBe(-1);
  expect(clampAxis(-126.5)).toBe(-126);
  expect(Object.is(clampAxis(-0), -0)).toBe(true);
});

test('clampAxis clamps values that round outside -127..127', () => {
  expect(clampAxis(127.4)).toBe(127);
  expect(clampAxis(127.5)).toBe(127);
  expect(clampAxis(128)).toBe(127);
  expect(clampAxis(200)).toBe(127);
  expect(clampAxis(Number.MAX_VALUE)).toBe(127);
  expect(clampAxis(-127.4)).toBe(-127);
  expect(clampAxis(-127.5)).toBe(-127);
  expect(clampAxis(-127.6)).toBe(-127);
  expect(clampAxis(-128)).toBe(-127);
  expect(clampAxis(-200)).toBe(-127);
  expect(clampAxis(-Number.MAX_VALUE)).toBe(-127);
});

test('clampAxis matches existing Math.round-then-clamp behavior for NaN and infinities', () => {
  expect(Number.isNaN(clampAxis(Number.NaN))).toBe(true);
  expect(clampAxis(Number.POSITIVE_INFINITY)).toBe(127);
  expect(clampAxis(Number.NEGATIVE_INFINITY)).toBe(-127);
  expect(clampAxis(Number.MIN_VALUE)).toBe(0);
});
