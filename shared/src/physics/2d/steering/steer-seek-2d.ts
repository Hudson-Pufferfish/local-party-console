export interface SteerVec2 {
  x: number;
  y: number;
}

export function createSteerVec2(): SteerVec2 {
  return { x: 0, y: 0 };
}

/**
 * Writes a unit vector from `(ox, oy)` toward `(tx, ty)` into `out`.
 * Returns the hypot distance. When the points coincide, writes `(0, 0)` and returns `0`.
 * Does not allocate; the caller must pass a pre-allocated `out`.
 */
export function steerSeek2d(
  ox: number,
  oy: number,
  tx: number,
  ty: number,
  out: SteerVec2,
): number {
  const dx = tx - ox;
  const dy = ty - oy;
  const len = Math.hypot(dx, dy);
  if (len === 0) {
    out.x = 0;
    out.y = 0;
    return 0;
  }
  out.x = dx / len;
  out.y = dy / len;
  return len;
}
