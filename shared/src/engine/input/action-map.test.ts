import { expect, test } from 'vitest';
import { STICK_DEADZONE, decodeStick } from './action-map.ts';

test('decodeStick divides int8 axes by 127', () => {
  expect(decodeStick(127, 0)).toEqual({ x: 1, y: 0 });
  expect(decodeStick(0, 127)).toEqual({ x: 0, y: 1 });
  expect(decodeStick(-127, 0)).toEqual({ x: -1, y: 0 });
  expect(decodeStick(0, -127)).toEqual({ x: 0, y: -1 });
  expect(decodeStick(0, 0)).toEqual({ x: 0, y: 0 });
});

test('decodeStick zeroes a stick whose hypot is below the 0.12 default deadzone', () => {
  expect(STICK_DEADZONE).toBe(0.12);
  // 15/127 ≈ 0.1181, below 0.12
  expect(decodeStick(15, 0)).toEqual({ x: 0, y: 0 });
  expect(decodeStick(0, -15)).toEqual({ x: 0, y: 0 });
  expect(decodeStick(10, 10)).toEqual({ x: 0, y: 0 });
});

test('decodeStick uses a strict less-than deadzone, so a hypot equal to the threshold is kept', () => {
  const axis = STICK_DEADZONE * 127;
  const decoded = decodeStick(axis, 0, STICK_DEADZONE);
  expect(decoded.x).toBeCloseTo(STICK_DEADZONE);
  expect(decoded.y).toBe(0);
  // 15/127 ≈ 0.1181 is below 0.12; 16/127 ≈ 0.1260 is above.
  expect(decodeStick(15, 0, STICK_DEADZONE)).toEqual({ x: 0, y: 0 });
  expect(decodeStick(16, 0, STICK_DEADZONE).x).toBeCloseTo(16 / 127);
  expect(decodeStick(16, 0, STICK_DEADZONE).y).toBe(0);
});

test('decodeStick keeps values at or above the deadzone and accepts a custom threshold', () => {
  expect(decodeStick(127, 0).x).toBe(1);
  const tight = decodeStick(16, 0, 0.2);
  expect(tight).toEqual({ x: 0, y: 0 });
  const loose = decodeStick(16, 0, 0.05);
  expect(loose.x).toBeCloseTo(16 / 127);
  expect(loose.y).toBe(0);
});

test('decodeStick leaves -128/127 unclamped by default, matching Sumo Dash and Bomb Pass', () => {
  const decoded = decodeStick(-128, 0);
  expect(decoded.x).toBeCloseTo(-128 / 127);
  expect(decoded.x).toBeLessThan(-1);
  expect(decoded.y).toBe(0);
});

test('decodeStick clampToUnit matches Color Clash and clamps -128/127 to -1 before the deadzone', () => {
  const decoded = decodeStick(-128, 0, STICK_DEADZONE, true);
  expect(decoded).toEqual({ x: -1, y: 0 });
  const over = decodeStick(200, 0, STICK_DEADZONE, true);
  expect(over).toEqual({ x: 1, y: 0 });
  const both = decodeStick(-128, 200, STICK_DEADZONE, true);
  expect(both).toEqual({ x: -1, y: 1 });
});
