import { expect, test } from 'vitest';
import { FUSE_BUTTON } from './constants.ts';
import { FUSE_BOX_MANIFEST } from './manifest.ts';

test('Fuse Box controller buttons pin the glyph, label and bit mapping', () => {
  const buttons = FUSE_BOX_MANIFEST.controllerLayout.buttons.map(
    (b) => [b.glyph, b.label, b.bit] as const,
  );
  // A BOMB, B DASH, X SHIELD, Y KICK: DASH and SHIELD sit on the same glyphs
  // as Citadel Defense so the shared verbs transfer between games.
  expect(buttons).toEqual([
    ['A', 'BOMB', 0],
    ['B', 'DASH', 2],
    ['X', 'SHIELD', 3],
    ['Y', 'KICK', 1],
  ]);
  // Each physical button must send the bit of its own action in the sim.
  for (const button of FUSE_BOX_MANIFEST.controllerLayout.buttons) {
    const action = button.label.toLowerCase() as keyof typeof FUSE_BUTTON;
    expect(FUSE_BUTTON[action]).toBe(1 << button.bit);
  }
});
