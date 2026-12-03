import { normalizeName, validatePlayerName, type NameRejectReason } from './name-service.ts';

export const MAX_SLOTS = 8;

export interface NamedSlot {
  readonly index: number;
  name: string;
}

export type SlotNameResult =
  | { readonly ok: true; readonly name: string }
  | { readonly ok: false; readonly reason: NameRejectReason };

export function createEmptySlots<S>(count: number = MAX_SLOTS): Array<S | null> {
  return Array.from({ length: count }, () => null);
}

export function firstOpenSlot(slots: readonly unknown[]): number {
  return slots.findIndex((slot) => slot === null);
}

/**
 * Normalizes and validates a join name against every other occupied slot.
 * A rejoining slot that sends an empty name keeps its current name.
 */
export function resolveSlotName<S extends NamedSlot>(
  slots: readonly (S | null)[],
  rawName: string,
  existing: S | null,
): SlotNameResult {
  const normalized = normalizeName(rawName);
  const candidate = existing !== null && normalized === '' ? existing.name : normalized;
  const others: S[] = [];
  for (const slot of slots) {
    if (slot === null || slot === existing) continue;
    others.push(slot);
  }
  const validation = validatePlayerName(candidate, others);
  if (!validation.valid) return { ok: false, reason: validation.reason };
  return { ok: true, name: candidate };
}

/** Clears an occupied slot and returns it, or returns null for a bad index or an empty slot. */
export function vacateSlot<S>(slots: Array<S | null>, index: number): S | null {
  if (!Number.isInteger(index) || index < 0 || index >= slots.length) return null;
  const slot = slots[index];
  if (slot === undefined || slot === null) return null;
  slots[index] = null;
  return slot;
}
