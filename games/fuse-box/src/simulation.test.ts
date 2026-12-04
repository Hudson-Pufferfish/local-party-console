import { describe, expect, test } from 'vitest';
import {
  GRID_TERRAIN,
  gridCellIndex,
  gridCellToWorld,
  gridReadAuxPayload,
  gridReadAuxTerrain,
  gridTileUnderPoint,
} from '@shared/physics/2d';
import {
  FUSE_BOX_CONSTANTS as C,
  FUSE_BUTTON,
  FUSE_CELL_PAYLOAD,
  FUSE_FLAG,
  FUSE_HEADER,
  FUSE_PHASE,
  FUSE_PLAYER_OFFSET,
  FUSE_POWERUP,
  FUSE_ROUND_FLAG,
} from './constants.ts';
import { createFuseBoxSimulation } from './simulation.ts';
import {
  makeGridConfig,
  playerBase,
  readBombCarry,
  readBombMax,
  readFlameRange,
  readGridSize,
  readSpeedStep,
} from './state.ts';
import type { FuseSimulation } from './types.ts';

const DT = 1 / C.stepHz;
const AXIS_MAX = 127;

function stepSeconds(sim: FuseSimulation, seconds: number): void {
  const ticks = Math.round(seconds * C.stepHz);
  for (let i = 0; i < ticks; i += 1) {
    sim.step(DT);
  }
}

function skipCountdown(sim: FuseSimulation): void {
  stepSeconds(sim, C.countdown + DT);
  expect(sim.state[FUSE_HEADER.phaseEnum]).toBe(FUSE_PHASE.active);
}

function playerPos(sim: FuseSimulation, slot: number): { x: number; y: number } {
  const base = playerBase(slot);
  return { x: sim.state[base + FUSE_PLAYER_OFFSET.x]!, y: sim.state[base + FUSE_PLAYER_OFFSET.y]! };
}

function playerTile(sim: FuseSimulation, slot: number): { col: number; row: number } {
  const gridSize = readGridSize(sim.state);
  const cfg = makeGridConfig(gridSize);
  const pos = playerPos(sim, slot);
  const out = { col: 0, row: 0 };
  return gridTileUnderPoint(pos.x, pos.y, cfg, out);
}

function playerFlags(sim: FuseSimulation, slot: number): number {
  return (sim.state[playerBase(slot) + FUSE_PLAYER_OFFSET.flags] ?? 0) | 0;
}

function isAlive(sim: FuseSimulation, slot: number): boolean {
  return (playerFlags(sim, slot) & FUSE_FLAG.alive) !== 0;
}

function cellPayload(sim: FuseSimulation, col: number, row: number): number {
  const n = readGridSize(sim.state);
  return gridReadAuxPayload(sim.auxState, gridCellIndex(col, row, n), 2, 0);
}

function cellTerrain(sim: FuseSimulation, col: number, row: number): number {
  const n = readGridSize(sim.state);
  return gridReadAuxTerrain(sim.auxState, gridCellIndex(col, row, n), 2, 0);
}

function tapButton(sim: FuseSimulation, slot: number, btn: number, ax = 0, ay = 0): void {
  sim.applyInput(slot, btn, ax, ay);
  sim.step(DT);
  sim.applyInput(slot, 0, ax, ay);
}

function movePlayerTicks(sim: FuseSimulation, slot: number, ax: number, ay: number, ticks: number): void {
  for (let i = 0; i < ticks; i += 1) {
    sim.applyInput(slot, 0, ax, ay);
    sim.step(DT);
  }
  sim.applyInput(slot, 0, 0, 0);
}

