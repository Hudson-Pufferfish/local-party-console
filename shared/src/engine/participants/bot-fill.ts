import {
  DEFAULT_BOT_DIFFICULTY,
  type BotDifficulty,
} from './bots/index.ts';
import { shortTag } from '../arbiter/index.ts';
import { generateBotName, normalizeName } from '../../name-service.ts';
import type { PlayerSlot } from '../contracts/index.ts';

export const NOTICE_OVER_CAP = 'exceed max — modify bot count';
export const NOTICE_NO_HUMAN = 'need minimum one real player';

const MASK_LEN = 8;

export type BotLobbyState = { botCount: number; difficulty: BotDifficulty; locked: boolean };
export type StartBlock = 'no-human' | 'below-min' | 'over-cap';

export interface BotRoster {
  slots: number[];
  botMask: Uint8Array;
  botNames: string[];
}

export function createBotLobby(): BotLobbyState {
  return { botCount: 0, difficulty: DEFAULT_BOT_DIFFICULTY, locked: false };
}

export function lockBotCount(state: BotLobbyState): BotLobbyState {
  if (state.locked) return state;
  return { botCount: state.botCount, difficulty: state.difficulty, locked: true };
}

export function unlockBotCount(state: BotLobbyState): BotLobbyState {
  if (!state.locked) return state;
  return { botCount: state.botCount, difficulty: state.difficulty, locked: false };
}

export function nextBotDifficulty(
  state: BotLobbyState,
  difficulty: BotDifficulty,
  supportsBots: boolean,
): BotLobbyState {
  if (state.locked || !supportsBots || state.difficulty === difficulty) return state;
  return { botCount: state.botCount, difficulty, locked: false };
}

export function clampBotCount(requested: number, occupied: number, maxPlayers: number): number {
  const seats = Math.max(0, maxPlayers - Math.max(0, occupied));
  if (!Number.isFinite(requested)) return 0;
  let value = Math.trunc(requested);
  if (value < 0) value = 0;
  if (value > seats) value = seats;
  return value;
}

export interface NextBotCountInput {
  /** Requested bot count from the lobby stepper. */
  requested: number;
  /** Connected (LIVE) human players. Zero makes the call a no-op. */
  humans: number;
  /** All joined seats (LIVE and AWAY). Caps the maximum allowed bots. */
  occupied: number;
  /** Maximum player slots for the selected game. */
  maxPlayers: number;
  /** Whether the selected game supports bots. */
  supportsBots: boolean;
}

/**
 * Compute the next lobby bot state for a stepper request.
 * Returns `state` unchanged when locked, when `humans <= 0`, when bots are
 * unsupported, or when a raise exceeds `maxPlayers - occupied`.
 */
export function nextBotCount(
  state: BotLobbyState,
  input: NextBotCountInput,
): BotLobbyState {
  if (state.locked || input.humans <= 0 || !input.supportsBots) return state;
  const clamped = clampBotCount(input.requested, input.occupied, input.maxPlayers);
  if (input.requested > clamped) {
    const lowered = Math.trunc(input.requested);
    if (!Number.isFinite(input.requested) || lowered >= state.botCount || lowered < 0) return state;
    return { botCount: lowered, difficulty: state.difficulty, locked: false };
  }
  if (clamped === state.botCount) return state;
  return { botCount: clamped, difficulty: state.difficulty, locked: false };
}

export function startBlockReason(input: {
  humans: number;
  occupied: number;
  bots: number;
  minPlayers: number;
  maxPlayers: number;
  supportsBots: boolean;
}): StartBlock | null {
  const bots = input.supportsBots ? input.bots : 0;
  if (input.humans <= 0) return 'no-human';
  if (input.occupied + bots > input.maxPlayers) return 'over-cap';
  if (input.humans + bots < input.minPlayers) return 'below-min';
  return null;
}

export function startNotice(reason: StartBlock | null): string {
  if (reason === 'over-cap') return NOTICE_OVER_CAP;
  if (reason === 'no-human') return NOTICE_NO_HUMAN;
  return '';
}

