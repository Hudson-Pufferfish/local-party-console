import { afterEach, expect, test, vi } from 'vitest';
import { clickTaptic, pulseHaptic, vibrate } from './haptic-engine.ts';

afterEach(() => {
  vi.unstubAllGlobals();
});

test('vibrate forwards the pattern when the Vibration API exists, and pulseHaptic then skips the iOS switch', () => {
  const calls: unknown[] = [];
  vi.stubGlobal('navigator', {
    vibrate: (pattern: number | number[]) => {
      calls.push(pattern);
      return true;
    },
  });
  let clicks = 0;
  const taptic = { click: () => { clicks += 1; } };

  expect(vibrate(25)).toBe(true);
  expect(vibrate([40, 30, 40])).toBe(true);
  pulseHaptic(15, taptic);
  expect(calls).toEqual([25, [40, 30, 40], 15]);
  expect(clicks).toBe(0);

  vi.stubGlobal('navigator', {
    vibrate: () => {
      throw new Error('blocked');
    },
  });
  expect(vibrate(25)).toBe(true);
});

test('without the Vibration API, vibrate returns false and pulseHaptic clicks the iOS switch once', () => {
  vi.stubGlobal('navigator', {});
  let clicks = 0;
  const taptic = { click: () => { clicks += 1; } };

  expect(vibrate(25)).toBe(false);
  pulseHaptic(25, taptic);
  expect(clicks).toBe(1);
  pulseHaptic(25, undefined);
  clickTaptic(null);
  clickTaptic({
    click: () => {
      throw new Error('headless');
    },
  });
  expect(clicks).toBe(1);
});
