import { describe, expect, test } from 'vitest';
import { createBotFill } from '@shared/engine/participants';
import {
  FUSE_BOX_CONSTANTS as C,
  FUSE_BUTTON,
  FUSE_FLAG,
  FUSE_HEADER,
  FUSE_PHASE,
  FUSE_PLAYER_OFFSET,
} from './constants.ts';
import { levelsForMask, standbyBotLevel, writeHeuristic } from './heuristic.ts';
import { createFuseBoxSimulation } from './simulation.ts';
import { playerBase } from './state.ts';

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
});
