export {
  BOT_DIFFICULTY_RANGES,
  DEFAULT_BOT_DIFFICULTY,
  assignBotScores,
  type BotDifficulty,
  type BotDifficultyRange,
  type BotScoreRng,
} from './bot-difficulty.ts';
export {
  MAX_PLAYER_NAME_LENGTH,
  generateBotName,
  normalizeName,
  validatePlayerName,
  type NameRejectReason,
  type NameValidationResult,
} from './name-service.ts';
export { ORDINALS, shortTag } from './engine/arbiter/scoreboard.ts';
export type {
  ScorePlayerStatus,
  ScoreRow,
  ScoreRuleRow,
  ScoreRules,
} from './engine/arbiter/scoreboard.ts';
