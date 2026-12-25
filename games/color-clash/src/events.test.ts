import { expect, test } from 'vitest';
import {
  COLOR_CLASH_CONSTANTS as C,
  FLAG_ACTIVE,
  FLAG_CONTENDER,
  PHASE_COUNTDOWN,
  PHASE_MATCH_OVER,
  PHASE_OVERTIME,
  PHASE_PRACTICE,
  PHASE_ROUND_ACTIVE,
  PHASE_ROUND_END,
} from './constants';
import { buildColorStateEnvelope, eventsFromHeaderDiff } from './events';
import { targetScoreForCount, targetScoreForState } from './scoreboard';
import { createColorClashSimulation } from './simulation';

const TICK = 0;
const PHASE = 1;
const MASK = 5;
const HIT = 6;
const WINNER = 7;
const PLAYER = 8;
const STRIDE = 10;
const BOOST_ACTIVE = 6;
const PAINT_PCT = 7;
const FLAGS = 8;
const SCORE = 9;

test('eventsFromHeaderDiff generates round_start, round_end, match_start, boost, scores, and match_end', () => {
  const prev = new Float32Array(88);
  const next = new Float32Array(88);

  // Transition from PRACTICE to COUNTDOWN on round 1 (scores 0)
  prev[PHASE] = PHASE_PRACTICE;
  prev[TICK] = 100;
  next[PHASE] = PHASE_COUNTDOWN;
  next[TICK] = 101;
  next[PLAYER + 0 * STRIDE + SCORE] = 0;
  next[PLAYER + 1 * STRIDE + SCORE] = 0;

  let envelopes = eventsFromHeaderDiff(prev, next);
  expect(envelopes.some((e) => e.type === 'color:round_start')).toBe(true);
  expect(envelopes.some((e) => e.type === 'color:match_start')).toBe(true);
  const roundStart = envelopes.find((e) => e.type === 'color:round_start');
  expect(roundStart?.payload).toMatchObject({
    countdownMs: 3000,
    scores: [0, 0, 0, 0, 0, 0, 0, 0],
  });

  // Subsequent round: round_start fires, match_start does not
  prev[PHASE] = PHASE_PRACTICE;
  prev[TICK] = 200;
  next[PHASE] = PHASE_COUNTDOWN;
  next[TICK] = 201;
  next[PLAYER + 0 * STRIDE + SCORE] = 2;
  next[PLAYER + 1 * STRIDE + SCORE] = 1;
  envelopes = eventsFromHeaderDiff(prev, next);
  expect(envelopes.some((e) => e.type === 'color:round_start')).toBe(true);
  expect(envelopes.some((e) => e.type === 'color:match_start')).toBe(false);

  // Boost event on rising edge
  prev[PHASE] = PHASE_ROUND_ACTIVE;
  next[PHASE] = PHASE_ROUND_ACTIVE;
  prev[PLAYER + 0 * STRIDE + BOOST_ACTIVE] = 0;
  next[PLAYER + 0 * STRIDE + BOOST_ACTIVE] = 3.0;

  envelopes = eventsFromHeaderDiff(prev, next);
  expect(envelopes.some((e) => e.type === 'color:boost')).toBe(true);
  expect(envelopes.some((e) => e.type === 'color:haptic')).toBe(false);

  prev[PLAYER + 0 * STRIDE + BOOST_ACTIVE] = 3;
  next[PLAYER + 0 * STRIDE + BOOST_ACTIVE] = 3;
  prev[HIT] = 0;
  next[HIT] = 2;
  envelopes = eventsFromHeaderDiff(prev, next);
  expect(envelopes.find((e) => e.type === 'color:haptic')?.payload).toMatchObject({
    intensity: 'heavy',
  });

  // Round end event
  prev[PHASE] = PHASE_ROUND_ACTIVE;
  next[PHASE] = PHASE_ROUND_END;
  next[WINNER] = 0;
  next[PLAYER + 0 * STRIDE + SCORE] = 3;

  envelopes = eventsFromHeaderDiff(prev, next);
  const roundEnd = envelopes.find((e) => e.type === 'color:round_end');
  expect(roundEnd).toBeDefined();
  expect(roundEnd?.payload).toMatchObject({
    winnerIndex: 0,
    scores: [3, 1, 0, 0, 0, 0, 0, 0],
    matchOver: true,
  });

  // Match end event
  prev[PHASE] = PHASE_ROUND_END;
  next[PHASE] = PHASE_MATCH_OVER;
  next[WINNER] = 0;

  envelopes = eventsFromHeaderDiff(prev, next);
  const matchEnd = envelopes.find((e) => e.type === 'color:match_end');
  expect(matchEnd).toBeDefined();
  expect(matchEnd?.payload).toMatchObject({
    winnerIndex: 0,
    scores: [3, 1, 0, 0, 0, 0, 0, 0],
  });
});

test('color:round_end matchOver follows the locked matchTarget when a slot is wiped', () => {
  const prev = new Float32Array(88);
  const next = new Float32Array(88);
  prev[PHASE] = PHASE_ROUND_ACTIVE;
  next[PHASE] = PHASE_ROUND_END;
  next[WINNER] = 0;
  // 3-player match. Locked target is 6. Slot 2 is later empty in the buffer.
  next[PLAYER + 0 * STRIDE + SCORE] = 3;
  next[PLAYER + 1 * STRIDE + SCORE] = 1;

  const locked = targetScoreForCount(3);
  expect(locked).toBe(6);
  expect(targetScoreForState(next)).toBe(3);

  const roundEnd = eventsFromHeaderDiff(prev, next, locked).find((e) => e.type === 'color:round_end');
  expect((roundEnd?.payload as { matchOver: boolean }).matchOver).toBe(false);
});

