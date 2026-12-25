import { expect, test } from 'vitest';
import {
  BOMB_CONSTANTS as C,
  BOMB_FLAG_ALIVE,
  BOMB_FLAG_DISCONNECTED,
  BOMB_FLAG_EXPLODED,
  BOMB_FLAG_HOLDING,
  BOMB_HEADER as H,
  BOMB_PHASE as P,
  BOMB_PLAYER_BASE as PLAYER,
  BOMB_PLAYER_STRIDE as STRIDE,
  BOMB_ROUND_FLAG as RF,
} from './constants.ts';
import { buildBombRehydrateEvent, eventsFromHeaderDiff } from './events.ts';
import { createBombPassSimulation } from './simulation.ts';

function blankState(): Float32Array {
  const s = new Float32Array(C.stateFloats);
  s[H.arenaRadius] = C.arenaRadius;
  s[H.bombHolder] = -1;
  return s;
}

function setPuck(
  s: Float32Array,
  slot: number,
  x: number,
  y: number,
  flags: number,
  score = 0,
): void {
  const base = PLAYER + slot * STRIDE;
  s[base] = x;
  s[base + 1] = y;
  s[base + 8] = flags;
  s[base + 9] = score;
}

test('eventsFromHeaderDiff emits bomb:round_start, bomb:holder, bomb:haptic, bomb:explosion, and bomb:round_end', () => {
  // 1. PRACTICE -> COUNTDOWN emits bomb:round_start
  const p1 = blankState();
  p1[H.phase] = P.practice;
  setPuck(p1, 0, 240, 0, BOMB_FLAG_ALIVE, 0);
  setPuck(p1, 1, -240, 0, BOMB_FLAG_ALIVE, 0);
  const n1 = new Float32Array(p1);
  n1[H.tick] = 10;
  n1[H.phase] = P.countdown;
  n1[H.phaseTimer] = 3.0;
  const e1 = eventsFromHeaderDiff(p1, n1);
  expect(e1.some((ev) => ev.type === 'bomb:round_start')).toBe(true);

  // 2. Transfer from slot 0 to slot 1 emits bomb:holder (reason 'transfer') + bomb:haptic ('transfer')
  const p2 = blankState();
  p2[H.phase] = P.active;
  p2[H.bombHolder] = 0;
  p2[H.bombTimer] = 8.5;
  setPuck(p2, 0, 0, 0, BOMB_FLAG_ALIVE | BOMB_FLAG_HOLDING, 0);
  setPuck(p2, 1, 40, 0, BOMB_FLAG_ALIVE, 0);
  const n2 = new Float32Array(p2);
  n2[H.bombHolder] = 1;
  n2[H.transferCooldown] = 0.5;
  setPuck(n2, 0, -20, 0, BOMB_FLAG_ALIVE, 0);
  setPuck(n2, 1, 60, 0, BOMB_FLAG_ALIVE | BOMB_FLAG_HOLDING, 0);
  const e2 = eventsFromHeaderDiff(p2, n2);
  const holderEv = e2.find((ev) => ev.type === 'bomb:holder');
  expect(holderEv?.payload).toMatchObject({
    holderIndex: 1,
    previousHolder: 0,
    reason: 'transfer',
    transferCooldownMs: 500,
  });
  expect(e2.some((ev) => ev.type === 'bomb:haptic' && (ev.payload as { intensity: string }).intensity === 'transfer')).toBe(true);

  // 3. Disconnect auto-pass sets reason 'disconnect'
  const n2d = new Float32Array(n2);
  n2d[PLAYER + 0 * STRIDE + 8] = BOMB_FLAG_ALIVE | BOMB_FLAG_DISCONNECTED;
  const e2d = eventsFromHeaderDiff(p2, n2d);
  expect((e2d.find((ev) => ev.type === 'bomb:holder')?.payload as { reason: string }).reason).toBe('disconnect');

  // 4. Fuse crossing 5.0s and 2.0s emits warn and critical haptics
  const p3 = blankState();
  p3[H.phase] = P.active;
  p3[H.bombHolder] = 1;
  p3[H.bombTimer] = 5.05;
  const n3 = new Float32Array(p3);
  n3[H.bombTimer] = 4.95;
  const e3 = eventsFromHeaderDiff(p3, n3);
  expect(e3).toContainEqual({
    type: 'bomb:haptic',
    roomId: '',
    payload: { intensity: 'warn', targetSlot: 1 },
  });

  const p4 = new Float32Array(n3);
  p4[H.bombTimer] = 2.02;
  const n4 = new Float32Array(p4);
  n4[H.bombTimer] = 1.98;
  const e4 = eventsFromHeaderDiff(p4, n4);
  expect(e4).toContainEqual({
    type: 'bomb:haptic',
    roomId: '',
    payload: { intensity: 'critical', targetSlot: 1 },
  });

  // 5. Simultaneous explosion + round end emits bomb:explosion + bomb:round_end
  const p5 = blankState();
  p5[H.phase] = P.active;
  p5[H.bombHolder] = 0;
  p5[H.bombTimer] = 0.01;
  setPuck(p5, 0, 10, 20, BOMB_FLAG_ALIVE | BOMB_FLAG_HOLDING, 0);
  setPuck(p5, 1, 50, 20, BOMB_FLAG_ALIVE, 0);
  const n5 = new Float32Array(p5);
  n5[H.phase] = P.roundEnd;
  n5[H.bombHolder] = -1;
  n5[H.bombTimer] = 0;
  n5[H.roundFlags] = RF.roundSuddenDeath;
  setPuck(n5, 0, 10, 20, BOMB_FLAG_EXPLODED, 0);
  setPuck(n5, 1, 50, 20, BOMB_FLAG_EXPLODED, 0);
  const e5 = eventsFromHeaderDiff(p5, n5);
  const exp = e5.find((ev) => ev.type === 'bomb:explosion');
  expect(exp?.payload).toEqual({
    eliminatedIndices: [0, 1],
    blastX: 10,
    blastY: 20,
    aliveCount: 0,
    suddenDeathTriggered: true,
  });
  const endEv = e5.find((ev) => ev.type === 'bomb:round_end');
  expect(endEv?.payload).toMatchObject({
    winnerIndex: null,
    matchOver: false,
    suddenDeath: true,
  });
});

