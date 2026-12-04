import { expect, test, vi } from 'vitest';
import { levelsForMask, writeHeuristic } from '../../games/sumo-dash/src/heuristic.ts';
import { createSumoSimulation } from '../../games/sumo-dash/src/simulation.ts';
import { createBotFill } from '@shared/engine/participants';
import { createSnapshotChannel, type SnapshotPort } from '@shared/engine/net';
import { SNAPSHOT_BYTES, SNAPSHOT_FLOATS } from '@shared/platform/memory';
import type { SimInstance } from '@shared/engine/contracts';
import { createHostLoop } from './host-loop.ts';

test('a human slot still receives applyInput when a bot fills another slot', () => {
  const sim = createSumoSimulation();
  const applied: number[] = [];
  const wrapped: SimInstance = {
    get state() {
      return sim.state;
    },
    applyInput(playerIndex, buttons, axisX, axisY) {
      applied.push(playerIndex);
      sim.applyInput(playerIndex, buttons, axisX, axisY);
    },
    step(dt) {
      sim.step(dt);
    },
    startMatch(slots) {
      sim.startMatch(slots);
    },
  };
  const loop = createHostLoop(wrapped, undefined, () => {}, (slot) => slot === 1);
  loop.startMatch([0, 1]);
  expect(loop.accept(0, 1, 0, 0, 127, 1000)).toBe(true);
  loop.tick(20, 1010);
  expect(applied).toContain(0);
  expect(applied).not.toContain(1);
  expect(Math.hypot(sim.state[10] ?? 0, sim.state[11] ?? 0)).toBeGreaterThan(0);
});

test('a held stick moves a human while bots fill the other slots', () => {
  const sim = createSumoSimulation();
  const mask = new Uint8Array([0, 0, 1, 1, 0, 0, 0, 0]);
  const fill = createBotFill(writeHeuristic, () => Uint8Array.from([0, 0, 25, 65, 0, 0, 0, 0]));
  fill.arm(mask, 'medium');
  const loop = createHostLoop(sim, undefined, () => {}, (slot, current) => fill.fill(slot, current));
  loop.startMatch([0, 1, 2, 3]);
  let now = 0;
  for (let step = 0; step < 400; step += 1) {
    now += 16;
    loop.accept(0, step + 1, 0, 127, 0, now);
    loop.tick(16, now);
  }
  const moved = Math.hypot((sim.state[8] ?? 0) - 240, sim.state[9] ?? 0);
  expect(moved).toBeGreaterThan(40);
});

test('two bots do not stay locked together for the whole round', () => {
  const sim = createSumoSimulation();
  const mask = new Uint8Array([1, 1, 0, 0, 0, 0, 0, 0]);
  const fill = createBotFill(writeHeuristic, () => Uint8Array.from([25, 65, 0, 0, 0, 0, 0, 0]));
  fill.arm(mask, 'hard');
  const loop = createHostLoop(sim, undefined, () => {}, (slot, current) => fill.fill(slot, current));
  loop.startMatch([0, 1]);
  let now = 0;
  for (let step = 0; step < 7500; step += 1) {
    now += 16;
    loop.tick(16, now);
  }
  const weak = sim.state[17] ?? 0;
  const strong = sim.state[27] ?? 0;
  expect(weak + strong).toBeGreaterThan(0);
  expect(strong).toBeGreaterThan(weak);
});

test('bot fill passes difficulty through levelsForMask into the host loop', () => {
  const sim = createSumoSimulation();
  const mask = new Uint8Array([0, 1, 1, 0, 0, 0, 0, 0]);
  const capturedLevels: number[] = [];
  const fill = createBotFill(
    (state, botIndex, axisX, axisY, buttons, level) => {
      if (level !== undefined && capturedLevels.length < 2) capturedLevels.push(level);
      writeHeuristic(state, botIndex, axisX, axisY, buttons, level);
    },
    (botMask, difficulty) => levelsForMask(botMask, difficulty),
  );
  fill.arm(mask, 'hard');
  const loop = createHostLoop(sim, undefined, () => {}, (slot, current) => fill.fill(slot, current));
  loop.startMatch([0, 1, 2]);
  loop.tick(16, 16);
  expect(capturedLevels).toHaveLength(2);
  expect(capturedLevels[0]).not.toBe(capturedLevels[1]);
  for (const score of capturedLevels) {
    expect(score).toBeGreaterThanOrEqual(50);
    expect(score).toBeLessThanOrEqual(70);
  }
});

