import { expect, test } from 'vitest';
import { createEntityPool } from './entity-pool.ts';

test('acquire hands out dense ids from 0, then returns -1 when full', () => {
  const pool = createEntityPool(4);
  expect(pool.capacity).toBe(4);
  expect(pool.activeCount()).toBe(0);
  expect(pool.acquire()).toBe(0);
  expect(pool.acquire()).toBe(1);
  expect(pool.acquire()).toBe(2);
  expect(pool.acquire()).toBe(3);
  expect(pool.acquire()).toBe(-1);
  expect(pool.activeCount()).toBe(4);
  expect(pool.isActive(0)).toBe(true);
  expect(pool.isActive(3)).toBe(true);
  expect(pool.isActive(4)).toBe(false);
  expect(pool.isActive(-1)).toBe(false);
});

test('release is LIFO, ignores double-free and out-of-bounds, and leaks zero slots', () => {
  const pool = createEntityPool(4);
  const ids = [pool.acquire(), pool.acquire(), pool.acquire(), pool.acquire()];
  expect(ids).toEqual([0, 1, 2, 3]);
  pool.release(ids[1]!);
  pool.release(ids[1]!);
  pool.release(-1);
  pool.release(4);
  expect(pool.activeCount()).toBe(3);
  expect(pool.isActive(1)).toBe(false);
  expect(pool.acquire()).toBe(1);
  expect(pool.acquire()).toBe(-1);
  expect(pool.activeCount()).toBe(4);
});

test('reset restores the full stack and the lowest-first acquire order', () => {
  const pool = createEntityPool(3);
  expect(pool.acquire()).toBe(0);
  expect(pool.acquire()).toBe(1);
  pool.reset();
  expect(pool.activeCount()).toBe(0);
  expect(pool.isActive(0)).toBe(false);
  expect(pool.isActive(1)).toBe(false);
  expect(pool.acquire()).toBe(0);
  expect(pool.acquire()).toBe(1);
  expect(pool.acquire()).toBe(2);
  expect(pool.acquire()).toBe(-1);
});

test('createEntityPool(160) matches the Cyber-Citadel free-list cycle', () => {
  const pool = createEntityPool(160);
  const acquired: number[] = [];
  for (let i = 0; i < 160; i += 1) {
    const id = pool.acquire();
    expect(id).toBeGreaterThanOrEqual(0);
    expect(id).toBeLessThan(160);
    acquired.push(id);
  }
  expect(new Set(acquired).size).toBe(160);
  expect(pool.acquire()).toBe(-1);
  expect(pool.activeCount()).toBe(160);

  pool.release(acquired[5]!);
  pool.release(acquired[5]!);
  expect(pool.activeCount()).toBe(159);
  expect(pool.acquire()).toBe(acquired[5]);
  expect(pool.acquire()).toBe(-1);
});

test('a zero-capacity pool never allocates and stays empty after reset', () => {
  const pool = createEntityPool(0);
  expect(pool.capacity).toBe(0);
  expect(pool.acquire()).toBe(-1);
  expect(pool.activeCount()).toBe(0);
  pool.release(0);
  pool.reset();
  expect(pool.acquire()).toBe(-1);
});
