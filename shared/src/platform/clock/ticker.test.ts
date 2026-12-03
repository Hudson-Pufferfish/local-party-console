import { afterEach, expect, test } from 'vitest';
import { createFrameTicker } from './ticker.ts';

const pending = new Map<number, (now: number) => void>();
let nextId = 0;

function installFakeFrames(): void {
  pending.clear();
  nextId = 0;
  globalThis.window = {
    requestAnimationFrame(cb: (now: number) => void): number {
      nextId += 1;
      pending.set(nextId, cb);
      return nextId;
    },
    cancelAnimationFrame(id: number): void {
      pending.delete(id);
    },
  } as unknown as Window & typeof globalThis;
}

function runFrame(now: number): void {
  const [id, cb] = [...pending.entries()][0] ?? [];
  if (id === undefined || cb === undefined) throw new Error('no frame queued');
  pending.delete(id);
  cb(now);
}

afterEach(() => {
  Reflect.deleteProperty(globalThis, 'window');
});

test('first frame reports 0 ms, later frames report the gap, and stop cancels the queued frame', () => {
  installFakeFrames();
  const deltas: number[] = [];
  const ticker = createFrameTicker((deltaMs) => {
    deltas.push(deltaMs);
  });
  ticker.start();
  ticker.start();
  expect(pending.size).toBe(1);
  runFrame(1000);
  runFrame(1016);
  runFrame(1050);
  expect(deltas).toEqual([0, 16, 34]);
  ticker.stop();
  expect(pending.size).toBe(0);
});

test('restart after stop resets the first delta to 0 ms', () => {
  installFakeFrames();
  const deltas: number[] = [];
  const ticker = createFrameTicker((deltaMs) => {
    deltas.push(deltaMs);
  });
  ticker.start();
  runFrame(1000);
  runFrame(1016);
  ticker.stop();
  ticker.start();
  runFrame(5000);
  runFrame(5020);
  expect(deltas).toEqual([0, 16, 0, 20]);
});
