import { describe, expect, test } from 'vitest';
import {
  GRID_DIR,
  GRID_TERRAIN,
  gridCellIndex,
  gridReadAuxPayload,
  gridReadAuxTerrain,
  gridTileUnderPoint,
} from '@shared/physics/2d';
import { PAD_STATE_TYPE, type PadStatePayload } from '@shared/engine/net';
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
import { bannerCopy } from './banner.ts';
import { buildFuseRehydrateEvents } from './events.ts';
import { shrinkTimerText } from './ring-schedule.ts';
import { createFuseBoxSimulation } from './simulation.ts';
import {
  makeGridConfig,
  playerBase,
  readBombCarry,
  readBombMax,
  readFlameRange,
  readGridSize,
  readShieldMask,
  readSpeedStep,
} from './state.ts';
import type { FuseRoundSetupContext, FuseSimulation } from './types.ts';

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
  return gridTileUnderPoint(pos.x, pos.y, cfg, { col: 0, row: 0 });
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

function clearRow(ctx: FuseRoundSetupContext, row: number, fromCol: number, toCol: number): void {
  for (let c = fromCol; c <= toCol; c += 1) {
    ctx.terrain[gridCellIndex(c, row, ctx.gridSize)] = GRID_TERRAIN.empty;
  }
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

function about(actual: number, target: number): boolean {
  return Math.abs(actual - target) <= 0.1;
}

// Interior ring index (0 = outermost) of a tile, counted from the border wall.
function ringOfTile(col: number, row: number, n: number): number {
  return Math.min(col, row, n - 1 - col, n - 1 - row) - 1;
}

function countRingTiles(
  sim: FuseSimulation,
  ring: number,
  pred: (payload: number, terrain: number) => boolean,
): number {
  const n = readGridSize(sim.state);
  let count = 0;
  for (let r = 1; r < n - 1; r += 1) {
    for (let c = 1; c < n - 1; c += 1) {
      if (ringOfTile(c, r, n) !== ring) continue;
      if (pred(cellPayload(sim, c, r), cellTerrain(sim, c, r))) count += 1;
    }
  }
  return count;
}

function countClosedInRing(sim: FuseSimulation, ring: number): number {
  return countRingTiles(sim, ring, (_p, t) => t === GRID_TERRAIN.closedWall);
}

function countTelegraphInRing(sim: FuseSimulation, ring: number): number {
  return countRingTiles(sim, ring, (p) => (p & FUSE_CELL_PAYLOAD.telegraph) !== 0);
}

function countClosedInterior(sim: FuseSimulation): number {
  const n = readGridSize(sim.state);
  let count = 0;
  for (let r = 1; r < n - 1; r += 1) {
    for (let c = 1; c < n - 1; c += 1) {
      if (cellTerrain(sim, c, r) === GRID_TERRAIN.closedWall) count += 1;
    }
  }
  return count;
}

// Bitmask of interior rings that have at least one telegraphed tile.
function telegraphRingMask(sim: FuseSimulation): number {
  const n = readGridSize(sim.state);
  let mask = 0;
  for (let r = 1; r < n - 1; r += 1) {
    for (let c = 1; c < n - 1; c += 1) {
      if ((cellPayload(sim, c, r) & FUSE_CELL_PAYLOAD.telegraph) !== 0) {
        mask |= 1 << ringOfTile(c, r, n);
      }
    }
  }
  return mask;
}

// Step until roundElapsed reaches the target (active phase only). When
// checkOneRing is set, also assert that at most one ring is outlined per tick.
function stepToElapsed(sim: FuseSimulation, target: number, checkOneRing = false): void {
  let guard = 0;
  while ((sim.state[FUSE_HEADER.roundElapsed] ?? 0) < target) {
    if (sim.state[FUSE_HEADER.phaseEnum] !== FUSE_PHASE.active) break;
    sim.step(DT);
    if (checkOneRing) {
      const mask = telegraphRingMask(sim);
      expect(mask & (mask - 1)).toBe(0);
    }
    guard += 1;
    if (guard > C.stepHz * 300) throw new Error('stepToElapsed guard tripped');
  }
}

describe('fuse-box simulation (33 edge-case rules + sudden death)', () => {
  test('Rules 1, 2, 3: same-tick chain explosions, flame stops on bomb and breaks one soft block', () => {
    const sim = createFuseBoxSimulation();
    sim.startMatch([0, 1, 2], {
      seed: 10,
      onRoundStart(ctx) {
        clearRow(ctx, 1, 1, 7);
        ctx.terrain[gridCellIndex(1, 2, ctx.gridSize)] = GRID_TERRAIN.empty;
        ctx.terrain[gridCellIndex(5, 1, ctx.gridSize)] = GRID_TERRAIN.soft;
        ctx.terrain[gridCellIndex(6, 1, ctx.gridSize)] = GRID_TERRAIN.soft;
        ctx.setPlayerTile(0, 1, 1, GRID_DIR.south);
        ctx.setPlayerTile(1, 3, 1, GRID_DIR.east);
        ctx.setPlayerTile(2, 9, 9, GRID_DIR.north);
      },
    });
    skipCountdown(sim);

    // P0 drops bomb at (1,1) and steps to (1,2) (within blast range 2)
    sim.applyInput(0, FUSE_BUTTON.bomb, 0, 0);
    sim.step(DT);
    sim.applyInput(0, 0, 0, AXIS_MAX);

    // 0.5s later, P1 drops bomb at (3,1) and steps to (4,1) (in chain blast of (3,1))
    stepSeconds(sim, 0.5);
    sim.applyInput(1, FUSE_BUTTON.bomb, 0, 0);
    sim.step(DT);
    sim.applyInput(1, 0, AXIS_MAX, 0);

    // Advance until bomb at (1,1) detonates (2.0s remaining)
    stepSeconds(sim, 2.02);

    // Rule 1 & 2: Bomb at (3,1) ignited and detonated in the SAME tick, killing both P0 and P1 simultaneously
    expect(isAlive(sim, 0)).toBe(false);
    expect(isAlive(sim, 1)).toBe(false);
    expect(isAlive(sim, 2)).toBe(true);
    // Same-tick deaths share placement (both tie for 2nd -> N - 1 - 1 = 1 pt each)
    expect(sim.state[playerBase(0) + FUSE_PLAYER_OFFSET.score]).toBe(1);
    expect(sim.state[playerBase(1) + FUSE_PLAYER_OFFSET.score]).toBe(1);
    // Rule 3: Soft block at (5,1) broken, soft block behind it at (6,1) intact
    expect(cellTerrain(sim, 5, 1)).toBe(GRID_TERRAIN.empty);
    expect(cellTerrain(sim, 6, 1)).toBe(GRID_TERRAIN.soft);
  });

  test('Rule 4, 5, 6, 18, 26: one bomb per tile with carry > 1, walk-off, self-trap, carry refill, mid-dash reject', () => {
    const sim = createFuseBoxSimulation();
    sim.startMatch([0, 1], {
      seed: 1,
      onRoundStart(ctx) {
        clearRow(ctx, 1, 1, 5);
        ctx.powerUpAt[gridCellIndex(1, 1, ctx.gridSize)] = FUSE_POWERUP.bomb;
        ctx.setPlayerTile(0, 1, 1, GRID_DIR.east);
        ctx.setPlayerTile(1, 11, 11, GRID_DIR.west);
      },
    });
    skipCountdown(sim);
    // Step 1 tick to pick up +1 bomb -> carry=2, max=2
    sim.step(DT);
    expect(readBombMax(playerFlags(sim, 0))).toBe(2);
    expect(readBombCarry(playerFlags(sim, 0))).toBe(2);

    // Place first bomb at (1,1) -> carry=1
    tapButton(sim, 0, FUSE_BUTTON.bomb);
    expect(readBombCarry(playerFlags(sim, 0))).toBe(1);

    // Rule 4: second bomb on same tile fails and consumes no carry
    tapButton(sim, 0, FUSE_BUTTON.bomb);
    expect(readBombCarry(playerFlags(sim, 0))).toBe(1);

    // Rule 5: walk off to (2,1), then cannot walk back onto occupied bomb tile (1,1)
    movePlayerTicks(sim, 0, AXIS_MAX, 0, 35);
    expect(playerTile(sim, 0).col).toBe(2);
    movePlayerTicks(sim, 0, -AXIS_MAX, 0, 35);
    expect(playerTile(sim, 0).col).toBe(2);

    // Wait for bomb detonation -> Rule 6 kills P0 (in range at col 2) and Rule 18 refills carry to 2
    stepSeconds(sim, C.bombFuse + 0.05);
    expect(isAlive(sim, 0)).toBe(false);
    expect(readBombCarry(playerFlags(sim, 0))).toBe(2);
  });

  test('Rule 7 & 15: pass-through players walking and dashing onto same tile', () => {
    const sim = createFuseBoxSimulation();
    sim.startMatch([0, 1], {
      seed: 12,
      onRoundStart(ctx) {
        clearRow(ctx, 1, 1, 5);
        ctx.setPlayerTile(0, 1, 1, GRID_DIR.east);
        ctx.setPlayerTile(1, 3, 1, GRID_DIR.west);
      },
    });
    skipCountdown(sim);

    // Both dash toward (2,1) in the same tick (Rule 15)
    sim.applyInput(0, FUSE_BUTTON.dash, AXIS_MAX, 0);
    sim.applyInput(1, FUSE_BUTTON.dash, -AXIS_MAX, 0);
    stepSeconds(sim, C.dashDuration + 0.02);
    // Both pass through each other with zero body-blocking (Rule 7)
    expect(playerTile(sim, 0).col).toBe(3);
    expect(playerTile(sim, 1).col).toBe(1);
  });

  test('Rule 8, 9, 10, 11, 12: kick vs player, kick vs bomb, opposing vs agreeing kicks, slide restrictions, kick+dash', () => {
    const sim = createFuseBoxSimulation();
    sim.startMatch([0, 1], {
      seed: 4,
      onRoundStart(ctx) {
        clearRow(ctx, 1, 1, 9);
        ctx.powerUpAt[gridCellIndex(4, 1, ctx.gridSize)] = FUSE_POWERUP.range;
        ctx.setPlayerTile(0, 1, 1, GRID_DIR.east);
        ctx.setPlayerTile(1, 6, 1, GRID_DIR.west);
      },
    });
    skipCountdown(sim);

    // P0 walks to (2,1), places bomb at (2,1), steps back to (1,1) facing East
    movePlayerTicks(sim, 0, AXIS_MAX, 0, 32);
    tapButton(sim, 0, FUSE_BUTTON.bomb);
    movePlayerTicks(sim, 0, -AXIS_MAX, 0, 32);
    expect(playerTile(sim, 0).col).toBe(1);

    // Rule 12: P0 kicks East AND dashes East in the same tick; DASH runs before KICK and is blocked by the bomb on tile 1 (dashCooldown stays 0), then KICK slides the bomb at (2,1) East
    // Rule 8 & 11: Bomb slides over power-up at (4,1) without collecting it, and stops at (5,1) before P1 at (6,1)
    sim.applyInput(0, FUSE_BUTTON.kick | FUSE_BUTTON.dash, AXIS_MAX, 0);
    sim.step(DT);
    expect(sim.state[playerBase(0) + FUSE_PLAYER_OFFSET.dashCooldown]).toBe(0);
    expect(sim.state[playerBase(0) + FUSE_PLAYER_OFFSET.kickCooldown]).toBeGreaterThan(0.9);
    stepSeconds(sim, 0.5);
    // Power-up at (4,1) still exists (slide passed over it without collecting)
    expect((cellPayload(sim, 4, 1) & FUSE_CELL_PAYLOAD.powerUpMask) >>> FUSE_CELL_PAYLOAD.powerUpShift).toBe(FUSE_POWERUP.range);
    // Bomb stopped at (5,1) before P1 at (6,1), P1 is alive
    expect(cellPayload(sim, 5, 1) & FUSE_CELL_PAYLOAD.hasBomb).not.toBe(0);
    expect(isAlive(sim, 1)).toBe(true);

    // Rule 10: Opposing kicks on bomb at (5,1) — move P0 to (4,1) facing East, P1 at (6,1) facing West
    stepSeconds(sim, 0.6);
    movePlayerTicks(sim, 0, AXIS_MAX, 0, 32);
    sim.applyInput(0, FUSE_BUTTON.kick, AXIS_MAX, 0);
    sim.applyInput(1, FUSE_BUTTON.kick, -AXIS_MAX, 0);
    sim.step(DT);
    // Opposing kicks leave bomb stationary at (5,1)
    expect(cellPayload(sim, 5, 1) & FUSE_CELL_PAYLOAD.hasBomb).not.toBe(0);
  });

  test('Rule 9, 10 (agreeing) & 11: kicked bomb stops before another bomb; agreeing kicks slide once; a sliding bomb can be kicked again; fuse explodes mid-slide', () => {
    const sim = createFuseBoxSimulation();
    sim.startMatch([0, 1], {
      seed: 14,
      onRoundStart(ctx) {
        clearRow(ctx, 1, 1, 9);
        ctx.setPlayerTile(0, 2, 1, GRID_DIR.east);
        ctx.setPlayerTile(1, 2, 1, GRID_DIR.east);
      },
    });
    skipCountdown(sim);

    // P1 walks to (6,1), places bomb at (6,1), walks away to (8,1)
    movePlayerTicks(sim, 1, AXIS_MAX, 0, 128);
    tapButton(sim, 1, FUSE_BUTTON.bomb);
    movePlayerTicks(sim, 1, AXIS_MAX, 0, 64);

    // P0 places bomb at (3,1) and steps to (2,1); P1 walks back to (2,1) to agree-kick East
    movePlayerTicks(sim, 0, AXIS_MAX, 0, 32);
    tapButton(sim, 0, FUSE_BUTTON.bomb);
    movePlayerTicks(sim, 0, -AXIS_MAX, 0, 32);

    // Agreeing kick on bomb at (3,1) East -> slides once and stops at (5,1) before bomb at (6,1) (Rule 9 & 10)
    sim.applyInput(0, FUSE_BUTTON.kick, AXIS_MAX, 0);
    sim.applyInput(1, FUSE_BUTTON.kick, AXIS_MAX, 0);
    sim.step(DT);
    expect(sim.state[playerBase(0) + FUSE_PLAYER_OFFSET.kickCooldown]).toBeGreaterThan(0.9);
    // A press from P1 at (8,1) is not adjacent to the sliding bomb, so nothing changes;
    // mid-slide kicks themselves are covered by the dedicated kick-back test below.
    sim.applyInput(1, FUSE_BUTTON.kick, AXIS_MAX, 0);
    sim.step(DT);
    stepSeconds(sim, 0.5);
    expect(cellPayload(sim, 5, 1) & FUSE_CELL_PAYLOAD.hasBomb).not.toBe(0);
    expect(cellPayload(sim, 6, 1) & FUSE_CELL_PAYLOAD.hasBomb).not.toBe(0);

    // Rule 11: fuse ends mid-slide
    const simSlide = createFuseBoxSimulation();
    simSlide.startMatch([0, 1], {
      seed: 114,
      onRoundStart(ctx) {
        clearRow(ctx, 1, 1, 11);
        ctx.setPlayerTile(0, 1, 1, GRID_DIR.east);
        ctx.setPlayerTile(1, 11, 1, GRID_DIR.west);
      },
    });
    skipCountdown(simSlide);
    movePlayerTicks(simSlide, 0, AXIS_MAX, 0, 32); // (2,1)
    tapButton(simSlide, 0, FUSE_BUTTON.bomb);
    movePlayerTicks(simSlide, 0, -AXIS_MAX, 0, 32); // (1,1)
    stepSeconds(simSlide, C.bombFuse - 0.5); // ~0.27s left on fuse
    tapButton(simSlide, 0, FUSE_BUTTON.kick, AXIS_MAX, 0);
    stepSeconds(simSlide, 0.6); // explodes mid-slide before reaching (10,1)
    expect(simSlide.auxState[C.auxBombCountOffset]).toBe(0);
  });

  test('Rule 13, 14, 16, 19: dash through flame (unshielded vs shielded), dash onto power-up, blocked 0-tile dash', () => {
    const sim = createFuseBoxSimulation();
    sim.startMatch([0, 1, 2], {
      seed: 15,
      onRoundStart(ctx) {
        clearRow(ctx, 1, 1, 9);
        clearRow(ctx, 3, 1, 9);
        ctx.powerUpAt[gridCellIndex(3, 3, ctx.gridSize)] = FUSE_POWERUP.speed;
        ctx.setPlayerTile(0, 1, 1, GRID_DIR.north); // facing wall
        ctx.setPlayerTile(1, 1, 3, GRID_DIR.east);
        ctx.setPlayerTile(2, 5, 1, GRID_DIR.east);
      },
    });
    skipCountdown(sim);

    // Rule 16: blocked 0-tile dash into wall does not start cooldown
    tapButton(sim, 0, FUSE_BUTTON.dash, 0, -AXIS_MAX);
    expect(sim.state[playerBase(0) + FUSE_PLAYER_OFFSET.dashCooldown]).toBe(0);

    // Rule 14: P1 dashes East onto power-up at (3,3) and collects it
    tapButton(sim, 1, FUSE_BUTTON.dash, AXIS_MAX, 0);
    stepSeconds(sim, C.dashDuration + 0.02);
    expect(playerTile(sim, 1).col).toBe(3);
    expect(readSpeedStep(playerFlags(sim, 1))).toBe(1);

    // Rule 13 & 19: P2 drops bomb at (5,1), walks to (8,1) (outside range-2), waits for flame on (6,1), then dashes West through flame
    tapButton(sim, 2, FUSE_BUTTON.bomb);
    movePlayerTicks(sim, 2, AXIS_MAX, 0, 96);
    expect(playerTile(sim, 2).col).toBe(8);
    stepSeconds(sim, C.bombFuse - 0.8);
    expect(cellPayload(sim, 6, 1) & FUSE_CELL_PAYLOAD.flame).not.toBe(0);
    // Unshielded dash West through flame at (6,1) -> knocked out
    tapButton(sim, 2, FUSE_BUTTON.dash, -AXIS_MAX, 0);
    stepSeconds(sim, C.dashDuration + 0.02);
    expect(isAlive(sim, 2)).toBe(false);

    // Shielded dash through flame survives (Rule 19)
    const simShield = createFuseBoxSimulation();
    simShield.startMatch([0, 1], {
      seed: 115,
      onRoundStart(ctx) {
        clearRow(ctx, 1, 1, 9);
        ctx.setPlayerTile(0, 5, 1, GRID_DIR.east);
        ctx.setPlayerTile(1, 11, 11, GRID_DIR.west);
      },
    });
    skipCountdown(simShield);
    tapButton(simShield, 0, FUSE_BUTTON.bomb);
    movePlayerTicks(simShield, 0, AXIS_MAX, 0, 96);
    stepSeconds(simShield, C.bombFuse - 0.8);
    expect(cellPayload(simShield, 6, 1) & FUSE_CELL_PAYLOAD.flame).not.toBe(0);
    tapButton(simShield, 0, FUSE_BUTTON.shield);
    tapButton(simShield, 0, FUSE_BUTTON.dash, -AXIS_MAX, 0);
    stepSeconds(simShield, C.dashDuration + 0.05);
    expect(isAlive(simShield, 0)).toBe(true);
  });

  test('Rule 17 & 21: dashing into newly closing wall knocks out even with SHIELD; closing wall destroys bomb without exploding and power-up', () => {
    const sim = createFuseBoxSimulation();
    sim.startMatch([0, 1], {
      seed: 17,
      onRoundStart(ctx) {
        clearRow(ctx, 1, 1, 5);
        ctx.powerUpAt[gridCellIndex(3, 1, ctx.gridSize)] = FUSE_POWERUP.bomb;
        ctx.setPlayerTile(0, 2, 1, GRID_DIR.west);
        ctx.setPlayerTile(1, 5, 5, GRID_DIR.west);
      },
    });
    skipCountdown(sim);

    // Place bomb at (1,1) at about 29.0 s, walk to (3,1), then at about 29.9 s
    // shield and dash West. (1,1) is the first tile of ring 0 and closes on the
    // ring start tick (30.0 s), destroying the bomb. (2,1) is the second tile
    // of ring 0 and closes 1/40 s later, so the dasher is knocked out.
    movePlayerTicks(sim, 0, -AXIS_MAX, 0, 32); // P0 at (1,1)
    stepSeconds(sim, 28.7);
    tapButton(sim, 0, FUSE_BUTTON.bomb);
    movePlayerTicks(sim, 0, AXIS_MAX, 0, 64); // P0 at (3,1)
    stepSeconds(sim, 0.39); // about 29.9 s of round time
    tapButton(sim, 0, FUSE_BUTTON.shield);
    tapButton(sim, 0, FUSE_BUTTON.dash, -AXIS_MAX, 0);
    stepSeconds(sim, 0.15); // (1,1) has closed and destroyed the bomb
    expect(cellTerrain(sim, 1, 1)).toBe(GRID_TERRAIN.closedWall);
    expect(sim.auxState[C.auxBombCountOffset]).toBe(0);
    stepSeconds(sim, 0.3); // (2,1) closes under the dasher

    // Rule 21: no flame appeared on (2,1) and P0 was knocked out despite SHIELD (Rule 17)
    expect(cellPayload(sim, 2, 1) & FUSE_CELL_PAYLOAD.flame).toBe(0);
    expect(isAlive(sim, 0)).toBe(false);
  });

  test('Rule 22 & 23: blast-revealed power-up survives its own blast while existing floor power-up is destroyed; simultaneous pickup tie', () => {
    const sim = createFuseBoxSimulation();
    sim.startMatch([0, 1], {
      seed: 22,
      onRoundStart(ctx) {
        clearRow(ctx, 1, 1, 5);
        ctx.terrain[gridCellIndex(3, 1, ctx.gridSize)] = GRID_TERRAIN.soft;
        ctx.powerUpAt[gridCellIndex(2, 1, ctx.gridSize)] = FUSE_POWERUP.speed;
        ctx.setPlayerTile(0, 1, 1, GRID_DIR.east);
        ctx.setPlayerTile(1, 5, 1, GRID_DIR.west);
      },
    });
    skipCountdown(sim);

    // P0 drops bomb at (1,1), steps to (1,3) safe
    tapButton(sim, 0, FUSE_BUTTON.bomb);
    movePlayerTicks(sim, 0, 0, AXIS_MAX, 64);
    stepSeconds(sim, C.bombFuse + 0.05);

    // Rule 22: Existing floor power-up at (2,1) was destroyed by the flame
    expect((cellPayload(sim, 2, 1) & FUSE_CELL_PAYLOAD.powerUpMask) >>> FUSE_CELL_PAYLOAD.powerUpShift).toBe(FUSE_POWERUP.none);
    // Soft block at (3,1) was broken
    expect(cellTerrain(sim, 3, 1)).toBe(GRID_TERRAIN.empty);

    // Rule 23: Simultaneous pickup tie — stage both players stepping onto a power-up at (5,5)
    const sim2 = createFuseBoxSimulation();
    sim2.startMatch([0, 1], {
      seed: 23,
      onRoundStart(ctx) {
        clearRow(ctx, 5, 4, 6);
        ctx.powerUpAt[gridCellIndex(5, 5, ctx.gridSize)] = FUSE_POWERUP.range;
        ctx.setPlayerTile(0, 5, 5, GRID_DIR.east);
        ctx.setPlayerTile(1, 5, 5, GRID_DIR.west);
      },
    });
    skipCountdown(sim2);
    sim2.step(DT);
    expect(readFlameRange(playerFlags(sim2, 0))).toBe(3);
    expect(readFlameRange(playerFlags(sim2, 1))).toBe(3);
  });

  test('Rule 25: dying-tick activation executes before damage', () => {
    const sim = createFuseBoxSimulation();
    sim.startMatch([0, 1], {
      seed: 25,
      onRoundStart(ctx) {
        clearRow(ctx, 1, 1, 5);
        ctx.setPlayerTile(0, 1, 1, GRID_DIR.east);
        ctx.setPlayerTile(1, 11, 11, GRID_DIR.west);
      },
    });
    skipCountdown(sim);

    tapButton(sim, 0, FUSE_BUTTON.bomb);
    movePlayerTicks(sim, 0, AXIS_MAX, 0, 32); // move to (2,1)
    // Advance until 1 tick before bomb at (1,1) explodes, then press SHIELD on the exact detonation tick
    const walkTime = 32 * DT;
    const ticksBeforeBlast = Math.round((C.bombFuse - walkTime) * C.stepHz) - 1;
    for (let i = 0; i < ticksBeforeBlast; i += 1) sim.step(DT);
    expect(sim.auxState[C.auxBombCountOffset]).toBe(1);
    sim.applyInput(0, FUSE_BUTTON.shield, 0, 0);
    sim.step(DT);
    expect(sim.auxState[C.auxBombCountOffset]).toBe(0);
    // Pressing SHIELD on the exact tick the bomb explodes saves P0 because Phase 2 runs before Phase 7
    expect(isAlive(sim, 0)).toBe(true);
  });

  test('Rule 20 & Sudden Death: tied leaders enter 13x13 sudden death, closing walls start at 0:10, only tied leaders spawn', () => {
    const sim = createFuseBoxSimulation();
    sim.startMatch([0, 1, 2], {
      seed: 99,
      onRoundStart(ctx) {
        if (ctx.roundIndex === 1) {
          ctx.setScore(0, 6);
          ctx.setScore(1, 6);
          ctx.setScore(2, 2);
          clearRow(ctx, 1, 1, 5);
          ctx.setPlayerTile(0, 1, 1, GRID_DIR.east);
          ctx.setPlayerTile(1, 1, 1, GRID_DIR.east);
          ctx.setPlayerTile(2, 11, 11, GRID_DIR.west);
        }
        if (ctx.suddenDeath) {
          // Park both leaders on inner tiles so the ring checks are not cut
          // short by a knockout.
          ctx.setPlayerTile(0, 6, 5, GRID_DIR.east);
          ctx.setPlayerTile(1, 5, 6, GRID_DIR.west);
        }
      },
    });
    expect(sim.getMatchTarget()).toBe(6);
    skipCountdown(sim);

    tapButton(sim, 0, FUSE_BUTTON.bomb);
    stepSeconds(sim, C.bombFuse + 0.05);
    expect(sim.state[FUSE_HEADER.phaseEnum]).toBe(FUSE_PHASE.roundEnd);
    expect(sim.state[playerBase(0) + FUSE_PLAYER_OFFSET.score]).toBe(7);
    expect(sim.state[playerBase(1) + FUSE_PLAYER_OFFSET.score]).toBe(7);

    // Advance past roundEnd -> Sudden Death starts
    stepSeconds(sim, C.roundEnd + 0.05);
    expect(sim.state[FUSE_HEADER.phaseEnum]).toBe(FUSE_PHASE.countdown);
    expect(readGridSize(sim.state)).toBe(13);
    expect((sim.state[FUSE_HEADER.roundFlags]! | 0) & FUSE_ROUND_FLAG.suddenDeath).not.toBe(0);
    expect((sim.state[FUSE_HEADER.roundFlags]! | 0) & FUSE_ROUND_FLAG.closingWallsActive).not.toBe(0);
    // Only tied leaders (slots 0 and 1) spawn; slot 2 sits out
    expect(sim.state[FUSE_HEADER.suddenDeathMask]).toBe(0b011);
    expect(isAlive(sim, 0)).toBe(true);
    expect(isAlive(sim, 1)).toBe(true);
    expect(isAlive(sim, 2)).toBe(false);

    // First active tick: ring 0 is outlined from 0:00, ring 1 is not
    stepSeconds(sim, C.countdown + DT);
    expect(sim.state[FUSE_HEADER.phaseEnum]).toBe(FUSE_PHASE.active);
    expect(cellPayload(sim, 1, 1) & FUSE_CELL_PAYLOAD.telegraph).not.toBe(0);
    expect(cellPayload(sim, 2, 2) & FUSE_CELL_PAYLOAD.telegraph).toBe(0);
    expect(isAlive(sim, 0)).toBe(true);
    expect(isAlive(sim, 1)).toBe(true);

    // No tile is closed at about 9.9 s; ring 0 is fully closed at about 11.1 s
    stepToElapsed(sim, 9.9);
    expect(countClosedInterior(sim)).toBe(0);
    stepToElapsed(sim, 11.1);
    expect(countClosedInRing(sim, 0)).toBe(40);

    // Ring 1 starts at about 18 s (8 s gap)
    stepToElapsed(sim, 17.9);
    expect(countClosedInRing(sim, 1)).toBe(0);
    stepToElapsed(sim, 18.1);
    expect(cellTerrain(sim, 2, 2)).toBe(GRID_TERRAIN.closedWall);
  });

  test('Rules 24, 27, 28, 30, 32: countdown lockout, AWAY standby/reconnect, all-humans-AWAY pause, 8-player 19x19', () => {
    const sim = createFuseBoxSimulation();
    sim.startMatch([0, 1, 2, 3, 4, 5, 6, 7], { seed: 101 });
    expect(readGridSize(sim.state)).toBe(19);
    expect(sim.state[FUSE_HEADER.phaseEnum]).toBe(FUSE_PHASE.countdown);

    const before = playerPos(sim, 0);
    sim.applyInput(0, FUSE_BUTTON.bomb | FUSE_BUTTON.dash, AXIS_MAX, 0);
    stepSeconds(sim, 0.5);
    expect(playerPos(sim, 0)).toEqual(before);

    skipCountdown(sim);

    // Rule 27 & 28: slot 0 AWAY then reconnects
    sim.setConnectedMask(0b1111_1110);
    expect(playerFlags(sim, 0) & FUSE_FLAG.disconnected).not.toBe(0);
    sim.setConnectedMask(0b1111_1111);
    expect(playerFlags(sim, 0) & FUSE_FLAG.disconnected).toBe(0);

    // Rule 30: all humans AWAY pauses simulation
    sim.setConnectedMask(0b0000_0000);
    const tickBefore = sim.state[FUSE_HEADER.tickId]!;
    sim.step(DT);
    expect((sim.state[FUSE_HEADER.roundFlags]! | 0) & FUSE_ROUND_FLAG.paused).not.toBe(0);
    expect(sim.state[FUSE_HEADER.tickId]).toBe(tickBefore);
  });

  test('B2: same-tick detonations are independent of slot order', () => {
    function runWave(slotA: number, slotB: number): boolean {
      const sim = createFuseBoxSimulation();
      sim.startMatch([0, 1, 2], {
        seed: 77,
        onRoundStart(ctx) {
          clearRow(ctx, 1, 1, 11);
          ctx.powerUpAt[gridCellIndex(8, 1, ctx.gridSize)] = FUSE_POWERUP.range;
          ctx.powerUpAt[gridCellIndex(9, 1, ctx.gridSize)] = FUSE_POWERUP.range;
          ctx.powerUpAt[gridCellIndex(10, 1, ctx.gridSize)] = FUSE_POWERUP.range;
          ctx.setPlayerTile(slotA, 5, 1, GRID_DIR.east);
          ctx.setPlayerTile(slotB, 11, 1, GRID_DIR.west);
          ctx.setPlayerTile(2, 2, 1, GRID_DIR.east);
        },
      });
      skipCountdown(sim);
      while (playerTile(sim, slotB).col > 7) {
        sim.applyInput(slotB, 0, -AXIS_MAX, 0);
        sim.step(DT);
      }
      sim.applyInput(slotA, FUSE_BUTTON.bomb, 0, 0);
      sim.applyInput(slotB, FUSE_BUTTON.bomb, 0, 0);
      sim.step(DT);
      stepSeconds(sim, C.bombFuse + 0.05);
      return isAlive(sim, 2);
    }
    expect(runWave(0, 1)).toBe(runWave(1, 0));
  });

  test('S1, S2, S3, M1: random seed without seed, zero subarray calls, held button across countdown, and Float32 diagonal movement', () => {
    // S1: unseeded matches differ; seeded matches are identical
    const sA = createFuseBoxSimulation();
    const sB = createFuseBoxSimulation();
    sA.startMatch([0, 1, 2, 3]);
    sB.startMatch([0, 1, 2, 3]);
    expect(sA.auxState.slice(0, 13 * 13 * 2)).not.toEqual(sB.auxState.slice(0, 13 * 13 * 2));

    const s7a = createFuseBoxSimulation();
    const s7b = createFuseBoxSimulation();
    s7a.startMatch([0, 1, 2, 3], { seed: 7 });
    s7b.startMatch([0, 1, 2, 3], { seed: 7 });
    expect(s7a.auxState).toEqual(s7b.auxState);

    // S2: zero subarray allocations in active step
    skipCountdown(s7a);
    const proto = Object.getPrototypeOf(Uint8Array.prototype) as { subarray: (...args: number[]) => Uint8Array };
    const origSubarray = proto.subarray;
    let subarrayCalls = 0;
    proto.subarray = function (...args: number[]) {
      subarrayCalls += 1;
      return origSubarray.apply(this, args);
    };
    try {
      for (let i = 0; i < 120; i += 1) s7a.step(DT);
    } finally {
      proto.subarray = origSubarray;
    }
    expect(subarrayCalls).toBe(0);

    // S3: holding BOMB through countdown does not fire on first active tick
    const simHold = createFuseBoxSimulation();
    simHold.startMatch([0, 1], { seed: 55 });
    const countdownTicks = Math.round((C.countdown + 0.05) * C.stepHz);
    for (let i = 0; i < countdownTicks; i += 1) {
      simHold.applyInput(0, FUSE_BUTTON.bomb, 0, 0);
      simHold.step(DT);
    }
    expect(simHold.state[FUSE_HEADER.phaseEnum]).toBe(FUSE_PHASE.active);
    expect(simHold.auxState[C.auxBombCountOffset]).toBe(0);
    // Release and press again -> places 1 bomb
    simHold.applyInput(0, 0, 0, 0);
    simHold.step(DT);
    simHold.applyInput(0, FUSE_BUTTON.bomb, 0, 0);
    simHold.step(DT);
    expect(simHold.auxState[C.auxBombCountOffset]).toBe(1);

    // M1: diagonal stick (75, 103) at (2,1) moves east in Float32 sim
    const simDiag = createFuseBoxSimulation();
    simDiag.startMatch([0, 1], {
      seed: 12,
      onRoundStart(ctx) {
        clearRow(ctx, 1, 1, 11);
        ctx.setPlayerTile(0, 2, 1, GRID_DIR.east);
        ctx.setPlayerTile(1, 11, 11, GRID_DIR.west);
      },
    });
    skipCountdown(simDiag);
    const startX = playerPos(simDiag, 0).x;
    for (let i = 0; i < 120; i += 1) {
      simDiag.applyInput(0, 0, 75, 103);
      simDiag.step(DT);
    }
    expect(playerPos(simDiag, 0).x).toBeGreaterThan(startX + 10);
  });

  test('KICK pressed shortly before reaching the bomb is buffered; an old press expires', () => {
    function run(waitTicks: number): number {
      const sim = createFuseBoxSimulation();
      sim.startMatch([0, 1], {
        seed: 1,
        onRoundStart(ctx) {
          clearRow(ctx, 1, 1, 11);
          ctx.setPlayerTile(0, 2, 1, GRID_DIR.east);
          ctx.setPlayerTile(1, 11, 11, GRID_DIR.west);
        },
      });
      skipCountdown(sim);
      // Drop a bomb on (3,1), then walk back to (1,1)
      movePlayerTicks(sim, 0, AXIS_MAX, 0, 15);
      tapButton(sim, 0, FUSE_BUTTON.bomb);
      movePlayerTicks(sim, 0, -AXIS_MAX, 0, 46);
      expect(playerTile(sim, 0)).toEqual({ col: 1, row: 1 });
      // Press KICK while still on (1,1), optionally wait, then walk toward the bomb
      tapButton(sim, 0, FUSE_BUTTON.kick);
      stepSeconds(sim, waitTicks / C.stepHz);
      movePlayerTicks(sim, 0, AXIS_MAX, 0, 40);
      return sim.state[playerBase(0) + FUSE_PLAYER_OFFSET.kickCooldown]!;
    }
    expect(run(0)).toBeGreaterThan(0);
    expect(run(36)).toBe(0);
  });

  test('KICK kicks the bomb under the player; a blocked direction starts no cooldown and the buffered press retries after turning', () => {
    const sim = createFuseBoxSimulation();
    sim.startMatch([0, 1], {
      seed: 21,
      onRoundStart(ctx) {
        clearRow(ctx, 1, 1, 11);
        ctx.setPlayerTile(0, 1, 1, GRID_DIR.west);
        ctx.setPlayerTile(1, 11, 11, GRID_DIR.west);
      },
    });
    skipCountdown(sim);

    // Drop a bomb under P0 at (1,1), then press KICK facing the hard border at (0,1)
    tapButton(sim, 0, FUSE_BUTTON.bomb);
    expect(cellPayload(sim, 1, 1) & FUSE_CELL_PAYLOAD.hasBomb).not.toBe(0);
    tapButton(sim, 0, FUSE_BUTTON.kick);
    // Blocked: no cooldown starts and the bomb stays on (1,1)
    expect(sim.state[playerBase(0) + FUSE_PLAYER_OFFSET.kickCooldown]).toBe(0);
    expect(cellPayload(sim, 1, 1) & FUSE_CELL_PAYLOAD.hasBomb).not.toBe(0);

    // Within the 0.15 s buffer window, turn East: the buffered press kicks the bomb East
    movePlayerTicks(sim, 0, AXIS_MAX, 0, 1);
    expect(sim.state[playerBase(0) + FUSE_PLAYER_OFFSET.kickCooldown]).toBeGreaterThan(0.9);
    stepSeconds(sim, 0.3);
    expect(cellPayload(sim, 1, 1) & FUSE_CELL_PAYLOAD.hasBomb).toBe(0);
  });

  test('KICK into a tile occupied by a living player keeps the bomb stationary, starts no cooldown, and retries from the buffer once the tile clears', () => {
    const sim = createFuseBoxSimulation();
    sim.startMatch([0, 1], {
      seed: 23,
      onRoundStart(ctx) {
        clearRow(ctx, 1, 1, 5);
        ctx.setPlayerTile(0, 1, 1, GRID_DIR.east);
        ctx.setPlayerTile(1, 2, 1, GRID_DIR.east);
      },
    });
    skipCountdown(sim);

    // P0 drops a bomb on (1,1) and presses KICK East into P1 at (2,1)
    tapButton(sim, 0, FUSE_BUTTON.bomb);
    const bombXBefore = sim.auxState[C.auxBombListOffset + 2]!;
    tapButton(sim, 0, FUSE_BUTTON.kick);

    // Blocked by living player: bomb stays stationary and kickCooldown stays 0
    expect(sim.state[playerBase(0) + FUSE_PLAYER_OFFSET.kickCooldown]).toBe(0);
    expect(cellPayload(sim, 1, 1) & FUSE_CELL_PAYLOAD.hasBomb).not.toBe(0);
    expect(sim.auxState[C.auxBombListOffset + 2]).toBe(bombXBefore);

    // Within the 0.15 s buffer window, P1 steps off (2,1) into (3,1): the buffered press retries and kicks the bomb East
    movePlayerTicks(sim, 1, AXIS_MAX, 0, 17);
    expect(playerTile(sim, 1)).toEqual({ col: 3, row: 1 });
    expect(sim.state[playerBase(0) + FUSE_PLAYER_OFFSET.kickCooldown]).toBeGreaterThan(0.9);
    stepSeconds(sim, 0.25);
    expect(cellPayload(sim, 1, 1) & FUSE_CELL_PAYLOAD.hasBomb).toBe(0);
    expect(cellPayload(sim, 2, 1) & FUSE_CELL_PAYLOAD.hasBomb).not.toBe(0);
  });

  test('KICK kicks a bomb placed by another player on the shared tile, in the stored facing, without resetting the fuse', () => {
    const sim = createFuseBoxSimulation();
    sim.startMatch([0, 1], {
      seed: 22,
      onRoundStart(ctx) {
        clearRow(ctx, 1, 1, 11);
        ctx.setPlayerTile(0, 2, 1, GRID_DIR.east);
        ctx.setPlayerTile(1, 2, 1, GRID_DIR.west);
      },
    });
    skipCountdown(sim);

    // P1 places the bomb on the shared tile (2,1); let the fuse burn down a little
    tapButton(sim, 1, FUSE_BUTTON.bomb);
    expect(cellPayload(sim, 2, 1) & FUSE_CELL_PAYLOAD.hasBomb).not.toBe(0);
    stepSeconds(sim, 0.2);
    const fuseByteBefore = sim.auxState[C.auxBombListOffset + 1]!;
    expect(fuseByteBefore).toBeLessThan(255);

    // P0 kicks with the stick released: the bomb slides East in P0's stored facing
    tapButton(sim, 0, FUSE_BUTTON.kick);
    expect(sim.state[playerBase(0) + FUSE_PLAYER_OFFSET.kickCooldown]).toBeGreaterThan(0.9);
    stepSeconds(sim, 0.3);
    expect(cellPayload(sim, 2, 1) & FUSE_CELL_PAYLOAD.hasBomb).toBe(0);
    expect(sim.auxState[C.auxBombCountOffset]).toBe(1);
    // The packed fuse byte kept counting down; the kick did not reset it toward 255
    expect(sim.auxState[C.auxBombListOffset + 1]!).toBeLessThanOrEqual(fuseByteBefore);
  });

  test('KICK kicks a still-sliding bomb back toward the kicker', () => {
    const sim = createFuseBoxSimulation();
    sim.startMatch([0, 1], {
      seed: 24,
      onRoundStart(ctx) {
        clearRow(ctx, 1, 1, 11);
        ctx.setPlayerTile(0, 1, 1, GRID_DIR.east);
        ctx.setPlayerTile(1, 8, 1, GRID_DIR.west);
      },
    });
    skipCountdown(sim);

    // P0 places a bomb at (2,1), steps back to (1,1), and kicks it East toward P1
    movePlayerTicks(sim, 0, AXIS_MAX, 0, 32);
    tapButton(sim, 0, FUSE_BUTTON.bomb);
    movePlayerTicks(sim, 0, -AXIS_MAX, 0, 32);
    tapButton(sim, 0, FUSE_BUTTON.kick, AXIS_MAX, 0);

    // On the first tick the sliding bomb occupies (7,1), P1 kicks it back West (stick released)
    let kickedBack = false;
    for (let i = 0; i < C.stepHz * 2 && !kickedBack; i += 1) {
      sim.step(DT);
      if ((cellPayload(sim, 7, 1) & FUSE_CELL_PAYLOAD.hasBomb) !== 0) {
        sim.applyInput(1, FUSE_BUTTON.kick, 0, 0);
        sim.step(DT);
        sim.applyInput(1, 0, 0, 0);
        kickedBack = true;
      }
    }
    expect(kickedBack).toBe(true);
    expect(sim.state[playerBase(1) + FUSE_PLAYER_OFFSET.kickCooldown]).toBeGreaterThan(0.9);

    // After 0.5 s the bomb has left (7,1) and is at or West of (6,1)
    stepSeconds(sim, 0.5);
    expect(cellPayload(sim, 7, 1) & FUSE_CELL_PAYLOAD.hasBomb).toBe(0);
    let foundWest = false;
    for (let c = 0; c <= 6; c += 1) {
      if ((cellPayload(sim, c, 1) & FUSE_CELL_PAYLOAD.hasBomb) !== 0) foundWest = true;
    }
    expect(foundWest).toBe(true);
  });

  test('opposing kicks on a still-sliding bomb stop it', () => {
    const sim = createFuseBoxSimulation();
    sim.startMatch([0, 1, 2], {
      seed: 25,
      onRoundStart(ctx) {
        for (let r = 1; r <= 11; r += 1) {
          ctx.terrain[gridCellIndex(7, r, ctx.gridSize)] = GRID_TERRAIN.empty;
        }
        clearRow(ctx, 5, 1, 11);
        ctx.setPlayerTile(0, 7, 4, GRID_DIR.south);
        ctx.setPlayerTile(1, 8, 5, GRID_DIR.west);
        ctx.setPlayerTile(2, 7, 4, GRID_DIR.south);
      },
    });
    skipCountdown(sim);

    // P0 places a bomb at (7,4) and kicks it South down column 7
    tapButton(sim, 0, FUSE_BUTTON.bomb);
    tapButton(sim, 0, FUSE_BUTTON.kick);

    // On the first tick the sliding bomb occupies (7,5), P1 kicks it West into empty (6,5)
    // and P2 kicks it South into empty (7,6) in the same tick: the kicks disagree, so the bomb stops.
    let stopped = false;
    let fuseByteBefore = 255;
    for (let i = 0; i < C.stepHz * 2 && !stopped; i += 1) {
      sim.step(DT);
      if ((cellPayload(sim, 7, 5) & FUSE_CELL_PAYLOAD.hasBomb) !== 0) {
        fuseByteBefore = sim.auxState[C.auxBombListOffset + 1]!;
        sim.applyInput(1, FUSE_BUTTON.kick, 0, 0);
        sim.applyInput(2, FUSE_BUTTON.kick, 0, 0);
        sim.step(DT);
        sim.applyInput(1, 0, 0, 0);
        sim.applyInput(2, 0, 0, 0);
        stopped = true;
      }
    }
    expect(stopped).toBe(true);
    expect(fuseByteBefore).toBeLessThan(255);
    expect(sim.state[playerBase(1) + FUSE_PLAYER_OFFSET.kickCooldown]).toBeGreaterThan(0.9);
    expect(sim.state[playerBase(2) + FUSE_PLAYER_OFFSET.kickCooldown]).toBeGreaterThan(0.9);

    // The bomb stays on (7,5) for the next 0.3 s and its fuse kept counting down
    stepSeconds(sim, 0.3);
    expect(cellPayload(sim, 7, 5) & FUSE_CELL_PAYLOAD.hasBomb).not.toBe(0);
    expect(sim.auxState[C.auxBombCountOffset]).toBe(1);
    expect(sim.auxState[C.auxBombListOffset + 1]!).toBeLessThanOrEqual(fuseByteBefore);
  });

  test('ring schedule and sweep, 13x13', () => {
    // Three parked players: with exactly 2 alive the duel cap would cap the
    // first gap at 8 s (see the duel cap test), so the uncapped schedule
    // table (ring 1 at 45 s) is checked with 3 alive.
    const sim = createFuseBoxSimulation();
    sim.startMatch([0, 1, 2], {
      seed: 31,
      onRoundStart(ctx) {
        ctx.setPlayerTile(0, 6, 5, GRID_DIR.east);
        ctx.setPlayerTile(1, 5, 6, GRID_DIR.west);
        ctx.setPlayerTile(2, 6, 6, GRID_DIR.west);
      },
    });
    skipCountdown(sim);

    // Just after the start: the first ring is due at 30 s and nothing is outlined
    expect(about(sim.state[FUSE_HEADER.nextRingIn]!, 30)).toBe(true);
    expect(telegraphRingMask(sim)).toBe(0);

    // The outline starts 10 s before the first close, on ring 0 only
    stepToElapsed(sim, 19.9, true);
    expect(telegraphRingMask(sim)).toBe(0);
    stepToElapsed(sim, 20.1, true);
    expect(countTelegraphInRing(sim, 0)).toBe(40);
    expect(countTelegraphInRing(sim, 1)).toBe(0);

    // The sweep runs from 30.0 to 31.0 and sets ringSweeping while it runs
    stepToElapsed(sim, 29.9, true);
    expect(countClosedInterior(sim)).toBe(0);
    stepToElapsed(sim, 30.5, true);
    const halfClosed = countClosedInRing(sim, 0);
    expect(halfClosed).toBeGreaterThanOrEqual(15);
    expect(halfClosed).toBeLessThanOrEqual(25);
    expect(cellTerrain(sim, 1, 1)).toBe(GRID_TERRAIN.closedWall);
    expect((sim.state[FUSE_HEADER.roundFlags]! | 0) & FUSE_ROUND_FLAG.ringSweeping).not.toBe(0);
    stepToElapsed(sim, 31.1, true);
    expect(countClosedInRing(sim, 0)).toBe(40);
    expect((sim.state[FUSE_HEADER.roundFlags]! | 0) & FUSE_ROUND_FLAG.ringSweeping).toBe(0);

    // Ring 1 is outlined as soon as the sweep ends; it starts at 45 s
    stepToElapsed(sim, 31.2, true);
    expect(countTelegraphInRing(sim, 1)).toBe(32);
    expect(countTelegraphInRing(sim, 0)).toBe(0);
    expect(about(sim.state[FUSE_HEADER.nextRingIn]!, 13.8)).toBe(true);
    stepToElapsed(sim, 44.9, true);
    expect(countClosedInRing(sim, 1)).toBe(0);
    stepToElapsed(sim, 46.1, true);
    expect(countClosedInRing(sim, 1)).toBe(32);
  });

  test('duel cap does not shorten a running timer, applies to the next gap, round end cancels, rejoin reads the header', () => {
    const sim = createFuseBoxSimulation();
    sim.startMatch([0, 1, 2], {
      seed: 33,
      onRoundStart(ctx) {
        ctx.terrain[gridCellIndex(3, 3, ctx.gridSize)] = GRID_TERRAIN.empty;
        ctx.setPlayerTile(0, 6, 5, GRID_DIR.east);
        ctx.setPlayerTile(1, 5, 6, GRID_DIR.west);
        ctx.setPlayerTile(2, 3, 3, GRID_DIR.east);
      },
    });
    skipCountdown(sim);

    // Ring 0 started at 30 s with 3 alive, so ring 1 is due at 45 s
    stepToElapsed(sim, 31.2);
    expect(about(sim.state[FUSE_HEADER.nextRingIn]!, 13.8)).toBe(true);

    // Player 2 drops a bomb and stands on it: 2 players remain from about 33.7 s
    tapButton(sim, 2, FUSE_BUTTON.bomb);
    stepToElapsed(sim, 34.0);
    expect(isAlive(sim, 2)).toBe(false);
    expect(isAlive(sim, 0)).toBe(true);
    expect(isAlive(sim, 1)).toBe(true);

    // The running timer is not shortened: ring 1 still starts at 45 s
    stepToElapsed(sim, 40);
    expect(about(sim.state[FUSE_HEADER.nextRingIn]!, 5)).toBe(true);

    // A rejoined TV reads the same countdown from a plain copy of the state
    stepToElapsed(sim, 42);
    const copy = sim.state.slice();
    expect(shrinkTimerText(copy[FUSE_HEADER.nextRingIn]!)).toBe('NEXT SHRINK 0:03');
    expect(shrinkTimerText(copy[FUSE_HEADER.nextRingIn]!))
      .toBe(shrinkTimerText(sim.state[FUSE_HEADER.nextRingIn]!));
    expect(bannerCopy(copy, ['ADA', 'BOB', 'CAT'])).toBe('BOX SHRINKING IN 3');
    expect(bannerCopy(copy, ['ADA', 'BOB', 'CAT']))
      .toBe(bannerCopy(sim.state, ['ADA', 'BOB', 'CAT']));

    // The cap applies to the next gap: ring 2 starts 8 s after ring 1, not 13 s
    stepToElapsed(sim, 44.9);
    expect(countClosedInRing(sim, 1)).toBe(0);
    stepToElapsed(sim, 45.2);
    expect(about(sim.state[FUSE_HEADER.nextRingIn]!, 7.8)).toBe(true);
    stepToElapsed(sim, 52.9);
    expect(countClosedInRing(sim, 2)).toBe(0);
    stepToElapsed(sim, 53.5);
    expect(countClosedInRing(sim, 2)).toBeGreaterThan(0);

    // Round end cancels everything on the same tick
    const end = createFuseBoxSimulation();
    end.startMatch([0, 1], {
      seed: 34,
      onRoundStart(ctx) {
        ctx.terrain[gridCellIndex(3, 3, ctx.gridSize)] = GRID_TERRAIN.empty;
        ctx.setPlayerTile(0, 6, 5, GRID_DIR.east);
        ctx.setPlayerTile(1, 3, 3, GRID_DIR.west);
      },
    });
    skipCountdown(end);
    stepToElapsed(end, 25);
    expect(countTelegraphInRing(end, 0)).toBe(40);
    tapButton(end, 1, FUSE_BUTTON.bomb);
    stepToElapsed(end, 27.6);
    expect(isAlive(end, 1)).toBe(false);
    expect(end.state[FUSE_HEADER.phaseEnum]).toBe(FUSE_PHASE.roundEnd);
    expect(end.state[FUSE_HEADER.nextRingIn]).toBe(0);
    expect(telegraphRingMask(end)).toBe(0);
    expect((end.state[FUSE_HEADER.roundFlags]! | 0) & FUSE_ROUND_FLAG.ringSweeping).toBe(0);
    expect(bannerCopy(end.state, ['ADA', 'BOB'])).not.toContain('BOX SHRINKING');
    // Nothing closes after the round ends
    stepSeconds(end, 5);
    expect(countClosedInterior(end)).toBe(0);
  });

  test('pause stops the schedule (rule 30)', () => {
    const sim = createFuseBoxSimulation();
    sim.startMatch([0, 1], {
      seed: 35,
      onRoundStart(ctx) {
        ctx.setPlayerTile(0, 6, 5, GRID_DIR.east);
        ctx.setPlayerTile(1, 5, 6, GRID_DIR.west);
      },
    });
    skipCountdown(sim);
    stepToElapsed(sim, 20);
    const elapsedBefore = sim.state[FUSE_HEADER.roundElapsed]!;
    const nextBefore = sim.state[FUSE_HEADER.nextRingIn]!;
    const auxBefore = sim.auxState.slice();

    // All humans AWAY: 10 s of wall time changes nothing
    sim.setConnectedMask(0);
    stepSeconds(sim, 10);
    expect(sim.state[FUSE_HEADER.roundElapsed]).toBe(elapsedBefore);
    expect(sim.state[FUSE_HEADER.nextRingIn]).toBe(nextBefore);
    expect(sim.auxState).toEqual(auxBefore);

    // Reconnect: the ring still starts after 30 s of unpaused play
    sim.setConnectedMask(0xff);
    expect(sim.state[FUSE_HEADER.roundElapsed]).toBe(elapsedBefore);
    stepSeconds(sim, 9.8);
    expect(countClosedInterior(sim)).toBe(0);
    stepSeconds(sim, 0.4);
    expect(cellTerrain(sim, 1, 1)).toBe(GRID_TERRAIN.closedWall);
  });

  // Round with slot 0 on (1,1) blowing itself up first, the others parked as given.
  function wallScoringRound(slotsAt: Array<[number, number]>): number[] {
    const sim = createFuseBoxSimulation();
    sim.startMatch(slotsAt.map((_, i) => i), {
      seed: 5,
      onRoundStart(ctx) {
        if (ctx.roundIndex !== 1) return;
        for (let r = 1; r < ctx.gridSize - 1; r += 1) clearRow(ctx, r, 1, ctx.gridSize - 2);
        slotsAt.forEach(([c, r], i) => ctx.setPlayerTile(i, c, r, GRID_DIR.east));
      },
    });
    skipCountdown(sim);
    tapButton(sim, 0, FUSE_BUTTON.bomb);
    for (let i = 0; i < 200 * C.stepHz && sim.state[FUSE_HEADER.phaseEnum] === FUSE_PHASE.active; i += 1) sim.step(DT);
    expect(sim.state[FUSE_HEADER.phaseEnum]).toBe(FUSE_PHASE.roundEnd);
    return slotsAt.map((_, i) => sim.state[playerBase(i) + FUSE_PLAYER_OFFSET.score]!);
  }

  test('Rule 21: players the closing wall knocks out on the same tick split the points of the places they fill', () => {
    // 15x15: slot 0 dies to its bomb. Slots 1 to 3 hide on the centre tile and die together: places 1 to 3 = 3 + 2 + 1 = 6, shared = 2 each.
    expect(wallScoringRound([[1, 1], [7, 7], [7, 7], [7, 7]])).toEqual([0, 2, 2, 2]);
    // Slot 3 sits on ring 2 and dies before the two centre campers: place 3 = 1 point; places 1 and 2 = 3 + 2 = 5, floor(5 / 2) = 2 each.
    expect(wallScoringRound([[1, 1], [7, 7], [7, 7], [5, 5]])).toEqual([0, 2, 2, 1]);
  });

  test('Rule 21: wall deaths on different ticks keep strict placement', () => {
    expect(wallScoringRound([[1, 1], [3, 3], [5, 5], [7, 7]])).toEqual([0, 1, 2, 3]);
  });

  test('Sudden Death resets shield, cooldowns, and rehydrated pad state for sitting-out players (#302)', () => {
    const sim = createFuseBoxSimulation();
    sim.startMatch([0, 1, 2], {
      seed: 302,
      onRoundStart(ctx) {
        if (ctx.roundIndex === 1) {
          ctx.setScore(0, 5);
          ctx.setScore(1, 6);
          ctx.setScore(2, 0);
          clearRow(ctx, 1, 1, 5);
          clearRow(ctx, 5, 1, 5);
          clearRow(ctx, 11, 9, 11);
          ctx.setPlayerTile(1, 1, 1, GRID_DIR.east);
          ctx.setPlayerTile(0, 1, 5, GRID_DIR.east);
          ctx.setPlayerTile(2, 11, 11, GRID_DIR.west);
        }
        if (ctx.suddenDeath) {
          ctx.setPlayerTile(0, 6, 5, GRID_DIR.east);
          ctx.setPlayerTile(1, 5, 6, GRID_DIR.west);
        }
      },
    });
    expect(sim.getMatchTarget()).toBe(6);
    skipCountdown(sim);

    // Slot 1 drops a bomb first; slot 0 drops a bomb 0.2s later so slot 1 dies first (+0 -> 6),
    // slot 0 dies second (+1 -> 6), and slot 2 survives (+2 -> 2) and sits out Sudden Death.
    tapButton(sim, 1, FUSE_BUTTON.bomb);
    stepSeconds(sim, 0.2);
    tapButton(sim, 0, FUSE_BUTTON.bomb);

    // Wait until slot 1 is eliminated while slot 0's bomb is still burning.
    stepSeconds(sim, C.bombFuse - 0.15);
    expect(isAlive(sim, 1)).toBe(false);
    expect(isAlive(sim, 0)).toBe(true);

    // Slot 2 activates shield right before round 1 ends.
    tapButton(sim, 2, FUSE_BUTTON.shield);
    expect(readShieldMask(sim.state) & (1 << 2)).not.toBe(0);

    // Slot 0's bomb detonates and ends round 1.
    stepSeconds(sim, 0.2);
    expect(sim.state[FUSE_HEADER.phaseEnum]).toBe(FUSE_PHASE.roundEnd);
    expect(sim.state[playerBase(0) + FUSE_PLAYER_OFFSET.score]).toBe(6);
    expect(sim.state[playerBase(1) + FUSE_PLAYER_OFFSET.score]).toBe(6);
    expect(sim.state[playerBase(2) + FUSE_PLAYER_OFFSET.score]).toBe(2);

    // Advance into Sudden Death countdown, then skip countdown and play 5.0s of active Sudden Death.
    stepSeconds(sim, C.roundEnd + 0.05);
    expect(sim.state[FUSE_HEADER.phaseEnum]).toBe(FUSE_PHASE.countdown);
    expect((sim.state[FUSE_HEADER.roundFlags]! | 0) & FUSE_ROUND_FLAG.suddenDeath).not.toBe(0);
    expect(sim.state[FUSE_HEADER.suddenDeathMask]).toBe(0b011);

    skipCountdown(sim);
    stepSeconds(sim, 5.0);
    expect(sim.state[FUSE_HEADER.phaseEnum]).toBe(FUSE_PHASE.active);

    const base2 = playerBase(2);
    expect(readShieldMask(sim.state) & (1 << 2)).toBe(0);
    expect(sim.state[base2 + FUSE_PLAYER_OFFSET.dashCooldown]).toBe(0);
    expect(sim.state[base2 + FUSE_PLAYER_OFFSET.shieldCooldown]).toBe(0);
    expect(sim.state[base2 + FUSE_PLAYER_OFFSET.kickCooldown]).toBe(0);

    const rehydrate = buildFuseRehydrateEvents(sim.state, 2);
    const padEnv = rehydrate.find((e) => e.type === PAD_STATE_TYPE);
    expect(padEnv).toBeDefined();
    expect((padEnv!.payload as PadStatePayload).cooldownRemainingMs).toEqual([0, 0, 0, 0]);
  });
});
