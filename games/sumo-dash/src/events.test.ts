import { expect, test } from 'vitest';
import {
  SUMO_CONSTANTS,
  SUMO_FLAG_ALIVE,
  SUMO_FLAG_CONTENDER,
  SUMO_FLAG_STUNNED,
  stampSumoDeathPlace,
} from './constants.ts';
import { buildSumoStateEnvelope, eventsFromHeaderDiff } from './events.ts';
import { createSumoSimulation } from './simulation.ts';

const PHASE = 1;
const ARENA = 3;
const PLAYER = 8;
const STRIDE = 10;
const FLAGS = 8;
const SCORE = 9;
const DT = 1 / 120;

test('buildSumoStateEnvelope packs aliveMask and 8-slot scores for mid-round rehydration', () => {
  const state = new Float32Array(SUMO_CONSTANTS.stateFloats);

  // Slot 0: knocked out with contender + death-place flags set, holding 2 points.
  state[PLAYER + 0 * STRIDE + FLAGS] = stampSumoDeathPlace(SUMO_FLAG_CONTENDER, 3);
  state[PLAYER + 0 * STRIDE + SCORE] = 2;

  // Slot 1: alive contender holding 1 point.
  state[PLAYER + 1 * STRIDE + FLAGS] = SUMO_FLAG_ALIVE | SUMO_FLAG_CONTENDER;
  state[PLAYER + 1 * STRIDE + SCORE] = 1;

  // Slot 4: alive stunned contender holding 3 points.
  state[PLAYER + 4 * STRIDE + FLAGS] = SUMO_FLAG_ALIVE | SUMO_FLAG_STUNNED | SUMO_FLAG_CONTENDER;
  state[PLAYER + 4 * STRIDE + SCORE] = 3;

  expect(buildSumoStateEnvelope(state)).toEqual({
    type: 'sumo:state',
    roomId: '',
    payload: {
      aliveMask: (1 << 1) | (1 << 4),
      scores: [2, 1, 0, 0, 3, 0, 0, 0],
    },
  });
});

test('buildSumoStateEnvelope keeps eliminated players OUT during practice break until countdown', () => {
  const sim = createSumoSimulation();
  sim.startMatch([0, 1]);

  // Opening practice has no prior eliminations, so both players rehydrate as ALIVE.
  expect(sim.state[PHASE]).toBe(4);
  expect(buildSumoStateEnvelope(sim.state).payload).toEqual({
    aliveMask: 0b11,
    scores: [0, 0, 0, 0, 0, 0, 0, 0],
  });

  // Advance to ACTIVE and knock slot 1 out of the ring.
  let guard = 0;
  while (sim.state[PHASE] !== 1 && guard < 4500) {
    sim.step(DT);
    guard += 1;
  }
  expect(sim.state[PHASE]).toBe(1);

  const radius = sim.state[ARENA] ?? SUMO_CONSTANTS.r0;
  const p0 = PLAYER;
  const p1 = PLAYER + STRIDE;
  sim.state[p0] = 0;
  sim.state[p0 + 1] = 0;
  sim.state[p1] = radius + 40;
  sim.state[p1 + 1] = 0;
  sim.step(DT);
  expect(sim.state[PHASE]).toBe(2);

  // Advance through ROUND_END into the mid-match PRACTICE break.
  guard = 0;
  while (sim.state[PHASE] === 2 && guard < 200) {
    sim.step(DT);
    guard += 1;
  }
  expect(sim.state[PHASE]).toBe(4);
  expect((sim.state[p1 + FLAGS] ?? 0) & SUMO_FLAG_ALIVE).toBe(SUMO_FLAG_ALIVE);

  // Move and dash-ram slot 1 during the break so both simulateMotion and onImpact run.
  sim.state[p0] = -20;
  sim.state[p0 + 1] = 0;
  sim.state[p0 + 2] = 400;
  sim.state[p0 + 3] = 0;
  sim.state[p0 + 6] = SUMO_CONSTANTS.dashActive;
  sim.state[p1] = 20;
  sim.state[p1 + 1] = 0;
  sim.state[p1 + 2] = -100;
  sim.state[p1 + 3] = 0;
  sim.applyInput(1, 0, 127, 0);
  sim.step(DT);
  expect(sim.state[p1 + 7] ?? 0).toBeGreaterThan(0);

  // Rehydration during the break must keep slot 1 OUT while slot 0 stays ALIVE with updated scores.
  expect(buildSumoStateEnvelope(sim.state)).toEqual({
    type: 'sumo:state',
    roomId: '',
    payload: {
      aliveMask: 0b01,
      scores: [1, 0, 0, 0, 0, 0, 0, 0],
    },
  });

  // Once the break ends and COUNTDOWN starts, both players rehydrate as ALIVE again.
  guard = 0;
  while (sim.state[PHASE] === 4 && guard < 3000) {
    sim.step(DT);
    guard += 1;
  }
  expect(sim.state[PHASE]).toBe(0);
  expect(buildSumoStateEnvelope(sim.state)).toEqual({
    type: 'sumo:state',
    roomId: '',
    payload: {
      aliveMask: 0b11,
      scores: [1, 0, 0, 0, 0, 0, 0, 0],
    },
  });
});

