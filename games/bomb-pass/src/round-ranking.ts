import {
  idleRoundRows,
  readRoundSlots,
  roundStageForPhase,
} from '@shared/engine/arbiter';
import {
  BOMB_FLAG_ALIVE,
  BOMB_FLAG_CONTENDER,
  BOMB_FLAG_HOLDING,
  BOMB_FLAG_SD_CONTENDER,
  BOMB_HEADER as H,
  BOMB_PHASE as P,
  BOMB_PLAYER_BASE as PLAYER,
  BOMB_PLAYER_STRIDE as STRIDE,
  readBombDeathPlace,
} from './constants.ts';
import {
  isMatchSuddenDeath,
  isRoundSuddenDeath,
  SCORE_LAYOUT,
  targetScoreForCount,
  type RoundRankRow,
  type RoundRankingView,
  type ScorePlayerStatus,
} from './scoreboard.ts';

function readBombFlags(
  state: Float32Array,
  slot: number,
): { flags: number; alive: boolean; contender: boolean; deathPlace: number } {
  const flags = (state[PLAYER + slot * STRIDE + 8] ?? 0) | 0;
  return {
    flags,
    alive: (flags & BOMB_FLAG_ALIVE) !== 0,
    contender: (flags & BOMB_FLAG_CONTENDER) !== 0,
    deathPlace: readBombDeathPlace(flags),
  };
}

// Known limit:
// In the replay round the earned +N for everyone, including parked players,
// is exact. The shared round-panel model reads it from the totals. The
// replay roundEnd with nobody alive shows +0 for everyone. That is correct.
// That blast gives no points.
export function createBombPassRoundRanking(): {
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
      const stage = roundStageForPhase(state[H.phase] ?? P.countdown, P);
      const slots = readRoundSlots(state, names, players, SCORE_LAYOUT, readBombFlags);

      if (stage === 'idle') {
        return {
          stage: 'idle',
          rows: idleRoundRows(slots),
        };
      }

      const count = slots.length;
      const sudden = isMatchSuddenDeath(state, targetScoreForCount(count));
      const replay = stage === 'final' && isRoundSuddenDeath(state);
      const rows: RoundRankRow[] = [];

      for (const data of slots) {
        const bombMarker = data.alive && (data.flags & BOMB_FLAG_HOLDING) !== 0
          ? 'BOMB'
          : undefined;
        if (replay && (data.flags & BOMB_FLAG_SD_CONTENDER) !== 0) {
          rows.push({
            slot: data.slot,
            color: data.color,
            name: data.name,
            value: 'OUT',
            place: null,
            finalized: true,
            preview: null,
            status: data.status,
            marker: 'REPLAY',
          });
          continue;
        }
        if (data.alive && stage === 'final') {
          rows.push({
            slot: data.slot,
            color: data.color,
            name: data.name,
            value: 'ALIVE',
            place: 1,
            finalized: true,
            preview: null,
            status: data.status,
            marker: bombMarker,
          });
          continue;
        }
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
            marker: bombMarker,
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
            preview: stage === 'final' ? null : 0,
            status: data.status,
          });
          continue;
        }
        // The simulation stamps the place when the player is knocked out, so the panel never depends on how often it reads.
        const place = data.deathPlace;
        const preview = stage === 'final'
          ? null
          : (sudden ? 0 : Math.max(0, count - place));
        rows.push({
          slot: data.slot,
          color: data.color,
          name: data.name,
          value: 'OUT',
          place,
          finalized: true,
          preview,
          status: data.status,
        });
      }

      return { stage, rows };
    },
  };
}
