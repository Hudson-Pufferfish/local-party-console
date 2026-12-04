import { expect, test } from 'vitest';
import { SILENCE_MS, createInputBuffer, seqAccepted } from './input-buffer.ts';

test('a null last sequence always accepts, including 0 and 0xffff', () => {
  expect(seqAccepted(null, 0)).toBe(true);
  expect(seqAccepted(null, 1)).toBe(true);
  expect(seqAccepted(null, 0xffff)).toBe(true);
});

test('a normal increment is accepted', () => {
  expect(seqAccepted(0, 1)).toBe(true);
  expect(seqAccepted(5, 6)).toBe(true);
  expect(seqAccepted(1000, 1001)).toBe(true);
});

test('a duplicate or same sequence is rejected', () => {
  expect(seqAccepted(0, 0)).toBe(false);
  expect(seqAccepted(10, 10)).toBe(false);
  expect(seqAccepted(0xffff, 0xffff)).toBe(false);
});

test('an out-of-order older sequence is rejected', () => {
  expect(seqAccepted(10, 9)).toBe(false);
  expect(seqAccepted(1, 0)).toBe(false);
  expect(seqAccepted(0xffff, 0xfffe)).toBe(false);
});

test('16-bit wraparound from 0xffff to 0x0000 and from 0xfffe to 0x0001 is accepted', () => {
  expect(seqAccepted(0xffff, 0x0000)).toBe(true);
  expect(seqAccepted(0xfffe, 0x0001)).toBe(true);
  expect(seqAccepted(0xffff, 0x0001)).toBe(true);
  expect(seqAccepted(0xfffe, 0x0000)).toBe(true);
});

test('the half-space boundary accepts delta 0x7fff and rejects delta 0x8000', () => {
  expect(seqAccepted(0, 0x7fff)).toBe(true);
  expect(seqAccepted(0, 0x8000)).toBe(false);
  expect(seqAccepted(1, 1 + 0x7fff)).toBe(true);
  expect(seqAccepted(1, 1 + 0x8000)).toBe(false);
  expect(seqAccepted(0xffff, 0x7ffe)).toBe(true);
  expect(seqAccepted(0xffff, 0x7fff)).toBe(false);
});

test('non-monotonic jumps inside the forward window are accepted, and backward or half-space-or-larger jumps are rejected', () => {
  expect(seqAccepted(10, 20)).toBe(true);
  expect(seqAccepted(10, 10 + 0x7fff)).toBe(true);
  expect(seqAccepted(20, 10)).toBe(false);
  expect(seqAccepted(10, 10 + 0x8000)).toBe(false);
  expect(seqAccepted(0, 0xffff)).toBe(false);
});

function collectApply(buffer: ReturnType<typeof createInputBuffer>, slot: number, now: number) {
  const applied: Array<{ slot: number; buttons: number; axisX: number; axisY: number }> = [];
  buffer.applySlot(slot, now, (appliedSlot, buttons, axisX, axisY) => {
    applied.push({ slot: appliedSlot, buttons, axisX, axisY });
  });
  return applied;
}

test('accept rejects non-integer and out-of-range slots and accepts a first packet', () => {
  const buffer = createInputBuffer();
  expect(buffer.accept(1.5, 1, 0, 0, 0, 1000)).toBe(false);
  expect(buffer.accept(-1, 1, 0, 0, 0, 1000)).toBe(false);
  expect(buffer.accept(8, 1, 0, 0, 0, 1000)).toBe(false);
  expect(buffer.accept(0, 1, 0, 0, 0, 1000)).toBe(true);
  expect(buffer.accept(0, 1, 0, 0, 0, 1010)).toBe(false);
  expect(buffer.accept(0, 2, 0, 0, 0, 1010)).toBe(true);
});

test('the first accepted packet is a baseline and does not create a phantom toggle press', () => {
  const buffer = createInputBuffer();
  // Phone retained Toggle=1, Held=0 from a previous match (byte 0x10).
  expect(buffer.accept(0, 100, 0x10, 0, 0, 2000)).toBe(true);
  const first = collectApply(buffer, 0, 2016);
  expect(first).toEqual([{ slot: 0, buttons: 0, axisX: 0, axisY: 0 }]);

  // A real Button 0 tap in the new match flips toggle 1->0 and sets Held=1 (byte 0x01).
  expect(buffer.accept(0, 101, 0x01, 0, 0, 2032)).toBe(true);
  const tapped = collectApply(buffer, 0, 2048);
  expect(tapped.some((row) => row.slot === 0 && (row.buttons & 1) === 1)).toBe(true);
});

