import { expect, test } from 'vitest';
import { seqAccepted } from './input-buffer.ts';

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
