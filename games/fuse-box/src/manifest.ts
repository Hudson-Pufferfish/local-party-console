import type { GameManifest } from '@shared/engine/contracts';

export const FUSE_BOX_MANIFEST: GameManifest = {
  id: 'fuse-box',
  title: 'FUSE BOX',
  minPlayers: 2,
  maxPlayers: 8,
  supportsTeams: false,
  maxTeams: 0,
  supportsBots: true,
  rendererType: 'phaser-2d',
  viewConfig: {
    mode: 'holistic',
    inputBufferMode: 'zero-buffer',
  },
  supportedOrientations: ['portrait', 'landscape'],
  controllerLayout: {
    preset: 'stick-diamond',
    buttons: [
      { bit: 0, glyph: 'A', label: 'BOMB', kind: 'tap', hapticMs: 15 },
      { bit: 2, glyph: 'B', label: 'DASH', kind: 'tap', hapticMs: 20 },
      { bit: 3, glyph: 'X', label: 'SHIELD', kind: 'tap', cooldownMs: 10000, hapticMs: 25 },
      { bit: 1, glyph: 'Y', label: 'KICK', kind: 'tap', hapticMs: 15 },
    ],
  },
  themeTokens: {
    '--bg-surface': '#EAE6DF',
    '--ink-primary': '#111111',
    '--accent-hazard': '#C88A00',
    '--accent-bomb': '#E10600',
    '--accent-spark': '#FFE14D',
    '--accent-ready': '#00C853',
    '--arena-plate': '#D6D1C7',
  },
};
