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
  type BotDifficulty,
  type BotDifficultyRange,
  type BotScoreRng,
  type LevelRng,
} from './bot-difficulty.ts';
export { clampAxis } from './engine/participants/bots/index.ts';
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
} from './engine/participants/index.ts';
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
} from './engine/participants/index.ts';
export {
  MAX_PLAYER_NAME_LENGTH,
  generateBotName,
  normalizeName,
  validatePlayerName,
  type NameRejectReason,
  type NameValidationResult,
} from './name-service.ts';
export {
  BANNER_MATCH_OVER,
  BANNER_POINT,
  BANNER_SUDDEN_DEATH,
  disambiguateTags,
  formatBreakBanner,
  formatCountdownBanner,
  formatMatchOverBanner,
  formatSuddenDeathBanner,
  formatWinsBanner,
  ORDINALS,
  scaledTargetScore,
  shortTag,
} from './engine/arbiter/index.ts';
export type {
  RoundRankRow,
  RoundRankingView,
  RoundStage,
  ScorePlayerStatus,
  ScoreRow,
  ScoreRuleRow,
  ScoreRules,
} from './engine/arbiter/index.ts';
export {
  SILENCE_MS,
  SLOT_COUNT,
  STICK_AXIS_SCALE,
  STICK_DEADZONE,
  createInputBuffer,
  createStickVec2,
  decodeStick,
  seqAccepted,
} from './engine/input/index.ts';
export type { ApplySlotInput, InputBuffer, StickVec2 } from './engine/input/index.ts';
export {
  MAX_FRAME_MS,
  MAX_SUBSTEPS,
  STEP_MS,
  STEP_SECONDS,
  createFixedStepClock,
} from './platform/clock/index.ts';
export type { FixedStepClock } from './platform/clock/index.ts';
export {
  SNAPSHOT_BYTES,
  SNAPSHOT_FLOATS,
  copySnapshotFloats,
  createEntityPool,
} from './platform/memory/index.ts';
export type { EntityPool } from './platform/memory/index.ts';
export { createFlowField2D, pointToSegmentDistSq } from './physics/2d/index.ts';
export type { FlowField2D, FlowGrid2D } from './physics/2d/index.ts';
export { createSteerVec2, steerSeek2d } from './physics/2d/steering/index.ts';
export type { SteerVec2 } from './physics/2d/steering/index.ts';
export {
  createCameraShakeRig,
  createPhaserArenaConfig,
  createPhaserArenaGame,
} from './engine/scene/index.ts';
export type {
  CameraShakeOffset,
  CameraShakeOptions,
  CameraShakeRig,
  PhaserArenaGame,
  PhaserArenaGameConfig,
  PhaserArenaShellOptions,
  PhaserBootApi,
  PhaserScaleMode,
} from './engine/scene/index.ts';
export {
  createLazyGameLoader,
  createStartGuard,
} from './engine/contracts/index.ts';
export type {
  ArenaRenderer,
  CreateLazyGameLoaderOptions,
  GameModuleEntry,
  LazyGameLoader,
  RoundRankingAdapter,
  ScreenGameRuntime,
  SimInstance,
  StartGuard,
  StartGuardOptions,
} from './engine/contracts/index.ts';