test('buildBombRehydrateEvent captures live holder, remaining fuse, aliveMask, scores, and no-holder states', () => {
  const sim = createBombPassSimulation();
  sim.startMatch([0, 1, 2], 42);

  // During opening practice (no active bomb holder), holderIndex is -1 and all joined slots are alive.
  const practiceEv = buildBombRehydrateEvent(sim.state);
  expect(practiceEv).toEqual({
    type: 'bomb:state',
    roomId: '',
    payload: {
      holderIndex: -1,
      remainingMs: 0,
      aliveMask: 0b00000111,
      scores: [0, 0, 0, 0, 0, 0, 0, 0],
    },
  });

  // Advance through practice, countdown, first detonation (eliminating 1 player), and re-arm onto a live survivor.
  const dt = 1 / 60;
  let stepped = 0;
  let sawEliminatedWithLiveHolder = false;
  while (stepped < 60 * 70) {
    sim.step(dt);
    stepped += 1;
    let aliveCount = 0;
    for (let slot = 0; slot < 3; slot += 1) {
      if (((sim.state[PLAYER + slot * STRIDE + 8] ?? 0) & BOMB_FLAG_ALIVE) !== 0) aliveCount += 1;
    }
    if (
      sim.state[H.phase] === P.active
      && aliveCount === 2
      && (sim.state[H.bombHolder] | 0) >= 0
      && sim.state[H.bombTimer] < C.fuseDuration - 1
    ) {
      sawEliminatedWithLiveHolder = true;
      break;
    }
  }
  expect(sawEliminatedWithLiveHolder).toBe(true);

  // Give slot 0 a non-zero score to confirm scores are forwarded accurately.
  sim.state[PLAYER + 0 * STRIDE + 9] = 2;

  const holder = Math.round(sim.state[H.bombHolder]);
  let expectedAliveMask = 0;
  for (let slot = 0; slot < 3; slot += 1) {
    if (((sim.state[PLAYER + slot * STRIDE + 8] ?? 0) & BOMB_FLAG_ALIVE) !== 0) {
      expectedAliveMask |= 1 << slot;
    }
  }

  const activeEv = buildBombRehydrateEvent(sim.state);
  expect(activeEv).toEqual({
    type: 'bomb:state',
    roomId: '',
    payload: {
      holderIndex: holder,
      remainingMs: Math.max(0, Math.round(sim.state[H.bombTimer] * 1000)),
      aliveMask: expectedAliveMask,
      scores: [2, 0, 0, 0, 0, 0, 0, 0],
    },
  });
  expect((expectedAliveMask & (1 << holder)) !== 0).toBe(true);
  expect(expectedAliveMask).not.toBe(0b00000111);

  // Zeroed / invalid holder state must never report a dead slot as holding the bomb.
  const invalid = new Float32Array(C.stateFloats);
  expect(buildBombRehydrateEvent(invalid)).toEqual({
    type: 'bomb:state',
    roomId: '',
    payload: {
      holderIndex: -1,
      remainingMs: 0,
      aliveMask: 0,
      scores: [0, 0, 0, 0, 0, 0, 0, 0],
    },
  });
});

