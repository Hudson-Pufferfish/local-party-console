import { createSignal, flush } from 'solid-js';
import { render } from '@solidjs/web';
import { expect, test } from 'vitest';
import {
  createInitialSumoHudState,
  formatSumoReadout,
  reduceSumoControl,
  SumoController,
  type SumoControlMessage,
} from './controller-view.tsx';

function mountSumoController(options: {
  color: string;
  name: string;
  slot: number;
  initialControl: SumoControlMessage | null;
}) {
  const container = document.createElement('div');
  document.body.append(container);
  const [control, setControl] = createSignal<SumoControlMessage | null>(options.initialControl);
  const dispose = render(
    () => (
      <SumoController
        color={options.color}
        name={options.name}
        slot={options.slot}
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
    readout() {
      return container.querySelector('.sumo-readout')?.textContent;
    },
    setControl(message: SumoControlMessage | null) {
      setControl(message);
      flush();
    },
    unmount() {
      dispose();
      container.remove();
    },
  };
}

test('SumoController rehydrates OUT status and score from sumo:state on reload', () => {
  const control: SumoControlMessage = {
    type: 'sumo:state',
    payload: { aliveMask: 0b10, scores: [2, 1, 0, 0, 0, 0, 0, 0] },
  };

  const outMounted = mountSumoController({
    color: '#FF4D00',
    name: 'Ada',
    slot: 0,
    initialControl: control,
  });
  try {
    expect(outMounted.readout()).toBe('OUT · 2 PTS');
  } finally {
    outMounted.unmount();
  }

  const aliveMounted = mountSumoController({
    color: '#2979FF',
    name: 'Bob',
    slot: 1,
    initialControl: control,
  });
  try {
    expect(aliveMounted.readout()).toBe('ALIVE · 1 PTS');
  } finally {
    aliveMounted.unmount();
  }
});

test('reduceSumoControl applies sumo:state and ignores invalid payload fields', () => {
  let hud = createInitialSumoHudState();
  hud = reduceSumoControl(
    hud,
    { type: 'sumo:state', payload: { aliveMask: 0b10, scores: [2, 1, 0, 0, 0, 0, 0, 0] } },
    0,
  );
  expect(formatSumoReadout(hud.alive, hud.score)).toBe('OUT · 2 PTS');

  hud = reduceSumoControl(
    hud,
    { type: 'sumo:state', payload: { aliveMask: Number.NaN, scores: 'invalid' } },
    0,
  );
  expect(formatSumoReadout(hud.alive, hud.score)).toBe('OUT · 2 PTS');

  hud = reduceSumoControl(
    hud,
    { type: 'sumo:round_start', payload: { scores: [3, 1, 0, 0, 0, 0, 0, 0] } },
    0,
  );
  expect(formatSumoReadout(hud.alive, hud.score)).toBe('ALIVE · 3 PTS');

  hud = reduceSumoControl(
    hud,
    { type: 'sumo:round_start', payload: { aliveMask: 0b011, scores: [8, 8, 4, 0, 0, 0, 0, 0] } },
    2,
  );
  expect(formatSumoReadout(hud.alive, hud.score)).toBe('OUT · 4 PTS');
});

test('SumoController and reduceSumoControl reset alive and score on post-mount sumo:rematch', () => {
  let hud = createInitialSumoHudState();
  expect(formatSumoReadout(hud.alive, hud.score)).toBe('ALIVE · 0 PTS');

  hud = reduceSumoControl(hud, { type: 'sumo:elimination', payload: { playerIndex: 1 } }, 1);
  hud = reduceSumoControl(
    hud,
    { type: 'sumo:round_end', payload: { scores: [4, 6, 0, 0, 0, 0, 0, 0] } },
    1,
  );
  expect(formatSumoReadout(hud.alive, hud.score)).toBe('OUT · 6 PTS');

  hud = reduceSumoControl(hud, { type: 'sumo:rematch', payload: { action: 'restart' } }, 1);
  expect(hud).toEqual(createInitialSumoHudState());
  expect(formatSumoReadout(hud.alive, hud.score)).toBe('ALIVE · 0 PTS');

  const mounted = mountSumoController({
    color: '#FF4D00',
    name: 'Ada',
    slot: 1,
    initialControl: null,
  });
  try {
    expect(mounted.readout()).toBe('ALIVE · 0 PTS');

    mounted.setControl({ type: 'sumo:elimination', payload: { playerIndex: 1 } });
    mounted.setControl({ type: 'sumo:round_end', payload: { scores: [4, 6, 0, 0, 0, 0, 0, 0] } });
    expect(mounted.readout()).toBe('OUT · 6 PTS');

    mounted.setControl({ type: 'sumo:rematch', payload: { action: 'restart' } });
    expect(mounted.readout()).toBe('ALIVE · 0 PTS');
  } finally {
    mounted.unmount();
  }
});