export function rosterForStart(
  players: readonly PlayerSlot[],
  manifest: { minPlayers: number; maxPlayers: number; supportsBots: boolean },
  botCount: number,
): BotRoster | null {
  let humans = 0;
  for (const player of players) {
    if (player.connected) humans += 1;
  }
  if (startBlockReason({
    humans,
    occupied: players.length,
    bots: botCount,
    minPlayers: manifest.minPlayers,
    maxPlayers: manifest.maxPlayers,
    supportsBots: manifest.supportsBots,
  }) !== null) {
    return null;
  }

  const occupied = new Uint8Array(MASK_LEN);
  const slots: number[] = [];
  for (const player of players) {
    const index = player.index;
    if (index !== (index | 0) || index < 0 || index >= manifest.maxPlayers || index >= MASK_LEN) {
      return null;
    }
    if (player.connected && occupied[index] === 0) slots.push(index);
    occupied[index] = 1;
  }

  const botMask = new Uint8Array(MASK_LEN);
  const botNames = ['', '', '', '', '', '', '', ''];
  if (manifest.supportsBots && botCount > 0) {
    const usedNames: string[] = [];
    for (const player of players) {
      const normalized = normalizeName(player.name);
      if (normalized !== '') usedNames.push(normalized);
      const tag = normalizeName(shortTag(player.name, player.index));
      if (tag !== '') usedNames.push(tag);
    }
    let placed = 0;
    const limit = manifest.maxPlayers < MASK_LEN ? manifest.maxPlayers : MASK_LEN;
    for (let index = 0; index < limit; index += 1) {
      if (placed === botCount) break;
      if (occupied[index] === 1) continue;
      occupied[index] = 1;
      botMask[index] = 1;
      const botName = generateBotName(usedNames);
      usedNames.push(botName);
      botNames[index] = botName;
      slots.push(index);
      placed += 1;
    }
    if (placed !== botCount) return null;
  }
  return { slots, botMask, botNames };
}

export interface BotFillSim {
  readonly state: Float32Array;
  readonly auxState?: Uint8Array;
  applyInput(playerIndex: number, buttons: number, axisX: number, axisY: number): void;
}

export type WriteBotInput = (
  state: Float32Array,
  botIndex: number,
  axisX: Int8Array,
  axisY: Int8Array,
  buttons: Uint8Array,
  level?: number,
  auxState?: Uint8Array,
) => void;

export type BotLevels = (mask: Uint8Array, difficulty?: BotDifficulty) => Uint8Array;

export type StandbyBotLevel = (state: Float32Array, slot: number) => number;

export interface BotFill {
  arm(mask: Uint8Array, difficulty?: BotDifficulty, levels?: Uint8Array): void;
  fill(slot: number, sim: BotFillSim): boolean;
  getLevels(): Uint8Array;
}

export function createBotFill(
  write: WriteBotInput,
  levelsFor?: BotLevels,
  standbyLevelFor?: StandbyBotLevel,
): BotFill {
  const axisX = new Int8Array(MASK_LEN);
  const axisY = new Int8Array(MASK_LEN);
  const buttons = new Uint8Array(MASK_LEN);
  const botMask = new Uint8Array(MASK_LEN);
  const levelBySlot = new Uint8Array(MASK_LEN);
  return {
    arm(mask: Uint8Array, difficulty: BotDifficulty = DEFAULT_BOT_DIFFICULTY, levels?: Uint8Array): void {
      for (let index = 0; index < MASK_LEN; index += 1) {
        botMask[index] = mask[index] ?? 0;
      }
      const assigned = levels ?? levelsFor?.(botMask, difficulty);
      for (let index = 0; index < MASK_LEN; index += 1) {
        levelBySlot[index] = assigned?.[index] ?? 0;
      }
    },
    getLevels(): Uint8Array {
      return levelBySlot.slice();
    },
    fill(slot: number, sim: BotFillSim): boolean {
      let level: number | undefined;
      if (botMask[slot] === 1) {
        const stored = levelBySlot[slot] ?? 0;
        level = stored === 0 ? undefined : stored;
      } else {
        const standby = standbyLevelFor?.(sim.state, slot) ?? 0;
        if (standby <= 0) return false;
        level = standby;
      }
      if ((sim.state[0] & 1) === 0) {
        write(sim.state, slot, axisX, axisY, buttons, level, sim.auxState);
      }
      sim.applyInput(slot, buttons[slot] ?? 0, axisX[slot] ?? 0, axisY[slot] ?? 0);
      return true;
    },
  };
}

export function botMaskAfterHumanLeave(mask: Uint8Array, humanSlot: number): Uint8Array {
  const next = new Uint8Array(MASK_LEN);
  for (let index = 0; index < MASK_LEN; index += 1) {
    next[index] = mask[index] ?? 0;
  }
  if (humanSlot >= 0 && humanSlot < MASK_LEN && next[humanSlot] === 0) {
    next[humanSlot] = 0;
  }
  return next;
}
