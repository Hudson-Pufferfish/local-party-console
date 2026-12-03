export interface ArbiterSlotLayout {
  readonly slots: number;
  readonly includeSlot: (state: Float32Array, slot: number) => boolean;
  readonly scoreAt: (state: Float32Array, slot: number) => number;
}

export function activeSlotCount(state: Float32Array, layout: ArbiterSlotLayout): number {
  let count = 0;
  for (let slot = 0; slot < layout.slots; slot += 1) {
    if (layout.includeSlot(state, slot)) count += 1;
  }
  return count;
}

export function maxSlotScore(state: Float32Array, layout: ArbiterSlotLayout): number {
  let max = 0;
  for (let slot = 0; slot < layout.slots; slot += 1) {
    if (!layout.includeSlot(state, slot)) continue;
    const score = layout.scoreAt(state, slot);
    if (score > max) max = score;
  }
  return max;
}

export function leaderSlotCount(
  state: Float32Array,
  layout: ArbiterSlotLayout,
  maxScore: number,
): number {
  if (maxScore <= 0) return 0;
  let leaders = 0;
  for (let slot = 0; slot < layout.slots; slot += 1) {
    if (!layout.includeSlot(state, slot)) continue;
    if (layout.scoreAt(state, slot) === maxScore) leaders += 1;
  }
  return leaders;
}

export function isLeaderTie(state: Float32Array, layout: ArbiterSlotLayout, target: number): boolean {
  if (target <= 0) return false;
  const max = maxSlotScore(state, layout);
  return max >= target && leaderSlotCount(state, layout, max) > 1;
}

export function hasSoleLeader(state: Float32Array, layout: ArbiterSlotLayout, target: number): boolean {
  if (target <= 0) return false;
  const max = maxSlotScore(state, layout);
  return max >= target && leaderSlotCount(state, layout, max) === 1;
}
