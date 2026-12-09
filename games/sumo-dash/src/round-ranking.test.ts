import { expect, test } from 'vitest';
import {
  stampSumoDeathPlace,
  SUMO_CONSTANTS as C,
  SUMO_FLAG_ALIVE,
  SUMO_FLAG_CONTENDER,
} from './constants';
import { createSumoRoundRanking } from './round-ranking';
import { createSumoSimulation } from './simulation';

const PHASE = 1;
const PLAYER = 8;
const STRIDE = 10;

const PHASE_ACTIVE = 1;
const PHASE_ROUND_END = 2;
const PHASE_PRACTICE = 4;
const ALIVE = 1;

test('Sumo Dash round ranking locks knockouts bottom-up, shares same-frame places, preserves AWAY, and clears on practice', () => {
  const adapter = createSumoRoundRanking();
  const state = new Float32Array(88);
  const names = ['Hudson', 'Dash', 'Ada', 'Bot4', '', '', '', ''];
  const players = [
    { index: 0, connected: true },
    { index: 1, connected: false }, // AWAY
  ];

  // 4 players active and alive
  state[PHASE] = PHASE_ACTIVE;
  for (let slot = 0; slot < 4; slot += 1) {
    const base = PLAYER + slot * STRIDE;
    state[base] = 240;
    state[base + 8] = SUMO_FLAG_ALIVE | SUMO_FLAG_CONTENDER;
    state[base + 9] = 0;
  }

  // All 4 alive: ALIVE, no place, no preview; AWAY player stays ALIVE with AWAY badge
  const initial = adapter.read(state, names, players);
  expect(initial.stage).toBe('live');
  expect(initial.rows).toHaveLength(4);
  for (const row of initial.rows) {
    expect(row.value).toBe('ALIVE');
    expect(row.place).toBeNull();
    expect(row.preview).toBeNull();
    expect(row.finalized).toBe(false);
  }
  expect(initial.rows.find((r) => r.slot === 0)?.status).toBe('LIVE');
  expect(initial.rows.find((r) => r.slot === 1)?.status).toBe('AWAY');
  expect(initial.rows.find((r) => r.slot === 2)?.status).toBeUndefined();

  // Knock out slot 3: stamped 4TH, preview +0, finalized
  state[PLAYER + 3 * STRIDE + 8] = stampSumoDeathPlace(SUMO_FLAG_CONTENDER, 4);
  const afterFirstKo = adapter.read(state, names, players);
  const slot3 = afterFirstKo.rows.find((r) => r.slot === 3);
  expect(slot3?.value).toBe('OUT');
  expect(slot3?.place).toBe(4);
  expect(slot3?.preview).toBe(0);
  expect(slot3?.finalized).toBe(true);
  expect(afterFirstKo.rows.find((r) => r.slot === 0)?.place).toBeNull();

  // Knock out slots 1 and 2 on the same tick: both stamped 2ND, preview +2
  state[PLAYER + 1 * STRIDE + 8] = stampSumoDeathPlace(SUMO_FLAG_CONTENDER, 2);
  state[PLAYER + 2 * STRIDE + 8] = stampSumoDeathPlace(SUMO_FLAG_CONTENDER, 2);
  const afterDoubleKo = adapter.read(state, names, players);
  const slot1 = afterDoubleKo.rows.find((r) => r.slot === 1);
  const slot2 = afterDoubleKo.rows.find((r) => r.slot === 2);
  expect(slot1?.value).toBe('OUT');
  expect(slot1?.place).toBe(2);
  expect(slot1?.preview).toBe(2);
  expect(slot1?.finalized).toBe(true);
  expect(slot1?.status).toBe('AWAY');
  expect(slot2?.value).toBe('OUT');
  expect(slot2?.place).toBe(2);
  expect(slot2?.preview).toBe(2);
  expect(slot2?.finalized).toBe(true);

  // ROUND_END: slot 0 (still alive) is 1ST; locked knockouts keep their places; all previews null
  state[PHASE] = PHASE_ROUND_END;
  const finalView = adapter.read(state, names, players);
  expect(finalView.stage).toBe('final');
  expect(finalView.rows.find((r) => r.slot === 0)).toMatchObject({
    value: 'ALIVE',
    place: 1,
    finalized: true,
    preview: null,
  });
  expect(finalView.rows.find((r) => r.slot === 1)).toMatchObject({
    value: 'OUT',
    place: 2,
    finalized: true,
    preview: null,
    status: 'AWAY',
  });
  expect(finalView.rows.find((r) => r.slot === 2)?.place).toBe(2);
  expect(finalView.rows.find((r) => r.slot === 3)?.place).toBe(4);

  // PRACTICE: memory clears, no places or values
  state[PHASE] = PHASE_PRACTICE;
  const practiceView = adapter.read(state, names, players);
  expect(practiceView.stage).toBe('idle');
  for (const row of practiceView.rows) {
    expect(row.value).toBe('');
    expect(row.place).toBeNull();
    expect(row.preview).toBeNull();
    expect(row.finalized).toBe(false);
  }

  // Sudden death: parked non-contenders are OUT with null place and preview 0
  state[PHASE] = PHASE_ACTIVE;
  state[PLAYER + 0 * STRIDE + 8] = SUMO_FLAG_ALIVE | SUMO_FLAG_CONTENDER;
  state[PLAYER + 0 * STRIDE + 9] = 9;
  state[PLAYER + 1 * STRIDE + 8] = SUMO_FLAG_ALIVE | SUMO_FLAG_CONTENDER;
  state[PLAYER + 1 * STRIDE + 9] = 9;
  state[PLAYER + 2 * STRIDE + 8] = 0; // parked
  state[PLAYER + 2 * STRIDE + 9] = 3;
  state[PLAYER + 3 * STRIDE + 8] = 0; // parked
  state[PLAYER + 3 * STRIDE + 9] = 1;

  const suddenLive = adapter.read(state, names, players);
  expect(suddenLive.rows.find((r) => r.slot === 0)).toMatchObject({
    value: 'ALIVE',
    place: null,
    finalized: false,
    preview: null,
  });
  expect(suddenLive.rows.find((r) => r.slot === 2)).toMatchObject({
    value: 'OUT',
    place: null,
    finalized: true,
    preview: 0,
  });
  expect(suddenLive.rows.find((r) => r.slot === 3)).toMatchObject({
    value: 'OUT',
    place: null,
    finalized: true,
    preview: 0,
  });
});