test('clearSeq ignores invalid slots, and a valid clearSeq restores the first-packet baseline', () => {
  const buffer = createInputBuffer();
  expect(buffer.accept(0, 10, 0, 0, 0, 1000)).toBe(true);
  expect(buffer.accept(1, 10, 0, 0, 0, 1000)).toBe(true);

  buffer.clearSeq(Number.NaN);
  buffer.clearSeq(1.5);
  buffer.clearSeq(-1);
  buffer.clearSeq(8);
  expect(buffer.accept(0, 5, 0, 0, 0, 1010)).toBe(false);
  expect(buffer.accept(1, 5, 0, 0, 0, 1010)).toBe(false);

  buffer.clearSeq(0);
  expect(buffer.accept(0, 5, 0x10, 0, 0, 1020)).toBe(true);
  expect(buffer.accept(1, 5, 0, 0, 0, 1020)).toBe(false);

  // After clearSeq, a first packet with leftover Toggle=1 / Held=0 is a baseline, not a press.
  const afterRejoin = collectApply(buffer, 0, 1036);
  expect(afterRejoin).toEqual([{ slot: 0, buttons: 0, axisX: 0, axisY: 0 }]);
});

test('toggle flips latch a tap even when the press packet was dropped and held is already 0', () => {
  const buffer = createInputBuffer();
  expect(buffer.accept(0, 1, 0x00, 0, 0, 1000)).toBe(true);
  // Dropped press packet would have been 0x22 (held bit 1 and toggle bit 1).
  // The release packet arrives with Toggle still 1 and Held 0 (byte 0x20).
  expect(buffer.accept(0, 3, 0x20, 0, 0, 1032)).toBe(true);
  const first = collectApply(buffer, 0, 1040);
  expect(first.some((row) => row.slot === 0 && (row.buttons & (1 << 1)) !== 0)).toBe(true);
  const second = collectApply(buffer, 0, 1056);
  expect(second.every((row) => row.slot === 0 && (row.buttons & (1 << 1)) === 0)).toBe(true);
});

test('direct 0->1 rising edges on held bits are latched without a toggle change', () => {
  const buffer = createInputBuffer();
  expect(buffer.accept(0, 1, 0x00, 0, 0, 1000)).toBe(true);
  // Held bit 0 goes 0->1, toggles stay 0 (byte 0x01).
  expect(buffer.accept(0, 2, 0x01, 12, -3, 1016)).toBe(true);
  const applied = collectApply(buffer, 0, 1020);
  expect(applied).toEqual([{ slot: 0, buttons: 0x01, axisX: 12, axisY: -3 }]);
});

test('simultaneous toggle flips latch buttons 0, 2, and 3 independently', () => {
  const buffer = createInputBuffer();
  expect(buffer.accept(0, 1, 0x00, 0, 0, 1000)).toBe(true);
  expect(buffer.accept(0, 2, 0xd0, 0, 0, 1016)).toBe(true);
  const applied = collectApply(buffer, 0, 1020);
  expect(applied.some((row) => row.slot === 0 && (row.buttons & 0b1101) === 0b1101)).toBe(true);
});

test('a fresh slot with no packets is treated as silent and applies zeroes', () => {
  const buffer = createInputBuffer();
  const applied = collectApply(buffer, 0, 50);
  expect(applied).toEqual([{ slot: 0, buttons: 0, axisX: 0, axisY: 0 }]);
});

test('silence at SILENCE_MS with a latched edge applies lastButtons|latch, then consumes the latch', () => {
  const buffer = createInputBuffer();
  expect(buffer.accept(0, 1, 0x00, 0, 0, 1000)).toBe(true);
  expect(buffer.accept(0, 2, 0x11, 40, -20, 1010)).toBe(true);
  const silent = collectApply(buffer, 0, 1010 + SILENCE_MS);
  expect(silent).toEqual([{ slot: 0, buttons: 0x01, axisX: 40, axisY: -20 }]);
  const after = collectApply(buffer, 0, 1010 + SILENCE_MS + 16);
  expect(after).toEqual([{ slot: 0, buttons: 0, axisX: 0, axisY: 0 }]);
});

