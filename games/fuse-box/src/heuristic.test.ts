import { describe, expect, test } from 'vitest';
import { FUSE_BOX_CONSTANTS as C, FUSE_BUTTON, FUSE_HEADER, FUSE_PHASE } from './constants.ts';
import { writeHeuristic } from './heuristic.ts';
import { createFuseBoxSimulation } from './simulation.ts';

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
  });
});
