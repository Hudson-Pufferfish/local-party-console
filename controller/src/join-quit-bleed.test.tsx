import { renderToString } from '@solidjs/web';
import { expect, test } from 'vitest';
import { JoinButton } from './join-button.tsx';
import { createOwnPressGuard } from './quit-button.tsx';

test('Quit ignores a stray click whose press started on another control (JOIN bleed-through)', () => {
  const guard = createOwnPressGuard();
  // pointerdown landed on JOIN, the stage rotated, and the release click hit QUIT
  expect(guard.accept(1)).toBe(false);

  // a real tap on QUIT: pointerdown on QUIT, then click
  guard.down();
  expect(guard.accept(1)).toBe(true);
  // the arm is single use
  expect(guard.accept(1)).toBe(false);

  // a cancelled press does not arm the next click
  guard.down();
  guard.cancel();
  expect(guard.accept(1)).toBe(false);

  // keyboard or assistive activation (click.detail === 0) still quits
  expect(guard.accept(0)).toBe(true);
});

test('JOIN renders as a plain click button, not a press-on-pointerdown ArcadeButton', () => {
  const html = renderToString(() => <JoinButton onJoin={() => {}} />);
  expect(html).toContain('class="arcade-button join-btn"');
  expect(html).toContain('type="button"');
  expect(html).toContain('>JOIN<');
  expect(html).not.toContain('data-pressed');
});