test('silence without a latch applies zeroes and maskHold suppresses the stale held bit until release', () => {
  const buffer = createInputBuffer();
  expect(buffer.accept(0, 1, 0x00, 0, 0, 1000)).toBe(true);
  expect(buffer.accept(0, 2, 0x01, 15, 25, 1010)).toBe(true);
  // Consume the rising-edge latch on a live tick first.
  const live = collectApply(buffer, 0, 1020);
  expect(live).toEqual([{ slot: 0, buttons: 0x01, axisX: 15, axisY: 25 }]);
  // Now the packet is stale, no leftover latch: silence zeroes the slot and records maskHold.
  const silent = collectApply(buffer, 0, 1010 + SILENCE_MS);
  expect(silent).toEqual([{ slot: 0, buttons: 0, axisX: 0, axisY: 0 }]);
  // A later live packet still holding bit 0 must not re-apply that held bit.
  expect(buffer.accept(0, 3, 0x01, 15, 25, 1120)).toBe(true);
  const masked = collectApply(buffer, 0, 1124);
  expect(masked).toEqual([{ slot: 0, buttons: 0, axisX: 15, axisY: 25 }]);
  // Releasing the button clears maskHold; a subsequent press can fire again.
  expect(buffer.accept(0, 4, 0x00, 0, 0, 1140)).toBe(true);
  expect(buffer.accept(0, 5, 0x11, 0, 0, 1156)).toBe(true);
  const retriggered = collectApply(buffer, 0, 1160);
  expect(retriggered.some((row) => row.slot === 0 && (row.buttons & 1) === 1)).toBe(true);
});

test('reset restores first-packet baseline and clears latch, axes, and silence state', () => {
  const buffer = createInputBuffer();
  expect(buffer.accept(0, 10, 0x11, 30, 40, 1000)).toBe(true);
  collectApply(buffer, 0, 1010);
  buffer.reset();
  // After reset, seq 5 would have been older; it is accepted as a first packet.
  expect(buffer.accept(0, 5, 0x10, 0, 0, 2000)).toBe(true);
  const applied = collectApply(buffer, 0, 2016);
  expect(applied).toEqual([{ slot: 0, buttons: 0, axisX: 0, axisY: 0 }]);
});

test('slots are independent: latch and sequence state do not leak across slots', () => {
  const buffer = createInputBuffer();
  expect(buffer.accept(0, 1, 0x00, 0, 0, 1000)).toBe(true);
  expect(buffer.accept(1, 1, 0x00, 0, 0, 1000)).toBe(true);
  expect(buffer.accept(0, 2, 0x11, 10, 0, 1016)).toBe(true);
  const slot0 = collectApply(buffer, 0, 1020);
  const slot1 = collectApply(buffer, 1, 1020);
  expect(slot0.some((row) => row.slot === 0 && (row.buttons & 1) === 1)).toBe(true);
  expect(slot1).toEqual([{ slot: 1, buttons: 0, axisX: 0, axisY: 0 }]);
  expect(buffer.accept(1, 2, 0, 0, 0, 1032)).toBe(true);
  expect(buffer.accept(0, 1, 0, 0, 0, 1032)).toBe(false);
});

test('accept rejects out-of-order older sequences (seq < lastSeq) as well as duplicates', () => {
  const buffer = createInputBuffer();
  expect(buffer.accept(0, 10, 0, 0, 0, 1000)).toBe(true);
  expect(buffer.accept(0, 10, 0, 0, 0, 1005)).toBe(false); // duplicate
  expect(buffer.accept(0, 9, 0, 0, 0, 1010)).toBe(false); // out-of-order older
  expect(buffer.accept(0, 0, 0, 0, 0, 1015)).toBe(false); // much older (not 16-bit wraparound)
  expect(buffer.accept(0, 11, 0, 0, 0, 1020)).toBe(true);
});
