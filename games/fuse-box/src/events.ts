import { PAD_STATE_TYPE, type Envelope, type PadStatePayload } from '@shared/engine/net';
import {
  FUSE_BOX_CONSTANTS as C,
  FUSE_FLAG,
  FUSE_HEADER,
  FUSE_PHASE,
  FUSE_PLAYER_OFFSET,
} from './constants.ts';
import { isSuddenDeath } from './scoreboard.ts';
import {
  playerBase,
  readAliveMask,
  readBombCarry,
  readBombMax,
  readDeathPlace,
  readFlameRange,
  readJoinedMask,
  readScoresArray,
  readShieldMask,
  readSpeedStep,
} from './state.ts';

function envelope(type: string, payload: unknown): Envelope {
  return { type, roomId: '', payload };
}

// Place the knocked-out player fills, or null while alive or sitting out (readDeathPlace reads 1 for a sitting-out player).
function hudPlace(flags: number): number | null {
  return (flags & FUSE_FLAG.alive) === 0 && (flags & FUSE_FLAG.contender) !== 0
    ? readDeathPlace(flags)
    : null;
}

function computeDisabledMask(flags: number, phase: number): number {
  if (phase !== FUSE_PHASE.active || (flags & FUSE_FLAG.alive) === 0) {
    return 0x0f;
  }
  let disabled = 0;
  if (readBombCarry(flags) === 0) disabled |= 0x01; // A (BOMB)
  if ((flags & FUSE_FLAG.dashing) !== 0) disabled |= 0x04; // B (DASH)
  return disabled;
}

export function buildFuseStateEnvelope(state: Float32Array): Envelope {
  return envelope('fuse:state', {
    phase: state[FUSE_HEADER.phaseEnum] ?? FUSE_PHASE.countdown,
    scores: readScoresArray(state),
    aliveMask: readAliveMask(state),
    shieldMask: readShieldMask(state),
  });
}

export function buildFuseRehydrateEvents(
  state: Float32Array,
  slot: number,
  nowMs: number = Date.now(),
): Envelope[] {
  if (slot < 0 || slot >= C.maxPlayers) return [];
  const base = playerBase(slot);
  const flags = (state[base + FUSE_PLAYER_OFFSET.flags] ?? 0) | 0;
  if ((flags & FUSE_FLAG.joined) === 0) return [];

  const phase = state[FUSE_HEADER.phaseEnum] ?? FUSE_PHASE.countdown;
  const kickCd = state[base + FUSE_PLAYER_OFFSET.kickCooldown] ?? 0;
  const dashCd = state[base + FUSE_PLAYER_OFFSET.dashCooldown] ?? 0;
  const shieldCd = state[base + FUSE_PLAYER_OFFSET.shieldCooldown] ?? 0;

  const pad: PadStatePayload = {
    slot,
    labels: ['BOMB', 'KICK', 'DASH', 'SHIELD'],
    disabled: computeDisabledMask(flags, phase),
    cooldownEndsAt: [
      0,
      kickCd > 0 ? Math.round(nowMs + kickCd * 1000) : 0,
      dashCd > 0 ? Math.round(nowMs + dashCd * 1000) : 0,
      shieldCd > 0 ? Math.round(nowMs + shieldCd * 1000) : 0,
    ],
  };

  return [
    envelope(PAD_STATE_TYPE, pad),
    envelope('fuse:hud', {
      slot,
      carry: readBombCarry(flags),
      maxBombs: readBombMax(flags),
      range: readFlameRange(flags),
      speed: readSpeedStep(flags),
      alive: (flags & FUSE_FLAG.alive) !== 0,
      watching: (flags & FUSE_FLAG.contender) === 0,
      place: hudPlace(flags),
      score: Math.round(state[base + FUSE_PLAYER_OFFSET.score] ?? 0),
    }),
    buildFuseStateEnvelope(state),
  ];
}