test('buildBombRehydrateEvent keeps eliminated players OUT during practice break while revived pucks still move', () => {
  const sim = createBombPassSimulation();
  sim.startMatch([0, 1, 2], 42);
  const dt = 1 / 60;

  // Step through Round 1 until roundEnd.
  let stepped = 0;
  while (sim.state[H.phase] !== P.roundEnd && stepped < 60 * 90) {
    sim.step(dt);
    stepped += 1;
  }
  expect(sim.state[H.phase]).toBe(P.roundEnd);

  let winnerSlot = -1;
  for (let slot = 0; slot < 3; slot += 1) {
    if (((sim.state[PLAYER + slot * STRIDE + 8] ?? 0) & BOMB_FLAG_ALIVE) !== 0) {
      winnerSlot = slot;
    }
  }
  expect(winnerSlot).toBeGreaterThanOrEqual(0);
  const eliminatedSlot = [0, 1, 2].find((slot) => slot !== winnerSlot)!;
  const roundScores = Array.from({ length: 8 }, (_, slot) => sim.state[PLAYER + slot * STRIDE + 9] ?? 0);

  // During roundEnd, only the round survivor is marked alive in bomb:state.
  expect(buildBombRehydrateEvent(sim.state)).toEqual({
    type: 'bomb:state',
    roomId: '',
    payload: {
      holderIndex: -1,
      remainingMs: 0,
      aliveMask: 1 << winnerSlot,
      scores: roundScores,
    },
  });

  // Advance into the post-round practice break without emitting a spurious explosion.
  let prev = new Float32Array(sim.state);
  let sawBreakExplosion = false;
  while (sim.state[H.phase] !== P.practice && stepped < 60 * 95) {
    sim.step(dt);
    stepped += 1;
    const diffEvents = eventsFromHeaderDiff(prev, sim.state);
    if (diffEvents.some((ev) => ev.type === 'bomb:explosion')) sawBreakExplosion = true;
    prev = new Float32Array(sim.state);
  }
  expect(sim.state[H.phase]).toBe(P.practice);
  expect(sawBreakExplosion).toBe(false);

  // Eliminated player is revived in the arena and can move during the break.
  const baseElim = PLAYER + eliminatedSlot * STRIDE;
  const startX = sim.state[baseElim]!;
  const startY = sim.state[baseElim + 1]!;
  sim.applyInput(eliminatedSlot, 0, 127, 0);
  for (let i = 0; i < 10; i += 1) sim.step(dt);
  expect(Math.hypot(sim.state[baseElim]! - startX, sim.state[baseElim + 1]! - startY)).toBeGreaterThan(1);

  // Rehydration during the practice break still reports eliminated players as OUT until bomb:round_start.
  expect(buildBombRehydrateEvent(sim.state)).toEqual({
    type: 'bomb:state',
    roomId: '',
    payload: {
      holderIndex: -1,
      remainingMs: 0,
      aliveMask: 1 << winnerSlot,
      scores: roundScores,
    },
  });

  // Once the break ends and Round 2 countdown starts, all contenders are SAFE again with no explosion event.
  prev = new Float32Array(sim.state);
  let sawRoundStart = false;
  while (sim.state[H.phase] !== P.countdown && stepped < 60 * 125) {
    sim.step(dt);
    stepped += 1;
    const diffEvents = eventsFromHeaderDiff(prev, sim.state);
    if (diffEvents.some((ev) => ev.type === 'bomb:explosion')) sawBreakExplosion = true;
    if (diffEvents.some((ev) => ev.type === 'bomb:round_start')) sawRoundStart = true;
    prev = new Float32Array(sim.state);
  }
  expect(sim.state[H.phase]).toBe(P.countdown);
  expect(sawBreakExplosion).toBe(false);
  expect(sawRoundStart).toBe(true);
  expect(buildBombRehydrateEvent(sim.state)).toEqual({
    type: 'bomb:state',
    roomId: '',
    payload: {
      holderIndex: -1,
      remainingMs: 0,
      aliveMask: 0b00000111,
      scores: roundScores,
    },
  });
});

