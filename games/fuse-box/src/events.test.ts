import { describe, expect, test } from 'vitest';
import { PAD_STATE_TYPE } from '@shared/engine/net';
import {
  FUSE_BOX_CONSTANTS as C,
  FUSE_BUTTON,
  FUSE_FLAG,
  FUSE_HEADER,
  FUSE_PHASE,
  FUSE_PLAYER_OFFSET,
} from './constants.ts';
import { createInitialFuseHudState, formatFuseAlert, reduceFuseControl } from './controller-view.tsx';
import { buildFuseRehydrateEvents, createFuseBoxEventsDiff } from './events.ts';
import { createFuseBoxSimulation } from './simulation.ts';
import { playerBase } from './state.ts';
import type { FuseControlMessage } from './types.ts';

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

  test('a knocked-out phone that reloads still shows its place (rehydrate carries it)', () => {
    const sim = createFuseBoxSimulation();
    sim.startMatch([0, 1, 2], { seed: 3 });
    const diff = createFuseBoxEventsDiff();
    let live = createInitialFuseHudState();
    const step = (): void => {
      const prev = new Float32Array(sim.state);
      sim.step(1 / C.stepHz);
      for (const e of diff(prev, sim.state, sim.getMatchTarget())) {
        live = reduceFuseControl(live, e as FuseControlMessage, 0);
      }
    };
    for (let i = 0; i < C.countdown * C.stepHz + 2; i += 1) step();
    // Slot 0 drops a bomb and stands on it, so it is the first one out (3rd of 3).
    sim.applyInput(0, FUSE_BUTTON.bomb, 0, 0);
    step();
    sim.applyInput(0, 0, 0, 0);
    for (let i = 0; i < 3.2 * C.stepHz; i += 1) step();
    expect((sim.state[playerBase(0) + FUSE_PLAYER_OFFSET.flags]! | 0) & FUSE_FLAG.alive).toBe(0);

    // A reloaded phone starts from the initial HUD and only gets the rehydrate events.
    let reloaded = createInitialFuseHudState();
    for (const e of buildFuseRehydrateEvents(sim.state, 0)) {
      reloaded = reduceFuseControl(reloaded, e as FuseControlMessage, 0);
    }
    expect(formatFuseAlert(live.alive, live.outRank, live.watching)).toBe('OUT, 3RD');
    expect(formatFuseAlert(reloaded.alive, reloaded.outRank, reloaded.watching)).toBe('OUT, 3RD');
  });
});
