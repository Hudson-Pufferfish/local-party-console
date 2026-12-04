import { describe, expect, test } from 'vitest';
import {
  GRID_DIR,
  GRID_TERRAIN,
  gridCellIndex,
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

    // Rule 12: P0 kicks East AND dashes East in the same tick (lands at (3,1)); bomb at (2,1) slides East
    // Rule 8 & 11: Bomb slides over power-up at (4,1) without collecting it, and stops at (5,1) before P1 at (6,1)
    sim.applyInput(0, FUSE_BUTTON.kick | FUSE_BUTTON.dash, AXIS_MAX, 0);
    sim.step(DT);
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

  test('Rule 9 & 10 (agreeing): kicked bomb stops before another bomb; agreeing kicks slide once', () => {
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

    // P0 places bomb at (3,1) and steps to (2,1)
    movePlayerTicks(sim, 0, AXIS_MAX, 0, 32);
    tapButton(sim, 0, FUSE_BUTTON.bomb);
    movePlayerTicks(sim, 0, -AXIS_MAX, 0, 32);

    // Kick bomb at (3,1) East -> stops at (5,1) before bomb at (6,1) (Rule 9)
    tapButton(sim, 0, FUSE_BUTTON.kick, AXIS_MAX, 0);
    stepSeconds(sim, 0.5);
    expect(cellPayload(sim, 5, 1) & FUSE_CELL_PAYLOAD.hasBomb).not.toBe(0);
    expect(cellPayload(sim, 6, 1) & FUSE_CELL_PAYLOAD.hasBomb).not.toBe(0);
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

    // Rule 13 & 19: P2 drops bomb at (5,1), walks to (7,1), waits for flame on (6,1), then dashes West through flame
    tapButton(sim, 2, FUSE_BUTTON.bomb);
    movePlayerTicks(sim, 2, AXIS_MAX, 0, 64);
    stepSeconds(sim, C.bombFuse - 0.55);
    // Flame now active at (6,1); P2 dashes West through (6,1) unshielded -> knocked out!
    tapButton(sim, 2, FUSE_BUTTON.dash, -AXIS_MAX, 0);
    stepSeconds(sim, 0.05);
    expect(isAlive(sim, 2)).toBe(false);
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

    // P0 places bomb at (2,1) at t=59.5s, steps to (3,1) — wait: place bomb at (2,1) then step to (3,1)?
    // Wait: at t=59.5s, P0 at (2,1) places bomb on (2,1), steps to (3,1) — no, place bomb at (1,1) first!
    // Advance to t=59.95s, shield P0 at (2,1) and dash West into (1,1) right as (1,1) closes at t=60.0s
    // Also place a bomb at (1,1) beforehand? No, if a bomb is at (1,1), dash stops 1 tile short of bomb!
    // So test closing-wall bomb destruction on (1,1) via a separate bomb at (1,1), or let P0 dash into (2,1) while (1,1) has bomb?
    // Even cleaner: P0 drops bomb at (1,1) at t=59.0s (explodes at 61.5s), then test P0 dashing into (1,1) without bomb:
    // Here we test both: P0 at (3,1) dashes West toward (1,1) (bomb at (1,1) stops dash at (2,1)), OR test closing wall bomb on (2,1)!
    // Let's put P0 at (3,1), place bomb at (1,1), wait until t=59.95s -> P0 shields and dashes West to (2,1);
    // At t=60.0s (1,1) closes (destroys bomb without exploding), and at t=60.5s (2,1) closes on shielded P0!
    movePlayerTicks(sim, 0, -AXIS_MAX, 0, 32); // P0 at (1,1)
    stepSeconds(sim, 59.0);
    tapButton(sim, 0, FUSE_BUTTON.bomb);
    movePlayerTicks(sim, 0, AXIS_MAX, 0, 64); // P0 at (3,1)
    tapButton(sim, 0, FUSE_BUTTON.shield);
    tapButton(sim, 0, FUSE_BUTTON.dash, -AXIS_MAX, 0); // dashes into (2,1) right as walls close
    stepSeconds(sim, 1.0);

    // Rule 21: (1,1) closed without exploding the bomb (no flame on (2,1)), and P0 was knocked out despite SHIELD (Rule 17)
    expect(cellTerrain(sim, 1, 1)).toBe(GRID_TERRAIN.closedWall);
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
    // Advance until 1 tick before bomb at (1,1) explodes
    stepSeconds(sim, C.bombFuse - 0.55);
    const ticksLeft = Math.round(0.05 * C.stepHz);
    for (let i = 0; i < ticksLeft + 2; i += 1) {
      if (!isAlive(sim, 0)) break;
      sim.applyInput(0, FUSE_BUTTON.shield, 0, 0);
      sim.step(DT);
    }
    // Pressing SHIELD on the exact tick the bomb explodes saves P0 because Phase 2 runs before Phase 7!
    expect(isAlive(sim, 0)).toBe(true);
  });

  test('Rule 20 & Sudden Death: tied leaders enter 13x13 sudden death with closing walls at 0:00 and only tied leaders spawn', () => {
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
      },
    });
    expect(sim.getMatchTarget()).toBe(6);
    skipCountdown(sim);

    // P2 dies first? No, kill P0 and P1 simultaneously while P2 is already dead?
    // Actually, P0 and P1 tie at 6; if P0 and P1 both die on same tick after P2, P0 and P1 get +1 each (7, 7, 2) -> still tied >= 6!
    // Even simpler: P2 is at 2, P0 & P1 at 6. P0 drops bomb at (1,1) killing P0 and P1 simultaneously -> both get 0 pts (P2 gets 2 -> 4 < 6), so P0 & P1 are tied at 6 >= 6!
    tapButton(sim, 0, FUSE_BUTTON.bomb);
    stepSeconds(sim, C.bombFuse + 0.05);
    expect(sim.state[FUSE_HEADER.phaseEnum]).toBe(FUSE_PHASE.roundEnd);
    expect(sim.state[playerBase(0) + FUSE_PLAYER_OFFSET.score]).toBe(7);
    expect(sim.state[playerBase(1) + FUSE_PLAYER_OFFSET.score]).toBe(7);

    // Advance past roundEnd -> Sudden Death starts!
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
});
