import { expect, test } from 'vitest';
import {
  BOMB_CONSTANTS as C,
  BOMB_FLAG_ALIVE,
  BOMB_FLAG_HOLDING,
  BOMB_HEADER as H,
  BOMB_PLAYER_BASE as PLAYER,
  BOMB_PLAYER_STRIDE as STRIDE,
} from './constants.ts';
import { chasePace, fleePace, levelsForMask, writeHeuristic } from './heuristic.ts';

function makeState(): Float32Array {
  const s = new Float32Array(C.stateFloats);
  s[H.arenaRadius] = C.arenaRadius;
  s[H.bombHolder] = -1;
  return s;
}

function setPuck(
  state: Float32Array,
  slot: number,
  x: number,
  y: number,
  alive = true,
  holding = false,
): void {
  const base = PLAYER + slot * STRIDE;
  state[base] = x;
  state[base + 1] = y;
  state[base + 8] = (alive ? BOMB_FLAG_ALIVE : 0) | (holding ? BOMB_FLAG_HOLDING : 0);
}

test('holder bot chases nearest alive opponent and dashes when aligned in range with cooldown clear', () => {
  const state = makeState();
  state[H.bombHolder] = 0;
  state[H.bombTimer] = 8.0;
  state[H.transferCooldown] = 0;
  setPuck(state, 0, 0, 0, true, true);
  setPuck(state, 1, 120, 0, true, false);
  setPuck(state, 2, -260, 0, true, false);

  const ax = new Int8Array(8);
  const ay = new Int8Array(8);
  const btn = new Uint8Array(8);
  writeHeuristic(state, 0, ax, ay, btn, 70);

  expect(ax[0]).toBeGreaterThan(50);
  expect(Math.abs(ay[0])).toBeLessThan(Math.abs(ax[0]));
  expect(btn[0]).toBe(1);

  // Blocked from dashing while transferCooldown > 0
  state[H.transferCooldown] = 0.3;
  writeHeuristic(state, 0, ax, ay, btn, 70);
  expect(btn[0]).toBe(0);
});

test('non-holder bot flees away in center and wall-slides tangentially/inward near rim', () => {
  const state = makeState();
  state[H.bombHolder] = 1;
  state[H.bombTimer] = 6.0;
  setPuck(state, 0, 0, 0, true, false);
  setPuck(state, 1, 100, 0, true, true);

  const ax = new Int8Array(8);
  const ay = new Int8Array(8);
  const btn = new Uint8Array(8);
  writeHeuristic(state, 0, ax, ay, btn, 60);
  // In center, flees straight away (-X)
  expect(ax[0]).toBeLessThan(-40);

  // Near rim at (340, 0) = 0.85 * R with holder at (200, 0) approaching radially outward
  setPuck(state, 0, 340, 0, true, false);
  setPuck(state, 1, 200, 0, true, true);
  writeHeuristic(state, 0, ax, ay, btn, 60);
  // Should not steer radially outward into the wall; must slide tangentially / inward
  expect(ax[0]).toBeLessThanOrEqual(20);
  expect(Math.abs(ay[0])).toBeGreaterThan(30);
});

test('levelsForMask draws distinct skill scores inside requested difficulty band', () => {
  let step = 0;
  const rng = (): number => {
    step += 1;
    return ((step * 37) % 100) / 100;
  };
  const mask = new Uint8Array([0, 1, 1, 1, 0, 0, 0, 0]);
  const easy = levelsForMask(mask, 'easy', rng);
  expect(easy[0]).toBe(0);
  expect(easy[1]).toBeGreaterThanOrEqual(11);
  expect(easy[1]).toBeLessThanOrEqual(20);
  expect(new Set([easy[1], easy[2], easy[3]]).size).toBe(3);

  const hard = levelsForMask(mask, 'hard', rng);
  expect(hard[1]).toBeGreaterThanOrEqual(50);
  expect(hard[1]).toBeLessThanOrEqual(70);
});

