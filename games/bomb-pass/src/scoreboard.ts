import { PLAYER_COLORS } from '../../../shared/src/registry.ts';
import {
  BOMB_CONSTANTS as C,
  BOMB_FLAG_ALIVE,
  BOMB_FLAG_EXPLODED,
  BOMB_FLAG_SD_CONTENDER,
  BOMB_HEADER as H,
  BOMB_PLAYER_BASE as PLAYER,
  BOMB_PLAYER_STRIDE as STRIDE,
  BOMB_ROUND_FLAG as RF,
} from './constants.ts';
import {
  disambiguateTags,
  ORDINALS,
  shortTag,
  type ScorePlayerStatus,
  type ScoreRow,
  type ScoreRuleRow,
  type ScoreRules,
} from '@shared';

const SLOTS = C.maxPlayers;
const FALLBACK_COLOR = '#111111';
const ACTIVE_FLAGS = BOMB_FLAG_ALIVE | BOMB_FLAG_EXPLODED | BOMB_FLAG_SD_CONTENDER;

export type RoundStage = 'idle' | 'live' | 'final';

export interface RoundRankRow {
  readonly slot: number;
  readonly color: string;
  readonly name: string;
  readonly value: string;
  readonly place: number | null;
  readonly finalized: boolean;
  readonly preview: number | null;
  readonly status?: 'LIVE' | 'AWAY';
  readonly marker?: string;
}

export interface RoundRankingView {
  readonly stage: RoundStage;
  readonly rows: readonly RoundRankRow[];
}

const BOMB_GUIDE: readonly string[] = [
  'TOUCH A PLAYER TO PASS THE BOMB',
  'DASH, 1.5S RECHARGE',
  'THE HOLDER BLOWS UP WHEN THE FUSE ENDS',
  'LAST ONE ALIVE WINS THE ROUND',
];

export function targetScoreForCount(playerCount: number): number {
  const scaled = (playerCount - 1) * C.targetMultiplier;
  return scaled > C.minTargetScore ? scaled : C.minTargetScore;
}

export function shouldIncludeSlot(state: Float32Array, index: number): boolean {
  const base = PLAYER + index * STRIDE;
  const flags = state[base + 8] ?? 0;
  const score = state[base + 9] ?? 0;
  const x = state[base] ?? 0;
  const y = state[base + 1] ?? 0;
  return !((flags & ACTIVE_FLAGS) === 0 && score === 0 && x === 0 && y === 0);
}

export function activePlayerCount(state: Float32Array): number {
  let count = 0;
  for (let index = 0; index < SLOTS; index += 1) {
    if (!shouldIncludeSlot(state, index)) continue;
    count += 1;
  }
  return count;
}

export function targetScoreForState(state: Float32Array): number {
  return targetScoreForCount(activePlayerCount(state));
}

export function maxScoreForState(state: Float32Array): number {
  let max = 0;
  for (let index = 0; index < SLOTS; index += 1) {
    const score = state[PLAYER + index * STRIDE + 9] ?? 0;
    if (score > max) max = score;
  }
  return max;
}

export function leaderCountForState(state: Float32Array, maxScore: number): number {
  if (maxScore <= 0) return 0;
  let leaders = 0;
  for (let index = 0; index < SLOTS; index += 1) {
    const score = state[PLAYER + index * STRIDE + 9] ?? 0;
    if (score === maxScore) leaders += 1;
  }
  return leaders;
}

export function isMatchSuddenDeath(state: Float32Array, win?: number): boolean {
  if ((((state[H.roundFlags] ?? 0) | 0) & RF.matchSuddenDeath) !== 0) return true;
  const target = win ?? targetScoreForState(state);
  if (target <= 0) return false;
  const max = maxScoreForState(state);
  return max >= target && leaderCountForState(state, max) > 1;
}

export function isRoundSuddenDeath(state: Float32Array): boolean {
  return ((((state[H.roundFlags] ?? 0) | 0) & RF.roundSuddenDeath) !== 0);
}

export function isSuddenDeath(state: Float32Array, win?: number): boolean {
  return isRoundSuddenDeath(state) || isMatchSuddenDeath(state, win);
}

export function hasUniqueWinner(state: Float32Array, win?: number): boolean {
  if (isRoundSuddenDeath(state)) return false;
  const target = win ?? targetScoreForState(state);
  if (target <= 0) return false;
  const max = maxScoreForState(state);
  return max >= target && leaderCountForState(state, max) === 1;
}

export function scoreboardHeader(state: Float32Array): string {
  const count = activePlayerCount(state);
  if (count < 2) return '';
  const target = targetScoreForCount(count);
  if (isSuddenDeath(state, target)) return 'SUDDEN DEATH';
  return `THRESHOLD: ${target}`;
}

export function scoreRules(state: Float32Array): ScoreRules | null {
  const count = activePlayerCount(state);
  if (count < 2) return null;
  const target = targetScoreForCount(count);
  if (isMatchSuddenDeath(state, target)) {
    return { guide: BOMB_GUIDE, rows: [{ label: ORDINALS[0], value: '+1 PTS' }] };
  }
  const rows: ScoreRuleRow[] = [];
  for (let rank = 1; rank <= count; rank += 1) {
    rows.push({
      label: ORDINALS[rank - 1] ?? `${rank}TH`,
      value: `+${count - rank} PTS`,
    });
  }
  return { guide: BOMB_GUIDE, rows };
}

export { disambiguateTags, shortTag };
export type { ScorePlayerStatus, ScoreRow, ScoreRuleRow, ScoreRules };

export function scoreboardRows(
  state: Float32Array,
  names: readonly string[],
  players?: readonly ScorePlayerStatus[],
): ScoreRow[] {
  const tags = disambiguateTags(names);
  const rows: ScoreRow[] = [];
  for (let index = 0; index < SLOTS; index += 1) {
    if (!shouldIncludeSlot(state, index)) continue;
    const base = PLAYER + index * STRIDE;
    const score = state[base + 9] ?? 0;
    const tag = tags[index] ?? shortTag(names[index] ?? '', index);
    const player = players?.find((entry) => entry.index === index);
    if (player === undefined) {
      rows.push({
        slot: index,
        color: PLAYER_COLORS[index] ?? FALLBACK_COLOR,
        name: tag,
        score,
      });
    } else {
      rows.push({
        slot: index,
        color: PLAYER_COLORS[index] ?? FALLBACK_COLOR,
        name: tag,
        score,
        status: player.connected ? 'LIVE' : 'AWAY',
      });
    }
  }
  return rows;
}
