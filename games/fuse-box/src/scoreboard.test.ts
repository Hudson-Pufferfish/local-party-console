import { describe, expect, test } from 'vitest';
import { FUSE_BOX_CONSTANTS as C, FUSE_HEADER, FUSE_PHASE, FUSE_ROUND_FLAG } from './constants.ts';
import { bannerCopy } from './banner.ts';
import { createFuseBoxRoundRanking } from './round-ranking.ts';
import { scoreRules, scoreboardHeader, scoreboardRows, targetScoreForCount } from './scoreboard.ts';
import { createFuseBoxSimulation } from './simulation.ts';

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
});
