import { describe, expect, test } from 'vitest';
import { GRID_DIR } from '@shared/physics/2d';
import {
  FUSE_BOX_CONSTANTS as C,
  FUSE_BUTTON,
  FUSE_HEADER,
  FUSE_PHASE,
  FUSE_PLAYER_OFFSET,
  FUSE_ROUND_FLAG,
} from './constants.ts';
import { bannerCopy } from './banner.ts';
import { createFuseBoxRoundRanking } from './round-ranking.ts';
import { isSuddenDeath, scoreRules, scoreboardHeader, scoreboardRows, targetScoreForCount } from './scoreboard.ts';
import { createFuseBoxSimulation } from './simulation.ts';
import { playerBase } from './state.ts';

const DT = 1 / C.stepHz;

function stepSeconds(sim: ReturnType<typeof createFuseBoxSimulation>, seconds: number): void {
  const ticks = Math.ceil(seconds * C.stepHz);
  for (let i = 0; i < ticks; i += 1) sim.step(DT);
}

function tapBomb(sim: ReturnType<typeof createFuseBoxSimulation>, slot: number): void {
  sim.applyInput(slot, FUSE_BUTTON.bomb, 0, 0);
  sim.step(DT);
  sim.applyInput(slot, 0, 0, 0);
}

describe('fuse-box scoreboard, banner, and round ranking', () => {
  test('computes scaledTargetScore, scoreboard rows, banner copy, and round ranking', () => {
    const sim = createFuseBoxSimulation();
    sim.startMatch([0, 1, 2], { seed: 11 });
    expect(targetScoreForCount(3)).toBe(6);
    expect(scoreboardHeader(sim.state)).toContain('6');

    const rows = scoreboardRows(sim.state, ['ADA', 'BOB', 'CAT']);
    expect(rows).toHaveLength(3);
    expect(bannerCopy(sim.state, ['ADA', 'BOB', 'CAT'])).toContain('3');

    const ranking = createFuseBoxRoundRanking();
    const view = ranking.read(sim.state, ['ADA', 'BOB', 'CAT']);
    expect(view.stage).toBe('idle');

    sim.state[FUSE_HEADER.roundFlags] = FUSE_ROUND_FLAG.paused;
    expect(bannerCopy(sim.state, ['ADA', 'BOB', 'CAT'])).toContain('PAUSED');
  });

  test('banner shows the shrink countdown only in the last 3 s, and the guide drops the 1:00 text', () => {
    const sim = createFuseBoxSimulation();
    sim.startMatch([0, 1], { seed: 11 });
    const dt = 1 / C.stepHz;
    for (let i = 0; i < C.stepHz * 3.1; i += 1) sim.step(dt);
    expect(sim.state[FUSE_HEADER.phaseEnum]).toBe(FUSE_PHASE.active);

    const names = ['ADA', 'BOB'];
    const cases: ReadonlyArray<readonly [number, string]> = [
      [12, ''],
      [2.4, 'BOX SHRINKING IN 3'],
      [0.9, 'BOX SHRINKING IN 1'],
      [0, ''],
    ];
    for (const [nextRingIn, expected] of cases) {
      sim.state[FUSE_HEADER.nextRingIn] = nextRingIn;
      expect(bannerCopy(sim.state, names)).toBe(expected);
    }

    // A pause wins over the countdown
    sim.state[FUSE_HEADER.nextRingIn] = 2.4;
    sim.state[FUSE_HEADER.roundFlags] = FUSE_ROUND_FLAG.paused;
    expect(bannerCopy(sim.state, names)).toContain('PAUSED');

    // The score rules no longer promise walls at 1:00
    expect(JSON.stringify(scoreRules(sim.state))).not.toContain('1:00');
    expect(JSON.stringify(scoreRules(sim.state))).toContain('BOX SHRINKS RING BY RING');
  });

  test('clears suddenDeath flag and restores threshold header and rules when a sole winner emerges', () => {
    const sim = createFuseBoxSimulation();
    sim.startMatch([0, 1], {
      seed: 19,
      onRoundStart(ctx) {
        if (ctx.roundIndex === 1) {
          ctx.setScore(0, 2);
          ctx.setScore(1, 3);
        }
        ctx.setPlayerTile(0, 1, 1, GRID_DIR.east);
        ctx.setPlayerTile(1, 11, 11, GRID_DIR.west);
      },
    });

    // Round 1: slot 1 self-bombs so both players tie at threshold 3 and enter Sudden Death.
    stepSeconds(sim, C.countdown + 0.05);
    expect(sim.state[FUSE_HEADER.phaseEnum]).toBe(FUSE_PHASE.active);
    tapBomb(sim, 1);
    stepSeconds(sim, C.bombFuse + 0.05);
    expect(sim.state[FUSE_HEADER.phaseEnum]).toBe(FUSE_PHASE.roundEnd);
    expect(sim.state[playerBase(0) + FUSE_PLAYER_OFFSET.score]).toBe(3);
    expect(sim.state[playerBase(1) + FUSE_PLAYER_OFFSET.score]).toBe(3);
    expect(isSuddenDeath(sim.state)).toBe(true);
    expect(scoreboardHeader(sim.state)).toBe('SUDDEN DEATH');

    // Enter Sudden Death round.
    stepSeconds(sim, C.roundEnd + 0.05);
    expect(sim.state[FUSE_HEADER.phaseEnum]).toBe(FUSE_PHASE.countdown);
    expect((sim.state[FUSE_HEADER.roundFlags]! | 0) & FUSE_ROUND_FLAG.suddenDeath).not.toBe(0);
    stepSeconds(sim, C.countdown + 0.05);
    expect(sim.state[FUSE_HEADER.phaseEnum]).toBe(FUSE_PHASE.active);
    expect(isSuddenDeath(sim.state)).toBe(true);
    expect(scoreboardHeader(sim.state)).toBe('SUDDEN DEATH');

    // Slot 1 self-bombs in Sudden Death -> slot 0 wins 4-3 and is sole leader.
    tapBomb(sim, 1);
    stepSeconds(sim, C.bombFuse + 0.05);
    expect(sim.state[FUSE_HEADER.phaseEnum]).toBe(FUSE_PHASE.roundEnd);
    expect(sim.state[playerBase(0) + FUSE_PLAYER_OFFSET.score]).toBe(4);
    expect(sim.state[playerBase(1) + FUSE_PLAYER_OFFSET.score]).toBe(3);
    expect((sim.state[FUSE_HEADER.roundFlags]! | 0) & FUSE_ROUND_FLAG.suddenDeath).toBe(0);
    expect(isSuddenDeath(sim.state)).toBe(false);
    expect(scoreboardHeader(sim.state)).toBe('THRESHOLD: 3');
    expect(scoreRules(sim.state)?.rows).toEqual([
      { label: '1ST', value: '+1 PTS' },
      { label: '2ND', value: '+0 PTS' },
    ]);

    // Advance to matchOver: suddenDeath stays cleared and threshold branding holds.
    stepSeconds(sim, C.roundEndSuddenDeath + 0.05);
    expect(sim.state[FUSE_HEADER.phaseEnum]).toBe(FUSE_PHASE.matchOver);
    expect((sim.state[FUSE_HEADER.roundFlags]! | 0) & FUSE_ROUND_FLAG.suddenDeath).toBe(0);
    expect(isSuddenDeath(sim.state)).toBe(false);
    expect(scoreboardHeader(sim.state)).toBe('THRESHOLD: 3');
    expect(scoreRules(sim.state)?.rows).toEqual([
      { label: '1ST', value: '+1 PTS' },
      { label: '2ND', value: '+0 PTS' },
    ]);

    // Scoreboard guard rejects stale suddenDeath flag whenever a sole leader exists.
    sim.state[FUSE_HEADER.roundFlags] = FUSE_ROUND_FLAG.suddenDeath;
    expect(isSuddenDeath(sim.state)).toBe(false);
    expect(scoreboardHeader(sim.state)).toBe('THRESHOLD: 3');
  });

  test('keeps suddenDeath flag set when players remain tied after a Sudden Death wipe', () => {
    const sim = createFuseBoxSimulation();
    sim.startMatch([0, 1], {
      seed: 23,
      onRoundStart(ctx) {
        if (ctx.roundIndex === 1) {
          ctx.setScore(0, 2);
          ctx.setScore(1, 3);
          ctx.setPlayerTile(0, 1, 1, GRID_DIR.east);
          ctx.setPlayerTile(1, 11, 11, GRID_DIR.west);
        } else if (ctx.suddenDeath) {
          ctx.setPlayerTile(0, 1, 1, GRID_DIR.east);
          ctx.setPlayerTile(1, 1, 1, GRID_DIR.east);
        }
      },
    });

    // Round 1: tie at 3-3.
    stepSeconds(sim, C.countdown + 0.05);
    tapBomb(sim, 1);
    stepSeconds(sim, C.bombFuse + 0.05);
    stepSeconds(sim, C.roundEnd + 0.05);
    stepSeconds(sim, C.countdown + 0.05);
    expect(sim.state[FUSE_HEADER.phaseEnum]).toBe(FUSE_PHASE.active);

    // Simultaneous wipe in Sudden Death: both die on the same tick, scores stay 3-3.
    tapBomb(sim, 0);
    stepSeconds(sim, C.bombFuse + 0.05);
    expect(sim.state[FUSE_HEADER.phaseEnum]).toBe(FUSE_PHASE.roundEnd);
    expect(sim.state[playerBase(0) + FUSE_PLAYER_OFFSET.score]).toBe(3);
    expect(sim.state[playerBase(1) + FUSE_PLAYER_OFFSET.score]).toBe(3);
    expect((sim.state[FUSE_HEADER.roundFlags]! | 0) & FUSE_ROUND_FLAG.suddenDeath).not.toBe(0);
    expect(isSuddenDeath(sim.state)).toBe(true);
    expect(scoreboardHeader(sim.state)).toBe('SUDDEN DEATH');
    expect(scoreRules(sim.state)?.rows).toEqual([{ label: '1ST', value: '+1 PTS' }]);

    // Advances into another Sudden Death round.
    stepSeconds(sim, C.roundEndSuddenDeath + 0.05);
    expect(sim.state[FUSE_HEADER.phaseEnum]).toBe(FUSE_PHASE.countdown);
    expect((sim.state[FUSE_HEADER.roundFlags]! | 0) & FUSE_ROUND_FLAG.suddenDeath).not.toBe(0);
  });
});
