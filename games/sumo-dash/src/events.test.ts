import { expect, test } from 'vitest';
import {
  SUMO_CONSTANTS,
  SUMO_FLAG_ALIVE,
  SUMO_FLAG_CONTENDER,
  SUMO_FLAG_STUNNED,
  stampSumoDeathPlace,
} from './constants.ts';
import { buildSumoStateEnvelope } from './events.ts';

const PLAYER = 8;
const STRIDE = 10;
const FLAGS = 8;
const SCORE = 9;

test('buildSumoStateEnvelope packs aliveMask and 8-slot scores for mid-round rehydration', () => {
  const state = new Float32Array(SUMO_CONSTANTS.stateFloats);

  // Slot 0: knocked out with contender + death-place flags set, holding 2 points.
  state[PLAYER + 0 * STRIDE + FLAGS] = stampSumoDeathPlace(SUMO_FLAG_CONTENDER, 3);
  state[PLAYER + 0 * STRIDE + SCORE] = 2;

  // Slot 1: alive contender holding 1 point.
  state[PLAYER + 1 * STRIDE + FLAGS] = SUMO_FLAG_ALIVE | SUMO_FLAG_CONTENDER;
  state[PLAYER + 1 * STRIDE + SCORE] = 1;

  // Slot 4: alive stunned contender holding 3 points.
  state[PLAYER + 4 * STRIDE + FLAGS] = SUMO_FLAG_ALIVE | SUMO_FLAG_STUNNED | SUMO_FLAG_CONTENDER;
  state[PLAYER + 4 * STRIDE + SCORE] = 3;

  expect(buildSumoStateEnvelope(state)).toEqual({
    type: 'sumo:state',
    roomId: '',
    payload: {
      aliveMask: (1 << 1) | (1 << 4),
      scores: [2, 1, 0, 0, 3, 0, 0, 0],
    },
  });
});
