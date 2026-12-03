export {
  NOTICE_NO_HUMAN,
  NOTICE_OVER_CAP,
  botMaskAfterHumanLeave,
  clampBotCount,
  createBotFill,
  createBotLobby,
  lockBotCount,
  nextBotCount,
  nextBotDifficulty,
  rosterForStart,
  startBlockReason,
  startNotice,
  unlockBotCount,
} from './bot-fill.ts';
export type {
  BotFill,
  BotFillSim,
  BotLevels,
  BotLobbyState,
  BotRoster,
  NextBotCountInput,
  StandbyBotLevel,
  StartBlock,
  WriteBotInput,
} from './bot-fill.ts';
export {
  BOT_DIFFICULTY_RANGES,
  BOT_SLOT_COUNT,
  DEFAULT_BOT_DIFFICULTY,
  DEFAULT_BOT_LEVEL,
  LEVEL_SCALE,
  assignBotLevels,
  assignBotScores,
  clampAxis,
  clampLevel,
  levelsForMask,
  nerf,
} from './bots/index.ts';
export type {
  BotDifficulty,
  BotDifficultyRange,
  BotScoreRng,
  LevelRng,
} from './bots/index.ts';
export {
  MAX_PLAYER_NAME_LENGTH,
  generateBotName,
  normalizeName,
  validatePlayerName,
} from './name-service.ts';
export type {
  NameRejectReason,
  NameValidationResult,
} from './name-service.ts';
export {
  MAX_SLOTS,
  createEmptySlots,
  firstOpenSlot,
  resolveSlotName,
  vacateSlot,
} from './slot-manager.ts';
export type { NamedSlot, SlotNameResult } from './slot-manager.ts';
