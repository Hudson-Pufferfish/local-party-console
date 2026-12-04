import { expect, test } from 'vitest';
import {
  MAX_FRAME_MS,
  MAX_SUBSTEPS,
  STEP_MS,
  STEP_SECONDS,
  createFixedStepClock,
} from './fixed-step-clock.ts';

test('constants match the current host-loop 120 Hz clock', () => {
  expect(STEP_MS).toBe(1000 / 120);
  expect(STEP_SECONDS).toBe(1 / 120);
  expect(MAX_FRAME_MS).toBe(100);
  expect(MAX_SUBSTEPS).toBe(4);
});

test('advance(0) and a negative frame produce no steps and leave the accumulator at 0', () => {
  const clock = createFixedStepClock();
  expect(clock.advance(0)).toBe(0);
  expect(clock.accumulator).toBe(0);
  expect(clock.alpha).toBe(0);
  expect(clock.advance(-5)).toBe(0);
  expect(clock.accumulator).toBe(0);
});

test('a single STEP_MS frame consumes one step with no remainder', () => {
  const clock = createFixedStepClock();
  expect(clock.advance(STEP_MS)).toBe(1);
  expect(clock.accumulator).toBe(0);
  expect(clock.alpha).toBe(0);
});

test('a typical 16 ms frame takes one step and keeps the leftover as alpha', () => {
  const clock = createFixedStepClock();
  expect(clock.advance(16)).toBe(1);
  expect(clock.accumulator).toBe(16 - STEP_MS);
  expect(clock.alpha).toBe((16 - STEP_MS) / STEP_MS);
});

test('leftover time carries into the next frame', () => {
  const clock = createFixedStepClock();
  expect(clock.advance(16)).toBe(1);
  const leftover = 16 - STEP_MS;
  expect(clock.advance(16)).toBe(Math.floor((leftover + 16) / STEP_MS));
  const afterTwo = leftover + 16 - Math.floor((leftover + 16) / STEP_MS) * STEP_MS;
  expect(clock.accumulator).toBe(afterTwo);
  expect(clock.alpha).toBe(afterTwo / STEP_MS);
});

test('frames above MAX_FRAME_MS are clamped before accumulating', () => {
  const clock = createFixedStepClock();
  expect(clock.advance(250)).toBe(MAX_SUBSTEPS);
  expect(clock.accumulator).toBe(0);
  expect(clock.alpha).toBe(0);
});

test('hitting MAX_SUBSTEPS drops the backlog when a whole extra step is still waiting', () => {
  const clock = createFixedStepClock();
  const overCapByAStep = (MAX_SUBSTEPS + 1) * STEP_MS + 1;
  expect(overCapByAStep).toBeLessThan(MAX_FRAME_MS);
  expect(clock.advance(overCapByAStep)).toBe(MAX_SUBSTEPS);
  expect(clock.accumulator).toBe(0);
  expect(clock.alpha).toBe(0);
});

test('a huge frame delta clamps accumulator to 0 instead of carrying over full extra steps', () => {
  const clock = createFixedStepClock();
  const hugeDelta = (MAX_SUBSTEPS + 3) * STEP_MS;
  expect(hugeDelta).toBeLessThan(MAX_FRAME_MS);
  expect(clock.advance(hugeDelta)).toBe(MAX_SUBSTEPS);
  expect(clock.accumulator).toBe(0);
  expect(clock.alpha).toBe(0);
  expect(clock.advance(0)).toBe(0);
});

test('hitting MAX_SUBSTEPS keeps a sub-step remainder', () => {
  const clock = createFixedStepClock();
  const justOverCap = MAX_SUBSTEPS * STEP_MS + 1;
  expect(justOverCap).toBeLessThan(MAX_FRAME_MS);
  expect(clock.advance(justOverCap)).toBe(MAX_SUBSTEPS);
  expect(clock.accumulator).toBeGreaterThan(0);
  expect(clock.accumulator).toBeLessThan(STEP_MS);
});

test('a steady 30 Hz frame rate keeps the simulation at real time', () => {
  const clock = createFixedStepClock();
  let steps = 0;
  for (let i = 0; i < 30 * 60; i += 1) {
    steps += clock.advance(1000 / 30);
  }
  expect(steps).toBeGreaterThanOrEqual(7199);
  expect(steps).toBeLessThanOrEqual(7200);
});

test('three steps plus a remainder are kept when the cap is not hit', () => {
  const clock = createFixedStepClock();
  // 26 ms yields 3 steps. Expected leftover must replay the same repeated
  // `accumulator -= STEP_MS` as the clock; `26 - 3 * STEP_MS` is not bit-identical in IEEE math.
  const frame = 26;
  expect(clock.advance(frame)).toBe(3);
  let leftover = frame;
  leftover -= STEP_MS;
  leftover -= STEP_MS;
  leftover -= STEP_MS;
  expect(clock.accumulator).toBe(leftover);
  expect(clock.alpha).toBe(leftover / STEP_MS);
});

test('reset clears a partial accumulator', () => {
  const clock = createFixedStepClock();
  clock.advance(16);
  expect(clock.accumulator).toBeGreaterThan(0);
  clock.reset();
  expect(clock.accumulator).toBe(0);
  expect(clock.alpha).toBe(0);
  expect(clock.advance(STEP_MS)).toBe(1);
});
