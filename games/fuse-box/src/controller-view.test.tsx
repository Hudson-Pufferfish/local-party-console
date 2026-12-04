import { afterEach, describe, expect, test, vi } from 'vitest';
import { pulseHaptic } from '@shared/ui/haptics';
import {
  createInitialFuseHudState,
  formatFuseAlert,
  formatFuseBombDots,
  reduceFuseControl,
} from './controller-view.tsx';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('fuse-box controller view', () => {
  test('updates HUD bomb dots, range, speed, knockout rank, and watching alert', () => {
    let state = createInitialFuseHudState();
    expect(formatFuseBombDots(state.carry, state.maxBombs)).toBe('●');
    expect(formatFuseAlert(state.alive, state.outRank)).toBe('');

    state = reduceFuseControl(
      state,
      { type: 'fuse:hud', payload: { slot: 0, carry: 1, maxBombs: 3, range: 4, speed: 2, alive: true, watching: false } },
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
    expect(formatFuseAlert(state.alive, state.outRank, state.watching)).toBe('OUT, 3RD');

    state = reduceFuseControl(state, { type: 'fuse:round_start', payload: {} }, 0);
    expect(state.alive).toBe(true);
    expect(formatFuseAlert(state.alive, state.outRank, state.watching)).toBe('');

    state = reduceFuseControl(
      state,
      { type: 'fuse:hud', payload: { slot: 0, alive: false, watching: true } },
      0,
    );
    expect(formatFuseAlert(state.alive, state.outRank, state.watching)).toBe('WATCHING');
  });

  test('S4: pulseHaptic falls back to switch label click when navigator.vibrate is undefined', () => {
    vi.stubGlobal('navigator', {});
    const click = vi.fn();
    pulseHaptic(55, { click } as unknown as HTMLLabelElement);
    expect(click).toHaveBeenCalledTimes(1);
  });
});
