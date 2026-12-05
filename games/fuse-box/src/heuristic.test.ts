import { describe, expect, test } from 'vitest';
import { createBotFill } from '@shared/engine/participants';
import {
  GRID_DIR,
  GRID_TERRAIN,
  gridCellIndex,
  gridReadAuxPayload,
  gridWorldToCell,
} from '@shared/physics/2d';
import {
  FUSE_BOX_CONSTANTS as C,
  FUSE_BUTTON,
  FUSE_CELL_PAYLOAD,
  FUSE_FLAG,
  FUSE_HEADER,
  FUSE_PHASE,
  FUSE_PLAYER_OFFSET,
} from './constants.ts';
import { levelsForMask, standbyBotLevel, writeHeuristic } from './heuristic.ts';
import { createFuseBoxSimulation } from './simulation.ts';
import { playerBase, readGridSize } from './state.ts';

describe('fuse-box heuristic bot', () => {
  test('writes valid zeroed output during countdown or when eliminated', () => {
    const sim = createFuseBoxSimulation();
    sim.startMatch([0, 1], { seed: 42 });
    const axisX = new Int8Array(C.maxPlayers);
    const axisY = new Int8Array(C.maxPlayers);
    const buttons = new Uint8Array(C.maxPlayers);

    writeHeuristic(sim.state, 0, axisX, axisY, buttons, 60, sim.auxState);
    expect(axisX[0]).toBe(0);
    expect(axisY[0]).toBe(0);
    expect(buttons[0]).toBe(0);
  });

  test('bot escapes own bomb blast and obeys human rules', () => {
    const sim = createFuseBoxSimulation();
    sim.startMatch([0, 1], { seed: 42 });
    const dt = 1 / C.stepHz;
    // Skip countdown
    for (let i = 0; i < C.stepHz * 3.1; i += 1) sim.step(dt);
    expect(sim.state[FUSE_HEADER.phaseEnum]).toBe(FUSE_PHASE.active);

    const axisX = new Int8Array(C.maxPlayers);
    const axisY = new Int8Array(C.maxPlayers);
    const buttons = new Uint8Array(C.maxPlayers);

    // Force bot 0 to place a bomb, then let heuristic steer away
    sim.applyInput(0, FUSE_BUTTON.bomb, 0, 0);
    sim.step(dt);

    let moved = false;
    for (let i = 0; i < C.stepHz * 2.8; i += 1) {
      writeHeuristic(sim.state, 0, axisX, axisY, buttons, 80, sim.auxState);
      if (axisX[0] !== 0 || axisY[0] !== 0) moved = true;
      sim.applyInput(0, buttons[0]!, axisX[0]!, axisY[0]!);
      sim.step(dt);
    }
    expect(moved).toBe(true);
    expect((sim.state[playerBase(0) + FUSE_PLAYER_OFFSET.flags]! | 0) & FUSE_FLAG.alive).not.toBe(0);
  });

  test('B5: standbyBotLevel takes over AWAY human and hands back on reconnect', () => {
    const sim = createFuseBoxSimulation();
    sim.startMatch([0, 1], { seed: 42 });
    const dt = 1 / C.stepHz;
    for (let i = 0; i < C.stepHz * 3.1; i += 1) sim.step(dt);

    const botFill = createBotFill(writeHeuristic, levelsForMask, standbyBotLevel);
    botFill.arm(new Uint8Array(C.maxPlayers));
    expect(botFill.fill(0, sim)).toBe(false);

    sim.setConnectedMask(0b10);
    expect(botFill.fill(0, sim)).toBe(true);

    sim.setConnectedMask(0b11);
    expect(botFill.fill(0, sim)).toBe(false);
  });

  test('bots in odd slots still move when the shared bot fill only calls writers on even ticks', () => {
    // Levels 51..64 give cadence 4; slot 1 used to never reach a decision tick.
    const sim = createFuseBoxSimulation();
    const mask = new Uint8Array([1, 1, 0, 0, 0, 0, 0, 0]);
    const levels = new Uint8Array([55, 55, 0, 0, 0, 0, 0, 0]);
    sim.startMatch([0, 1], { seed: 7, botMask: mask, botLevels: levels });
    const fill = createBotFill(writeHeuristic, levelsForMask, standbyBotLevel);
    fill.arm(mask, 'hard', levels);
    const dt = 1 / C.stepHz;
    for (let i = 0; i < C.stepHz * 3.1; i += 1) sim.step(dt);
    const b1 = playerBase(1);
    const startX = sim.state[b1]!;
    const startY = sim.state[b1 + 1]!;
    for (let i = 0; i < C.stepHz * 2; i += 1) {
      fill.fill(0, sim);
      fill.fill(1, sim);
      sim.step(dt);
    }
    const moved = Math.abs(sim.state[b1]! - startX) + Math.abs(sim.state[b1 + 1]! - startY);
    expect(moved).toBeGreaterThan(10);
  });

  test('bots never walk into an active flame and most survive 40 s of a 4-bot round', () => {
    const dt = 1 / C.stepHz;
    let walkedIntoFlame = 0;
    let deaths = 0;
    for (const seed of [1, 2, 3, 4]) {
      const sim = createFuseBoxSimulation();
      const mask = new Uint8Array([1, 1, 1, 1, 0, 0, 0, 0]);
      const levels = new Uint8Array([55, 60, 65, 70, 0, 0, 0, 0]);
      sim.startMatch([0, 1, 2, 3], { seed, botMask: mask, botLevels: levels });
      const fill = createBotFill(writeHeuristic, levelsForMask, standbyBotLevel);
      fill.arm(mask, 'hard', levels);
      const prevTile = new Int16Array(4).fill(-1);
      const prevFlame = new Uint8Array(C.maxGridCells);
      for (let t = 0; t < C.stepHz * 40 && sim.state[FUSE_HEADER.phaseEnum] !== FUSE_PHASE.roundEnd; t += 1) {
        for (let s = 0; s < 4; s += 1) fill.fill(s, sim);
        sim.step(dt);
        if (sim.state[FUSE_HEADER.phaseEnum] !== FUSE_PHASE.active) continue;
        const n = readGridSize(sim.state);
        const cell = C.arenaSize / n;
        for (let s = 0; s < 4; s += 1) {
          const b = playerBase(s);
          const tile = gridCellIndex(
            gridWorldToCell(sim.state[b]!, C.halfArena, cell, n),
            gridWorldToCell(sim.state[b + 1]!, C.halfArena, cell, n),
            n,
          );
          const alive = ((sim.state[b + FUSE_PLAYER_OFFSET.flags]! | 0) & FUSE_FLAG.alive) !== 0;
          if (!alive && prevTile[s]! >= 0) {
            deaths += 1;
            if (tile !== prevTile[s] && prevFlame[tile] === 1) walkedIntoFlame += 1;
          }
          prevTile[s] = alive ? tile : -1;
        }
        for (let i = 0; i < n * n; i += 1) {
          prevFlame[i] = (gridReadAuxPayload(sim.auxState, i, 2, 0) & FUSE_CELL_PAYLOAD.flame) !== 0 ? 1 : 0;
        }
      }
    }
    expect(walkedIntoFlame).toBe(0);
    expect(deaths).toBeLessThan(16);
  }, 30_000);

  test('bot does not drop a bomb when no safe tile is reachable before the fuse ends', () => {
    const sim = createFuseBoxSimulation();
    sim.startMatch([0, 1], {
      seed: 3,
      onRoundStart(ctx) {
        ctx.terrain[gridCellIndex(2, 1, ctx.gridSize)] = GRID_TERRAIN.soft;
        ctx.terrain[gridCellIndex(1, 2, ctx.gridSize)] = GRID_TERRAIN.soft;
        ctx.setPlayerTile(0, 1, 1, GRID_DIR.east);
      },
    });
    const dt = 1 / C.stepHz;
    for (let i = 0; i < C.stepHz * 3.1; i += 1) sim.step(dt);
    const axisX = new Int8Array(C.maxPlayers);
    const axisY = new Int8Array(C.maxPlayers);
    const buttons = new Uint8Array(C.maxPlayers);
    for (let i = 0; i < C.stepHz; i += 1) {
      writeHeuristic(sim.state, 0, axisX, axisY, buttons, 70, sim.auxState);
      expect(buttons[0]! & FUSE_BUTTON.bomb).toBe(0);
      sim.applyInput(0, buttons[0]!, axisX[0]!, axisY[0]!);
      sim.step(dt);
    }
  });

  test('bot leaves the outer ring during the warning, and escapes when the ring is urgent', () => {
    const setup = () => {
      const sim = createFuseBoxSimulation();
      const mask = new Uint8Array([1, 0, 0, 0, 0, 0, 0, 0]);
      const levels = new Uint8Array([70, 0, 0, 0, 0, 0, 0, 0]);
      sim.startMatch([0, 1], {
        seed: 11,
        botMask: mask,
        botLevels: levels,
        onRoundStart(ctx) {
          // Clear the ground around the bot so only the ring drives it
          for (let r = 1; r <= 3; r += 1) {
            for (let c = 4; c <= 8; c += 1) {
              ctx.terrain[gridCellIndex(c, r, ctx.gridSize)] = GRID_TERRAIN.empty;
            }
          }
          ctx.setPlayerTile(0, 6, 1, GRID_DIR.south);
          ctx.setPlayerTile(1, 11, 11, GRID_DIR.west);
        },
      });
      const fill = createBotFill(writeHeuristic, levelsForMask, standbyBotLevel);
      fill.arm(mask, 'hard', levels);
      return { sim, fill };
    };
    const botRing = (sim: ReturnType<typeof createFuseBoxSimulation>): number => {
      const n = readGridSize(sim.state);
      const cell = C.arenaSize / n;
      const b0 = playerBase(0);
      const col = gridWorldToCell(sim.state[b0]!, C.halfArena, cell, n);
      const row = gridWorldToCell(sim.state[b0 + 1]!, C.halfArena, cell, n);
      return Math.min(col, row, n - 1 - col, n - 1 - row);
    };
    const botAlive = (sim: ReturnType<typeof createFuseBoxSimulation>): boolean =>
      ((sim.state[playerBase(0) + FUSE_PLAYER_OFFSET.flags]! | 0) & FUSE_FLAG.alive) !== 0;
    const dt = 1 / C.stepHz;

    // Warning case: the bot plays from the start and is off ring 0 before the
    // first ring closes at 30 s (the outline runs from 20 s).
    const warned = setup();
    for (let i = 0; i < C.stepHz * 3.1; i += 1) warned.sim.step(dt);
    expect(warned.sim.state[FUSE_HEADER.phaseEnum]).toBe(FUSE_PHASE.active);
    for (let i = 0; i < C.stepHz * 29.8; i += 1) {
      warned.fill.fill(0, warned.sim);
      warned.sim.step(dt);
    }
    expect(warned.sim.state[FUSE_HEADER.roundElapsed]).toBeGreaterThan(29.5);
    expect(botAlive(warned.sim)).toBe(true);
    expect(botRing(warned.sim)).toBeGreaterThanOrEqual(2);

    // Urgent variant: the bot stands on ring 0 until 2.5 s before the close,
    // then gets 1.5 s of bot play and must be off the ring, alive.
    const urgent = setup();
    for (let i = 0; i < C.stepHz * 3.1; i += 1) urgent.sim.step(dt);
    for (let i = 0; i < C.stepHz * 27.4; i += 1) urgent.sim.step(dt);
    expect(urgent.sim.state[FUSE_HEADER.nextRingIn]).toBeGreaterThan(2);
    expect(urgent.sim.state[FUSE_HEADER.nextRingIn]).toBeLessThan(3);
    expect(botRing(urgent.sim)).toBe(1);
    for (let i = 0; i < C.stepHz * 1.5; i += 1) {
      urgent.fill.fill(0, urgent.sim);
      urgent.sim.step(dt);
    }
    expect(botAlive(urgent.sim)).toBe(true);
    expect(botRing(urgent.sim)).toBeGreaterThanOrEqual(2);
  });

  test('bots do not freeze under a constant outline', () => {
    // Step 0 of issue #248 measured this still-tick ratio on main (spiral
    // walls) with this exact probe: 2632 still of 10800 living-bot ticks.
    const MAIN_STILL_RATIO = 0.2437;
    const lastAxisX = new Int8Array(C.maxPlayers);
    const lastAxisY = new Int8Array(C.maxPlayers);
    const lastButtons = new Uint8Array(C.maxPlayers);
    const recording: typeof writeHeuristic = (state, slot, axisX, axisY, buttons, level, auxState) => {
      writeHeuristic(state, slot, axisX, axisY, buttons, level, auxState);
      lastAxisX[slot] = axisX[slot]!;
      lastAxisY[slot] = axisY[slot]!;
      lastButtons[slot] = buttons[slot]!;
    };
    const sim = createFuseBoxSimulation();
    const mask = new Uint8Array([1, 1, 0, 0, 0, 0, 0, 0]);
    const levels = new Uint8Array([70, 70, 0, 0, 0, 0, 0, 0]);
    sim.startMatch([0, 1], { seed: 7, botMask: mask, botLevels: levels });
    const fill = createBotFill(recording, levelsForMask, standbyBotLevel);
    fill.arm(mask, 'hard', levels);
    const dt = 1 / C.stepHz;
    for (let i = 0; i < C.stepHz * 3.1; i += 1) sim.step(dt);
    expect(sim.state[FUSE_HEADER.phaseEnum]).toBe(FUSE_PHASE.active);
    let still = 0;
    let living = 0;
    for (let t = 0; t < C.stepHz * 45; t += 1) {
      if (sim.state[FUSE_HEADER.phaseEnum] !== FUSE_PHASE.active) break;
      for (let s = 0; s < 2; s += 1) fill.fill(s, sim);
      for (let s = 0; s < 2; s += 1) {
        const alive = ((sim.state[playerBase(s) + FUSE_PLAYER_OFFSET.flags]! | 0) & FUSE_FLAG.alive) !== 0;
        if (!alive) continue;
        living += 1;
        if (lastAxisX[s] === 0 && lastAxisY[s] === 0 && lastButtons[s] === 0) still += 1;
      }
      sim.step(dt);
    }
    expect(living).toBeGreaterThan(0);
    expect(still / living).toBeLessThan(MAIN_STILL_RATIO + 0.10);
  }, 30_000);
});
