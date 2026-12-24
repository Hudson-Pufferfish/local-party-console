import { createSignal, flush } from 'solid-js';
import { render } from '@solidjs/web';
import type { PadStatePayload } from '@shared/engine/net';
import { expect, test } from 'vitest';
import {
  createInitialCyberHudState,
  CyberCitadelController,
  formatCyberReadout,
  reduceCyberControl,
  type CyberControlMessage,
} from './controller-view.tsx';

function mountCyberController(options?: {
  initialControl?: CyberControlMessage | null;
  padState?: PadStatePayload | null;
}) {
  const container = document.createElement('div');
  document.body.append(container);
  const [control, setControl] = createSignal<CyberControlMessage | null>(
    options?.initialControl ?? null,
  );
  const dispose = render(
    () => (
      <CyberCitadelController
        color="#2979FF"
        name="Hudson"
        slot={2}
        control={control()}
        padState={options?.padState}
        onAxes={() => {}}
        onButton={() => {}}
      />
    ),
    container,
  );
  flush();
  return {
    container,
    readout() {
      return container.querySelector<HTMLElement>('.cyber-readout');
    },
    board() {
      return container.querySelector<HTMLElement>('.cyber-board');
    },
    setControl(message: CyberControlMessage | null) {
      setControl(message);
      flush();
    },
    unmount() {
      dispose();
      container.remove();
    },
  };
}

test('CyberCitadelController renders stick-diamond controls, dynamic pad:state Y label, readout, and iOS EMP flash hook', () => {
  expect(formatCyberReadout(3, false, false)).toBe('WAVE 3/8');
  expect(formatCyberReadout(5, true, false)).toBe('WAVE 5/8 · DOWNED');
  expect(formatCyberReadout(8, false, true)).toBe('WAVE 8/8 · SUPER BOMB');

  const mounted = mountCyberController({
    initialControl: { type: 'cyber:wave_start', payload: { wave: 4 } },
    padState: { slot: 2, labels: ['LASER', 'DASH', 'WALL', 'BOMB'], disabled: 0 },
  });
  try {
    expect(mounted.container.innerHTML).toContain('--player-color: var(--player-3, #2979FF)');
    expect(mounted.container.textContent).toContain('P3');
    expect(mounted.container.textContent).toContain('HUDSON');
    expect(mounted.container.textContent).toContain('A LASER');
    expect(mounted.container.textContent).toContain('B DASH');
    expect(mounted.container.textContent).toContain('X WALL');
    expect(mounted.container.textContent).toContain('Y BOMB');
    expect(mounted.readout()?.textContent).toBe('WAVE 4/8');
    expect(mounted.container.querySelector('.cyber-taptic-switch')).not.toBeNull();
  } finally {
    mounted.unmount();
  }
});

test('CyberCitadelController and reduceCyberControl reset wave to 1, downed to false, and EMP flash on post-mount cyber:rematch', () => {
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

  const mounted = mountCyberController();
  try {
    expect(mounted.readout()?.textContent).toBe('WAVE 1/8');
    expect(mounted.readout()?.dataset.downed).toBe('false');

    mounted.setControl({ type: 'cyber:wave_start', payload: { wave: 5 } });
    expect(mounted.readout()?.textContent).toBe('WAVE 5/8');

    mounted.setControl({ type: 'cyber:downed', payload: { slot: 2 } });
    expect(mounted.readout()?.textContent).toBe('WAVE 5/8 · DOWNED');
    expect(mounted.readout()?.dataset.downed).toBe('true');

    mounted.setControl({ type: 'cyber:emp', payload: {} });
    expect(mounted.board()?.dataset.empFlash).toBe('true');
    expect(mounted.readout()?.textContent).toBe('WAVE 5/8 · SUPER BOMB');

    mounted.setControl({ type: 'cyber:rematch', payload: { action: 'restart' } });
    expect(mounted.board()?.dataset.empFlash).toBe('false');
    expect(mounted.readout()?.dataset.downed).toBe('false');
    expect(mounted.readout()?.textContent).toBe('WAVE 1/8');
  } finally {
    mounted.unmount();
  }
});
