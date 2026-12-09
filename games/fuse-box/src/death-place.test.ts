import { describe, expect, test } from 'vitest';
import { GRID_DIR, GRID_TERRAIN, gridCellIndex } from '@shared/physics/2d';
import { FUSE_BOX_CONSTANTS as C, FUSE_BUTTON, FUSE_HEADER, FUSE_PHASE, FUSE_PLAYER_OFFSET } from './constants.ts';
import { createFuseBoxEventsDiff } from './events.ts';
import { createFuseBoxRoundRanking } from './round-ranking.ts';
import { createFuseBoxSimulation } from './simulation.ts';
import { playerBase, readDeathPlace, readDeathByWall } from './state.ts';
import type { FuseSimulation } from './types.ts';

const DT = 1 / C.stepHz;

// Round with every slot parked on the given tile, rows 1..n-2 cleared of soft blocks, countdown skipped.
function startRound(slotsAt: ReadonlyArray<readonly [number, number]>): FuseSimulation {
  const sim = createFuseBoxSimulation();
  sim.startMatch(slotsAt.map((_, i) => i), {
    seed: 5,
    onRoundStart(ctx) {
      if (ctx.roundIndex !== 1) return;
      for (let r = 1; r < ctx.gridSize - 1; r += 1) {
        for (let c = 1; c < ctx.gridSize - 1; c += 1) ctx.terrain[gridCellIndex(c, r, ctx.gridSize)] = GRID_TERRAIN.empty;
      }
      slotsAt.forEach(([c, r], i) => ctx.setPlayerTile(i, c, r, GRID_DIR.east));
    },
  });
  for (let i = 0; i < Math.round((C.countdown + DT) * C.stepHz); i += 1) sim.step(DT);
  expect(sim.state[FUSE_HEADER.phaseEnum]).toBe(FUSE_PHASE.active);
  return sim;
}

function bombSelf(sim: FuseSimulation, slot: number): void {
  sim.applyInput(slot, FUSE_BUTTON.bomb, 0, 0);
  sim.step(DT);
  sim.applyInput(slot, 0, 0, 0);
}

function active(sim: FuseSimulation): boolean {
  return sim.state[FUSE_HEADER.phaseEnum] === FUSE_PHASE.active;
}

function scoresOf(sim: FuseSimulation, n: number): number[] {
  return Array.from({ length: n }, (_, i) => sim.state[playerBase(i) + FUSE_PLAYER_OFFSET.score]!);
}

function placesOf(rows: ReadonlyArray<{ slot: number; place: number | null }>, n: number): Array<number | null> {
  return Array.from({ length: n }, (_, i) => rows.find((r) => r.slot === i)?.place ?? null);
}

function names(n: number): string[] {
  return Array.from({ length: n }, (_, i) => `P${i}`);
}

// Slot 0 blows itself up first, slot 3 dies to ring 2, slots 1 and 2 share the centre tile and die on the same tick (15x15).
const MIXED: ReadonlyArray<readonly [number, number]> = [[1, 1], [7, 7], [7, 7], [5, 5]];
// Eight players in a row on the outer ring: the sweep closes one tile about every 2 ticks, so they die 2 ticks apart (19x19).
const ROW8: ReadonlyArray<readonly [number, number]> = [[1, 1], [2, 1], [3, 1], [4, 1], [5, 1], [6, 1], [7, 1], [8, 1]];

