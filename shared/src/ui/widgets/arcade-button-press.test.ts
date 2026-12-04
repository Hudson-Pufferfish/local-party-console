import { expect, test } from 'vitest';
import { bindArcadeButton, type ArcadeButtonElementLike } from './arcade-button-press.ts';

function createFakeButton(): ArcadeButtonElementLike & { attributes: Record<string, string> } {
  const target = new EventTarget();
  const attributes: Record<string, string> = {};
  return Object.assign(target, {
    attributes,
    setPointerCapture() {},
    setAttribute(name: string, value: string) {
      attributes[name] = value;
    },
  });
}

function pointerEvent(type: string, pointerId = 1, timeStamp = 100): Event {
  const event = new Event(type, { cancelable: true });
  Object.defineProperty(event, 'pointerId', { value: pointerId });
  Object.defineProperty(event, 'timeStamp', { value: timeStamp });
  return event;
}

test('unbind while pressed emits a single release and skips double-fire after normal release', () => {
  const calls: Array<[boolean, number]> = [];
  let nowMs = 500;
  const button = createFakeButton();
  const binding = bindArcadeButton(button, {
    isDisabled: () => false,
    onPressedChange: (pressed, ts) => calls.push([pressed, ts]),
    now: () => nowMs,
  });

  // Held when unmounted: unbind emits release with current timestamp.
  button.dispatchEvent(pointerEvent('pointerdown', 1, 120));
  expect(button.attributes['data-pressed']).toBe('true');
  binding.unbind();
  expect(button.attributes['data-pressed']).toBe('false');
  expect(calls).toEqual([
    [true, 120],
    [false, 500],
  ]);

  // Normal press + pointerup, then unbind: no duplicate release.
  calls.length = 0;
  const button2 = createFakeButton();
  const binding2 = bindArcadeButton(button2, {
    isDisabled: () => false,
    onPressedChange: (pressed, ts) => calls.push([pressed, ts]),
    now: () => nowMs,
  });
  button2.dispatchEvent(pointerEvent('pointerdown', 2, 200));
  button2.dispatchEvent(pointerEvent('pointerup', 2, 240));
  nowMs = 300;
  binding2.unbind();
  expect(calls).toEqual([
    [true, 200],
    [false, 240],
  ]);
});

test('disabled release, stray pointerup, and keyboard click transitions stay clean', () => {
  const calls: Array<[boolean, number]> = [];
  let disabled = false;
  const button = createFakeButton();
  const binding = bindArcadeButton(button, {
    isDisabled: () => disabled,
    onPressedChange: (pressed, ts) => calls.push([pressed, ts]),
    now: () => 400,
  });

  // Stray pointerup without prior pointerdown is ignored.
  button.dispatchEvent(pointerEvent('pointerup', 1, 50));
  expect(calls).toEqual([]);

  // Becoming disabled while pressed emits one release; subsequent pointerup/unbind are no-ops.
  button.dispatchEvent(pointerEvent('pointerdown', 1, 100));
  disabled = true;
  binding.release(150);
  button.dispatchEvent(pointerEvent('pointerup', 1, 180));
  expect(calls).toEqual([
    [true, 100],
    [false, 150],
  ]);
  expect(button.attributes['data-pressed']).toBe('false');

  // Re-enabled keyboard/assistive click fires press + release synchronously.
  calls.length = 0;
  disabled = false;
  const click = new Event('click');
  Object.defineProperty(click, 'timeStamp', { value: 220 });
  button.dispatchEvent(click);
  expect(calls).toEqual([
    [true, 220],
    [false, 220],
  ]);

  binding.unbind();
  expect(calls).toHaveLength(2);
});
