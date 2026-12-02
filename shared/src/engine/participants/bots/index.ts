export {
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
} from './bot-difficulty.ts';
export type {
  BotDifficulty,
  BotDifficultyRange,
  BotScoreRng,
  LevelRng,
} from './bot-difficulty.ts';
export { clampAxis } from './virtual-pad-emitter.ts';
