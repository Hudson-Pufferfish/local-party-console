import { describe, expect, test } from 'vitest';
import {
  createInitialFuseHudState,
  formatFuseAlert,
  formatFuseBombDots,
  reduceFuseControl,
} from './controller-view.tsx';

describe('fuse-box controller view', () => {
  test('updates HUD bomb dots, range, speed, and knockout rank alert', () => {
    let state = createInitialFuseHudState();
    expect(formatFuseBombDots(state.carry, state.maxBombs)).toBe('●');
    expect(formatFuseAlert(state.alive, state.outRank)).toBe('');

    state = reduceFuseControl(
      state,
      { type: 'fuse:hud', payload: { slot: 0, carry: 1, maxBombs: 3, range: 4, speed: 2, alive: true } },
      0,
    );
    expect(formatFuseBombDots(state.carry, state.maxBombs)).toBe('●○○');
    expect(state.range).toBe(4);
    expect(state.speed).toBe(2);

    state = reduceFuseControl(
      state,
      { type: 'fuse:knockout', payload: { slot: 0, place: 3 } },
      0,
    );
    expect(state.alive).toBe(false);
    expect(formatFuseAlert(state.alive, state.outRank)).toBe('OUT, 3RD');

    state = reduceFuseControl(state, { type: 'fuse:round_start', payload: {} }, 0);
    expect(state.alive).toBe(true);
    expect(formatFuseAlert(state.alive, state.outRank)).toBe('');
  });
});
