import { expect, test } from 'vitest';
import {
  MAX_SLOTS,
  createEmptySlots,
  firstOpenSlot,
  resolveSlotName,
  vacateSlot,
  type NamedSlot,
} from './slot-manager.ts';

test('createEmptySlots, firstOpenSlot, and vacateSlot allocate the lowest open seat and ignore bad indexes', () => {
  const slots = createEmptySlots<NamedSlot>();
  expect(slots).toHaveLength(MAX_SLOTS);
  expect(MAX_SLOTS).toBe(8);
  expect(firstOpenSlot(slots)).toBe(0);
  slots[0] = { index: 0, name: 'ADA' };
  slots[1] = { index: 1, name: 'BOB' };
  expect(firstOpenSlot(slots)).toBe(2);

  const left = vacateSlot(slots, 0);
  expect(left?.name).toBe('ADA');
  expect(slots[0]).toBeNull();
  expect(firstOpenSlot(slots)).toBe(0);
  for (const bad of [0, -1, 8, 1.5, Number.NaN]) expect(vacateSlot(slots, bad)).toBeNull();
  expect(slots[1]?.name).toBe('BOB');

  for (let i = 0; i < MAX_SLOTS; i += 1) slots[i] = { index: i, name: `P${i + 1}` };
  expect(firstOpenSlot(slots)).toBe(-1);
});

test('resolveSlotName normalizes, rejects duplicates and bad names, and lets a rejoin keep or reuse its own name', () => {
  const ada: NamedSlot = { index: 0, name: 'ADA' };
  const slots: Array<NamedSlot | null> = [ada, null, { index: 2, name: 'BOB' }];
  expect(resolveSlotName(slots, '  cy  ', null)).toEqual({ ok: true, name: 'CY' });
  expect(resolveSlotName(slots, 'bob', null)).toEqual({ ok: false, reason: 'DUPLICATE' });
  expect(resolveSlotName(slots, '   ', null)).toEqual({ ok: false, reason: 'EMPTY' });
  expect(resolveSlotName(slots, '!!!', null)).toEqual({ ok: false, reason: 'INVALID_CHARACTERS' });
  expect(resolveSlotName(slots, 'ADA!', null)).toEqual({ ok: false, reason: 'UNSUPPORTED_CHARACTERS' });
  expect(resolveSlotName(slots, '', ada)).toEqual({ ok: true, name: 'ADA' });
  expect(resolveSlotName(slots, 'ada', ada)).toEqual({ ok: true, name: 'ADA' });
  expect(resolveSlotName(slots, 'bob', ada)).toEqual({ ok: false, reason: 'DUPLICATE' });
});
