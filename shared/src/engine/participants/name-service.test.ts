import { expect, test } from 'vitest';
import { generateBotName, normalizeName, validatePlayerName } from './name-service.ts';

test('normalizeName trims, uppercases, and caps at 16 characters', () => {
  expect(normalizeName('  ada  ')).toBe('ADA');
  expect(normalizeName('   ')).toBe('');
  expect(normalizeName('  abcdefghijklmnopqr  ')).toBe('ABCDEFGHIJKLMNOP');
  expect(normalizeName('a')).toBe('A');
});

test('validatePlayerName rejects empty and case-insensitive duplicate names and accepts unique names', () => {
  const players = [{ name: 'ALICE' }, { name: '  P1 ' }];

  expect(validatePlayerName('', players)).toEqual({ valid: false, reason: 'EMPTY' });
  expect(validatePlayerName('   \t\n  ', players)).toEqual({ valid: false, reason: 'EMPTY' });
  expect(validatePlayerName('ALICE', players)).toEqual({ valid: false, reason: 'DUPLICATE' });
  expect(validatePlayerName('alice', players)).toEqual({ valid: false, reason: 'DUPLICATE' });
  expect(validatePlayerName('Alice', players)).toEqual({ valid: false, reason: 'DUPLICATE' });
  expect(validatePlayerName('  ALICE  ', players)).toEqual({ valid: false, reason: 'DUPLICATE' });
  expect(validatePlayerName('p1', players)).toEqual({ valid: false, reason: 'DUPLICATE' });
  expect(validatePlayerName('BOB', players)).toEqual({ valid: true });
  expect(validatePlayerName('x', players)).toEqual({ valid: true });
});

test('validatePlayerName allows A-Z, 0-9, spaces, and . _ - with at least one letter or digit and distinguishes missing alnum from unsupported characters', () => {
  expect(validatePlayerName('Player 1', [])).toEqual({ valid: true });
  expect(validatePlayerName('  a 09  ', [])).toEqual({ valid: true });
  expect(validatePlayerName('ada-01', [])).toEqual({ valid: true });
  expect(validatePlayerName('MR.ROBOT', [])).toEqual({ valid: true });
  expect(validatePlayerName('p_1.x', [])).toEqual({ valid: true });
  expect(validatePlayerName('!!!', [])).toEqual({ valid: false, reason: 'INVALID_CHARACTERS' });
  expect(validatePlayerName('...', [])).toEqual({ valid: false, reason: 'INVALID_CHARACTERS' });
  expect(validatePlayerName('---', [])).toEqual({ valid: false, reason: 'INVALID_CHARACTERS' });
  expect(validatePlayerName('🔥', [])).toEqual({ valid: false, reason: 'INVALID_CHARACTERS' });
  expect(validatePlayerName('Sơn', [])).toEqual({ valid: false, reason: 'UNSUPPORTED_CHARACTERS' });
  expect(validatePlayerName('ada🔥', [])).toEqual({ valid: false, reason: 'UNSUPPORTED_CHARACTERS' });
  expect(validatePlayerName('ada-01!', [])).toEqual({ valid: false, reason: 'UNSUPPORTED_CHARACTERS' });
  expect(validatePlayerName('p_1 @#!', [])).toEqual({ valid: false, reason: 'UNSUPPORTED_CHARACTERS' });
  expect(validatePlayerName('a\tb', [])).toEqual({ valid: false, reason: 'UNSUPPORTED_CHARACTERS' });
  expect(validatePlayerName('   ', [])).toEqual({ valid: false, reason: 'EMPTY' });
});

test('generateBotName returns the smallest unused positive P{X} name', () => {
  expect(generateBotName([])).toBe('P1');
  expect(generateBotName(['ALICE', 'BOB'])).toBe('P1');
  expect(generateBotName(['P1'])).toBe('P2');
  expect(generateBotName(['p1', 'P2'])).toBe('P3');
  expect(generateBotName(['P1', 'P2', 'P3'])).toBe('P4');
  expect(generateBotName(['P2', 'P3'])).toBe('P1');
  expect(generateBotName(['P1', 'P3'])).toBe('P2');
});

test('names that differ only by a trailing space after the 16 char cut are duplicates', () => {
  expect(normalizeName('ABCDEFGHIJKLMNO PQ')).toBe('ABCDEFGHIJKLMNO');
  expect(validatePlayerName('ABCDEFGHIJKLMNO PQ', [{ name: 'ABCDEFGHIJKLMNO' }]).valid).toBe(false);
});
