import { expect, test } from 'vitest';
import { createIngest } from './perf-monitor.ts';

test('three input packets record one seq gap and a 10ms one-way delay', () => {
  const ingest = createIngest();
  ingest.onOffset(0, 0);
  ingest.onInput(0, 1, 4990, 4, 5000);
  ingest.onInput(0, 2, 5000, 4, 5010);
  ingest.onInput(0, 4, 5020, 4, 5030);
  ingest.onHeartbeat(0, 5040);
  const row = ingest.read(0);
  expect(row.hz).toBe(3);
  expect(row.lossPct).toBe(25);
  expect(row.netP50).toBe(10);
  expect(row.touchMs).toBe(2);
  expect(row.hasOffset).toBe(true);
  const other = ingest.read(1);
  expect(other.hasOffset).toBe(false);
  expect(other.netP50).toBeNull();
});

test('duplicate and backward seq packets do not inflate hz or pollute transit rings', () => {
  const ingest = createIngest();
  ingest.onOffset(0, 0);
  ingest.onInput(0, 5, 4990, 4, 5000);
  ingest.onInput(0, 5, 4990, 10, 5025);
  ingest.onInput(0, 4, 4980, 12, 5030);
  const row = ingest.read(0);
  expect(row.hz).toBe(1);
  expect(row.lossPct).toBe(0);
  expect(row.netP50).toBe(10);
  expect(row.netP99).toBe(10);
  expect(row.jitter).toBe(0);
  expect(row.touchMs).toBe(2);
});

test('thirty unique seqs at 33ms spacing with duplicates still report 30 hz', () => {
  const ingest = createIngest();
  ingest.onOffset(0, 0);
  for (let i = 0; i < 30; i += 1) {
    const hostNow = 5000 + i * 33;
    const phoneTs = hostNow - 5;
    ingest.onInput(0, i + 1, phoneTs, 4, hostNow);
    ingest.onInput(0, i + 1, phoneTs, 4, hostNow + 4);
  }
  const row = ingest.read(0);
  expect(row.hz).toBe(30);
  expect(row.lossPct).toBe(0);
  expect(row.netP50).toBe(5);
});

test('clearSlot resets seq tracking so a new player at seq 0 neither freezes nor reports bogus loss', () => {
  const ingest = createIngest();

  // Previous player left at seq 1500 (delta from 0 would be 64036 > 32767 -> freeze without clearSlot).
  ingest.onInput(0, 1500, 1000, 4, 1010);
  ingest.onInput(0, 1501, 1016, 4, 1026);
  ingest.clearSlot(0);
  for (let i = 0; i < 5; i += 1) {
    ingest.onInput(0, i, 2000 + i * 16, 4, 2010 + i * 16);
  }
  const slot0 = ingest.read(0);
  expect(slot0.hz).toBe(5);
  expect(slot0.lossPct).toBe(0);

  // Previous player left at seq 40000 (delta from 0 would be 25536 -> ~99.9% loss without clearSlot).
  ingest.onInput(1, 40000, 1000, 4, 1010);
  ingest.clearSlot(1);
  ingest.onInput(1, 0, 2000, 4, 2010);
  ingest.onInput(1, 1, 2016, 4, 2026);
  const slot1 = ingest.read(1);
  expect(slot1.hz).toBe(2);
  expect(slot1.lossPct).toBe(0);
});

test('clearSlot resets all slot telemetry fields to defaults, preserves other slots, and ignores invalid slots', () => {
  const ingest = createIngest();
  ingest.onOffset(0, 12);
  ingest.onTier(0, '30', true, 4);
  ingest.onLongTask(0, 7);
  ingest.setTransport(0, 'dc');
  ingest.onInput(0, 10, 1000, 16, 1050);
  ingest.onInput(0, 13, 1016, 16, 1120);

  ingest.onOffset(2, 5);
  ingest.onTier(2, '30', true, 2);
  ingest.onLongTask(2, 3);
  ingest.setTransport(2, 'ws');
  ingest.onInput(2, 10, 1000, 8, 1020);

  // Invalid or out-of-bounds slots must be ignored safely.
  ingest.clearSlot(-1);
  ingest.clearSlot(8);
  ingest.clearSlot(1.5);
  ingest.clearSlot(Number.NaN);
  expect(ingest.read(0).longTasks).toBe(7);

  ingest.clearSlot(0);
  expect(ingest.read(0)).toEqual({
    hz: 0,
    tier: '60',
    lowPower: false,
    cores: 0,
    touchMs: 0,
    netP50: null,
    netP99: null,
    jitter: 0,
    lossPct: 0,
    longTasks: 0,
    transport: 'idle',
    hasOffset: false,
  });

  // Latency ring, lastTransit, and offset must not leak into subsequent samples on slot 0.
  ingest.onInput(0, 0, 2000, 4, 2010);
  expect(ingest.read(0).netP50).toBeNull();
  ingest.onOffset(0, 0);
  ingest.onInput(0, 1, 2010, 4, 2020);
  const after = ingest.read(0);
  expect(after.netP50).toBe(10);
  expect(after.netP99).toBe(10);
  expect(after.jitter).toBe(0);

  // Other slots remain untouched.
  const slot2 = ingest.read(2);
  expect(slot2.longTasks).toBe(3);
  expect(slot2.hasOffset).toBe(true);
  expect(slot2.tier).toBe('30');
  expect(slot2.transport).toBe('ws');
});
