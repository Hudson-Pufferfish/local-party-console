import {
  idleRoundRows,
  readRoundSlots,
  roundStageForPhase,
  type RoundPhaseIds,
} from '@shared/engine/arbiter';
import { FUSE_FLAG, FUSE_HEADER, FUSE_PHASE, FUSE_PLAYER_BASE, FUSE_PLAYER_OFFSET, FUSE_PLAYER_STRIDE } from './constants.ts';
import {
  isSuddenDeath,
  SCORE_LAYOUT,
  targetScoreForCount,
  type RoundRankingView,
  type RoundRankRow,
  type ScorePlayerStatus,
} from './scoreboard.ts';

const FUSE_PHASES: RoundPhaseIds = {
  practice: FUSE_PHASE.practice,
  countdown: FUSE_PHASE.countdown,
  roundEnd: FUSE_PHASE.roundEnd,
  matchOver: FUSE_PHASE.matchOver,
};

function readAlive(state: Float32Array, slot: number): { alive: boolean } {
  const flags = (state[FUSE_PLAYER_BASE + slot * FUSE_PLAYER_STRIDE + FUSE_PLAYER_OFFSET.flags] ?? 0) | 0;
  return { alive: (flags & FUSE_FLAG.alive) !== 0 };
}

export function createFuseBoxRoundRanking(): {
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
      const stage = roundStageForPhase(state[FUSE_HEADER.phaseEnum] ?? FUSE_PHASE.countdown, FUSE_PHASES);
      const slots = readRoundSlots(state, names, players, SCORE_LAYOUT, readAlive);

      if (stage === 'idle') {
        lockedPlace.clear();
        sittingOut.clear();
        wasLive = false;
        return {
          stage: 'idle',
          rows: idleRoundRows(slots),
        };
      }

      if (stage === 'live' && !wasLive) {
        for (const data of slots) {
          if (!data.alive) sittingOut.add(data.slot);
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
      const rows: RoundRankRow[] = [];

      if (stage === 'final') {
        for (const data of slots) {
          if (sittingOut.has(data.slot)) {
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
            place: lockedPlace.get(data.slot) ?? count,
            finalized: true,
            preview: null,
            status: data.status,
          });
        }
        rows.sort((a, b) => (a.place ?? 99) - (b.place ?? 99) || a.slot - b.slot);
        return { stage: 'final', rows };
      }

      for (const data of slots) {
        if (sittingOut.has(data.slot)) {
          rows.push({
            slot: data.slot,
            color: data.color,
            name: data.name,
            value: 'OUT',
            place: null,
            finalized: false,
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
            finalized: false,
            preview: sudden ? 0 : Math.max(0, count - aliveNow),
            status: data.status,
          });
          continue;
        }
        const place = lockedPlace.get(data.slot) ?? aliveNow + 1;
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

      rows.sort((a, b) => {
        if (a.finalized !== b.finalized) return a.finalized ? 1 : -1;
        return (a.place ?? 99) - (b.place ?? 99) || a.slot - b.slot;
      });
      return { stage: 'live', rows };
    },
  };
}
