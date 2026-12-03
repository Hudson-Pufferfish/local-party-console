import {
  idleRoundRows,
  readRoundSlots,
  roundStageForPhase,
  type RoundPhaseIds,
} from '@shared/engine/arbiter';
import {
  FLAG_ACTIVE,
  FLAG_CONTENDER,
  PHASE_COUNTDOWN,
  PHASE_MATCH_OVER,
  PHASE_OVERTIME,
  PHASE_PRACTICE,
  PHASE_ROUND_ACTIVE,
  PHASE_ROUND_END,
} from './constants.ts';
import {
  isSuddenDeath,
  SCORE_LAYOUT,
  targetScoreForCount,
  type RoundRankRow,
  type RoundRankingView,
  type ScorePlayerStatus,
} from './scoreboard.ts';

const PHASE = 1;
const WINNER = 7;
const PLAYER = 8;
const STRIDE = 10;

const COLOR_CLASH_PHASES: RoundPhaseIds = {
  practice: PHASE_PRACTICE,
  countdown: PHASE_COUNTDOWN,
  roundEnd: PHASE_ROUND_END,
  matchOver: PHASE_MATCH_OVER,
};

function readPaint(state: Float32Array, slot: number): { pct: number; flags: number } {
  const base = PLAYER + slot * STRIDE;
  return { pct: state[base + 7] ?? 0, flags: state[base + 8] ?? 0 };
}

export function colorClashRoundRanking(
  state: Float32Array,
  names: readonly string[],
  players?: readonly ScorePlayerStatus[],
): RoundRankingView {
  const phase = state[PHASE] ?? 0;
  const stage = roundStageForPhase(phase, COLOR_CLASH_PHASES);
  const slotData = readRoundSlots(state, names, players, SCORE_LAYOUT, readPaint);

  if (stage === 'idle') {
    return { stage: 'idle', rows: idleRoundRows(slotData) };
  }

  const rows: RoundRankRow[] = [];

  const count = slotData.length;

  if (stage === 'final') {
    const winnerSlot = state[WINNER] | 0;

    for (const data of slotData) {
      const value = data.pct.toFixed(1) + '%';
      const sittingOut = (data.flags & FLAG_ACTIVE) === 0 && data.pct === 0;

      if (sittingOut) {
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

      let place: number;
      if (data.slot === winnerSlot) {
        place = 1;
      } else {
        let better = 1;
        for (const other of slotData) {
          if (other.slot === winnerSlot) continue;
          if (other.slot === data.slot) continue;
          const otherSittingOut = (other.flags & FLAG_ACTIVE) === 0 && other.pct === 0;
          if (otherSittingOut) continue;
          if (other.pct > data.pct) {
            better += 1;
          }
        }
        place = 1 + better;
      }

      rows.push({
        slot: data.slot,
        color: data.color,
        name: data.name,
        value,
        place,
        finalized: true,
        preview: null,
        status: data.status,
      });
    }

    return { stage: 'final', rows };
  }

  const isInSuddenDeath = isSuddenDeath(state, targetScoreForCount(count));

  for (const data of slotData) {
    const value = data.pct.toFixed(1) + '%';
    const sittingOut = (data.flags & FLAG_ACTIVE) === 0 && data.pct === 0;

    if (sittingOut) {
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

    let better = 0;
    for (const other of slotData) {
      if (other.slot === data.slot) continue;
      const otherSittingOut = (other.flags & FLAG_ACTIVE) === 0 && other.pct === 0;
      if (otherSittingOut) continue;
      if (other.pct > data.pct) {
        better += 1;
      }
    }
    const place = 1 + better;

    let preview: number | null;
    let marker: string | undefined;

    if (phase === PHASE_OVERTIME && (data.flags & FLAG_CONTENDER) !== 0) {
      marker = 'TIE';
      preview = null;
    } else if (isInSuddenDeath) {
      preview = place === 1 ? 1 : 0;
    } else {
      preview = count - place;
    }

    rows.push({
      slot: data.slot,
      color: data.color,
      name: data.name,
      value,
      place,
      finalized: false,
      preview,
      status: data.status,
      marker,
    });
  }

  return { stage: 'live', rows };
}