test('eventsFromHeaderDiff skips parked non-contender elimination on ROUND_END -> PRACTICE and sends aliveMask on round_start', () => {
  const sim = createSumoSimulation();
  sim.startMatch([0, 1, 2]);

  let guard = 0;
  while (sim.state[PHASE] !== 1 && guard < 4500) {
    sim.step(DT);
    guard += 1;
  }
  expect(sim.state[PHASE]).toBe(1);

  const radius = sim.state[ARENA] ?? SUMO_CONSTANTS.r0;
  sim.state[PLAYER + 0 * STRIDE + SCORE] = 8;
  sim.state[PLAYER + 1 * STRIDE + SCORE] = 8;
  sim.state[PLAYER + 2 * STRIDE + SCORE] = 3;
  sim.state[PLAYER + 0 * STRIDE] = radius + 40;
  sim.state[PLAYER + 0 * STRIDE + 1] = 0;
  sim.state[PLAYER + 1 * STRIDE] = radius + 40;
  sim.state[PLAYER + 1 * STRIDE + 1] = 0;
  sim.state[PLAYER + 2 * STRIDE] = 0;
  sim.state[PLAYER + 2 * STRIDE + 1] = 0;
  sim.step(DT);
  expect(sim.state[PHASE]).toBe(2);

  let breakEvents: ReturnType<typeof eventsFromHeaderDiff> = [];
  guard = 0;
  while (sim.state[PHASE] === 2 && guard < 200) {
    const prev = sim.state.slice();
    sim.step(DT);
    const nextPhase: number = sim.state[PHASE] ?? -1;
    if (nextPhase === 4) {
      breakEvents = eventsFromHeaderDiff(prev, sim.state);
    }
    guard += 1;
  }
  expect(sim.state[PHASE]).toBe(4);
  expect(breakEvents.filter((e) => e.type === 'sumo:elimination')).toEqual([]);
  expect(
    breakEvents.filter((e) => e.type === 'sumo:haptic' && (e.payload as { intensity?: string }).intensity === 'out'),
  ).toEqual([]);

  let startEvent: ReturnType<typeof eventsFromHeaderDiff>[number] | undefined;
  guard = 0;
  while (sim.state[PHASE] === 4 && guard < 3000) {
    const prev = sim.state.slice();
    sim.step(DT);
    const events = eventsFromHeaderDiff(prev, sim.state);
    startEvent = events.find((e) => e.type === 'sumo:round_start') ?? startEvent;
    guard += 1;
  }
  expect(sim.state[PHASE]).toBe(0);
  expect(sim.state[5]).toBe(0b011);
  expect(startEvent?.payload).toEqual({
    roundNumber: 20,
    countdownMs: 3000,
    scores: [8, 8, 3, 0, 0, 0, 0, 0],
    aliveMask: 0b011,
  });
});
