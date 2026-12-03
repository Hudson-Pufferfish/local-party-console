import { PLAYER_COLORS } from '../../ui/player-colors.ts';
import type { ArbiterSlotLayout } from './match-arbiter.ts';
import { disambiguateTags, shortTag, type ScorePlayerStatus } from './scoreboard.ts';

const FALLBACK_COLOR = '#111111';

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

export interface RoundPhaseIds {
  readonly practice: number;
  readonly countdown: number;
  readonly roundEnd: number;
  readonly matchOver: number;
}

export type RoundSlot<T extends object> = T & {
  readonly slot: number;
  readonly name: string;
  readonly color: string;
  readonly status?: 'LIVE' | 'AWAY';
};

export function roundStageForPhase(phase: number, phases: RoundPhaseIds): RoundStage {
  if (phase === phases.practice || phase === phases.countdown) return 'idle';
  if (phase === phases.roundEnd || phase === phases.matchOver) return 'final';
  return 'live';
}

export function readRoundSlots<T extends object>(
  state: Float32Array,
  names: readonly string[],
  players: readonly ScorePlayerStatus[] | undefined,
  layout: ArbiterSlotLayout,
  readExtra: (state: Float32Array, slot: number) => T,
): Array<RoundSlot<T>> {
  const tags = disambiguateTags(names);
  const slots: Array<RoundSlot<T>> = [];
  for (let index = 0; index < layout.slots; index += 1) {
    if (!layout.includeSlot(state, index)) continue;
    const player = players?.find((entry) => entry.index === index);
    slots.push({
      ...readExtra(state, index),
      slot: index,
      name: tags[index] ?? shortTag(names[index] ?? '', index),
      color: PLAYER_COLORS[index] ?? FALLBACK_COLOR,
      status: player === undefined ? undefined : (player.connected ? 'LIVE' : 'AWAY'),
    });
  }
  return slots;
}

export function idleRoundRows(slots: ReadonlyArray<RoundSlot<object>>): RoundRankRow[] {
  return slots.map((data) => ({
    slot: data.slot,
    color: data.color,
    name: data.name,
    value: '',
    place: null,
    finalized: false,
    preview: null,
    status: data.status,
  }));
}