test('chase and flee pace scale monotonically, reach 1.0 at max Hard (70), and clamp <= 1.0', () => {
  expect(chasePace(70)).toBe(1);
  expect(chasePace(100)).toBe(1);
  expect(fleePace(70)).toBe(1);
  expect(fleePace(100)).toBe(1);

  expect(chasePace(11)).toBeLessThan(chasePace(20));
  expect(chasePace(20)).toBeLessThan(chasePace(40));
  expect(chasePace(40)).toBeLessThan(chasePace(50));
  expect(chasePace(50)).toBeLessThan(chasePace(70));

  expect(fleePace(11)).toBeLessThan(fleePace(20));
  expect(fleePace(20)).toBeLessThan(fleePace(40));
  expect(fleePace(40)).toBeLessThan(fleePace(50));
  expect(fleePace(50)).toBeLessThan(fleePace(70));

  const state = makeState();
  state[H.bombHolder] = 1;
  state[H.bombTimer] = 6.0;
  setPuck(state, 0, 0, 0, true, false);
  setPuck(state, 1, 100, 0, true, true);

  const ax = new Int8Array(8);
  const ay = new Int8Array(8);
  const btn = new Uint8Array(8);

  writeHeuristic(state, 0, ax, ay, btn, 11);
  const easyFlee = Math.abs(ax[0]);
  writeHeuristic(state, 0, ax, ay, btn, 40);
  const medFlee = Math.abs(ax[0]);
  writeHeuristic(state, 0, ax, ay, btn, 70);
  const hardFlee = Math.abs(ax[0]);
  writeHeuristic(state, 0, ax, ay, btn, 100);
  const overFlee = Math.abs(ax[0]);

  expect(easyFlee).toBeLessThan(medFlee);
  expect(medFlee).toBeLessThan(hardFlee);
  expect(hardFlee).toBe(127);
  expect(overFlee).toBe(127);

  // Holder chase at level 70 and 100
  writeHeuristic(state, 1, ax, ay, btn, 11);
  const easyChase = Math.hypot(ax[1], ay[1]);
  writeHeuristic(state, 1, ax, ay, btn, 40);
  const medChase = Math.hypot(ax[1], ay[1]);
  writeHeuristic(state, 1, ax, ay, btn, 70);
  const hardChase = Math.hypot(ax[1], ay[1]);
  writeHeuristic(state, 1, ax, ay, btn, 100);
  const overChase = Math.hypot(ax[1], ay[1]);

  expect(easyChase).toBeLessThan(medChase);
  expect(medChase).toBeLessThan(hardChase);
  expect(hardChase).toBeGreaterThanOrEqual(127);
  expect(overChase).toBeGreaterThanOrEqual(127);
});

test('non-holder bot triggers urgent flee dash when bombTimer <= 3.0 and 190 <= fDist < 240', () => {
  const state = makeState();
  state[H.bombHolder] = 1;
  setPuck(state, 0, 0, 0, true, false);
  setPuck(state, 1, 210, 0, true, true);

  const ax = new Int8Array(8);
  const ay = new Int8Array(8);
  const btn = new Uint8Array(8);

  state[H.bombTimer] = 4.0;
  writeHeuristic(state, 0, ax, ay, btn, 50);
  expect(btn[0]).toBe(0);

  state[H.bombTimer] = 3.0;
  writeHeuristic(state, 0, ax, ay, btn, 50);
  expect(btn[0]).toBe(1);
});

test('holder bot target selection prefers wall-pinned and dash-on-cooldown opponents', () => {
  const state = makeState();
  state[H.bombHolder] = 0;
  state[H.bombTimer] = 8.0;
  setPuck(state, 0, 0, 0, true, true);

  // P1 is closer (dist 290, r = 290 <= 300) than P2 (dist 310, r = 310 > 300 wall-pinned)
  setPuck(state, 1, 0, -290, true, false);
  setPuck(state, 2, 0, 310, true, false);

  const ax = new Int8Array(8);
  const ay = new Int8Array(8);
  const btn = new Uint8Array(8);
  writeHeuristic(state, 0, ax, ay, btn, 70);
  expect(ay[0]).toBeGreaterThan(0);

  // P1 is closer (dist 200, dash ready) than P2 (dist 220, dash on cooldown)
  setPuck(state, 1, 0, -200, true, false);
  setPuck(state, 2, 0, 220, true, false);
  state[PLAYER + 2 * STRIDE + 5] = 0.8;
  writeHeuristic(state, 0, ax, ay, btn, 70);
  expect(ay[0]).toBeGreaterThan(0);
});
