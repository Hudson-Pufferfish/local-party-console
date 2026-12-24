import { afterEach, describe, expect, test, vi } from 'vitest';
import { PAD_STATE_TYPE } from '@shared/engine/net';
import { GRID_DIR } from '@shared/physics/2d';
import {
  FUSE_BOX_CONSTANTS as C,
  FUSE_BUTTON,
  FUSE_FLAG,
  FUSE_HEADER,
  FUSE_PHASE,
  FUSE_PLAYER_OFFSET,
  FUSE_ROUND_FLAG,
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

    const rehydrate = buildFuseRehydrateEvents(sim.state, 0);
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

  test('a sitting-out phone keeps WATCHING across back-to-back sudden death rounds', () => {
    const sim = createFuseBoxSimulation();
    sim.startMatch([0, 1, 2], {
      seed: 7,
      onRoundStart(ctx) {
        // Both tied leaders share the centre tile, so the last ring knocks them out on the same tick
        // and the sudden death round is played again.
        if (ctx.suddenDeath) {
          ctx.setPlayerTile(0, 6, 6, GRID_DIR.east);
          ctx.setPlayerTile(1, 6, 6, GRID_DIR.east);
        }
      },
    });
    const diff = createFuseBoxEventsDiff();
    let hud = createInitialFuseHudState();
    const alertsAtSuddenDeathStart: string[] = [];
    let prevPhase = -1;
    let forcedTie = false;
    for (let i = 0; i < C.stepHz * 400 && alertsAtSuddenDeathStart.length < 3; i += 1) {
      const prev = new Float32Array(sim.state);
      sim.step(1 / C.stepHz);
      const phase = sim.state[FUSE_HEADER.phaseEnum]!;
      if (!forcedTie && phase === FUSE_PHASE.roundEnd) {
        // Force a leader tie at the 3-player target (6) so the next rounds are sudden death without slot 2.
        sim.state[playerBase(0) + FUSE_PLAYER_OFFSET.score] = 6;
        sim.state[playerBase(1) + FUSE_PLAYER_OFFSET.score] = 6;
        sim.state[playerBase(2) + FUSE_PLAYER_OFFSET.score] = 0;
        forcedTie = true;
      }
      for (const e of diff(prev, sim.state, sim.getMatchTarget())) {
        hud = reduceFuseControl(hud, e as FuseControlMessage, 2);
      }
      const sudden = ((sim.state[FUSE_HEADER.roundFlags] ?? 0) & FUSE_ROUND_FLAG.suddenDeath) !== 0;
      if (sudden && phase === FUSE_PHASE.active && prevPhase !== FUSE_PHASE.active) {
        alertsAtSuddenDeathStart.push(formatFuseAlert(hud.alive, hud.outRank, hud.watching));
      }
      prevPhase = phase;
    }
    expect(alertsAtSuddenDeathStart).toEqual(['WATCHING', 'WATCHING', 'WATCHING']);
  });

  test('a round winner who sits out sudden death does not receive a spurious knockout event', () => {
    const sim = createFuseBoxSimulation();
    sim.startMatch([0, 1, 2], {
      seed: 7,
      onRoundStart(ctx) {
        if (ctx.roundIndex === 1) {
          ctx.setScore(0, 6);
          ctx.setScore(1, 6);
          ctx.setScore(2, 0);
          ctx.setPlayerTile(0, 1, 1, GRID_DIR.east);
          ctx.setPlayerTile(1, 1, 1, GRID_DIR.east);
          ctx.setPlayerTile(2, 11, 11, GRID_DIR.west);
        }
      },
    });
    const diff = createFuseBoxEventsDiff();
    const dt = 1 / C.stepHz;
    let prev = new Float32Array(sim.state);
    for (let i = 0; i < Math.round((C.countdown + dt) * C.stepHz); i += 1) {
      sim.step(dt);
      diff(prev, sim.state, sim.getMatchTarget());
      prev.set(sim.state);
    }
    sim.applyInput(0, FUSE_BUTTON.bomb, 0, 0);
    sim.step(dt);
    diff(prev, sim.state, sim.getMatchTarget());
    prev.set(sim.state);

    // Wait for Round 1 to end (slots 0 & 1 knocked out, slot 2 wins alive) and Sudden Death Round 2 to start.
    const round2StartEvents = [];
    for (let i = 0; i < C.stepHz * 10; i += 1) {
      sim.step(dt);
      const events = diff(prev, sim.state, sim.getMatchTarget());
      prev.set(sim.state);
      if (events.some((e) => e.type === 'fuse:round_start')) {
        round2StartEvents.push(...events);
        break;
      }
    }
    expect(round2StartEvents.some((e) => e.type === 'fuse:round_start')).toBe(true);
    expect(
      round2StartEvents.some(
        (e) => e.type === 'fuse:knockout' && (e.payload as { slot: number }).slot === 2,
      ),
    ).toBe(false);
    expect(
      round2StartEvents.some(
        (e) =>
          e.type === 'fuse:hud'
          && (e.payload as { slot: number; watching: boolean }).slot === 2
          && (e.payload as { watching: boolean }).watching,
      ),
    ).toBe(true);
  });

  test('emits fuse:round_start and clears caches on a mid-countdown match reset', () => {
    const sim = createFuseBoxSimulation();
    sim.startMatch([0, 1], { seed: 9 });
    const diff = createFuseBoxEventsDiff();
    const dt = 1 / C.stepHz;
    const prev = new Float32Array(sim.state);

    // Advance two ticks inside countdown so round 1 starts and caches HUD and pad state.
    sim.step(dt);
    const firstEvents = diff(prev, sim.state, sim.getMatchTarget());
    expect(firstEvents.some((e) => e.type === 'fuse:round_start')).toBe(true);
    prev.set(sim.state);

    sim.step(dt);
    const secondEvents = diff(prev, sim.state, sim.getMatchTarget());
    expect(secondEvents.some((e) => e.type === 'fuse:round_start')).toBe(false);
    prev.set(sim.state);
    expect(prev[FUSE_HEADER.phaseEnum]).toBe(FUSE_PHASE.countdown);
    expect(prev[FUSE_HEADER.tickId]).toBe(2);

    // Reset the match mid-countdown and step once so nextTick < prevTick while phase stays countdown.
    sim.startMatch([0, 1], { seed: 10 });
    sim.step(dt);
    expect(sim.state[FUSE_HEADER.phaseEnum]).toBe(FUSE_PHASE.countdown);
    expect(sim.state[FUSE_HEADER.tickId]).toBe(1);

    const resetEvents = diff(prev, sim.state, sim.getMatchTarget());
    const roundStart = resetEvents.find((e) => e.type === 'fuse:round_start');
    expect(roundStart).toBeDefined();
    expect((roundStart!.payload as { roundNumber: number }).roundNumber).toBe(1);
    expect(resetEvents.some((e) => e.type === 'fuse:hud')).toBe(true);
    expect(resetEvents.some((e) => e.type === PAD_STATE_TYPE)).toBe(true);
  });

  test('emits cooldownRemainingMs in live diff and rehydrate independent of Date.now()', () => {
    const dateSpy = vi.spyOn(Date, 'now').mockReturnValue(1_700_000_000_000);
    const sim = createFuseBoxSimulation();
    sim.startMatch([0, 1], { seed: 9 });
    const diff = createFuseBoxEventsDiff();
    const dt = 1 / C.stepHz;
    const prev = new Float32Array(sim.state);
    for (let i = 0; i < C.stepHz * 3.1; i += 1) {
      sim.step(dt);
      diff(prev, sim.state, sim.getMatchTarget());
      prev.set(sim.state);
    }

    const base = playerBase(0);
    const next = new Float32Array(sim.state);
    next[FUSE_HEADER.tickId] = (prev[FUSE_HEADER.tickId] ?? 0) + 1;
    next[base + FUSE_PLAYER_OFFSET.kickCooldown] = 0.8;
    next[base + FUSE_PLAYER_OFFSET.dashCooldown] = 2.0;
    next[base + FUSE_PLAYER_OFFSET.shieldCooldown] = 10.0;
    dateSpy.mockReturnValue(2_500_000_000_000);

    const liveEvents = diff(prev, next, sim.getMatchTarget());
    const livePad = liveEvents.find(
      (e) => e.type === PAD_STATE_TYPE && (e.payload as { slot: number }).slot === 0,
    );
    expect(livePad).toBeDefined();
    expect(livePad?.payload).toMatchObject({
      slot: 0,
      cooldownRemainingMs: [0, 800, 2000, 10000],
    });
    expect((livePad?.payload as { cooldownEndsAt?: number[] }).cooldownEndsAt).toBeUndefined();

    dateSpy.mockReturnValue(12345);
    const rehydrateEvents = buildFuseRehydrateEvents(next, 0);
    const rehydratePad = rehydrateEvents.find((e) => e.type === PAD_STATE_TYPE);
    expect(rehydratePad).toBeDefined();
    expect(rehydratePad?.payload).toMatchObject({
      slot: 0,
      cooldownRemainingMs: [0, 800, 2000, 10000],
    });
    expect((rehydratePad?.payload as { cooldownEndsAt?: number[] }).cooldownEndsAt).toBeUndefined();
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});
