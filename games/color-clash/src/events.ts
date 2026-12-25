import type { Envelope } from '@shared/engine/net';
import {
  COLOR_CLASH_CONSTANTS as C,
  FLAG_CONTENDER,
  PHASE_COUNTDOWN,
  PHASE_MATCH_OVER,
  PHASE_OVERTIME,
  PHASE_PRACTICE,
  PHASE_ROUND_ACTIVE,
  PHASE_ROUND_END,
} from './constants.ts';
import { hasUniqueWinner } from './scoreboard.ts';

const TICK = 0;
const PHASE = 1;
const GOLDEN = 4;
const MASK = 5;
const HIT = 6;
const WINNER = 7;
const PLAYER = 8;
const STRIDE = 10;
const BOOST_ACTIVE = 6;
const PAINT_PCT = 7;
const FLAGS = 8;
const SCORE = 9;
const SLOTS = 8;
const SCORE_THROTTLE_TICKS = 30; // 120Hz / 30 = 4Hz max

export function buildColorStateEnvelope(state: Float32Array): Envelope {
  return envelope('color:state', {
    phase: Math.trunc(state[PHASE] ?? PHASE_COUNTDOWN),
    percents: percentList(state),
    scores: scoreList(state),
    activeMask: Math.trunc(state[MASK] ?? 0),
    contenderMask: contenderMaskFor(state),
  });
}

export function eventsFromHeaderDiff(
  prev: Float32Array,
  next: Float32Array,
  matchTarget?: number,
): Envelope[] {
  const events: Envelope[] = [];
  const prevTick = prev[TICK] ?? 0;
  const nextTick = next[TICK] ?? 0;
  const prevPhase = prev[PHASE] ?? 0;
  const nextPhase = next[PHASE] ?? 0;

  const opened =
    nextPhase === PHASE_COUNTDOWN && (prevPhase !== PHASE_COUNTDOWN || (prevTick === 0 && nextTick > 0));
  if (opened) {
    events.push(envelope('color:round_start', {
      countdownMs: C.countdown * 1000,
      scores: scoreList(next),
      activeMask: Math.trunc(next[MASK] ?? 0),
    }));
    if (prevTick === 0 || scoreSum(next) === 0) {
      events.push(envelope('color:match_start', {
        durationMs: C.roundDuration * 1000,
        countdownMs: C.countdown * 1000,
      }));
    }
  }

  for (let index = 0; index < SLOTS; index += 1) {
    const base = PLAYER + index * STRIDE;
    const prevActive = prev[base + BOOST_ACTIVE] ?? 0;
    const nextActive = next[base + BOOST_ACTIVE] ?? 0;
    if (nextActive > prevActive && nextActive > 0) {
      events.push(envelope('color:boost', {
        playerIndex: index,
        activeMs: C.boostActive * 1000,
        cooldownMs: C.boostCooldown * 1000,
      }));
    }
  }

  if (nextPhase === PHASE_OVERTIME && prevPhase !== PHASE_OVERTIME) {
    events.push(envelope('color:overtime', {
      contenderMask: contenderMaskFor(next),
      goldenCell: next[GOLDEN] ?? -1,
      durationMs: C.overtimeDuration * 1000,
    }));
  }

  if ((next[HIT] ?? 0) > (prev[HIT] ?? 0)) {
    const goldenCapture =
      prevPhase === PHASE_OVERTIME
      && nextPhase === PHASE_ROUND_END
      && (prev[GOLDEN] ?? -1) >= 0;
    events.push(envelope('color:haptic', {
      intensity: goldenCapture ? 'golden' : 'heavy',
    }));
  }

  if (nextPhase === PHASE_ROUND_END && prevPhase !== PHASE_ROUND_END) {
    events.push(envelope('color:round_end', {
      winnerIndex: Math.trunc(next[WINNER] ?? -1),
      scores: scoreList(next),
      matchOver: hasUniqueWinner(next, matchTarget),
      overtime: prevPhase === PHASE_OVERTIME,
    }));
  }

  if (nextPhase === PHASE_PRACTICE && prevPhase !== PHASE_PRACTICE && prevTick > 0) {
    events.push(envelope('color:practice', {
      activeMask: Math.trunc(next[MASK] ?? 0),
      scores: scoreList(next),
    }));
  }

  if (nextPhase === PHASE_MATCH_OVER && prevPhase !== PHASE_MATCH_OVER) {
    events.push(envelope('color:match_end', {
      winnerIndex: Math.trunc(next[WINNER] ?? -1),
      percents: percentList(next),
      scores: scoreList(next),
      overtime: (prev[GOLDEN] ?? -1) >= 0 || prevPhase === PHASE_OVERTIME,
    }));
  }

  const activeScoring = nextPhase === PHASE_ROUND_ACTIVE || nextPhase === PHASE_OVERTIME;
  const throttleTick =
    Math.floor(nextTick / SCORE_THROTTLE_TICKS) > Math.floor(prevTick / SCORE_THROTTLE_TICKS);
  if (activeScoring && (throttleTick || prevPhase !== nextPhase)) {
    events.push(envelope('color:scores', {
      percents: percentList(next),
      scores: scoreList(next),
    }));
  }

  return events;
}

function envelope(type: string, payload: unknown): Envelope {
  return { type, roomId: '', payload };
}

function scoreSum(state: Float32Array): number {
  let sum = 0;
  for (let index = 0; index < SLOTS; index += 1) {
    sum += state[PLAYER + index * STRIDE + SCORE] ?? 0;
  }
  return sum;
}

function percentList(state: Float32Array): number[] {
  const list: number[] = [];
  for (let index = 0; index < SLOTS; index += 1) {
    const raw = state[PLAYER + index * STRIDE + PAINT_PCT] ?? 0;
    list.push(Math.round(raw * 10) / 10);
  }
  return list;
}

function scoreList(state: Float32Array): number[] {
  const list: number[] = [];
  for (let index = 0; index < SLOTS; index += 1) {
    list.push(Math.trunc(state[PLAYER + index * STRIDE + SCORE] ?? 0));
  }
  return list;
}

function contenderMaskFor(state: Float32Array): number {
  let mask = 0;
  for (let index = 0; index < SLOTS; index += 1) {
    if (((state[PLAYER + index * STRIDE + FLAGS] ?? 0) & FLAG_CONTENDER) !== 0) {
      mask |= 1 << index;
    }
  }
  return mask;
}
