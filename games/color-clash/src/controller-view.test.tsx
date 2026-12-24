import { createSignal, flush } from 'solid-js';
import { render } from '@solidjs/web';
import { expect, test, vi } from 'vitest';
import {
  boostMeterFor,
  ColorClashController,
  formatColorReadout,
  reduceColorControl,
  type BoostUiState,
} from './controller-view.tsx';

function mountColorController(
  initialControl: { type: string; payload: unknown } | null = null,
) {
  const container = document.createElement('div');
  document.body.append(container);
  const [control, setControl] = createSignal<{ type: string; payload: unknown } | null>(
    initialControl,
  );
  const dispose = render(
    () => (
      <ColorClashController
        color="#2979FF"
        name="Hudson"
        slot={2}
        control={control()}
        onAxes={() => {}}
        onButton={() => {}}
      />
    ),
    container,
  );
  flush();
  return {
    container,
    setControl(message: { type: string; payload: unknown } | null) {
      setControl(message);
      flush();
    },
    unmount() {
      dispose();
      container.remove();
    },
  };
}

test('ColorClashController renders PlayerBadge, paint splash swatch, MOVE joystick, BOOST button, and live percentage readout', () => {
  expect(formatColorReadout(0, 'ready', false)).toBe('0.0% · READY');
  expect(formatColorReadout(24.5, 'boosting', false)).toBe('24.5% · BOOSTING');
  expect(formatColorReadout(24.5, 'recharge', false)).toBe('24.5% · RECHARGE');
  expect(formatColorReadout(31.2, 'ready', true)).toBe('31.2% · OVERTIME');
  expect(formatColorReadout(12.0, 'ready', true, true)).toBe('12.0% · WATCHING');

  const mounted = mountColorController({
    type: 'color:scores',
    payload: { percents: [10.0, 15.0, 24.5, 0, 0, 0, 0, 0] },
  });
  try {
    const html = mounted.container.innerHTML;
    expect(html).toContain('--player-color: var(--player-3, #2979FF)');
    expect(mounted.container.querySelector('.color-splash')).not.toBeNull();
    expect(mounted.container.textContent).toContain('P3');
    expect(mounted.container.textContent).toContain('HUDSON');
    expect(mounted.container.textContent).toContain('MOVE');
    expect(mounted.container.textContent).toContain('BOOST');
    const meter = mounted.container.querySelector<HTMLElement>('.button-cooldown-meter');
    expect(meter?.dataset.phase).toBe('ready');
    expect(meter?.style.transitionDuration).toBe('0ms');
    expect(mounted.container.querySelector('.color-readout')?.textContent).toBe('24.5% · READY');
  } finally {
    mounted.unmount();
  }

  const watching = mountColorController({
    type: 'color:round_start',
    payload: { scores: [4, 4, 2, 0, 0, 0, 0, 0], activeMask: 0b00000011 },
  });
  try {
    expect(watching.container.querySelector('.color-readout')?.textContent).toContain('WATCHING');
    expect(
      watching.container.querySelector<HTMLElement>('.button-cooldown-meter')?.dataset.phase,
    ).toBe('ready');
  } finally {
    watching.unmount();
  }

  const overtime = mountColorController({
    type: 'color:overtime',
    payload: { contenderMask: 0 },
  });
  try {
    expect(overtime.container.querySelector('.color-readout')?.textContent).toContain('WATCHING');
    const meter = overtime.container.querySelector<HTMLElement>('.button-cooldown-meter');
    expect(meter?.dataset.phase).toBe('ready');
    expect(meter?.style.transitionDuration).toBe('0ms');
  } finally {
    overtime.unmount();
  }
});

test('boostMeterFor maps ready, drain, and recharge to the host 3s active and 5s fill', () => {
  expect(boostMeterFor('ready', 3000, 8000)).toEqual({ phase: 'ready', ms: 0 });
  expect(boostMeterFor('boosting', 3000, 8000)).toEqual({ phase: 'drain', ms: 3000 });
  expect(boostMeterFor('recharge', 3000, 8000)).toEqual({ phase: 'fill', ms: 5000 });
});

