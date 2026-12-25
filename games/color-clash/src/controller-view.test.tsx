import { createSignal, flush } from 'solid-js';
import { render } from '@solidjs/web';
import { expect, test, vi } from 'vitest';
import { PHASE_MATCH_OVER, PHASE_OVERTIME, PHASE_ROUND_ACTIVE, PHASE_ROUND_END } from './constants.ts';
import {
  boostMeterFor,
  ColorClashController,
  formatColorReadout,
  reduceColorControl,
  type BoostUiState,
} from './controller-view.tsx';

function mountColorController(
  initialControl: { type: string; payload: unknown } | null = null,
  onButton: (down: boolean, timeStamp: number, bit?: number) => void = () => {},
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
        onButton={onButton}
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
  expect(hud.watching).toBe(false);
  expect(hud.overtime).toBe(false);
  expect(formatColorReadout(hud.pct, hud.boostState, hud.overtime, hud.watching, hud.score)).toBe(
    '4 PTS · 15.0% · READY',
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

test('reduceColorControl rehydrates WATCHING/OVERTIME, ROUND_END, and MATCH_OVER from color:state', () => {
  const initial = { pct: 0, score: 0, boostState: 'ready' as const, overtime: false, watching: false };
  const overtimeState = {
    type: 'color:state',
    payload: {
      phase: PHASE_OVERTIME,
      percents: [32.5, 32.5, 20.0, 0, 0, 0, 0, 0],
      scores: [4, 4, 1, 0, 0, 0, 0, 0],
      activeMask: 0b011,
      contenderMask: 0b011,
    },
  };

  // Non-contender (slot 2) reloading mid-overtime gets WATCHING + OVERTIME + restored score/pct.
  const spectator = reduceColorControl(initial, overtimeState, 2);
  expect(spectator).toEqual({
    pct: 20.0,
    score: 1,
    boostState: 'ready',
    overtime: true,
    watching: true,
  });
  expect(
    formatColorReadout(spectator.pct, spectator.boostState, spectator.overtime, spectator.watching, spectator.score),
  ).toBe('1 PTS · 20.0% · WATCHING');

  // Contender (slot 0) reloading mid-overtime gets OVERTIME (not WATCHING).
  const contender = reduceColorControl(initial, overtimeState, 0);
  expect(contender.overtime).toBe(true);
  expect(contender.watching).toBe(false);
  expect(
    formatColorReadout(contender.pct, contender.boostState, contender.overtime, contender.watching, contender.score),
  ).toBe('4 PTS · 32.5% · OVERTIME');

  // Reloading during ROUND_END or MATCH_OVER restores scores, percents, and sudden-death watching.
  const roundEnd = reduceColorControl(
    initial,
    {
      type: 'color:state',
      payload: {
        phase: PHASE_ROUND_END,
        percents: [41.2, 28.4, 15.0, 0, 0, 0, 0, 0],
        scores: [6, 4, 2, 0, 0, 0, 0, 0],
        activeMask: 0b111,
        contenderMask: 0,
      },
    },
    2,
  );
  expect(roundEnd).toEqual({
    pct: 15.0,
    score: 2,
    boostState: 'ready',
    overtime: false,
    watching: false,
  });

  const matchOver = reduceColorControl(
    initial,
    {
      type: 'color:state',
      payload: {
        phase: PHASE_MATCH_OVER,
        percents: [41.2, 28.4, 15.0, 0, 0, 0, 0, 0],
        scores: [6, 4, 2, 0, 0, 0, 0, 0],
        activeMask: 0b011,
        contenderMask: 0,
      },
    },
    2,
  );
  expect(matchOver).toEqual({
    pct: 15.0,
    score: 2,
    boostState: 'ready',
    overtime: false,
    watching: true,
  });

  // Active boostState on a live player is preserved if another player reconnects during active play.
  const midBoost = reduceColorControl(
    { pct: 10.0, score: 2, boostState: 'boosting', overtime: false, watching: false },
    {
      type: 'color:state',
      payload: {
        phase: PHASE_ROUND_ACTIVE,
        percents: [14.5, 12.0, 0, 0, 0, 0, 0, 0],
        scores: [2, 1, 0, 0, 0, 0, 0, 0],
        activeMask: 0b011,
        contenderMask: 0,
      },
    },
    0,
  );
  expect(midBoost.boostState).toBe('boosting');
  expect(midBoost.pct).toBe(14.5);

  const mounted = mountColorController(overtimeState);
  try {
    expect(mounted.container.querySelector('.color-readout')?.textContent).toBe(
      '1 PTS · 20.0% · WATCHING',
    );
  } finally {
    mounted.unmount();
  }
});

test('tapping BOOST during countdown, round end, or match over leaves the boost meter ready until host color:boost arrives', () => {
  const buttonEvents: Array<[boolean, number | undefined]> = [];
  const mounted = mountColorController(
    {
      type: 'color:round_start',
      payload: { scores: [0, 0, 0, 0, 0, 0, 0, 0], activeMask: 0b00000111 },
    },
    (down, _timeStamp, bit) => {
      buttonEvents.push([down, bit]);
    },
  );

  try {
    const button = mounted.container.querySelector<HTMLButtonElement>('.arcade-button');
    const meter = () => mounted.container.querySelector<HTMLElement>('.button-cooldown-meter');
    expect(button).not.toBeNull();
    expect(meter()?.dataset.phase).toBe('ready');
    expect(meter()?.style.transitionDuration).toBe('0ms');

    // Tap BOOST during countdown
    button!.click();
    flush();
    expect(buttonEvents).toEqual([
      [true, 0],
      [false, 0],
    ]);
    expect(meter()?.dataset.phase).toBe('ready');
    expect(meter()?.style.transitionDuration).toBe('0ms');

    // Tap BOOST during round end
    mounted.setControl({
      type: 'color:round_end',
      payload: { winnerIndex: 0, scores: [2, 1, 0, 0, 0, 0, 0, 0], matchOver: false },
    });
    button!.click();
    flush();
    expect(meter()?.dataset.phase).toBe('ready');
    expect(meter()?.style.transitionDuration).toBe('0ms');

    // Tap BOOST during match over
    mounted.setControl({
      type: 'color:match_end',
      payload: {
        winnerIndex: 0,
        percents: [40, 30, 20, 0, 0, 0, 0, 0],
        scores: [6, 3, 1, 0, 0, 0, 0, 0],
      },
    });
    button!.click();
    flush();
    expect(meter()?.dataset.phase).toBe('ready');
    expect(meter()?.style.transitionDuration).toBe('0ms');
  } finally {
    mounted.unmount();
  }
});

test('host color:boost for the player slot drives drain (3000ms), fill (5000ms), and ready transitions', () => {
  vi.useFakeTimers();
  const mounted = mountColorController({
    type: 'color:round_start',
    payload: { scores: [0, 0, 0, 0, 0, 0, 0, 0], activeMask: 0b00000111 },
  });

  try {
    const meter = () => mounted.container.querySelector<HTMLElement>('.button-cooldown-meter');

    // Boost event for another slot does not start this phone's meter
    mounted.setControl({
      type: 'color:boost',
      payload: { playerIndex: 1, activeMs: 3000, cooldownMs: 8000 },
    });
    expect(meter()?.dataset.phase).toBe('ready');
    expect(meter()?.style.transitionDuration).toBe('0ms');

    // Authoritative color:boost for slot 2 starts 3000ms drain -> 5000ms fill -> ready
    mounted.setControl({
      type: 'color:boost',
      payload: { playerIndex: 2, activeMs: 3000, cooldownMs: 8000 },
    });
    expect(meter()?.dataset.phase).toBe('drain');
    expect(meter()?.style.transitionDuration).toBe('3000ms');

    vi.advanceTimersByTime(2999);
    flush();
    expect(meter()?.dataset.phase).toBe('drain');
    expect(meter()?.style.transitionDuration).toBe('3000ms');

    vi.advanceTimersByTime(1);
    flush();
    expect(meter()?.dataset.phase).toBe('fill');
    expect(meter()?.style.transitionDuration).toBe('5000ms');

    vi.advanceTimersByTime(4999);
    flush();
    expect(meter()?.dataset.phase).toBe('fill');
    expect(meter()?.style.transitionDuration).toBe('5000ms');

    vi.advanceTimersByTime(1);
    flush();
    expect(meter()?.dataset.phase).toBe('ready');
    expect(meter()?.style.transitionDuration).toBe('0ms');
  } finally {
    mounted.unmount();
    vi.useRealTimers();
  }
});

test('color:round_end, color:match_end, and color:practice clear overtime/watching and sync practice activeMask', () => {
  const stuck = {
    pct: 22.5,
    score: 2,
    boostState: 'boosting' as const,
    overtime: true,
    watching: true,
  };

  expect(
    reduceColorControl(stuck, { type: 'color:round_end', payload: { scores: [4, 2, 3, 0, 0, 0, 0, 0] } }, 2),
  ).toEqual({
    pct: 22.5,
    score: 3,
    boostState: 'ready',
    overtime: false,
    watching: false,
  });

  expect(
    reduceColorControl(
      stuck,
      {
        type: 'color:match_end',
        payload: { percents: [40, 20, 30, 0, 0, 0, 0, 0], scores: [6, 2, 4, 0, 0, 0, 0, 0] },
      },
      2,
    ),
  ).toEqual({
    pct: 30,
    score: 4,
    boostState: 'ready',
    overtime: false,
    watching: false,
  });

  // Active slot during practice clears overtime and watching, resets pct/boost, updates score.
  expect(
    reduceColorControl(
      stuck,
      { type: 'color:practice', payload: { activeMask: 0b00000111, scores: [4, 2, 3, 0, 0, 0, 0, 0] } },
      2,
    ),
  ).toEqual({
    pct: 0,
    score: 3,
    boostState: 'ready',
    overtime: false,
    watching: false,
  });

  // Parked slot excluded from activeMask during sudden-death practice shows WATCHING.
  expect(
    reduceColorControl(
      { ...stuck, watching: false },
      { type: 'color:practice', payload: { activeMask: 0b00000011, scores: [4, 4, 1, 0, 0, 0, 0, 0] } },
      2,
    ),
  ).toEqual({
    pct: 0,
    score: 1,
    boostState: 'ready',
    overtime: false,
    watching: true,
  });

  // Verify mounted controller updates DOM readout through round_end, practice, and match_end.
  const mounted = mountColorController({ type: 'color:overtime', payload: { contenderMask: 0b011 } });
  try {
    const readout = () => mounted.container.querySelector('.color-readout')?.textContent;
    expect(readout()).toBe('0.0% · WATCHING');

    mounted.setControl({ type: 'color:round_end', payload: { scores: [4, 2, 3, 0, 0, 0, 0, 0] } });
    expect(readout()).toBe('3 PTS · 0.0% · READY');

    mounted.setControl({
      type: 'color:practice',
      payload: { activeMask: 0b00000011, scores: [4, 4, 1, 0, 0, 0, 0, 0] },
    });
    expect(readout()).toBe('1 PTS · 0.0% · WATCHING');

    mounted.setControl({
      type: 'color:match_end',
      payload: { percents: [40, 30, 15, 0, 0, 0, 0, 0], scores: [6, 4, 1, 0, 0, 0, 0, 0] },
    });
    expect(readout()).toBe('1 PTS · 15.0% · READY');
  } finally {
    mounted.unmount();
  }
});
