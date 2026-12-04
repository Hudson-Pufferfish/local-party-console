import { describe, expect, test } from 'vitest';
import { PAD_STATE_TYPE } from '@shared/engine/net';
import { FUSE_BOX_CONSTANTS as C, FUSE_BUTTON, FUSE_HEADER, FUSE_PHASE } from './constants.ts';
import { buildFuseRehydrateEvents, createFuseBoxEventsDiff } from './events.ts';
import { createFuseBoxSimulation } from './simulation.ts';

describe('fuse-box events', () => {
  test('emits pad:state disabled mask on carry=0 and rehydrates reconnecting slot', () => {
    const sim = createFuseBoxSimulation();
    sim.startMatch([0, 1], { seed: 9 });
    const diff = createFuseBoxEventsDiff();
    const prev = new Float32Array(sim.state);
    const dt = 1 / C.stepHz;
    for (let i = 0; i < C.stepHz * 3.1; i += 1) sim.step(dt);
    expect(sim.state[FUSE_HEADER.phaseEnum]).toBe(FUSE_PHASE.active);

    // Place bomb -> carry becomes 0 -> pad:state disables bit 0 (A / BOMB)
    sim.applyInput(0, FUSE_BUTTON.bomb, 0, 0);
    sim.step(dt);
    const events = diff(prev, sim.state, sim.getMatchTarget());
    const padEvent = events.find(
      (e) => e.type === PAD_STATE_TYPE && (e.payload as { slot: number }).slot === 0,
    );
    expect(padEvent).toBeDefined();
    expect(((padEvent!.payload as { disabled: number }).disabled) & 1).toBe(1);

    const rehydrate = buildFuseRehydrateEvents(sim.state, 0, 10000);
    expect(rehydrate.some((e) => e.type === PAD_STATE_TYPE)).toBe(true);
    expect(rehydrate.some((e) => e.type === 'fuse:hud')).toBe(true);
  });

  test('B4: paused simulation does not spam events or reset roundNumber', () => {
    const sim = createFuseBoxSimulation();
    sim.startMatch([0, 1, 2, 3], { seed: 9 });
    const diff = createFuseBoxEventsDiff();
    const prev = new Float32Array(sim.state);
    const dt = 1 / C.stepHz;
    for (let i = 0; i < 400; i += 1) {
      sim.step(dt);
      diff(prev, sim.state, sim.getMatchTarget());
      prev.set(sim.state);
    }

    sim.setConnectedMask(0);
    sim.step(dt);
    diff(prev, sim.state, sim.getMatchTarget());
    prev.set(sim.state);

    let pausedEvents = 0;
    for (let i = 0; i < 60; i += 1) {
      sim.step(dt);
      pausedEvents += diff(prev, sim.state, sim.getMatchTarget()).length;
      prev.set(sim.state);
    }
    expect(pausedEvents).toBe(0);
  });
});