const DT = 1 / 120;

function startSumoRound(slots: number[]): ReturnType<typeof createSumoSimulation> {
  const sim = createSumoSimulation();
  sim.startMatch(slots);
  // Skip practice + countdown into ACTIVE
  for (let i = 0; i < Math.round((C.practiceInitial + C.countdown + 0.1) * 120); i += 1) {
    sim.step(DT);
    if (sim.state[PHASE] === PHASE_ACTIVE) break;
  }
  expect(sim.state[PHASE]).toBe(PHASE_ACTIVE);
  return sim;
}

test('Sumo Dash round ranking shows real elimination places even when read only after multiple knockouts on different ticks', () => {
  const sim = startSumoRound([0, 1, 2, 3]);
  // Drive slot 3 radially outward (-y) first, then slot 2 (-x) on a later tick.
  sim.applyInput(3, 0, 0, -127);
  for (let i = 0; i < 120 * 3 && (sim.state[PLAYER + 3 * STRIDE + 8] & ALIVE) !== 0; i += 1) {
    sim.step(DT);
  }
  expect(sim.state[PLAYER + 3 * STRIDE + 8] & ALIVE).toBe(0);

  // Now drive slot 2 radially outward (-x) on a strictly later tick.
  sim.applyInput(2, 0, -127, 0);
  for (let i = 0; i < 120 * 3 && (sim.state[PLAYER + 2 * STRIDE + 8] & ALIVE) !== 0; i += 1) {
    sim.step(DT);
  }
  expect(sim.state[PLAYER + 2 * STRIDE + 8] & ALIVE).toBe(0);

  // A panel opened mid-round after both deaths must still distinguish 4th (slot 3) from 3rd (slot 2).
  const midRound = createSumoRoundRanking().read(sim.state, ['A', 'B', 'C', 'D']);
  expect(midRound.stage).toBe('live');
  expect(midRound.rows.find((r) => r.slot === 3)?.place).toBe(4);
  expect(midRound.rows.find((r) => r.slot === 2)?.place).toBe(3);
  expect(midRound.rows.find((r) => r.slot === 3)?.preview).toBe(0);
  expect(midRound.rows.find((r) => r.slot === 2)?.preview).toBe(1);

  // Drive slot 1 radially outward (+y) to end the round; a panel read only at round end must match earned scores.
  sim.applyInput(1, 0, 0, 127);
  for (let i = 0; i < 120 * 3 && sim.state[PHASE] === PHASE_ACTIVE; i += 1) {
    sim.step(DT);
  }
  expect(sim.state[PHASE]).toBe(PHASE_ROUND_END);
  const atEnd = createSumoRoundRanking().read(sim.state, ['A', 'B', 'C', 'D']);
  expect(atEnd.stage).toBe('final');
  expect(atEnd.rows.find((r) => r.slot === 0)?.place).toBe(1);
  expect(atEnd.rows.find((r) => r.slot === 1)?.place).toBe(2);
  expect(atEnd.rows.find((r) => r.slot === 2)?.place).toBe(3);
  expect(atEnd.rows.find((r) => r.slot === 3)?.place).toBe(4);
});
