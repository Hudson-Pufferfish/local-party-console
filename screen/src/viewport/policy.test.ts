import { expect, test } from 'vitest';
import type { GameViewConfig } from '../../../shared/src/types/game.ts';
import { standbyCopy } from './policy.ts';

const holistic: GameViewConfig = {
  mode: 'holistic',
  inputBufferMode: 'zero-buffer',
};

test('holistic games stand by on a team view', () => {
  expect(standbyCopy('team-1', holistic)).toBe('STANDBY — THIS GAME USES HOLISTIC VIEW');
  expect(standbyCopy('holistic', holistic)).toBeNull();
});
