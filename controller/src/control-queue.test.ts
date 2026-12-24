import { expect, test } from 'vitest';
import {
  CYBER_FLAG,
  CYBER_HEADER,
  CYBER_PHASE,
  CYBER_PLAYER_OFFSET,
  CYBER_STATE_FLOATS,
} from '../../games/cyber-citadel/src/constants.ts';
import {
  createInitialCyberHudState,
  reduceCyberControl,
} from '../../games/cyber-citadel/src/controller-view.tsx';
import { buildCyberRehydrateEvents } from '../../games/cyber-citadel/src/events.ts';
import { playerBase as cyberPlayerBase } from '../../games/cyber-citadel/src/state.ts';
import {
  FUSE_BOX_CONSTANTS,
  FUSE_FLAG,
  FUSE_HEADER,
  FUSE_PHASE,
  FUSE_PLAYER_OFFSET,
} from '../../games/fuse-box/src/constants.ts';
import {
  createInitialFuseHudState,
  reduceFuseControl,
} from '../../games/fuse-box/src/controller-view.tsx';
import { buildFuseRehydrateEvents } from '../../games/fuse-box/src/events.ts';
import { packPlayerStats, playerBase as fusePlayerBase } from '../../games/fuse-box/src/state.ts';
import {
  createControlFlusher,
  createPendingControlQueue,
  type ControlMessage,
} from './control-queue.ts';

async function flushAllMicrotasks(turns = 12): Promise<void> {
  for (let i = 0; i < turns; i += 1) {
    await Promise.resolve();
  }
}

test('createPendingControlQueue preserves FIFO order, drops oldest past limit, empties on drain, and clears on clear', () => {
  const queue = createPendingControlQueue(3);
  expect(queue.size).toBe(0);
  expect(queue.drain()).toEqual([]);

  queue.enqueue({ type: 'm:1', payload: 1 });
  queue.enqueue({ type: 'm:2', payload: 2 });
  queue.enqueue({ type: 'm:3', payload: 3 });
  queue.enqueue({ type: 'm:4', payload: 4 });
  expect(queue.size).toBe(3);

  const drained = queue.drain();
  expect(drained.map((m) => m.type)).toEqual(['m:2', 'm:3', 'm:4']);
  expect(queue.size).toBe(0);
  expect(queue.drain()).toEqual([]);

  queue.enqueue({ type: 'm:5', payload: 5 });
  queue.enqueue({ type: 'm:6', payload: 6 });
  expect(queue.size).toBe(2);
  queue.clear();
  expect(queue.size).toBe(0);
  expect(queue.drain()).toEqual([]);
});

