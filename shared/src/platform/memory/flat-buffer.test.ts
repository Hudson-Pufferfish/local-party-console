import { expect, test } from 'vitest';
import { SNAPSHOT_BYTES, SNAPSHOT_FLOATS, copySnapshotFloats } from './flat-buffer.ts';

test('the shared snapshot is 88 float32 values, 352 bytes', () => {
  expect(SNAPSHOT_FLOATS).toBe(88);
  expect(SNAPSHOT_BYTES).toBe(352);
  expect(new Float32Array(new ArrayBuffer(SNAPSHOT_BYTES)).length).toBe(SNAPSHOT_FLOATS);
});

test('copySnapshotFloats copies the first count values in place and pads a short source with 0', () => {
  const target = new Float32Array(4).fill(9);
  copySnapshotFloats(target, new Float32Array([1, 2, 3, 4, 5]), 3);
  expect(Array.from(target)).toEqual([1, 2, 3, 9]);
  copySnapshotFloats(target, new Float32Array([7]), 4);
  expect(Array.from(target)).toEqual([7, 0, 0, 0]);
});
