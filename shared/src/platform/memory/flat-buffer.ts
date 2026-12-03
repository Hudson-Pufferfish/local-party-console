export const SNAPSHOT_FLOATS = 88;
export const SNAPSHOT_BYTES = SNAPSHOT_FLOATS * Float32Array.BYTES_PER_ELEMENT;

export function copySnapshotFloats(
  target: Float32Array,
  source: ArrayLike<number>,
  count: number = SNAPSHOT_FLOATS,
): void {
  for (let index = 0; index < count; index += 1) {
    target[index] = source[index] ?? 0;
  }
}
