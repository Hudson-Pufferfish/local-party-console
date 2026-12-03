import { APP_THEME } from '@shared/ui/theme-provider';
import type { GameManifest } from '../../../shared/src/engine/contracts/manifest.ts';

export const SUMO_DASH_MANIFEST: GameManifest = {
  id: 'sumo-dash',
  title: 'SUMO DASH',
  minPlayers: 2,
  maxPlayers: 8,
  supportsTeams: false,
  maxTeams: 0,
  supportsBots: true, // Heuristic policy lives in heuristic.ts.
  rendererType: 'phaser-2d',
  viewConfig: {
    mode: 'holistic',
    inputBufferMode: 'zero-buffer',
  },
  supportedOrientations: ['portrait', 'landscape'],
  controllerLayout: {
    preset: 'stick-single',
    buttons: [
      {
        bit: 0,
        glyph: 'A',
        label: 'DASH',
        kind: 'tap',
        cooldownMs: 1500,
        hapticMs: 20,
      },
    ],
  },
  themeTokens: {
    '--bg-surface': '#EAE6DF',
    '--ink-primary': '#111111',
    '--accent-hazard': APP_THEME.yellowDeep,
    '--accent-dash': APP_THEME.yellowWarm,
    '--accent-spark': APP_THEME.yellowBright,
    '--accent-ready': '#00C853',
    '--arena-plate': '#D6D1C7',
  },
};