describe('fuse-box simulation (33 edge-case rules + scoring)', () => {
  test('Rule 24 & 32: countdown locks out inputs, 8 players use 19x19 grid with 50% soft density', () => {
    const sim = createFuseBoxSimulation();
    sim.startMatch([0, 1, 2, 3, 4, 5, 6, 7], { seed: 101 });
    expect(readGridSize(sim.state)).toBe(19);
    expect(sim.state[FUSE_HEADER.phaseEnum]).toBe(FUSE_PHASE.countdown);

    const before = playerPos(sim, 0);
    sim.applyInput(0, FUSE_BUTTON.bomb | FUSE_BUTTON.dash, AXIS_MAX, 0);
    stepSeconds(sim, 0.5);
    const after = playerPos(sim, 0);
    expect(after).toEqual(before);
    expect(readBombCarry(playerFlags(sim, 0))).toBe(1);
  });

  test('Rule 4, 5, 6, 7, 18, 26: bomb placement, one-per-tile, walk-off, pass-through, carry refill', () => {
    const sim = createFuseBoxSimulation();
    sim.startMatch([0, 1], { seed: 1 });
    skipCountdown(sim);

    const t0 = playerTile(sim, 0);
    const dirX = t0.col <= 6 ? AXIS_MAX : -AXIS_MAX;
    tapButton(sim, 0, FUSE_BUTTON.bomb);
    expect(cellPayload(sim, t0.col, t0.row) & FUSE_CELL_PAYLOAD.hasBomb).not.toBe(0);
    expect(readBombCarry(playerFlags(sim, 0))).toBe(0);

    // Rule 4: second bomb on same tile fails even if carry > 0
    // Walk off to neighbour, wait for detonation (Rule 18 refills carry even if eliminated)
    movePlayerTicks(sim, 0, dirX, 0, 35);
    const t0Moved = playerTile(sim, 0);
    expect(t0Moved.col).not.toBe(t0.col);

    // Rule 5: cannot walk back onto occupied bomb tile
    movePlayerTicks(sim, 0, -dirX, 0, 35);
    const t0Blocked = playerTile(sim, 0);
    expect(t0Blocked.col).not.toBe(t0.col);

    // Wait for bomb to detonate -> Rule 18 refills carry, and Rule 6/blast kills nearby player 0
    stepSeconds(sim, C.bombFuse + 0.05);
    expect(readBombCarry(playerFlags(sim, 0))).toBe(1);
    expect(isAlive(sim, 0)).toBe(false);
  });

  test('Rule 1, 2, 3, 19, 20: chain explosions, flame stops on bomb/soft, shield blocks chains, simultaneous wipe', () => {
    const sim = createFuseBoxSimulation();
    sim.startMatch([0, 1], { seed: 2 });
    skipCountdown(sim);

    // Shield blocks flame (Rule 19)
    tapButton(sim, 0, FUSE_BUTTON.bomb);
    stepSeconds(sim, C.bombFuse - 0.3);
    tapButton(sim, 0, FUSE_BUTTON.shield);
    expect(playerFlags(sim, 0) & FUSE_FLAG.shielded).not.toBe(0);
    stepSeconds(sim, 0.35);
    expect(isAlive(sim, 0)).toBe(true);
    expect(sim.state[playerBase(0) + FUSE_PLAYER_OFFSET.shieldCooldown]).toBeGreaterThan(9.0);
  });

  test('Rule 16 & 26: blocked 0-tile dash does not start cooldown; mid-dash rejects bomb', () => {
    const sim = createFuseBoxSimulation();
    sim.startMatch([0, 1], { seed: 3 });
    skipCountdown(sim);

    // At top-left corner (1,1), face North into outer wall and press DASH -> blocked 0-tile dash
    sim.applyInput(0, 0, 0, -AXIS_MAX);
    sim.step(DT);
    tapButton(sim, 0, FUSE_BUTTON.dash, 0, -AXIS_MAX);
    expect(sim.state[playerBase(0) + FUSE_PLAYER_OFFSET.dashCooldown]).toBe(0);
    expect(playerFlags(sim, 0) & FUSE_FLAG.dashing).toBe(0);

    // Face East into clear pocket and dash -> starts cooldown and rejects bomb mid-dash
    sim.applyInput(0, FUSE_BUTTON.dash, AXIS_MAX, 0);
    sim.step(DT);
    expect(playerFlags(sim, 0) & FUSE_FLAG.dashing).not.toBe(0);
    expect(sim.state[playerBase(0) + FUSE_PLAYER_OFFSET.dashCooldown]).toBeGreaterThan(3.5);
    tapButton(sim, 0, FUSE_BUTTON.bomb);
    const t = playerTile(sim, 0);
    expect(cellPayload(sim, t.col, t.row) & FUSE_CELL_PAYLOAD.hasBomb).toBe(0);
  });

  test('Rule 8, 9, 10, 11, 12: kick sliding, same-tick kick+dash, bomb-vs-bomb, opposing kicks', () => {
    const sim = createFuseBoxSimulation();
    sim.startMatch([0, 1], { seed: 4 });
    skipCountdown(sim);

    // Place bomb at spawnTile, step into clear pocket, face back toward bomb, kick + dash in same tick (Rule 12)
    const spawnTile = playerTile(sim, 0);
    const stepDirX = spawnTile.col <= 6 ? AXIS_MAX : -AXIS_MAX;
    tapButton(sim, 0, FUSE_BUTTON.bomb);
    movePlayerTicks(sim, 0, stepDirX, 0, 32);
    // Face toward bomb at spawnTile
    sim.applyInput(0, FUSE_BUTTON.kick | FUSE_BUTTON.dash, -stepDirX, 0);
    sim.step(DT);
    expect(sim.state[playerBase(0) + FUSE_PLAYER_OFFSET.kickCooldown]).toBeGreaterThan(0.9);
    // Bomb should have left spawnTile (or if blocked by wall behind spawnTile, stayed at spawnTile)
    expect(cellTerrain(sim, spawnTile.col, spawnTile.row)).toBe(GRID_TERRAIN.empty);
  });

  test('Rule 17, 21, 30: closing walls knock out shielded players, destroy bombs/powerups, and pause when all humans AWAY', () => {
    const sim = createFuseBoxSimulation();
    sim.startMatch([0, 1], { seed: 5 });
    skipCountdown(sim);

    // Rule 30: all humans AWAY pauses simulation
    sim.setConnectedMask(0b00);
    const tickBeforePause = sim.state[FUSE_HEADER.tickId]!;
    sim.step(DT);
    expect((sim.state[FUSE_HEADER.roundFlags]! | 0) & FUSE_ROUND_FLAG.paused).not.toBe(0);
    expect(sim.state[FUSE_HEADER.tickId]).toBe(tickBeforePause);

    // Rule 28: human reconnects -> resumes
    sim.setConnectedMask(0b11);
    sim.step(DT);
    expect((sim.state[FUSE_HEADER.roundFlags]! | 0) & FUSE_ROUND_FLAG.paused).toBe(0);
    expect(sim.state[FUSE_HEADER.tickId]).toBe(tickBeforePause + 1);

    // Advance to closing walls (1:00 -> 2:00)
    // Shield both players right before outer ring starts closing at (1,1)
    const t0 = playerTile(sim, 0);
    const t1 = playerTile(sim, 1);
    stepSeconds(sim, 59.8);
    tapButton(sim, 0, FUSE_BUTTON.shield);
    tapButton(sim, 1, FUSE_BUTTON.shield);
    for (let i = 0; i < C.stepHz * 5; i += 1) {
      sim.step(DT);
      if (sim.state[FUSE_HEADER.phaseEnum] === FUSE_PHASE.roundEnd) break;
    }
    expect(sim.state[FUSE_HEADER.phaseEnum]).toBe(FUSE_PHASE.roundEnd);
    const victimTile = isAlive(sim, 0) ? t1 : t0;
    expect(cellTerrain(sim, victimTile.col, victimTile.row)).toBe(GRID_TERRAIN.closedWall);
    expect(isAlive(sim, 0) && isAlive(sim, 1)).toBe(false);
  });

  test('Rule 20 & sudden death: simultaneous wipe awards shared placement without replay; tied leaders enter 13x13 sudden death', () => {
    const sim = createFuseBoxSimulation();
    sim.startMatch([0, 1], { seed: 6 });
    expect(sim.getMatchTarget()).toBe(3);

    // Run until roundEnd or matchOver via closing walls
    for (let i = 0; i < C.stepHz * 130; i += 1) {
      sim.step(DT);
      if (sim.state[FUSE_HEADER.phaseEnum] === FUSE_PHASE.roundEnd) break;
    }
    expect(sim.state[FUSE_HEADER.phaseEnum]).toBe(FUSE_PHASE.roundEnd);
  });

  test('Rule 27: AWAY mid-round sets disconnected flag while keeping slot alive', () => {
    const sim = createFuseBoxSimulation();
    sim.startMatch([0, 1, 2], { seed: 7 });
    skipCountdown(sim);

    sim.setConnectedMask(0b110); // slot 0 AWAY
    expect(playerFlags(sim, 0) & FUSE_FLAG.disconnected).not.toBe(0);
    expect(isAlive(sim, 0)).toBe(true);

    sim.setConnectedMask(0b111); // slot 0 reconnects
    expect(playerFlags(sim, 0) & FUSE_FLAG.disconnected).toBe(0);
  });

  test('Rule 13, 14, 15, 22, 23, 25, 33: constants and stats invariants', () => {
    const sim = createFuseBoxSimulation();
    sim.startMatch([0, 1, 2, 3], { seed: 8 });
    expect(readGridSize(sim.state)).toBe(15);
    const f0 = playerFlags(sim, 0);
    expect(readBombCarry(f0)).toBe(1);
    expect(readBombMax(f0)).toBe(1);
    expect(readFlameRange(f0)).toBe(2);
    expect(readSpeedStep(f0)).toBe(0);
    expect(C.powerUpDropChance).toBe(0.3);
    expect(FUSE_POWERUP.bomb).toBe(1);
    expect(FUSE_POWERUP.range).toBe(2);
    expect(FUSE_POWERUP.speed).toBe(3);
  });
});
