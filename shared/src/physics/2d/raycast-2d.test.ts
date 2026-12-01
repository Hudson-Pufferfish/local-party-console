import { expect, test } from 'vitest';
import { pointToSegmentDistSq } from './raycast-2d.ts';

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
