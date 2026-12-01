export type BotDifficulty = 'easy' | 'medium' | 'hard';

export type BotDifficultyRange = readonly [number, number];

export type BotScoreRng = () => number;

export const DEFAULT_BOT_DIFFICULTY: BotDifficulty = 'medium';

export const BOT_DIFFICULTY_RANGES: Readonly<Record<BotDifficulty, BotDifficultyRange>> = {
  easy: [11, 20],
  medium: [30, 50],
  hard: [50, 70],
};

export function assignBotScores(
  count: number,
  difficulty: BotDifficulty,
  rng: BotScoreRng = Math.random,
): number[] {
  if (!Number.isFinite(count)) return [];
  const requested = Math.trunc(count);
  if (requested <= 0) return [];

  const [min, max] = BOT_DIFFICULTY_RANGES[difficulty];
  const poolSize = max - min + 1;
  if (poolSize <= 0) return [];

  const pool = new Array<number>(poolSize);
  for (let index = 0; index < poolSize; index += 1) {
    pool[index] = min + index;
  }

  const take = requested < poolSize ? requested : poolSize;
  for (let index = 0; index < take; index += 1) {
    const remaining = poolSize - index;
    const raw = rng();
    let offset = Number.isFinite(raw) ? Math.floor(raw * remaining) : 0;
    if (offset < 0) offset = 0;
    if (offset >= remaining) offset = remaining - 1;
    const pick = index + offset;
    const current = pool[index] ?? min;
    pool[index] = pool[pick] ?? min;
    pool[pick] = current;
  }

  return pool.slice(0, take);
}

export type LevelRng = BotScoreRng;

export const LEVEL_SCALE = 100;

export const DEFAULT_BOT_LEVEL = 40;

export const BOT_SLOT_COUNT = 8;

export function nerf(base: number, mult: number, share: number): number {
  return base + share * mult;
}

export function assignBotLevels(
  count: number,
  difficulty: BotDifficulty = DEFAULT_BOT_DIFFICULTY,
  rng: LevelRng = Math.random,
): readonly number[] {
  let n = Math.trunc(count);
  if (!Number.isFinite(count) || n < 0) n = 0;
  if (n > 7) n = 7;
  if (n === 0) return [];
  return assignBotScores(n, difficulty, rng);
}

export function levelsForMask(
  mask: Uint8Array,
  difficulty: BotDifficulty = DEFAULT_BOT_DIFFICULTY,
  rng: LevelRng = Math.random,
  options?: { slots?: number; defaultLevel?: number },
): Uint8Array {
  const slots = options?.slots ?? BOT_SLOT_COUNT;
  const defaultLevel = options?.defaultLevel ?? DEFAULT_BOT_LEVEL;
  let count = 0;
  const limit = mask.length < slots ? mask.length : slots;
  for (let index = 0; index < limit; index += 1) {
    if (mask[index] === 1) count += 1;
  }
  const levels = assignBotLevels(count, difficulty, rng);
  const out = new Uint8Array(slots);
  let placed = 0;
  for (let index = 0; index < limit; index += 1) {
    if (mask[index] !== 1 || placed >= levels.length) continue;
    out[index] = levels[placed] ?? defaultLevel;
    placed += 1;
  }
  return out;
}

export function clampLevel(level: number, defaultLevel: number = DEFAULT_BOT_LEVEL): number {
  if (!Number.isFinite(level)) return defaultLevel;
  let value = Math.trunc(level);
  if (value < 1) value = 1;
  if (value > LEVEL_SCALE) value = LEVEL_SCALE;
  return value;
}