export function createFuseBoxEventsDiff(): (
  prev: Float32Array,
  next: Float32Array,
  matchTarget?: number,
) => Envelope[] {
  let roundNumber = 0;
  const lastDisabled = new Int16Array(C.maxPlayers).fill(-1);
  const lastHudHash = new Int32Array(C.maxPlayers).fill(-1);

  return function eventsFromHeaderDiff(
    prev: Float32Array,
    next: Float32Array,
    matchTarget?: number,
  ): Envelope[] {
    const prevTick = prev[FUSE_HEADER.tickId] ?? 0;
    const nextTick = next[FUSE_HEADER.tickId] ?? 0;
    const matchReset = prevTick === 0 || nextTick < prevTick;
    if (matchReset) {
      roundNumber = 0;
      lastDisabled.fill(-1);
      lastHudHash.fill(-1);
    }

    const events: Envelope[] = [];
    const prevPhase = prev[FUSE_HEADER.phaseEnum] ?? FUSE_PHASE.countdown;
    const nextPhase = next[FUSE_HEADER.phaseEnum] ?? FUSE_PHASE.countdown;
    const firstTick = matchReset && nextTick > 0;

    if (nextPhase === FUSE_PHASE.countdown && (prevPhase !== FUSE_PHASE.countdown || firstTick)) {
      roundNumber += 1;
      // The phone resets its HUD on fuse:round_start, so resend every slot's HUD and pad state this diff.
      lastDisabled.fill(-1);
      lastHudHash.fill(-1);
      events.push(
        envelope('fuse:round_start', {
          roundNumber,
          scores: readScoresArray(next),
          suddenDeath: isSuddenDeath(next, matchTarget),
          joinedMask: readJoinedMask(next),
        }),
      );
    }

    const nowMs = Date.now();
    for (let slot = 0; slot < C.maxPlayers; slot += 1) {
      const base = playerBase(slot);
      const pf = (prev[base + FUSE_PLAYER_OFFSET.flags] ?? 0) | 0;
      const nf = (next[base + FUSE_PLAYER_OFFSET.flags] ?? 0) | 0;
      if ((nf & FUSE_FLAG.joined) === 0) continue;

      if ((nf & FUSE_FLAG.contender) !== 0) {
        if ((pf & FUSE_FLAG.alive) !== 0 && (nf & FUSE_FLAG.alive) === 0) {
          events.push(envelope('fuse:knockout', { slot, place: readDeathPlace(nf) }));
        }
        if ((pf & FUSE_FLAG.shielded) === 0 && (nf & FUSE_FLAG.shielded) !== 0) {
          events.push(envelope('fuse:shield', { slot }));
        }
      }

      const carry = readBombCarry(nf);
      const maxBombs = readBombMax(nf);
      const range = readFlameRange(nf);
      const speed = readSpeedStep(nf);
      const hudHash =
        carry
        | (maxBombs << 4)
        | (range << 8)
        | (speed << 12)
        | ((nf & FUSE_FLAG.alive) << 16)
        | ((nf & FUSE_FLAG.contender) << 12);
      if (hudHash !== lastHudHash[slot]) {
        lastHudHash[slot] = hudHash;
        events.push(
          envelope('fuse:hud', {
            slot,
            carry,
            maxBombs,
            range,
            speed,
            alive: (nf & FUSE_FLAG.alive) !== 0,
            watching: (nf & FUSE_FLAG.contender) === 0,
            place: hudPlace(nf),
            score: Math.round(next[base + FUSE_PLAYER_OFFSET.score] ?? 0),
          }),
        );
      }

      const disabled = computeDisabledMask(nf, nextPhase);
      const kickStarted =
        (prev[base + FUSE_PLAYER_OFFSET.kickCooldown] ?? 0) <= 0
        && (next[base + FUSE_PLAYER_OFFSET.kickCooldown] ?? 0) > 0;
      const dashStarted =
        (prev[base + FUSE_PLAYER_OFFSET.dashCooldown] ?? 0) <= 0
        && (next[base + FUSE_PLAYER_OFFSET.dashCooldown] ?? 0) > 0;
      const shieldStarted =
        (prev[base + FUSE_PLAYER_OFFSET.shieldCooldown] ?? 0) <= 0
        && (next[base + FUSE_PLAYER_OFFSET.shieldCooldown] ?? 0) > 0;

      if (disabled !== lastDisabled[slot] || kickStarted || dashStarted || shieldStarted) {
        lastDisabled[slot] = disabled;
        const kickCd = next[base + FUSE_PLAYER_OFFSET.kickCooldown] ?? 0;
        const dashCd = next[base + FUSE_PLAYER_OFFSET.dashCooldown] ?? 0;
        const shieldCd = next[base + FUSE_PLAYER_OFFSET.shieldCooldown] ?? 0;
        events.push(
          envelope(PAD_STATE_TYPE, {
            slot,
            disabled,
            cooldownEndsAt: [
              0,
              kickCd > 0 ? Math.round(nowMs + kickCd * 1000) : 0,
              dashCd > 0 ? Math.round(nowMs + dashCd * 1000) : 0,
              shieldCd > 0 ? Math.round(nowMs + shieldCd * 1000) : 0,
            ],
          } satisfies PadStatePayload),
        );
      }
    }

    if (nextPhase === FUSE_PHASE.roundEnd && prevPhase !== FUSE_PHASE.roundEnd) {
      events.push(envelope('fuse:round_end', { scores: readScoresArray(next) }));
    }
    if (nextPhase === FUSE_PHASE.matchOver && prevPhase !== FUSE_PHASE.matchOver) {
      events.push(envelope('fuse:match_end', { scores: readScoresArray(next) }));
    }

    return events;
  };
}