test('reduceColorControl and ColorClashController reset post-mount HUD state and clear boost timers on color:rematch', () => {
  let hud: { pct: number; score: number; boostState: BoostUiState; overtime: boolean; watching: boolean } = {
    pct: 0,
    score: 0,
    boostState: 'boosting',
    overtime: false,
    watching: false,
  };
  hud = reduceColorControl(hud, { type: 'color:overtime', payload: { contenderMask: 0b011 } }, 2);
  hud = reduceColorControl(
    hud,
    {
      type: 'color:match_end',
      payload: { percents: [45, 40, 15, 0, 0, 0, 0, 0], scores: [10, 8, 4, 0, 0, 0, 0, 0] },
    },
    2,
  );
  expect(hud.watching).toBe(true);
  expect(hud.overtime).toBe(true);
  expect(formatColorReadout(hud.pct, hud.boostState, hud.overtime, hud.watching, hud.score)).toBe(
    '4 PTS · 15.0% · WATCHING',
  );

  hud = reduceColorControl(hud, { type: 'color:rematch', payload: { action: 'restart' } }, 2);
  expect(hud).toEqual({
    pct: 0,
    score: 0,
    boostState: 'ready',
    overtime: false,
    watching: false,
  });
  expect(formatColorReadout(hud.pct, hud.boostState, hud.overtime, hud.watching, hud.score)).toBe(
    '0.0% · READY',
  );

  vi.useFakeTimers();
  const mounted = mountColorController(null);
  try {
    const readout = () => mounted.container.querySelector('.color-readout')?.textContent;
    const splash = () => mounted.container.querySelector<HTMLElement>('.color-splash');
    const meter = () => mounted.container.querySelector<HTMLElement>('.button-cooldown-meter');

    expect(readout()).toBe('0.0% · READY');
    expect(splash()?.dataset.boost).toBe('false');
    expect(meter()?.dataset.phase).toBe('ready');

    // Drive non-initial pct, score, overtime, watching, and active boost with custom durations after mount.
    mounted.setControl({ type: 'color:overtime', payload: { contenderMask: 0b011 } });
    mounted.setControl({
      type: 'color:scores',
      payload: { percents: [45, 40, 24.5, 0, 0, 0, 0, 0], scores: [10, 8, 4, 0, 0, 0, 0, 0] },
    });
    mounted.setControl({
      type: 'color:boost',
      payload: { playerIndex: 2, activeMs: 1200, cooldownMs: 5200 },
    });

    expect(readout()).toBe('4 PTS · 24.5% · WATCHING');
    expect(splash()?.dataset.boost).toBe('true');
    expect(meter()?.dataset.phase).toBe('drain');
    expect(meter()?.style.transitionDuration).toBe('1200ms');

    // Rematch after mount resets HUD and cancels pending active->recharge timer.
    mounted.setControl({ type: 'color:rematch', payload: { action: 'restart' } });

    expect(readout()).toBe('0.0% · READY');
    expect(splash()?.dataset.boost).toBe('false');
    expect(meter()?.dataset.phase).toBe('ready');
    expect(meter()?.style.transitionDuration).toBe('0ms');

    vi.advanceTimersByTime(6000);
    flush();
    expect(readout()).toBe('0.0% · READY');
    expect(splash()?.dataset.boost).toBe('false');
    expect(meter()?.dataset.phase).toBe('ready');

    // Also verify rematch clears the recharge (cooldown) timer if it arrives mid-cooldown.
    mounted.setControl({
      type: 'color:boost',
      payload: { playerIndex: 2, activeMs: 1200, cooldownMs: 5200 },
    });
    vi.advanceTimersByTime(1200);
    flush();
    expect(readout()).toBe('0.0% · RECHARGE');
    expect(meter()?.dataset.phase).toBe('fill');
    expect(meter()?.style.transitionDuration).toBe('4000ms');

    mounted.setControl({ type: 'color:rematch', payload: { action: 'restart' } });
    expect(readout()).toBe('0.0% · READY');
    expect(meter()?.dataset.phase).toBe('ready');
    expect(meter()?.style.transitionDuration).toBe('0ms');

    vi.advanceTimersByTime(5000);
    flush();
    expect(readout()).toBe('0.0% · READY');
    expect(meter()?.dataset.phase).toBe('ready');
  } finally {
    mounted.unmount();
    vi.useRealTimers();
  }
});
