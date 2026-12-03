import { expect, test } from 'vitest';
import { PLAYER_COLORS } from '../../ui/player-colors.ts';
import type { ArbiterSlotLayout } from './match-arbiter.ts';
import {
  buildScoreboardRows,
  disambiguateTags,
  ORDINALS,
  placementScoreRules,
  shortTag,
  thresholdHeader,
  type ScoreRow,
} from './scoreboard.ts';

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

test('disambiguateTags resolves colliding 6-char prefixes, strict prefixes, and multi-way splits', () => {
  expect(disambiguateTags([])).toEqual([]);
  expect(disambiguateTags(['Hudson', 'Ada', 'Beau'])).toEqual(['HUDSON', 'ADA', 'BEAU']);
  expect(disambiguateTags(['Hudson6', 'Hudson7'])).toEqual(['HUDSO6', 'HUDSO7']);
  expect(disambiguateTags(['Alexander', 'Alexandra'])).toEqual(['ALEXAE', 'ALEXAR']);
  expect(disambiguateTags(['Alexander', 'Alexandra', 'Alexandria'])).toEqual(['ALEXAE', 'ALEXAA', 'ALEXAI']);
  expect(disambiguateTags(['Hudson', 'Hudson2'])).toEqual(['HUDSON', 'HUDSO2']);
  expect(disambiguateTags(['ALICE B', 'ALICE C'])).toEqual(['ALICEB', 'ALICEC']);
  expect(disambiguateTags(['Hudson', 'Hudson A'])).toEqual(['HUDSON', 'HUDSOA']);
});

test('disambiguateTags handles secondary, identical, short-tag, and adversarial collisions uniquely', () => {
  expect(disambiguateTags(['HUDSON6', 'HUDSON7', 'HUDSO6'])).toEqual(['HUDS-1', 'HUDSO7', 'HUDSO6']);
  expect(disambiguateTags(['Hudson', 'Hudson'])).toEqual(['HUDS-1', 'HUDS-2']);
  expect(disambiguateTags(['P2', ''])).toEqual(['P2', 'P2-2']);
  expect(disambiguateTags(['P2', '!!!!!!!'])).toEqual(['P2-1', 'P2-2']);

  const adversarial = disambiguateTags(['Hudson', 'Hudson', 'HUDS-1', 'HUDS-2']);
  expect(adversarial[2]).toBe('HUDS-1');
  expect(adversarial[3]).toBe('HUDS-2');
  expect(new Set(adversarial).size).toBe(4);
  for (const tag of adversarial) {
    expect(tag.length).toBeGreaterThan(0);
    expect(tag.length).toBeLessThanOrEqual(6);
  }
});

test('disambiguateTags keeps occupied tags intact across 8-slot padded rosters with vacant seats', () => {
  const assertPaddedRoster = (
    names: readonly string[],
    expectedOccupied: ReadonlyArray<readonly [number, string]>,
  ): void => {
    const tags = disambiguateTags(names);
    expect(tags).toHaveLength(8);
    for (const [slot, expected] of expectedOccupied) {
      expect(tags[slot]).toBe(expected);
    }
    expect(new Set(tags).size).toBe(8);
    for (const tag of tags) {
      expect(tag.length).toBeGreaterThan(0);
      expect(tag.length).toBeLessThanOrEqual(6);
    }
  };

  assertPaddedRoster(['P3', 'ADA', '', '', '', '', '', ''], [
    [0, 'P3'],
    [1, 'ADA'],
  ]);
  assertPaddedRoster(['P4', 'P5', 'P6', '', '', '', '', ''], [
    [0, 'P4'],
    [1, 'P5'],
    [2, 'P6'],
  ]);
  assertPaddedRoster(['ADA', '', 'P2', '', '', '', '', ''], [
    [0, 'ADA'],
    [2, 'P2'],
  ]);
  assertPaddedRoster(['Hudson6', 'Hudson7', '', '', '', '', '', ''], [
    [0, 'HUDSO6'],
    [1, 'HUDSO7'],
  ]);
});

test('shortTag accepts optional allNames for roster-aware disambiguation without breaking standalone calls', () => {
  expect(shortTag('Hudson', 0)).toBe('HUDSON');
  expect(shortTag('Hudson', 0, [])).toBe('HUDSON');
  expect(shortTag('Hudson7', 1, ['Hudson6', 'Hudson7'])).toBe('HUDSO7');
  expect(shortTag('Hudson6', 0, ['Hudson6', 'Hudson7'])).toBe('HUDSO6');
  expect(shortTag('Ada', 4, ['Hudson6', 'Hudson7'])).toBe('ADA');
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

test('threshold header and placement rules hide below 2 players and collapse to +1 PTS in sudden death', () => {
  const guide = ['LAST ONE IN WINS THE ROUND'];
  expect(thresholdHeader(1, 3, false)).toBe('');
  expect(thresholdHeader(3, 4, false)).toBe('THRESHOLD: 4');
  expect(thresholdHeader(3, 4, true)).toBe('SUDDEN DEATH');
  expect(placementScoreRules(1, guide, false)).toBeNull();
  expect(placementScoreRules(3, guide, false)).toEqual({
    guide,
    rows: [
      { label: '1ST', value: '+2 PTS' },
      { label: '2ND', value: '+1 PTS' },
      { label: '3RD', value: '+0 PTS' },
    ],
  });
  expect(placementScoreRules(3, guide, true)).toEqual({ guide, rows: [{ label: '1ST', value: '+1 PTS' }] });
});

test('buildScoreboardRows skips empty seats, keeps slot colors, and marks AWAY only when statuses are given', () => {
  const layout: ArbiterSlotLayout = {
    slots: 3,
    includeSlot: (state, slot) => (state[slot * 2] ?? 0) !== 0,
    scoreAt: (state, slot) => state[slot * 2 + 1] ?? 0,
  };
  const state = new Float32Array([1, 4, 0, 0, 1, 2]);
  const names = ['Hudson', '', 'Ada'];
  expect(buildScoreboardRows(state, layout, names)).toStrictEqual([
    { slot: 0, color: PLAYER_COLORS[0], name: 'HUDSON', score: 4 },
    { slot: 2, color: PLAYER_COLORS[2], name: 'ADA', score: 2 },
  ]);
  const players = [{ index: 0, connected: true }, { index: 2, connected: false }];
  expect(buildScoreboardRows(state, layout, names, players).map((row) => row.status)).toEqual(['LIVE', 'AWAY']);
});
