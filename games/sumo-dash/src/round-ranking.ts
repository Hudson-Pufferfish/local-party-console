import {
  idleRoundRows,
  readRoundSlots,
  roundStageForPhase,
  type RoundPhaseIds,
} from '@shared/engine/arbiter';
import {
  readSumoDeathPlace,
  SUMO_FLAG_ALIVE,
  SUMO_FLAG_CONTENDER,
} from './constants.ts';
import {
  isSuddenDeath,
  SCORE_LAYOUT,
  targetScoreForCount,
  type RoundRankingView,
  type RoundRankRow,
  type ScorePlayerStatus,
} from './scoreboard.ts';

const PHASE = 1;
const PLAYER = 8;
const STRIDE = 10;

const PHASE_COUNTDOWN = 0;
const PHASE_ACTIVE = 1;
const PHASE_ROUND_END = 2;
const PHASE_MATCH_OVER = 3;
const PHASE_PRACTICE = 4;

const SUMO_PHASES: RoundPhaseIds = {
  practice: PHASE_PRACTICE,
  countdown: PHASE_COUNTDOWN,
  roundEnd: PHASE_ROUND_END,
  matchOver: PHASE_MATCH_OVER,
};

function readAlive(
  state: Float32Array,
  slot: number,
): { alive: boolean; contender: boolean; deathPlace: number } {
  const flags = (state[PLAYER + slot * STRIDE + 8] ?? 0) | 0;
  return {
    alive: (flags & SUMO_FLAG_ALIVE) !== 0,
    contender: (flags & SUMO_FLAG_CONTENDER) !== 0,
    deathPlace: readSumoDeathPlace(flags),
  };
}

export function createSumoRoundRanking(): {
  read(
    state: Float32Array,
    names: readonly string[],
    players?: readonly ScorePlayerStatus[],
  ): RoundRankingView;
} {
  return {
    read(
      state: Float32Array,
      names: readonly string[],
      players?: readonly ScorePlayerStatus[],
    ): RoundRankingView {
      const stage = roundStageForPhase(state[PHASE] ?? PHASE_COUNTDOWN, SUMO_PHASES);
      const slots = readRoundSlots(state, names, players, SCORE_LAYOUT, readAlive);

      if (stage === 'idle') {
        return {
          stage: 'idle',
          rows: idleRoundRows(slots),
        };
      }

      const count = slots.length;
      const sudden = isSuddenDeath(state, targetScoreForCount(count));
      const rows: RoundRankRow[] = [];

      if (stage === 'final') {
        for (const data of slots) {
          if (!data.contender) {
            rows.push({
              slot: data.slot,
              color: data.color,
              name: data.name,
              value: 'OUT',
              place: null,
              finalized: true,
              preview: null,
              status: data.status,
            });
            continue;
          }
          if (data.alive) {
            rows.push({
              slot: data.slot,
              color: data.color,
              name: data.name,
              value: 'ALIVE',
              place: 1,
              finalized: true,
              preview: null,
              status: data.status,
            });
            continue;
          }
          rows.push({
            slot: data.slot,
            color: data.color,
            name: data.name,
            value: 'OUT',
            place: data.deathPlace,
            finalized: true,
            preview: null,
            status: data.status,
          });
        }
        return { stage: 'final', rows };
      }

      for (const data of slots) {
        if (data.alive) {
          rows.push({
            slot: data.slot,
            color: data.color,
            name: data.name,
            value: 'ALIVE',
            place: null,
            finalized: false,
            preview: null,
            status: data.status,
          });
          continue;
        }
        if (!data.contender) {
          rows.push({
            slot: data.slot,
            color: data.color,
            name: data.name,
            value: 'OUT',
            place: null,
            finalized: true,
            preview: 0,
            status: data.status,
          });
          continue;
        }
        // The simulation stamps the place when the player is knocked out, so the panel never depends on how often it reads.
        const place = data.deathPlace;
        rows.push({
          slot: data.slot,
          color: data.color,
          name: data.name,
          value: 'OUT',
          place,
          finalized: true,
          preview: sudden ? 0 : Math.max(0, count - place),
          status: data.status,
        });
      }

      return { stage: 'live', rows };
    },
  };
}
