import { expect, test } from 'vitest';
import {
  CYBER_CITADEL_CONSTANTS as C,
  CYBER_FLAG,
  CYBER_HEADER,
  CYBER_PHASE,
  CYBER_PLAYER_OFFSET,
  CYBER_STATE_FLOATS,
} from './constants.ts';
import { scoreboardHeader, scoreboardRows, scoreRules } from './scoreboard.ts';
import { playerBase } from './state.ts';

function makeState(): Float32Array {
  const s = new Float32Array(CYBER_STATE_FLOATS);
  s[CYBER_HEADER.phaseEnum] = CYBER_PHASE.WAVE_ACTIVE;
  s[CYBER_HEADER.wave] = 3;
  s[CYBER_HEADER.coreHp] = 800;

  const b0 = playerBase(0);
  s[b0 + CYBER_PLAYER_OFFSET.hp] = 75;
  s[b0 + CYBER_PLAYER_OFFSET.flags] = CYBER_FLAG.JOINED | CYBER_FLAG.ACTIVE;

  const b1 = playerBase(1);
  s[b1 + CYBER_PLAYER_OFFSET.hp] = 0;
  s[b1 + CYBER_PLAYER_OFFSET.flags] = CYBER_FLAG.JOINED | CYBER_FLAG.DOWNED;
  return s;
}

test('scoreboardHeader, scoreboardRows, and scoreRules format co-op wave HUD accurately', () => {
  const s = makeState();
  expect(scoreboardHeader(s)).toBe('WAVE 3/8 • CORE: 80%');

  const rows = scoreboardRows(
    s,
    ['Hudson', 'Aria', '', '', '', '', '', ''],
    [
      { index: 0, connected: true },
      { index: 1, connected: false },
    ],
  );
  expect(rows).toHaveLength(2);
  expect(rows[0]).toMatchObject({
    slot: 0,
    name: 'HUDSON',
    status: 'LIVE',
    ratio: 0.75,
  });
  expect(rows[1]).toMatchObject({
    slot: 1,
    name: 'ARIA',
    status: 'AWAY',
    score: 'DOWN',
    ratio: 0,
  });

  const rules = scoreRules(s);
  expect(rules?.guide).toBeDefined();
  expect(rules?.guide).toContain(
    '• BETWEEN WAVES: Core heals +10% HP; all players recover to 100% HP.',
  );
  expect(rules?.guide).toContain(
    '• REVIVE: Stand next to a downed teammate and tap Y, then stay close for 2.5s.',
  );
  expect(rules?.guide).toContain(
    '• IF NO REVIVE: After 15s downed (5s solo), Core loses 3% HP and you respawn at the Core in 8s (4s solo).',
  );
  expect(rules?.rows.map((r) => `${r.label}: ${r.value}`)).toEqual([
    'A: LASER BEAM — Pierces entire line of enemies (2.5s Cooldown)',
    'B: QUICK DASH — Speed dodge to escape or flank (1.8s Cooldown)',
    'X: ENERGY WALL — Blocks enemy path for 8s; placed outside blue ring only',
    'Y: REVIVE / BOMB — Tap near ally to revive, or tap in ring to bomb',
  ]);

  // Match over victory vs defeat headers
  s[CYBER_HEADER.phaseEnum] = CYBER_PHASE.MATCH_OVER;
  s[CYBER_HEADER.wave] = C.totalWaves;
  s[CYBER_HEADER.coreHp] = 450;
  expect(scoreboardHeader(s)).toBe('CITADEL HOLDS');

  s[CYBER_HEADER.coreHp] = 0;
  s[CYBER_HEADER.wave] = 4;
  expect(scoreboardHeader(s)).toBe('CORE LOST · WAVE 4/8');
});

test('scoreboardRows disambiguates colliding player names', () => {
  const s = makeState();
  const rows = scoreboardRows(s, ['Hudson6', 'Hudson7', '', '', '', '', '', '']);
  expect(rows.map((row) => row.name)).toEqual(['HUDSO6', 'HUDSO7']);
});
