import { renderToString } from '@solidjs/web';
import { expect, test } from 'vitest';
import {
  createInitialCyberHudState,
  CyberCitadelController,
  formatCyberReadout,
  reduceCyberControl,
} from './controller-view.tsx';

test('CyberCitadelController renders stick-diamond controls, dynamic pad:state Y label, readout, and iOS EMP flash hook', () => {
  expect(formatCyberReadout(3, false, false)).toBe('WAVE 3/8');
  expect(formatCyberReadout(5, true, false)).toBe('WAVE 5/8 · DOWNED');
  expect(formatCyberReadout(8, false, true)).toBe('WAVE 8/8 · SUPER BOMB');

  const html = renderToString(() => (
    <CyberCitadelController
      color="#2979FF"
      name="Hudson"
      slot={2}
      control={{ type: 'cyber:wave_start', payload: { wave: 4 } }}
      padState={{ slot: 2, labels: ['LASER', 'DASH', 'WALL', 'BOMB'], disabled: 0 }}
      onAxes={() => {}}
      onButton={() => {}}
    />
  ));

  expect(html).toContain('--player-color:var(--player-3, #2979FF)');
  expect(html).toContain('>P3<');
  expect(html).toContain('>HUDSON<');
  expect(html).toContain('A LASER');
  expect(html).toContain('B DASH');
  expect(html).toContain('X WALL');
  expect(html).toContain('Y BOMB');
  expect(html).toContain('WAVE 4/8');
  expect(html).toContain('cyber-taptic-switch');
});

test('reduceCyberControl resets wave to 1 and downed to false on cyber:rematch and game:mount', () => {
  let hud = createInitialCyberHudState();
  hud = reduceCyberControl(hud, { type: 'cyber:wave_start', payload: { wave: 5 } }, 2);
  hud = reduceCyberControl(hud, { type: 'cyber:downed', payload: { slot: 2 } }, 2);
  expect(formatCyberReadout(hud.wave, hud.downed, false)).toBe('WAVE 5/8 · DOWNED');

  const afterRematch = reduceCyberControl(
    hud,
    { type: 'cyber:rematch', payload: { action: 'restart' } },
    2,
  );
  expect(afterRematch).toEqual(createInitialCyberHudState());
  expect(formatCyberReadout(afterRematch.wave, afterRematch.downed, false)).toBe('WAVE 1/8');

  const afterMount = reduceCyberControl(hud, { type: 'game:mount', payload: {} }, 2);
  expect(afterMount).toEqual(createInitialCyberHudState());
});
