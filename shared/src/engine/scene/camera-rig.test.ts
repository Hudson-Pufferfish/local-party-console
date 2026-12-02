import { expect, test } from 'vitest';
import { createCameraShakeRig } from './camera-rig.ts';

test('offset is ox = mag, oy = mag * 0.5, with mag clamped to max', () => {
  const shake = createCameraShakeRig({ max: 0.5, decay: 0.25 });
  expect(shake.offset()).toEqual({ ox: 0, oy: 0 });
  shake.set(0.5);
  expect(shake.offset()).toEqual({ ox: 0.5, oy: 0.25 });
  shake.set(0.35);
  expect(shake.offset()).toEqual({ ox: 0.35, oy: 0.175 });
  shake.set(0.8);
  expect(shake.offset()).toEqual({ ox: 0.5, oy: 0.25 });
  expect(shake.value()).toBe(0.8);
});

test('tick decays by decay and floors at 0, matching the previous inlined formula', () => {
  const shake = createCameraShakeRig({ max: 0.5, decay: 0.25 });
  shake.set(0.5);
  shake.tick();
  expect(shake.value()).toBe(0.25);
  expect(shake.offset()).toEqual({ ox: 0.25, oy: 0.125 });
  shake.tick();
  expect(shake.value()).toBe(0);
  shake.tick();
  expect(shake.value()).toBe(0);
  // When the current value is below decay, the previous formula floors at 0.
  shake.set(0.1);
  shake.tick();
  expect(shake.value()).toBe(0);
});

test('raise only increases the current magnitude (Bomb Pass transfer)', () => {
  const shake = createCameraShakeRig({ max: 0.5, decay: 0.15 });
  shake.raise(0.35);
  expect(shake.value()).toBe(0.35);
  shake.raise(0.2);
  expect(shake.value()).toBe(0.35);
  shake.set(0.5);
  shake.raise(0.35);
  expect(shake.value()).toBe(0.5);
});

test('set overwrites the current magnitude (hit and explosion)', () => {
  const shake = createCameraShakeRig({ max: 0.5, decay: 0.25 });
  shake.set(0.5);
  shake.set(0.2);
  expect(shake.value()).toBe(0.2);
});

test('Sumo Dash / Color Clash decay of 0.25 from 0.5 reaches 0 in two ticks', () => {
  const shake = createCameraShakeRig({ max: 0.5, decay: 0.25 });
  shake.set(0.5);
  shake.tick();
  shake.tick();
  expect(shake.value()).toBe(0);
  expect(shake.offset()).toEqual({ ox: 0, oy: 0 });
});
