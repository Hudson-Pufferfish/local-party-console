import { FUSE_BOX_CONSTANTS as C } from './constants.ts';

/** Rings in the (n-2)x(n-2) interior: 13 -> 6, 15 -> 7, 17 -> 8, 19 -> 9. */
export function ringCount(gridSize: number): number {
  return (gridSize - 1) >> 1;
}

/** Tiles in ring k (0 = outermost). Side s = n - 2 - 2k; 4 * (s - 1) tiles, or 1 when s = 1. */
export function ringTileCount(gridSize: number, ring: number): number {
  const side = gridSize - 2 - 2 * ring;
  return side <= 1 ? 1 : 4 * (side - 1);
}

/** Index in the spiral list of the first tile of ring k. */
export function ringFirstTile(gridSize: number, ring: number): number {
  let sum = 0;
  for (let k = 0; k < ring; k += 1) sum += ringTileCount(gridSize, k);
  return sum;
}

/** roundElapsed (seconds) when ring 0 starts closing. */
export function firstRingCloseAt(gridSize: number, suddenDeath: boolean): number {
  if (suddenDeath) return C.suddenDeathFirstCloseSeconds;
  const band = Math.min(3, Math.max(0, (gridSize - 13) >> 1));
  return C.ringFirstCloseSeconds[band]!;
}

/** Seconds from the start of ring k to the start of ring k + 1. The duel cap applies at exactly 2 alive. */
export function ringGapAfter(ring: number, suddenDeath: boolean, aliveCount: number): number {
  const base = suddenDeath
    ? C.suddenDeathGapSeconds
    : C.ringGapSeconds[Math.min(ring, C.ringGapSeconds.length - 1)]!;
  return aliveCount === 2 ? Math.min(base, C.ringDuelGapCapSeconds) : base;
}

/** How many tiles of a ring are closed `sinceStart` seconds after the ring started. The first tile closes on the start tick. */
export function ringTilesDue(tileCount: number, sinceStart: number): number {
  const due = Math.floor((sinceStart / C.ringSweepSeconds) * tileCount) + 1;
  return due > tileCount ? tileCount : due < 1 ? 1 : due;
}

function clock(seconds: number): string {
  const whole = Math.max(0, Math.ceil(seconds));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}

export function shrinkTimerText(seconds: number): string {
  return `NEXT SHRINK ${clock(seconds)}`;
}

export function shrinkBannerText(seconds: number): string {
  return `BOX SHRINKING IN ${Math.max(1, Math.ceil(seconds))}`;
}
