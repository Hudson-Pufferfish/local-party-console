import { describe, expect, test } from 'vitest';
import {
  firstRingCloseAt,
  ringCount,
  ringFirstTile,
  ringGapAfter,
  ringTileCount,
  ringTilesDue,
  shrinkBannerText,
  shrinkTimerText,
} from './ring-schedule.ts';

describe('fuse-box ring schedule', () => {
  test('ring geometry, gaps, due tiles and TV text match the decided table', () => {
    // Ring counts per grid size
    expect([13, 15, 17, 19].map((n) => ringCount(n))).toEqual([6, 7, 8, 9]);

    // Tiles per ring on 13x13, outer to center, and the outer ring on 19x19
    expect([0, 1, 2, 3, 4, 5].map((k) => ringTileCount(13, k))).toEqual([40, 32, 24, 16, 8, 1]);
    expect(ringTileCount(19, 0)).toBe(64);

    // Ring sizes sum to the interior tile count
    for (const [n, total] of [[13, 121], [15, 169], [17, 225], [19, 289]] as const) {
      let sum = 0;
      for (let k = 0; k < ringCount(n); k += 1) sum += ringTileCount(n, k);
      expect(sum).toBe(total);
    }

    // First spiral index of each ring; rings are contiguous in the spiral list
    expect(ringFirstTile(13, 0)).toBe(0);
    expect(ringFirstTile(13, 1)).toBe(40);
    expect(ringFirstTile(13, 5)).toBe(120);
    for (const n of [13, 15, 17, 19]) {
      for (let k = 0; k < ringCount(n); k += 1) {
        expect(ringFirstTile(n, k) + ringTileCount(n, k)).toBe(ringFirstTile(n, k + 1));
      }
    }

    // First close delay by grid size, and the sudden death first close
    expect([13, 15, 17, 19].map((n) => firstRingCloseAt(n, false))).toEqual([30, 33, 37, 40]);
    expect(firstRingCloseAt(13, true)).toBe(10);

    // Gaps from ring start to ring start; the last value repeats
    expect([0, 1, 2, 3, 4, 5, 6].map((k) => ringGapAfter(k, false, 4))).toEqual([15, 13, 11, 9, 8, 7, 6]);
    expect(ringGapAfter(8, false, 4)).toBe(6);
    // Duel cap: exactly 2 alive caps the next gap at 8, and never raises a gap
    expect(ringGapAfter(0, false, 2)).toBe(8);
    expect(ringGapAfter(4, false, 2)).toBe(8);
    expect(ringGapAfter(5, false, 2)).toBe(7);
    expect(ringGapAfter(0, false, 3)).toBe(15);
    // Sudden death gap is always 8
    expect(ringGapAfter(0, true, 4)).toBe(8);

    // Tiles due during the 1 s sweep; the first tile closes on the start tick
    expect(ringTilesDue(40, 0)).toBe(1);
    expect(ringTilesDue(40, 0.5)).toBe(21);
    expect(ringTilesDue(40, 1)).toBe(40);
    expect(ringTilesDue(40, 5)).toBe(40);
    expect(ringTilesDue(1, 0)).toBe(1);

    // TV text
    expect(shrinkTimerText(12)).toBe('NEXT SHRINK 0:12');
    expect(shrinkTimerText(11.2)).toBe('NEXT SHRINK 0:12');
    expect(shrinkTimerText(65)).toBe('NEXT SHRINK 1:05');
    expect(shrinkTimerText(0.2)).toBe('NEXT SHRINK 0:01');
    expect(shrinkBannerText(2.4)).toBe('BOX SHRINKING IN 3');
    expect(shrinkBannerText(0.1)).toBe('BOX SHRINKING IN 1');
  });
});
