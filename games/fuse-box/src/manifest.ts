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
      { bit: 1, glyph: 'B', label: 'KICK', kind: 'tap', cooldownMs: 1000, hapticMs: 15 },
      { bit: 2, glyph: 'X', label: 'DASH', kind: 'tap', cooldownMs: 4000, hapticMs: 20 },
      { bit: 3, glyph: 'Y', label: 'SHIELD', kind: 'tap', cooldownMs: 10000, hapticMs: 25 },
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
