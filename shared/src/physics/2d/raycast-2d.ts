export function pointToSegmentDistSq(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  const abx = bx - ax;
  const aby = by - ay;
  const lenSq = abx * abx + aby * aby;
  if (lenSq <= 1e-6) {
    const dx = px - ax;
    const dy = py - ay;
    return dx * dx + dy * dy;
  }
  let t = ((px - ax) * abx + (py - ay) * aby) / lenSq;
  if (t < 0) t = 0;
  else if (t > 1) t = 1;
  const cx = ax + t * abx;
  const cy = ay + t * aby;
  const dx = px - cx;
  const dy = py - cy;
  return dx * dx + dy * dy;
}

/**
 * Returns the slab entry distance along `(dx, dy)` for the AABB
 * `[minX, maxX] x [minY, maxY]`. A miss returns `maxDist` so callers can
 * use a strict `dist < maxDist` check, matching the previous inlined loop.
 */
export function rayAabbMinDist(
  ox: number,
  oy: number,
  dx: number,
  dy: number,
  minX: number,
  maxX: number,
  minY: number,
  maxY: number,
  maxDist: number,
): number {
  let tMin = 0;
  let tMax = maxDist;
  const hasDx = Math.abs(dx) > 1e-8;
  const hasDy = Math.abs(dy) > 1e-8;
  const invDx = hasDx ? 1 / dx : 0;
  const invDy = hasDy ? 1 / dy : 0;

  if (!hasDx) {
    if (ox < minX || ox > maxX) return maxDist;
  } else {
    let tx1 = (minX - ox) * invDx;
    let tx2 = (maxX - ox) * invDx;
    if (tx1 > tx2) {
      const tmp = tx1;
      tx1 = tx2;
      tx2 = tmp;
    }
    if (tx1 > tMin) tMin = tx1;
    if (tx2 < tMax) tMax = tx2;
    if (tMin > tMax) return maxDist;
  }

  if (!hasDy) {
    if (oy < minY || oy > maxY) return maxDist;
  } else {
    let ty1 = (minY - oy) * invDy;
    let ty2 = (maxY - oy) * invDy;
    if (ty1 > ty2) {
      const tmp = ty1;
      ty1 = ty2;
      ty2 = tmp;
    }
    if (ty1 > tMin) tMin = ty1;
    if (ty2 < tMax) tMax = ty2;
    if (tMin > tMax) return maxDist;
  }

  return tMin;
}

/**
 * Distance to the first axis-aligned square boundary `|x| = halfExtent` or
 * `|y| = halfExtent`, along `(dx, dy)`, capped at `maxDist`.
 */
export function rayCenteredBoxMaxDist(
  px: number,
  py: number,
  dx: number,
  dy: number,
  halfExtent: number,
  maxDist = 1200,
): number {
  let tMax = maxDist;
  if (dx > 1e-6) {
    const t = (halfExtent - px) / dx;
    if (t < tMax) tMax = t;
  } else if (dx < -1e-6) {
    const t = (-halfExtent - px) / dx;
    if (t < tMax) tMax = t;
  }
  if (dy > 1e-6) {
    const t = (halfExtent - py) / dy;
    if (t < tMax) tMax = t;
  } else if (dy < -1e-6) {
    const t = (-halfExtent - py) / dy;
    if (t < tMax) tMax = t;
  }
  return tMax < 0 ? 0 : tMax;
}
