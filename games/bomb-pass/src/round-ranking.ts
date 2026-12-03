import {
  idleRoundRows,
  readRoundSlots,
  roundStageForPhase,
} from '@shared/engine/arbiter';
import {
  BOMB_FLAG_ALIVE,
  BOMB_FLAG_HOLDING,
  BOMB_FLAG_SD_CONTENDER,
  BOMB_HEADER as H,
  BOMB_PHASE as P,
  BOMB_PLAYER_BASE as PLAYER,
  BOMB_PLAYER_STRIDE as STRIDE,
} from './constants.ts';
import {
  isRoundSuddenDeath,
  isSuddenDeath,
  SCORE_LAYOUT,
  targetScoreForCount,
  type RoundRankRow,
  type RoundRankingView,
  type ScorePlayerStatus,
} from './scoreboard.ts';

function readBombFlags(state: Float32Array, slot: number): { flags: number; alive: boolean } {
  const flags = state[PLAYER + slot * STRIDE + 8] ?? 0;
  return { flags, alive: (flags & BOMB_FLAG_ALIVE) !== 0 };
}

// Known limits:
// A mirror monitor tab can skip frames, so two blasts on different ticks can
// look like one frame there and share a place.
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
  const lockedPlace = new Map<number, number>();
  const sittingOut = new Set<number>();
  let wasLive = false;

  return {
    read(
      state: Float32Array,
      names: readonly string[],
      players?: readonly ScorePlayerStatus[],
    ): RoundRankingView {
      const stage = roundStageForPhase(state[H.phase] ?? P.countdown, P);
      const slots = readRoundSlots(state, names, players, SCORE_LAYOUT, readBombFlags);

      if (stage === 'idle') {
        if (isRoundSuddenDeath(state)) {
          for (const data of slots) {
            if ((data.flags & BOMB_FLAG_SD_CONTENDER) !== 0) lockedPlace.delete(data.slot);
          }
          sittingOut.clear();
        } else {
          lockedPlace.clear();
          sittingOut.clear();
        }
        wasLive = false;
        return {
          stage: 'idle',
          rows: idleRoundRows(slots),
        };
      }

      if (stage === 'live' && !wasLive) {
        for (const data of slots) {
          if (!data.alive && !lockedPlace.has(data.slot)) sittingOut.add(data.slot);
        }
        wasLive = true;
      }

      let aliveNow = 0;
      for (const data of slots) {
        if (data.alive) aliveNow += 1;
      }
      for (const data of slots) {
        if (!data.alive && !sittingOut.has(data.slot) && !lockedPlace.has(data.slot)) {
          lockedPlace.set(data.slot, aliveNow + 1);
        }
      }

      const count = slots.length;
      const sudden = isSuddenDeath(state, targetScoreForCount(count));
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
        if (sittingOut.has(data.slot)) {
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
        const place = lockedPlace.get(data.slot) ?? null;
        const preview = stage === 'final' || place === null
          ? null
          : (sudden ? 0 : count - place);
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
