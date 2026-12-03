import { expect, test } from 'vitest';
import { PLAYER_COLORS } from '../../ui/player-colors.ts';
import type { ArbiterSlotLayout } from './match-arbiter.ts';
import { idleRoundRows, readRoundSlots, roundStageForPhase } from './round-ranking.ts';

test('roundStageForPhase maps practice and countdown to idle, round end and match over to final', () => {
  const phases = { countdown: 0, roundEnd: 2, matchOver: 3, practice: 4 };
  expect([0, 1, 2, 3, 4, 5].map((phase) => roundStageForPhase(phase, phases))).toEqual([
    'idle',
    'live',
    'final',
    'final',
    'idle',
    'live',
  ]);
});

test('readRoundSlots skips empty seats, keeps game fields and AWAY, and idle rows show no value or place', () => {
  const layout: ArbiterSlotLayout = {
    slots: 3,
    includeSlot: (state, slot) => (state[slot] ?? 0) !== 0,
    scoreAt: () => 0,
  };
  const state = new Float32Array([1, 0, 5]);
  const players = [{ index: 2, connected: false }];
  const slots = readRoundSlots(state, ['Hudson', '', 'Ada'], players, layout, (snap, slot) => ({
    flags: snap[slot] ?? 0,
  }));
  expect(slots).toEqual([
    { flags: 1, slot: 0, name: 'HUDSON', color: PLAYER_COLORS[0], status: undefined },
    { flags: 5, slot: 2, name: 'ADA', color: PLAYER_COLORS[2], status: 'AWAY' },
  ]);
  expect(idleRoundRows(slots)).toEqual([
    { slot: 0, color: PLAYER_COLORS[0], name: 'HUDSON', value: '', place: null, finalized: false, preview: null, status: undefined },
    { slot: 2, color: PLAYER_COLORS[2], name: 'ADA', value: '', place: null, finalized: false, preview: null, status: 'AWAY' },
  ]);
});