test('eventsFromHeaderDiff emits color:practice with activeMask and scores on transition into PHASE_PRACTICE', () => {
  const prev = new Float32Array(88);
  const next = new Float32Array(88);
  prev[TICK] = 400;
  prev[PHASE] = PHASE_ROUND_END;
  next[TICK] = 401;
  next[PHASE] = PHASE_PRACTICE;
  next[MASK] = 0b00000101;
  next[PLAYER + 0 * STRIDE + SCORE] = 4;
  next[PLAYER + 2 * STRIDE + SCORE] = 4;

  const events = eventsFromHeaderDiff(prev, next);
  const practice = events.find((e) => e.type === 'color:practice');
  expect(practice?.payload).toEqual({
    activeMask: 0b00000101,
    scores: [4, 0, 4, 0, 0, 0, 0, 0],
  });

  // Initial match start (prevTick === 0) does not emit color:practice.
  prev[TICK] = 0;
  expect(eventsFromHeaderDiff(prev, next).some((e) => e.type === 'color:practice')).toBe(false);
});

test('buildColorStateEnvelope snapshots phase, percents, scores, activeMask, and contenderMask', () => {
  const state = new Float32Array(88);
  state[PHASE] = PHASE_OVERTIME;
  state[MASK] = 0b00000011;
  state[PLAYER + 0 * STRIDE + PAINT_PCT] = 31.24;
  state[PLAYER + 0 * STRIDE + FLAGS] = FLAG_ACTIVE | FLAG_CONTENDER;
  state[PLAYER + 0 * STRIDE + SCORE] = 4;
  state[PLAYER + 1 * STRIDE + PAINT_PCT] = 31.24;
  state[PLAYER + 1 * STRIDE + FLAGS] = FLAG_ACTIVE | FLAG_CONTENDER;
  state[PLAYER + 1 * STRIDE + SCORE] = 4;
  state[PLAYER + 2 * STRIDE + PAINT_PCT] = 18.76;
  state[PLAYER + 2 * STRIDE + FLAGS] = 0;
  state[PLAYER + 2 * STRIDE + SCORE] = 2;

  const rehydrate = buildColorStateEnvelope(state);
  expect(rehydrate.type).toBe('color:state');
  expect(rehydrate.payload).toEqual({
    phase: PHASE_OVERTIME,
    percents: [31.2, 31.2, 18.8, 0, 0, 0, 0, 0],
    scores: [4, 4, 2, 0, 0, 0, 0, 0],
    activeMask: 0b00000011,
    contenderMask: 0b00000011,
  });
});

test('color:match_end emits overtime: true when the deciding round ended in overtime', () => {
  const sim = createColorClashSimulation();
  sim.startMatch([0, 1]);
  const matchTarget = sim.getMatchTarget();
  const prev = new Float32Array(sim.state);
  const dt = 1 / 60;
  let matchEnd: { overtime?: boolean; winnerIndex?: number } | undefined;

  // No input: every round ties at 0% into PHASE_OVERTIME and resolves on timeout for slot 0.
  for (let i = 0; i < 60 * 600 && !matchEnd; i += 1) {
    prev.set(sim.state);
    sim.step(dt);
    const ev = eventsFromHeaderDiff(prev, sim.state, matchTarget).find((e) => e.type === 'color:match_end');
    if (ev) {
      matchEnd = ev.payload as { overtime?: boolean; winnerIndex?: number };
    }
  }

  expect(matchEnd).toBeDefined();
  expect(matchEnd?.winnerIndex).toBe(0);
  expect(matchEnd?.overtime).toBe(true);
});

test('color:match_end emits overtime: false when the deciding round ended in regulation after an overtime round', () => {
  const sim = createColorClashSimulation();
  sim.startMatch([0, 1]);
  const matchTarget = sim.getMatchTarget();
  const prev = new Float32Array(sim.state);
  const dt = 1 / 60;
  let matchEnd: { overtime?: boolean } | undefined;
  let sawOvertime = false;
  let sawFirstRoundEnd = false;
  let lastRoundEndOvertime: boolean | undefined;

  for (let i = 0; i < 60 * 600 && !matchEnd; i += 1) {
    // Once round 1 ends in overtime, steer player 0 on subsequent rounds so they win in regulation.
    if (sawFirstRoundEnd && sim.state[PHASE] === PHASE_ROUND_ACTIVE) {
      sim.applyInput(0, 0, 127, 0);
    }
    prev.set(sim.state);
    sim.step(dt);
    if (sim.state[PHASE] === PHASE_OVERTIME) {
      sawOvertime = true;
    }
    if (sim.state[PHASE] === PHASE_ROUND_END) {
      sawFirstRoundEnd = true;
    }
    const events = eventsFromHeaderDiff(prev, sim.state, matchTarget);
    const roundEnd = events.find((e) => e.type === 'color:round_end');
    if (roundEnd) {
      lastRoundEndOvertime = (roundEnd.payload as { overtime?: boolean }).overtime;
    }
    const ev = events.find((e) => e.type === 'color:match_end');
    if (ev) {
      matchEnd = ev.payload as { overtime?: boolean };
    }
  }

  expect(sawOvertime).toBe(true);
  expect(lastRoundEndOvertime).toBe(false);
  expect(matchEnd).toBeDefined();
  expect(matchEnd?.overtime).toBe(false);
});
