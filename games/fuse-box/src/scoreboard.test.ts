import { describe, expect, test } from 'vitest';
import { FUSE_HEADER, FUSE_ROUND_FLAG } from './constants.ts';
import { bannerCopy } from './banner.ts';
import { createFuseBoxRoundRanking } from './round-ranking.ts';
import { scoreboardHeader, scoreboardRows, targetScoreForCount } from './scoreboard.ts';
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
});