test('HostLoop forwards setConnectedMask to SimInstance when implemented and is a safe no-op otherwise', () => {
  const masks: number[] = [];
  const simWithMask: SimInstance = {
    state: new Float32Array(88),
    applyInput() {},
    step() {},
    startMatch() {},
    setConnectedMask(mask: number) {
      masks.push(mask);
    },
  };
  const loopWithMask = createHostLoop(simWithMask, undefined, () => {});
  loopWithMask.setConnectedMask(0b0000_0101);
  expect(masks).toEqual([0b0000_0101]);

  const sumoLoop = createHostLoop(createSumoSimulation(), undefined, () => {});
  expect(() => sumoLoop.setConnectedMask(0b0000_0011)).not.toThrow();
});

test('createHostLoop copies optional auxState into auxSnapshot each tick and returns null when absent', () => {
  const plainSim = createSumoSimulation();
  const plainLoop = createHostLoop(plainSim, undefined, () => {});
  expect(plainLoop.auxSnapshot).toBeNull();

  const auxState = new Uint8Array(16);
  const state = new Float32Array(88);
  let steps = 0;
  const auxSim: SimInstance = {
    state,
    auxState,
    applyInput() {},
    startMatch() {
      auxState.fill(0);
      auxState[0] = 3;
    },
    step() {
      steps += 1;
      auxState[steps % 16] = (steps % 8) + 1;
    },
  };
  const auxLoop = createHostLoop(auxSim, undefined, () => {});
  expect(auxLoop.auxSnapshot).toBeInstanceOf(Uint8Array);
  expect(auxLoop.auxSnapshot?.byteLength).toBe(16);
  auxLoop.startMatch([0, 1]);
  expect(auxLoop.auxSnapshot?.[0]).toBe(3);

  const count = auxLoop.tick(16, 16);
  expect(count).toBeGreaterThan(0);
  expect(Array.from(auxLoop.auxSnapshot ?? [])).toEqual(Array.from(auxState));
  expect(auxLoop.auxSnapshot).not.toBe(auxState);
});

test('clearSeq ignores non-integer and out-of-range slots while resetting valid slots', () => {
  const loop = createHostLoop(createSumoSimulation(), undefined, () => {});
  loop.startMatch([0, 1]);

  expect(loop.accept(0, 10, 0, 0, 0, 1000)).toBe(true);
  expect(loop.accept(1, 10, 0, 0, 0, 1000)).toBe(true);

  loop.clearSeq(Number.NaN);
  loop.clearSeq(1.5);
  loop.clearSeq(-1);
  loop.clearSeq(8);

  // Older sequence numbers remain rejected when invalid clearSeq calls are ignored.
  expect(loop.accept(0, 5, 0, 0, 0, 1010)).toBe(false);
  expect(loop.accept(1, 5, 0, 0, 0, 1010)).toBe(false);

  // A valid clearSeq resets sequence tracking for that slot only.
  loop.clearSeq(0);
  expect(loop.accept(0, 5, 0, 0, 0, 1020)).toBe(true);
  expect(loop.accept(1, 5, 0, 0, 0, 1020)).toBe(false);
});

