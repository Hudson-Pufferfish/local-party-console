import { expect, test } from 'vitest';
import {
  BOT_DIFFICULTY_RANGES,
  BOT_SLOT_COUNT,
  DEFAULT_BOT_DIFFICULTY,
  DEFAULT_BOT_LEVEL,
  LEVEL_SCALE,
  assignBotLevels,
  assignBotScores,
  clampLevel,
  levelsForMask,
  nerf,
  type BotDifficulty,
} from './bot-difficulty.ts';

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

test('LEVEL_SCALE is 100, DEFAULT_BOT_LEVEL is 40, BOT_SLOT_COUNT is 8, and nerf is base + share * mult', () => {
  expect(LEVEL_SCALE).toBe(100);
  expect(DEFAULT_BOT_LEVEL).toBe(40);
  expect(BOT_SLOT_COUNT).toBe(8);
  expect(nerf(0.32, 0.58, 0)).toBeCloseTo(0.32);
  expect(nerf(0.32, 0.58, 0.5)).toBeCloseTo(0.61);
  expect(nerf(0.24, -0.22, 0.5)).toBeCloseTo(0.13);
});

test('assignBotLevels caps at 7, rejects non-positive counts, and is deterministic with a seeded rng', () => {
  expect(assignBotLevels(0, 'easy', mulberry32(1))).toEqual([]);
  expect(assignBotLevels(-4, 'hard', mulberry32(1))).toEqual([]);
  expect(assignBotLevels(Number.NaN, 'easy', mulberry32(1))).toEqual([]);
  const first = assignBotLevels(3, 'medium', mulberry32(11));
  const again = assignBotLevels(3, 'medium', mulberry32(11));
  expect(again).toEqual(first);
  expect(first).toHaveLength(3);
  expect(assignBotLevels(3, 'medium', mulberry32(99))).not.toEqual(first);
  expect(assignBotLevels(25, 'easy', mulberry32(7))).toHaveLength(7);
});

test('levelsForMask writes distinct band scores into masked slots and leaves others at 0', () => {
  const mask = new Uint8Array([1, 0, 1, 0, 1, 0, 0, 0]);
  const easy = levelsForMask(mask, 'easy', mulberry32(3));
  expect(easy).toHaveLength(8);
  const placed = [easy[0], easy[2], easy[4]];
  expect(placed.every((level) => level !== undefined && level >= 11 && level <= 20)).toBe(true);
  expect(new Set(placed).size).toBe(3);
  expect([easy[1], easy[3], easy[5], easy[6], easy[7]]).toEqual([0, 0, 0, 0, 0]);

  const defaulted = levelsForMask(new Uint8Array([1, 1]));
  expect(defaulted).toHaveLength(8);
  expect(defaulted[0]).toBeGreaterThanOrEqual(30);
  expect(defaulted[0]).toBeLessThanOrEqual(50);
  expect(defaulted[1]).toBeGreaterThanOrEqual(30);
  expect(defaulted[1]).toBeLessThanOrEqual(50);
  expect(defaulted[0]).not.toBe(defaulted[1]);
});

test('levelsForMask honors optional slots and defaultLevel, and clampLevel bounds to 1..100', () => {
  const mask = new Uint8Array([1, 1, 1]);
  const custom = levelsForMask(mask, 'easy', () => Number.NaN, { slots: 3, defaultLevel: 12 });
  expect(custom).toHaveLength(3);
  expect(clampLevel(Number.NaN)).toBe(40);
  expect(clampLevel(Number.NaN, 12)).toBe(12);
  expect(clampLevel(0)).toBe(1);
  expect(clampLevel(150)).toBe(100);
  expect(clampLevel(40.9)).toBe(40);
});

const DIFFICULTIES: readonly BotDifficulty[] = ['easy', 'medium', 'hard'];

test('exports default difficulty and inclusive /100 ranges', () => {
  expect(DEFAULT_BOT_DIFFICULTY).toBe('medium');
  expect(BOT_DIFFICULTY_RANGES).toEqual({
    easy: [11, 20],
    medium: [30, 50],
    hard: [50, 70],
  });
});

test('assignBotScores returns strictly distinct in-range integers for 1..7 bots across all difficulties', () => {
  for (const difficulty of DIFFICULTIES) {
    const [min, max] = BOT_DIFFICULTY_RANGES[difficulty];
    for (let count = 1; count <= 7; count += 1) {
      for (let seed = 1; seed <= 5; seed += 1) {
        const scores = assignBotScores(count, difficulty, mulberry32(seed * 31 + count));
        expect(scores).toHaveLength(count);
        expect(new Set(scores).size).toBe(count);
        for (const score of scores) {
          expect(Number.isInteger(score)).toBe(true);
          expect(score).toBeGreaterThanOrEqual(min);
          expect(score).toBeLessThanOrEqual(max);
        }
      }
    }
  }
});

test('assignBotScores is deterministic with a seeded rng and handles edge counts cleanly', () => {
  const first = assignBotScores(5, 'easy', mulberry32(42));
  const again = assignBotScores(5, 'easy', mulberry32(42));
  expect(again).toEqual(first);
  expect(assignBotScores(5, 'easy', mulberry32(99))).not.toEqual(first);

  expect(assignBotScores(0, 'medium', mulberry32(1))).toEqual([]);
  expect(assignBotScores(-4, 'hard', mulberry32(1))).toEqual([]);
  expect(assignBotScores(Number.NaN, 'easy', mulberry32(1))).toEqual([]);

  // Asking for more than the pool size caps cleanly at all distinct pool values.
  const fullEasy = assignBotScores(25, 'easy', mulberry32(7));
  expect(fullEasy).toHaveLength(10);
  expect(fullEasy.slice().sort((a, b) => a - b)).toEqual([
    11, 12, 13, 14, 15, 16, 17, 18, 19, 20,
  ]);

  // Out-of-bounds rng outputs stay safe, in-range, and strictly distinct.
  for (const edgeRng of [() => -1, () => 1, () => Number.NaN]) {
    const edge = assignBotScores(3, 'easy', edgeRng);
    expect(edge).toHaveLength(3);
    expect(new Set(edge).size).toBe(3);
    for (const score of edge) {
      expect(score).toBeGreaterThanOrEqual(11);
      expect(score).toBeLessThanOrEqual(20);
    }
  }
});
