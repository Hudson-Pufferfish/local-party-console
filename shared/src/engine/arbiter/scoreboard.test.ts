import { expect, test } from 'vitest';
import { ORDINALS, shortTag, type ScoreRow } from './scoreboard.ts';

test('shortTag preserves printable ASCII up to 6 chars, uppercased, trimming trailing space', () => {
  expect(shortTag('ADA-01!', 0)).toBe('ADA-01');
  expect(shortTag('ada-01!', 0)).toBe('ADA-01');
  expect(shortTag('MR.ROBOT', 0)).toBe('MR.ROB');
  expect(shortTag('Hudson Nguyen', 0)).toBe('HUDSON');
  expect(shortTag('Hudson123', 0)).toBe('HUDSON');
  expect(shortTag('ALICE B', 0)).toBe('ALICE');
  expect(shortTag('abcdefg', 1)).toBe('ABCDEF');
  expect(shortTag('p1', 4)).toBe('P1');
});

test('shortTag falls back to P{slot+1} when no letters or digits exist', () => {
  expect(shortTag('!!!', 2)).toBe('P3');
  expect(shortTag('  ', 2)).toBe('P3');
  expect(shortTag('', 0)).toBe('P1');
  expect(shortTag('--', 7)).toBe('P8');
});

test('ORDINALS lists 1ST through 8TH', () => {
  expect(ORDINALS).toEqual(['1ST', '2ND', '3RD', '4TH', '5TH', '6TH', '7TH', '8TH']);
});

test('ScoreRow accepts a numeric score and a string score with an optional ratio', () => {
  const numeric: ScoreRow = {
    slot: 0,
    color: '#FF4D00',
    name: 'HUDSON',
    score: 4,
    status: 'LIVE',
  };
  const labeled: ScoreRow = {
    slot: 1,
    color: '#00C853',
    name: 'ADA',
    score: 'DOWN',
    ratio: 0.5,
    status: 'AWAY',
  };
  expect(numeric.score).toBe(4);
  expect(labeled.score).toBe('DOWN');
  expect(labeled.ratio).toBe(0.5);
});
