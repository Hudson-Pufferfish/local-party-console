import { expect, test } from 'vitest';
import {
  activeSlotCount,
  hasSoleLeader,
  isLeaderTie,
  maxSlotScore,
  soleWinnerTag,
  type ArbiterSlotLayout,
} from './match-arbiter.ts';

const LAYOUT: ArbiterSlotLayout = {
  slots: 4,
  includeSlot: (state, slot) => (state[slot * 2] ?? 0) !== 0,
  scoreAt: (state, slot) => state[slot * 2 + 1] ?? 0,
};

function snapshot(entries: ReadonlyArray<readonly [joined: number, score: number]>): Float32Array {
  const state = new Float32Array(LAYOUT.slots * 2);
  entries.forEach(([joined, score], slot) => {
    state[slot * 2] = joined;
    state[slot * 2 + 1] = score;
  });
  return state;
}

test('counts and scores only included slots, so a left player cannot hold the lead', () => {
  const state = snapshot([[1, 2], [1, 3], [0, 9], [0, 0]]);
  expect(activeSlotCount(state, LAYOUT)).toBe(2);
  expect(maxSlotScore(state, LAYOUT)).toBe(3);
  expect(hasSoleLeader(state, LAYOUT, 3)).toBe(true);
  expect(isLeaderTie(state, LAYOUT, 3)).toBe(false);
});

test('a tie at or above the target is sudden death, below the target or with no target it is neither', () => {
  const tied = snapshot([[1, 4], [1, 4], [1, 1]]);
  expect(isLeaderTie(tied, LAYOUT, 3)).toBe(true);
  expect(hasSoleLeader(tied, LAYOUT, 3)).toBe(false);
  expect(isLeaderTie(tied, LAYOUT, 5)).toBe(false);
  expect(hasSoleLeader(tied, LAYOUT, 5)).toBe(false);
  expect(isLeaderTie(tied, LAYOUT, 0)).toBe(false);
  expect(hasSoleLeader(snapshot([[1, 0], [1, 0]]), LAYOUT, 0)).toBe(false);
});

test('soleWinnerTag names the one player at or above the target and returns undefined on a tie', () => {
  const names = ['Hudson6', 'Hudson7', 'Ada'];
  expect(soleWinnerTag(snapshot([[1, 2], [1, 5], [1, 4]]), LAYOUT, names, 3)).toBe('HUDSO7');
  expect(soleWinnerTag(snapshot([[1, 5], [1, 5], [1, 4]]), LAYOUT, names, 3)).toBeUndefined();
  expect(soleWinnerTag(snapshot([[1, 2], [1, 1], [1, 0]]), LAYOUT, names, 3)).toBeUndefined();
});

test('soleWinnerTag ignores excluded slots and returns undefined when target is non-positive', () => {
  const names = ['Ada', 'Bo', 'Cy'];
  expect(soleWinnerTag(snapshot([[1, 4], [0, 9], [1, 2]]), LAYOUT, names, 3)).toBe('ADA');
  expect(soleWinnerTag(snapshot([[0, 9], [1, 2]]), LAYOUT, names, 3)).toBeUndefined();
  expect(soleWinnerTag(snapshot([[1, 4], [1, 2]]), LAYOUT, names, 0)).toBeUndefined();
  expect(soleWinnerTag(snapshot([[1, 4], [1, 2]]), LAYOUT, names, -1)).toBeUndefined();
});
