import { expect, test } from 'vitest';
import { shouldOpenStatusModalOnRelease } from './modal-press.ts';

test('unmount release while a game view is active does not open the status modal', () => {
  expect(shouldOpenStatusModalOnRelease(false, null)).toBe(true);
  expect(shouldOpenStatusModalOnRelease(true, null)).toBe(false);
  expect(shouldOpenStatusModalOnRelease(false, () => null)).toBe(false);
});