test('mirror snapshot channel accepts snapshots from a new HostLoop after a rematch in a previous game', () => {
  const fakeSim = (): SimInstance => ({
    state: new Float32Array(SNAPSHOT_FLOATS),
    applyInput() {},
    step() {},
    startMatch() {},
  });

  const ports: SnapshotPort[] = [];
  const open = (): SnapshotPort => {
    const port: SnapshotPort = {
      onmessage: null,
      postMessage(message: unknown) {
        for (const other of ports) {
          if (other !== port) other.onmessage?.({ data: message });
        }
      },
      close() {},
    };
    ports.push(port);
    return port;
  };

  const receivedEpochs: number[] = [];
  const primary = createSnapshotChannel({
    room: 'ABCD',
    snapshotBytes: SNAPSHOT_BYTES,
    isPrimary: () => true,
    onSnapshot: () => {},
    onRequest: () => {},
    open,
  });
  createSnapshotChannel({
    room: 'ABCD',
    snapshotBytes: SNAPSHOT_BYTES,
    isPrimary: () => false,
    onSnapshot: (snapshot) => receivedEpochs.push(snapshot.epoch),
    onRequest: () => {},
    open,
  });

  const publish = (epoch: number) => primary.publish({ epoch, bytes: new ArrayBuffer(SNAPSHOT_BYTES) });

  const loopA = createHostLoop(fakeSim(), undefined, () => {});
  loopA.startMatch([0, 1]);
  publish(loopA.epoch);
  loopA.startMatch([0, 1]);
  publish(loopA.epoch);
  loopA.release();

  const loopB = createHostLoop(fakeSim(), undefined, () => {});
  loopB.startMatch([0, 1]);
  publish(loopB.epoch);

  expect(receivedEpochs).toHaveLength(3);
  expect(receivedEpochs[2]).toBeGreaterThan(receivedEpochs[1]!);
});

test('mirror snapshot channel accepts snapshots after primary tab reloads and resets module state', async () => {
  const fakeSim = (): SimInstance => ({
    state: new Float32Array(SNAPSHOT_FLOATS),
    applyInput() {},
    step() {},
    startMatch() {},
  });

  const ports: SnapshotPort[] = [];
  const open = (): SnapshotPort => {
    const port: SnapshotPort = {
      onmessage: null,
      postMessage(message: unknown) {
        for (const other of ports) {
          if (other !== port) other.onmessage?.({ data: message });
        }
      },
      close() {},
    };
    ports.push(port);
    return port;
  };

  const receivedEpochs: number[] = [];
  const primary = createSnapshotChannel({
    room: 'ABCD',
    snapshotBytes: SNAPSHOT_BYTES,
    isPrimary: () => true,
    onSnapshot: () => {},
    onRequest: () => {},
    open,
  });
  createSnapshotChannel({
    room: 'ABCD',
    snapshotBytes: SNAPSHOT_BYTES,
    isPrimary: () => false,
    onSnapshot: (snapshot) => receivedEpochs.push(snapshot.epoch),
    onRequest: () => {},
    open,
  });

  const publish = (epoch: number) => primary.publish({ epoch, bytes: new ArrayBuffer(SNAPSHOT_BYTES) });

  vi.useFakeTimers();
  try {
    vi.setSystemTime(1_700_000_000_000);
    vi.resetModules();
    const { createHostLoop: createLoopBeforeReload } = await import('./host-loop.ts');
    const loopBeforeReload = createLoopBeforeReload(fakeSim(), undefined, () => {});
    loopBeforeReload.startMatch([0, 1]);
    publish(loopBeforeReload.epoch);
    loopBeforeReload.release();

    vi.setSystemTime(1_700_000_005_000);
    vi.resetModules();
    const { createHostLoop: createLoopAfterReload } = await import('./host-loop.ts');
    const loopAfterReload = createLoopAfterReload(fakeSim(), undefined, () => {});
    loopAfterReload.startMatch([0, 1]);
    publish(loopAfterReload.epoch);

    expect(receivedEpochs).toHaveLength(2);
    expect(receivedEpochs[1]).toBeGreaterThan(receivedEpochs[0]!);
  } finally {
    vi.useRealTimers();
  }
});
