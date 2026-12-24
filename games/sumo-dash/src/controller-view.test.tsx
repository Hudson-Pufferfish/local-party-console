import { renderToString } from '@solidjs/web';
import { expect, test } from 'vitest';
import { formatSumoReadout, reduceSumoControl, SumoController } from './controller-view.tsx';

test('SumoController rehydrates OUT status and score from sumo:state on reload', () => {
  const control = {
    type: 'sumo:state',
    payload: { aliveMask: 0b10, scores: [2, 1, 0, 0, 0, 0, 0, 0] },
  };

  const outHtml = renderToString(() => (
    <SumoController
      color="#FF4D00"
      name="Ada"
      slot={0}
      control={control}
      onAxes={() => {}}
      onButton={() => {}}
    />
  ));
  expect(outHtml).toContain('OUT · 2 PTS');

  const aliveHtml = renderToString(() => (
    <SumoController
      color="#2979FF"
      name="Bob"
      slot={1}
      control={control}
      onAxes={() => {}}
      onButton={() => {}}
    />
  ));
  expect(aliveHtml).toContain('ALIVE · 1 PTS');
});

test('reduceSumoControl applies sumo:state and ignores invalid payload fields', () => {
  let hud = { alive: true, score: 0 };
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
});
