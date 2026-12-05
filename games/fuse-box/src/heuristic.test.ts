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

  test('bot moves off the outer ring once a wall has closed on that ring', () => {
    const sim = createFuseBoxSimulation();
    const mask = new Uint8Array([1, 0, 0, 0, 0, 0, 0, 0]);
    const levels = new Uint8Array([70, 0, 0, 0, 0, 0, 0, 0]);
    sim.startMatch([0, 1], {
      seed: 11,
      botMask: mask,
      botLevels: levels,
      onRoundStart(ctx) {
        // One wall has already closed on the outer playable ring
        ctx.terrain[gridCellIndex(1, 1, ctx.gridSize)] = GRID_TERRAIN.closedWall;
        // Clear the ground around the bot so only the closed wall drives it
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
    const dt = 1 / C.stepHz;
    for (let i = 0; i < C.stepHz * 3.1; i += 1) sim.step(dt);
    expect(sim.state[FUSE_HEADER.phaseEnum]).toBe(FUSE_PHASE.active);
    for (let i = 0; i < C.stepHz * 3; i += 1) {
      fill.fill(0, sim);
      sim.step(dt);
    }
    const n = readGridSize(sim.state);
    const cell = C.arenaSize / n;
    const b0 = playerBase(0);
    const col = gridWorldToCell(sim.state[b0]!, C.halfArena, cell, n);
    const row = gridWorldToCell(sim.state[b0 + 1]!, C.halfArena, cell, n);
    const ring = Math.min(col, row, n - 1 - col, n - 1 - row);
    expect(((sim.state[b0 + FUSE_PLAYER_OFFSET.flags]! | 0) & FUSE_FLAG.alive)).not.toBe(0);
    expect(ring).toBeGreaterThanOrEqual(2);
  });
});
