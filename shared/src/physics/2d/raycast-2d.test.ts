import { expect, test } from 'vitest';
import {
  pointToSegmentDistSq,
  rayAabbMinDist,
  rayCenteredBoxMaxDist,
} from './raycast-2d.ts';

test('distance to a non-degenerate segment uses a clamped projection', () => {
  // Horizontal segment (0,0) -> (10,0)
  expect(pointToSegmentDistSq(5, 3, 0, 0, 10, 0)).toBe(9);
  expect(pointToSegmentDistSq(5, 0, 0, 0, 10, 0)).toBe(0);
  expect(pointToSegmentDistSq(0, 0, 0, 0, 10, 0)).toBe(0);
  expect(pointToSegmentDistSq(10, 0, 0, 0, 10, 0)).toBe(0);
  // Past the endpoints: t is clamped with t < 0 and t > 1 (not <= / >=).
  expect(pointToSegmentDistSq(-2, 0, 0, 0, 10, 0)).toBe(4);
  expect(pointToSegmentDistSq(15, 4, 0, 0, 10, 0)).toBe(25 + 16);
});

test('a degenerate segment (lenSq <= 1e-6) returns distance to the first endpoint', () => {
  expect(pointToSegmentDistSq(3, 4, 0, 0, 0, 0)).toBe(25);
  // lenSq === 1e-6 must take the degenerate branch, not the projection.
  expect(pointToSegmentDistSq(1, 0, 0, 0, 0.001, 0)).toBe(1);
  // Just above the threshold still projects (t clamped to 1 here).
  const bx = Math.sqrt(1e-6 + 1e-9);
  expect(pointToSegmentDistSq(1, 0, 0, 0, bx, 0)).toBe((1 - bx) * (1 - bx));
});

test('vertical and diagonal segments match the same clamp rules', () => {
  expect(pointToSegmentDistSq(3, 5, 0, 0, 0, 10)).toBe(9);
  expect(pointToSegmentDistSq(0, 12, 0, 0, 0, 10)).toBe(4);
  // Segment (0,0) -> (6,8), length 10. Midpoint (3,4); point (-1,7) is 5 away along the perpendicular.
  expect(pointToSegmentDistSq(-1, 7, 0, 0, 6, 8)).toBe(25);
});

test('rayAabbMinDist returns the slab entry distance and maxDist on a miss', () => {
  // Unit +X ray into the box [10, 20] x [-5, 5], maxDist 100: hits left face at t=10.
  expect(rayAabbMinDist(0, 0, 1, 0, 10, 20, -5, 5, 100)).toBe(10);
  // Parallel and above the box: miss.
  expect(rayAabbMinDist(0, 10, 1, 0, 10, 20, -5, 5, 100)).toBe(100);
  // Origin inside the box: entry t is 0.
  expect(rayAabbMinDist(15, 0, 1, 0, 10, 20, -5, 5, 100)).toBe(0);
  // Exact maxDist graze is not a nearer hit (strict < in the caller).
  expect(rayAabbMinDist(0, 0, 1, 0, 10, 20, -5, 5, 10)).toBe(10);
  expect(rayAabbMinDist(0, 0, 1, 0, 10, 20, -5, 5, 9)).toBe(9);
});

test('rayAabbMinDist handles vertical, diagonal, and nearly-zero axis directions', () => {
  // Unit +Y into [ -5, 5] x [10, 20].
  expect(rayAabbMinDist(0, 0, 0, 1, -5, 5, 10, 20, 100)).toBe(10);
  // Diagonal unit vector toward (10, 10) into [5, 15] x [5, 15]. Hits at t=5*sqrt(2).
  const inv = Math.SQRT1_2;
  expect(rayAabbMinDist(0, 0, inv, inv, 5, 15, 5, 15, 100)).toBeCloseTo(5 / inv, 10);
  // |dx| <= 1e-8 is treated as no X motion; origin outside the X slab misses.
  expect(rayAabbMinDist(0, 0, 1e-8, 1, 10, 20, 0, 20, 100)).toBe(100);
  expect(rayAabbMinDist(15, 0, 1e-8, 1, 10, 20, 10, 20, 100)).toBe(10);
});

test('rayCenteredBoxMaxDist matches the Cyber-Citadel arena-exit clip for halfExtent 400', () => {
  expect(rayCenteredBoxMaxDist(0, 0, 1, 0, 400, 1200)).toBe(400);
  expect(rayCenteredBoxMaxDist(0, 0, 0, -1, 400, 1200)).toBe(400);
  expect(rayCenteredBoxMaxDist(200, 0, 1, 0, 400, 1200)).toBe(200);
  // Capped at maxDist when the box is farther than the cap.
  expect(rayCenteredBoxMaxDist(0, 0, 1, 0, 400, 100)).toBe(100);
  // Pointing away from a wall already behind the origin clamps at 0.
  expect(rayCenteredBoxMaxDist(500, 0, 1, 0, 400, 1200)).toBe(0);
  // Non-unit diagonal (1, 1): both axes hit at t = 400.
  expect(rayCenteredBoxMaxDist(0, 0, 1, 1, 400, 1200)).toBe(400);
});