test('eventsFromHeaderDiff includes aliveMask on bomb:round_start excluding parked slots in sudden death', () => {
  // Round Sudden Death: slots 0 and 1 parked (no BOMB_FLAG_ALIVE), slots 2 and 3 alive.
  const prevRsd = blankState();
  prevRsd[H.phase] = P.roundEnd;
  prevRsd[H.roundFlags] = RF.roundSuddenDeath;
  setPuck(prevRsd, 0, 0, 0, 0, 0);
  setPuck(prevRsd, 1, 0, 0, 0, 0);
  setPuck(prevRsd, 2, 0, 0, BOMB_FLAG_EXPLODED, 0);
  setPuck(prevRsd, 3, 0, 0, BOMB_FLAG_EXPLODED, 0);

  const nextRsd = new Float32Array(prevRsd);
  nextRsd[H.phase] = P.countdown;
  nextRsd[H.tick] = 100;
  setPuck(nextRsd, 2, 240, 0, BOMB_FLAG_ALIVE, 0);
  setPuck(nextRsd, 3, -240, 0, BOMB_FLAG_ALIVE, 0);

  const rsdEvent = eventsFromHeaderDiff(prevRsd, nextRsd).find((ev) => ev.type === 'bomb:round_start');
  expect(rsdEvent?.payload).toMatchObject({
    suddenDeath: true,
    aliveMask: 0b00001100,
  });

  // Match Sudden Death: slot 1 parked (no BOMB_FLAG_ALIVE), slots 0 and 2 tied and alive.
  const prevMsd = blankState();
  prevMsd[H.phase] = P.roundEnd;
  prevMsd[H.roundFlags] = RF.matchSuddenDeath;
  setPuck(prevMsd, 0, 0, 0, BOMB_FLAG_ALIVE, 9);
  setPuck(prevMsd, 1, 0, 0, 0, 4);
  setPuck(prevMsd, 2, 0, 0, BOMB_FLAG_ALIVE, 9);

  const nextMsd = new Float32Array(prevMsd);
  nextMsd[H.phase] = P.countdown;
  nextMsd[H.tick] = 200;

  const msdEvent = eventsFromHeaderDiff(prevMsd, nextMsd).find((ev) => ev.type === 'bomb:round_start');
  expect(msdEvent?.payload).toMatchObject({
    suddenDeath: true,
    aliveMask: 0b00000101,
  });
});
