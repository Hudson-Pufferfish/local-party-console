import { expect, test } from 'vitest';
import { readScreenView } from './view-router.ts';

test('readScreenView keeps the five known views and falls back to holistic for anything else', () => {
  expect(readScreenView('holistic')).toBe('holistic');
  expect(readScreenView('team-1')).toBe('team-1');
  expect(readScreenView('team-4')).toBe('team-4');
  expect(readScreenView('team-5')).toBe('holistic');
  expect(readScreenView('')).toBe('holistic');
  expect(readScreenView(null)).toBe('holistic');
});
