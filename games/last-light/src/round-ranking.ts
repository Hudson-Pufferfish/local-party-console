import {
  idleRoundRows,
  readRoundSlots,
  roundStageForPhase,
} from '@shared/engine/arbiter';
import {
  LAMP_FLAG,
  LAST_LIGHT_CONSTANTS as C,
  LIGHT_FLAG,
  LIGHT_HEADER as H,
  LIGHT_PHASE as P,
} from './constants.ts';
import {
  SCORE_LAYOUT,
  type RoundRankRow,
  type RoundRankingView,
  type ScorePlayerStatus,
} from './scoreboard.ts';
import { readPlayerFlags, readPlayerLastRoundPoints, readPlayerLockTick } from './state.ts';

function readLightFlags(state: Float32Array, slot: number): { flags: number } {
  return { flags: readPlayerFlags(state, slot) };
}

function formatLockTime(lockTick: number): string {
  const secs = lockTick > 0 ? lockTick / C.stepHz : 0;
  return `${secs.toFixed(1)}s`;
}

export function createLastLightRoundRanking(): {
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

      const lampFlags = (state[H.lampFlags] ?? 0) | 0;
      const winnerSlot = state[H.winnerSlot] ?? -1;

      const slots = readRoundSlots(state, names, players, SCORE_LAYOUT, readLightFlags);

      if (stage === 'idle') {
        return {
          stage: 'idle',
          rows: idleRoundRows(slots),
        };
      }

      if (stage === 'live') {
        // INV-8: Never read lockTick during live stage; sort strictly by slot (place: null, finalized: false).
        return {
          stage: 'live',
          rows: slots.map((data) => {
            let value = 'IN';
            if ((data.flags & LIGHT_FLAG.active) === 0) {
              value = 'WATCHING';
            } else if ((data.flags & LIGHT_FLAG.locked) !== 0) {
              value = 'LOCKED';
            }
            return {
              slot: data.slot,
              color: data.color,
              name: data.name,
              value,
              place: null,
              finalized: false,
              preview: null,
              status: data.status,
            };
          }),
        };
      }

      // Final stage (ROUND_END / MATCH_OVER): reveal competition places and exact lock times.
      const lockedEntries: Array<{ slot: number; lockTick: number }> = [];
      let anyEarned = false;
      for (const data of slots) {
        if (readPlayerLastRoundPoints(state, data.slot) > 0) {
          anyEarned = true;
        }
        if ((data.flags & LIGHT_FLAG.active) !== 0 && (data.flags & LIGHT_FLAG.locked) !== 0) {
          lockedEntries.push({
            slot: data.slot,
            lockTick: readPlayerLockTick(state, data.slot),
          });
        }
      }

      const isSuddenDeathReplay =
        (lampFlags & LAMP_FLAG.suddenDeath) !== 0 && winnerSlot < 0 && !anyEarned;

      const rows: RoundRankRow[] = [];
      for (const data of slots) {
        if ((data.flags & LIGHT_FLAG.active) === 0) {
          rows.push({
            slot: data.slot,
            color: data.color,
            name: data.name,
            value: 'WATCHING',
            place: null,
            finalized: true,
            preview: null,
            status: data.status,
          });
          continue;
        }

        if ((data.flags & LIGHT_FLAG.locked) === 0) {
          rows.push({
            slot: data.slot,
            color: data.color,
            name: data.name,
            value: 'OUT',
            place: null,
            finalized: true,
            preview: null,
            status: data.status,
            marker: isSuddenDeathReplay ? 'REPLAY' : undefined,
          });
          continue;
        }

        const myLock = readPlayerLockTick(state, data.slot);
        let strictlyLater = 0;
        for (const other of lockedEntries) {
          if (other.lockTick > myLock) strictlyLater += 1;
        }
        const place = strictlyLater + 1;
        rows.push({
          slot: data.slot,
          color: data.color,
          name: data.name,
          value: formatLockTime(myLock),
          place,
          finalized: true,
          preview: null,
          status: data.status,
          marker: isSuddenDeathReplay && place === 1 ? 'REPLAY' : undefined,
        });
      }

      return { stage: 'final', rows };
    },
  };
}