describe('fuse-box death place stamp and round ranking panel', () => {
  test('the simulation stamps each knocked-out player with the place it fills, same tick shares one place', () => {
    const sim = startRound(MIXED);
    bombSelf(sim, 0);
    for (let i = 0; i < 200 * C.stepHz && active(sim); i += 1) sim.step(DT);
    const flags = (slot: number): number => sim.state[playerBase(slot) + FUSE_PLAYER_OFFSET.flags]!;
    expect([0, 1, 2, 3].map((s) => readDeathPlace(flags(s)))).toEqual([4, 1, 1, 3]);
    expect([0, 1, 2, 3].map((s) => readDeathByWall(flags(s)))).toEqual([false, true, true, true]);
  });

  test('a panel read after the whole round gives the places the scoring used', () => {
    const sim = startRound(MIXED);
    const ranking = createFuseBoxRoundRanking();
    ranking.read(sim.state, names(4));
    bombSelf(sim, 0);
    for (let i = 0; i < 200 * C.stepHz && active(sim); i += 1) sim.step(DT);
    const view = ranking.read(sim.state, names(4));
    expect(view.stage).toBe('final');
    expect(placesOf(view.rows, 4)).toEqual([4, 1, 1, 3]);
    expect(scoresOf(sim, 4)).toEqual([0, 2, 2, 1]);
  });

  test.each([1, 2, 4, 12, 120])('reading the panel every %i ticks never changes the final places', (every) => {
    const sim = startRound(ROW8);
    const ranking = createFuseBoxRoundRanking();
    let tick = 0;
    while (active(sim) && tick < 60 * C.stepHz) {
      sim.step(DT);
      tick += 1;
      if (tick % every === 0) ranking.read(sim.state, names(8));
    }
    expect(active(sim)).toBe(false);
    const view = ranking.read(sim.state, names(8));
    expect(scoresOf(sim, 8)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    expect(placesOf(view.rows, 8)).toEqual([8, 7, 6, 5, 4, 3, 2, 1]);
  });

  test('live preview of a wall tie is the split points, not the full points of the best place', () => {
    // 15x15, 5 players: slot 0 bombs itself, slots 1 and 2 share a ring 1 tile, slots 3 and 4 hide on the centre.
    const sim = startRound([[1, 1], [2, 2], [2, 2], [7, 7], [7, 7]]);
    const ranking = createFuseBoxRoundRanking();
    ranking.read(sim.state, names(5));
    bombSelf(sim, 0);
    let tick = 0;
    const dead = (slot: number): boolean => (sim.state[playerBase(slot) + FUSE_PLAYER_OFFSET.flags]! & 1) === 0;
    while (!(dead(1) && dead(2)) && tick < 120 * C.stepHz) {
      sim.step(DT);
      tick += 1;
      ranking.read(sim.state, names(5)); // read every tick, so only the preview rule is under test
    }
    expect(active(sim)).toBe(true);
    const view = ranking.read(sim.state, names(5));
    expect(view.stage).toBe('live');
    const byslot = (s: number) => view.rows.find((r) => r.slot === s)!;
    expect(placesOf(view.rows, 5)).toEqual([5, 3, 3, 1, 1]);
    // Places 3 and 4 are worth 2 + 1 = 3 points, split between two players = 1 each. Slot 0 is worth 0.
    expect([0, 1, 2].map((s) => byslot(s).preview)).toEqual([0, 1, 1]);
  });

  test('the knockout event carries the real place even when the diff spans the whole round', () => {
    const sim = startRound(MIXED);
    const diff = createFuseBoxEventsDiff();
    const prev = new Float32Array(sim.state);
    bombSelf(sim, 0);
    for (let i = 0; i < 200 * C.stepHz && active(sim); i += 1) sim.step(DT);
    const events = diff(prev, new Float32Array(sim.state));
    const knock = events
      .filter((e) => e.type === 'fuse:knockout')
      .map((e) => e.payload as { slot: number; place: number })
      .sort((a, b) => a.slot - b.slot);
    expect(knock.map((k) => k.place)).toEqual([4, 1, 1, 3]);
  });

  test('a panel opened mid-round after deaths shows stamped places instead of treating dead contenders as sitting out', () => {
    const sim = startRound(MIXED);
    bombSelf(sim, 0);
    const dead = (slot: number): boolean => (sim.state[playerBase(slot) + FUSE_PLAYER_OFFSET.flags]! & 1) === 0;
    for (let i = 0; i < 200 * C.stepHz && !(dead(0) && dead(3)); i += 1) sim.step(DT);
    expect(active(sim)).toBe(true);

    const ranking = createFuseBoxRoundRanking();
    const liveView = ranking.read(sim.state, names(4));
    expect(liveView.stage).toBe('live');
    expect(placesOf(liveView.rows, 4)).toEqual([4, 1, 1, 3]);
  });

  test('a panel whose first read happens at round end keeps sudden-death sit-outs as null while showing dead contenders', () => {
    const sim = createFuseBoxSimulation();
    sim.startMatch([0, 1, 2], {
      seed: 99,
      onRoundStart(ctx) {
        if (ctx.roundIndex === 1) {
          ctx.setScore(0, 6);
          ctx.setScore(1, 6);
          ctx.setScore(2, 2);
          for (let c = 1; c <= 5; c += 1) ctx.terrain[gridCellIndex(c, 1, ctx.gridSize)] = GRID_TERRAIN.empty;
          ctx.setPlayerTile(0, 1, 1, GRID_DIR.east);
          ctx.setPlayerTile(1, 1, 1, GRID_DIR.east);
          ctx.setPlayerTile(2, 11, 11, GRID_DIR.west);
        }
        if (ctx.suddenDeath) {
          for (let r = 1; r < ctx.gridSize - 1; r += 1) {
            for (let c = 1; c < ctx.gridSize - 1; c += 1) ctx.terrain[gridCellIndex(c, r, ctx.gridSize)] = GRID_TERRAIN.empty;
          }
          ctx.setPlayerTile(0, 1, 1, GRID_DIR.east);
          ctx.setPlayerTile(1, 6, 6, GRID_DIR.west);
        }
      },
    });
    for (let i = 0; i < Math.round((C.countdown + DT) * C.stepHz); i += 1) sim.step(DT);
    bombSelf(sim, 0);
    for (let i = 0; i < 10 * C.stepHz && active(sim); i += 1) sim.step(DT);
    for (let i = 0; i < Math.round((C.roundEnd + 0.05) * C.stepHz); i += 1) sim.step(DT);
    for (let i = 0; i < Math.round((C.countdown + DT) * C.stepHz); i += 1) sim.step(DT);
    expect(active(sim)).toBe(true);

    bombSelf(sim, 0);
    for (let i = 0; i < 10 * C.stepHz && active(sim); i += 1) sim.step(DT);
    expect(active(sim)).toBe(false);

    const ranking = createFuseBoxRoundRanking();
    const view = ranking.read(sim.state, names(3));
    expect(view.stage).toBe('final');
    expect(placesOf(view.rows, 3)).toEqual([2, 1, null]);
  });
});