test('createControlFlusher preserves strict FIFO when live messages arrive mid-flush and aborts cleanly on stale nonce or cancel', async () => {
  const queue = createPendingControlQueue();
  const delivered: string[] = [];
  let nonce = 1;
  const flusher = createControlFlusher(queue, (msg) => {
    delivered.push(msg.type);
    // Live message arrives mid-flush right after the first queued item commits.
    if (msg.type === 'q:1') {
      flusher.route({ type: 'live:during', payload: null }, true);
    }
    // Live message arrives right after the last queued item before the trailing microtask settles.
    if (msg.type === 'live:during') {
      flusher.route({ type: 'live:tail', payload: null }, true);
    }
  });

  // While view is not ready, messages queue up instead of delivering.
  flusher.route({ type: 'q:1', payload: null }, false);
  flusher.route({ type: 'q:2', payload: null }, false);
  expect(delivered).toEqual([]);
  expect(queue.size).toBe(2);

  // Start flush at nonce 1; a live message arriving before microtask 1 also queues behind q:2.
  const expectedNonce = nonce;
  flusher.flush(() => expectedNonce === nonce);
  expect(flusher.flushing).toBe(true);
  flusher.route({ type: 'live:pre-first-step', payload: null }, true);

  await flushAllMicrotasks();
  expect(flusher.flushing).toBe(false);
  expect(delivered).toEqual(['q:1', 'q:2', 'live:pre-first-step', 'live:during', 'live:tail']);

  // Once flush finishes, live messages deliver synchronously when ready.
  flusher.route({ type: 'live:after', payload: null }, true);
  expect(delivered.at(-1)).toBe('live:after');

  // Stale nonce aborts mid-flush without delivering remaining items.
  delivered.length = 0;
  nonce = 2;
  const staleNonce = nonce;
  const scheduled: Array<() => void> = [];
  const manualFlusher = createControlFlusher(
    queue,
    (msg) => delivered.push(msg.type),
    (fn) => scheduled.push(fn),
  );
  manualFlusher.route({ type: 'stale:1', payload: null }, false);
  manualFlusher.route({ type: 'stale:2', payload: null }, false);
  manualFlusher.flush(() => staleNonce === nonce);

  scheduled.shift()?.();
  expect(delivered).toEqual(['stale:1']);
  nonce = 3;
  scheduled.shift()?.();
  expect(delivered).toEqual(['stale:1']);
  expect(manualFlusher.flushing).toBe(false);

  // Cancelling a flush and starting a newer flush does not let the old callback clear the new flush.
  delivered.length = 0;
  scheduled.length = 0;
  manualFlusher.route({ type: 'old:1', payload: null }, false);
  manualFlusher.flush(() => true);
  manualFlusher.cancel();
  queue.clear();
  manualFlusher.route({ type: 'new:1', payload: null }, false);
  manualFlusher.flush(() => true);
  while (scheduled.length > 0) {
    scheduled.shift()?.();
  }
  expect(delivered).toEqual(['new:1']);
  expect(manualFlusher.flushing).toBe(false);
});

test('replaying buildFuseRehydrateEvents(state, 1) through the pending control queue restores alive === false and place === 3', async () => {
  const state = new Float32Array(FUSE_BOX_CONSTANTS.stateFloats);
  state[FUSE_HEADER.phaseEnum] = FUSE_PHASE.active;
  const base = fusePlayerBase(1);
  state[base + FUSE_PLAYER_OFFSET.flags] = packPlayerStats(
    FUSE_FLAG.joined | FUSE_FLAG.contender,
    1,
    3,
    4,
    2,
    3,
  );

  const events = buildFuseRehydrateEvents(state, 1, 10_000);
  expect(events.map((e) => e.type)).toEqual(['pad:state', 'fuse:hud', 'fuse:state']);

  const queue = createPendingControlQueue();
  let hud = createInitialFuseHudState();
  const flusher = createControlFlusher(queue, (msg: ControlMessage) => {
    hud = reduceFuseControl(hud, msg, 1);
  });

  for (const event of events) {
    flusher.route({ type: event.type, payload: event.payload }, false);
  }
  flusher.flush(() => true);
  await flushAllMicrotasks();

  expect(hud.alive).toBe(false);
  expect(hud.outRank).toBe(3);
  expect(hud.maxBombs).toBe(3);
  expect(hud.range).toBe(4);
  expect(hud.speed).toBe(2);
});

test('replaying buildCyberRehydrateEvents(state, 0) through the pending control queue restores wave 4 and downed === true', async () => {
  const state = new Float32Array(CYBER_STATE_FLOATS);
  state[CYBER_HEADER.phaseEnum] = CYBER_PHASE.WAVE_ACTIVE;
  state[CYBER_HEADER.wave] = 4;
  const base = cyberPlayerBase(0);
  state[base + CYBER_PLAYER_OFFSET.flags] = CYBER_FLAG.JOINED | CYBER_FLAG.DOWNED;

  const events = buildCyberRehydrateEvents(state, 0, 10_000);
  expect(events.map((e) => e.type)).toEqual(['pad:state', 'cyber:wave_start', 'cyber:downed']);

  const queue = createPendingControlQueue();
  let hud = createInitialCyberHudState();
  const flusher = createControlFlusher(queue, (msg: ControlMessage) => {
    hud = reduceCyberControl(hud, msg, 0);
  });

  for (const event of events) {
    flusher.route({ type: event.type, payload: event.payload }, false);
  }
  flusher.flush(() => true);
  await flushAllMicrotasks();

  expect(hud.wave).toBe(4);
  expect(hud.downed).toBe(true);
});
