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

test('pointerup with mismatched pointerId, pointercancel, duplicate pointerdown, and click while pressed', () => {
  const calls: Array<[boolean, number]> = [];
  const button = createFakeButton();
  const binding = bindArcadeButton(button, {
    isDisabled: () => false,
    onPressedChange: (pressed, ts) => calls.push([pressed, ts]),
    now: () => 900,
  });

  // Second pointerdown while already pressed is ignored.
  button.dispatchEvent(pointerEvent('pointerdown', 1, 100));
  button.dispatchEvent(pointerEvent('pointerdown', 2, 110));
  expect(calls).toEqual([[true, 100]]);

  // Mismatched pointerup is ignored.
  button.dispatchEvent(pointerEvent('pointerup', 2, 120));
  expect(button.attributes['data-pressed']).toBe('true');
  expect(calls).toEqual([[true, 100]]);

  // First click clears fromPointer; second click while still pressed is a no-op.
  const click1 = new Event('click');
  Object.defineProperty(click1, 'timeStamp', { value: 130 });
  button.dispatchEvent(click1);
  const click2 = new Event('click');
  Object.defineProperty(click2, 'timeStamp', { value: 140 });
  button.dispatchEvent(click2);
  expect(calls).toEqual([[true, 100]]);

  // pointercancel releases the button and clears fromPointer so a later click still fires.
  button.dispatchEvent(pointerEvent('pointercancel', 1, 150));
  expect(button.attributes['data-pressed']).toBe('false');
  expect(calls).toEqual([
    [true, 100],
    [false, 150],
  ]);

  const click3 = new Event('click');
  Object.defineProperty(click3, 'timeStamp', { value: 160 });
  button.dispatchEvent(click3);
  expect(calls).toEqual([
    [true, 100],
    [false, 150],
    [true, 160],
    [false, 160],
  ]);

  binding.unbind();
});

test('lostpointercapture releases active pointer, ignores mismatched pointerId, clears fromPointer, and allows re-press', () => {
  const calls: Array<[boolean, number]> = [];
  const button = createFakeButton();
  const binding = bindArcadeButton(button, {
    isDisabled: () => false,
    onPressedChange: (pressed, ts) => calls.push([pressed, ts]),
    now: () => 500,
  });

  // Press with pointerId 7.
  button.dispatchEvent(pointerEvent('pointerdown', 7, 100));
  expect(button.attributes['data-pressed']).toBe('true');
  expect(calls).toEqual([[true, 100]]);

  // Mismatched lostpointercapture does not release active pointer 7.
  button.dispatchEvent(pointerEvent('lostpointercapture', 99, 120));
  expect(button.attributes['data-pressed']).toBe('true');
  expect(calls).toEqual([[true, 100]]);

  // Matching lostpointercapture releases button and clears fromPointer.
  button.dispatchEvent(pointerEvent('lostpointercapture', 7, 140));
  expect(button.attributes['data-pressed']).toBe('false');
  expect(calls).toEqual([
    [true, 100],
    [false, 140],
  ]);

  // Subsequent click still fires because lostpointercapture cleared fromPointer.
  const click = new Event('click');
  Object.defineProperty(click, 'timeStamp', { value: 160 });
  button.dispatchEvent(click);
  expect(calls).toEqual([
    [true, 100],
    [false, 140],
    [true, 160],
    [false, 160],
  ]);

  // Subsequent pointerdown with a new pointerId presses again.
  button.dispatchEvent(pointerEvent('pointerdown', 8, 180));
  expect(button.attributes['data-pressed']).toBe('true');
  expect(calls).toEqual([
    [true, 100],
    [false, 140],
    [true, 160],
    [false, 160],
    [true, 180],
  ]);

  binding.unbind();
});

test('lostpointercapture after normal pointerup does not clear fromPointer before synthetic click', () => {
  const calls: Array<[boolean, number]> = [];
  const button = createFakeButton();
  const binding = bindArcadeButton(button, {
    isDisabled: () => false,
    onPressedChange: (pressed, ts) => calls.push([pressed, ts]),
    now: () => 500,
  });

  button.dispatchEvent(pointerEvent('pointerdown', 7, 100));
  button.dispatchEvent(pointerEvent('pointerup', 7, 120));
  button.dispatchEvent(pointerEvent('lostpointercapture', 7, 121));

  const syntheticClick = new Event('click');
  Object.defineProperty(syntheticClick, 'timeStamp', { value: 122 });
  button.dispatchEvent(syntheticClick);

  expect(calls).toEqual([
    [true, 100],
    [false, 120],
  ]);

  binding.unbind();
});
