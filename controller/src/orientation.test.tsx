import fs from 'node:fs';
import path from 'node:path';
import { renderToString } from '@solidjs/web';
import { expect, test } from 'vitest';
import type { StageRotationDeg } from '@shared/platform/touch';
import { OrientationProvider, useControllerOrientation } from '@shared/ui/widgets';
import { bindSwipeZone } from '@shared/ui/widgets';
import { bindVirtualJoystick } from '@shared/ui/widgets';
import { ControllerStage } from './controller-stage.tsx';
import {
  OrientationToggle,
  canCycleOrientation,
  nextOrientationPref,
  readStoredOrientationPref,
  stagePref,
  writeStoredOrientationPref,
} from './orientation-toggle.tsx';

class FakeElement extends EventTarget {
  draggable = true;
  style = { transform: '' };
  attrs = new Map<string, string>();
  rect: { left: number; top: number; width: number; height: number };

  constructor(rect: { left: number; top: number; width: number; height: number }) {
    super();
    this.rect = rect;
  }

  getBoundingClientRect(): { left: number; top: number; width: number; height: number } {
    return this.rect;
  }

  setPointerCapture(_id: number): void {}

  setAttribute(name: string, value: string): void {
    this.attrs.set(name, value);
  }
}

function pointerEvent(type: string, clientX: number, clientY: number, timeStamp = 10): Event {
  const event = new Event(type, { cancelable: true }) as Event & {
    pointerId: number;
    clientX: number;
    clientY: number;
  };
  event.pointerId = 1;
  event.clientX = clientX;
  event.clientY = clientY;
  Object.defineProperty(event, 'timeStamp', { value: timeStamp });
  return event;
}

test('VirtualJoystick and SwipeZone rotate emitted axes and cap translate3d at 0, +90, and -90 degrees', () => {
  // Non-square rect: min(width, height) = 100 -> radius = 50, center = (200, 150)
  const root = new FakeElement({ left: 100, top: 100, width: 200, height: 100 });
  const cap = new FakeElement({ left: 0, top: 0, width: 44, height: 44 });
  let rotation: StageRotationDeg = 0;
  const axes: Array<[number, number]> = [];

  const stopStick = bindVirtualJoystick(root, cap, {
    onAxes: (x, y) => axes.push([x, y]),
    readRotation: () => rotation,
  });

  // 0deg: drag visually right (+50px X) and up (-50px Y)
  root.dispatchEvent(pointerEvent('pointerdown', 200, 150));
  root.dispatchEvent(pointerEvent('pointermove', 250, 150));
  expect(axes.at(-1)).toEqual([1, 0]);
  expect(cap.style.transform).toBe('translate3d(28px, 0px, 0)');
  root.dispatchEvent(pointerEvent('pointermove', 200, 100));
  expect(axes.at(-1)).toEqual([0, -1]);
  expect(cap.style.transform).toBe('translate3d(0px, -28px, 0)');
  root.dispatchEvent(pointerEvent('pointerup', 200, 100));
  expect(axes.at(-1)).toEqual([0, 0]);
  expect(cap.style.transform).toBe('translate3d(0px, 0px, 0)');

  // +90deg CW: visual right = viewport down (+50px Y); visual up = viewport right (+50px X)
  rotation = 90;
  root.dispatchEvent(pointerEvent('pointerdown', 200, 150));
  root.dispatchEvent(pointerEvent('pointermove', 200, 200));
  expect(axes.at(-1)).toEqual([1, 0]);
  expect(cap.style.transform).toBe('translate3d(28px, 0px, 0)');
  root.dispatchEvent(pointerEvent('pointermove', 250, 150));
  expect(axes.at(-1)).toEqual([0, -1]);
  expect(cap.style.transform).toBe('translate3d(0px, -28px, 0)');
  root.dispatchEvent(pointerEvent('pointerup', 250, 150));

  // -90deg CCW: visual right = viewport up (-50px Y); visual up = viewport left (-50px X)
  rotation = -90;
  root.dispatchEvent(pointerEvent('pointerdown', 200, 150));
  root.dispatchEvent(pointerEvent('pointermove', 200, 100));
  expect(axes.at(-1)).toEqual([1, 0]);
  expect(cap.style.transform).toBe('translate3d(28px, 0px, 0)');
  root.dispatchEvent(pointerEvent('pointermove', 150, 150));
  expect(axes.at(-1)).toEqual([0, -1]);
  expect(cap.style.transform).toBe('translate3d(0px, -28px, 0)');
  root.dispatchEvent(pointerEvent('pointerup', 150, 150));
  stopStick();

  // SwipeZone shares the exact same rotation transform
  const swipeRoot = new FakeElement({ left: 0, top: 0, width: 200, height: 100 });
  const swipes: Array<[number, number]> = [];
  const stopSwipe = bindSwipeZone(swipeRoot, {
    onSwipe: (x, y) => swipes.push([x, y]),
    readRotation: () => rotation,
  });
  rotation = 90;
  swipeRoot.dispatchEvent(pointerEvent('pointerdown', 50, 50));
  swipeRoot.dispatchEvent(pointerEvent('pointerup', 50, 150));
  expect(swipes.at(-1)).toEqual([1, 0]);

  rotation = -90;
  swipeRoot.dispatchEvent(pointerEvent('pointerdown', 50, 150));
  swipeRoot.dispatchEvent(pointerEvent('pointerup', 50, 50));
  expect(swipes.at(-1)).toEqual([1, 0]);
  stopSwipe();
});

test('VirtualJoystick ignores a second finger so the first finger keeps steering after the second lifts', () => {
  const root = new FakeElement({ left: 100, top: 100, width: 100, height: 100 });
  const cap = new FakeElement({ left: 0, top: 0, width: 44, height: 44 });
  const axes: Array<[number, number]> = [];
  const stop = bindVirtualJoystick(root, cap, {
    onAxes: (x, y) => axes.push([x, y]),
    readRotation: () => 0,
  });
  const withId = (event: Event, pointerId: number): Event => {
    (event as Event & { pointerId: number }).pointerId = pointerId;
    return event;
  };

  // Finger 1 holds the stick to the right.
  root.dispatchEvent(withId(pointerEvent('pointerdown', 150, 150), 1));
  root.dispatchEvent(withId(pointerEvent('pointermove', 200, 150), 1));
  expect(axes.at(-1)).toEqual([1, 0]);

  // Finger 2 brushes the stick on the left and lifts again.
  root.dispatchEvent(withId(pointerEvent('pointerdown', 100, 150), 2));
  root.dispatchEvent(withId(pointerEvent('pointermove', 100, 150), 2));
  root.dispatchEvent(withId(pointerEvent('pointerup', 100, 150), 2));
  expect(axes.at(-1)).toEqual([1, 0]);

  // Finger 1 is still down and moves up: the stick must follow it.
  root.dispatchEvent(withId(pointerEvent('pointermove', 150, 100), 1));
  expect(axes.at(-1)).toEqual([0, -1]);

  root.dispatchEvent(withId(pointerEvent('pointerup', 150, 100), 1));
  expect(axes.at(-1)).toEqual([0, 0]);

  // lostpointercapture frees the stick if pointerup never arrives.
  root.dispatchEvent(withId(pointerEvent('pointerdown', 150, 150), 3));
  root.dispatchEvent(withId(pointerEvent('pointermove', 200, 150), 3));
  expect(axes.at(-1)).toEqual([1, 0]);
  root.dispatchEvent(withId(pointerEvent('lostpointercapture', 200, 150), 3));
  expect(axes.at(-1)).toEqual([0, 0]);
  stop();
});

test('VirtualJoystick re-centers axes and cap when unbound while held', () => {
  const root = new FakeElement({ left: 100, top: 100, width: 100, height: 100 });
  const cap = new FakeElement({ left: 0, top: 0, width: 44, height: 44 });
  const axes: Array<[number, number]> = [];
  const stop = bindVirtualJoystick(root, cap, {
    onAxes: (x, y) => axes.push([x, y]),
    readRotation: () => 0,
  });

  root.dispatchEvent(pointerEvent('pointerdown', 150, 150));
  root.dispatchEvent(pointerEvent('pointermove', 200, 150));
  expect(axes.at(-1)).toEqual([1, 0]);
  expect(cap.style.transform).toBe('translate3d(28px, 0px, 0)');

  stop();
  expect(axes).toEqual([
    [1, 0],
    [0, 0],
  ]);
  expect(cap.style.transform).toBe('translate3d(0px, 0px, 0)');

  // A second unbind after tracking was cleared must not emit another [0, 0].
  stop();
  expect(axes).toHaveLength(2);
});

test('VirtualJoystick re-centers once when unbound after pointerdown with no pointermove', () => {
  const root = new FakeElement({ left: 100, top: 100, width: 100, height: 100 });
  const cap = new FakeElement({ left: 0, top: 0, width: 44, height: 44 });
  const axes: Array<[number, number]> = [];
  const stop = bindVirtualJoystick(root, cap, {
    onAxes: (x, y) => axes.push([x, y]),
    readRotation: () => 0,
  });

  root.dispatchEvent(pointerEvent('pointerdown', 150, 150));
  expect(axes).toEqual([]);

  stop();
  expect(axes).toEqual([[0, 0]]);
});

test('VirtualJoystick does not emit an extra (0, 0) when unbound after pointerup', () => {
  const root = new FakeElement({ left: 100, top: 100, width: 100, height: 100 });
  const cap = new FakeElement({ left: 0, top: 0, width: 44, height: 44 });
  const axes: Array<[number, number]> = [];
  const stop = bindVirtualJoystick(root, cap, {
    onAxes: (x, y) => axes.push([x, y]),
    readRotation: () => 0,
  });

  root.dispatchEvent(pointerEvent('pointerdown', 150, 150));
  root.dispatchEvent(pointerEvent('pointermove', 200, 150));
  root.dispatchEvent(pointerEvent('pointerup', 200, 150));
  expect(axes).toEqual([
    [1, 0],
    [0, 0],
  ]);

  stop();
  expect(axes).toHaveLength(2);
});

test('SwipeZone ignores stray pointerup, clears pressed state without firing on cancel/lostpointercapture, and emits normal swipes', () => {
  const root = new FakeElement({ left: 0, top: 0, width: 100, height: 100 });
  const swipes: Array<[number, number, number]> = [];
  const stop = bindSwipeZone(root, {
    onSwipe: (x, y, ts) => swipes.push([x, y, ts]),
    readRotation: () => 0,
  });
  const withId = (event: Event, pointerId: number): Event => {
    (event as Event & { pointerId: number }).pointerId = pointerId;
    return event;
  };

  // Stray pointerup without prior pointerdown must not call onSwipe.
  root.dispatchEvent(withId(pointerEvent('pointerup', 80, 20, 50), 1));
  expect(swipes).toEqual([]);

  // pointerdown followed by pointercancel clears data-pressed without firing onSwipe.
  root.dispatchEvent(withId(pointerEvent('pointerdown', 20, 50, 100), 2));
  expect(root.attrs.get('data-pressed')).toBe('true');
  root.dispatchEvent(withId(pointerEvent('pointercancel', 90, 50, 120), 2));
  expect(root.attrs.get('data-pressed')).toBe('false');
  expect(swipes).toEqual([]);

  // pointerdown followed by lostpointercapture clears data-pressed without firing onSwipe.
  root.dispatchEvent(withId(pointerEvent('pointerdown', 20, 50, 200), 3));
  expect(root.attrs.get('data-pressed')).toBe('true');
  root.dispatchEvent(withId(pointerEvent('lostpointercapture', 20, 50, 220), 3));
  expect(root.attrs.get('data-pressed')).toBe('false');
  expect(swipes).toEqual([]);

  // Normal swipe emits clamped axes and timestamp, and clears data-pressed.
  root.dispatchEvent(withId(pointerEvent('pointerdown', 10, 50, 300), 4));
  expect(root.attrs.get('data-pressed')).toBe('true');
  root.dispatchEvent(withId(pointerEvent('pointerup', 85, 25, 340), 4));
  expect(root.attrs.get('data-pressed')).toBe('false');
  expect(swipes).toEqual([[0.75, -0.25, 340]]);

  stop();
});

test('SwipeZone ignores competing multi-touch pointers and resets pressed state and listeners on unbind', () => {
  const root = new FakeElement({ left: 0, top: 0, width: 100, height: 100 });
  const captured: number[] = [];
  root.setPointerCapture = (id: number) => {
    captured.push(id);
  };
  const swipes: Array<[number, number, number]> = [];
  const stop = bindSwipeZone(root, {
    onSwipe: (x, y, ts) => swipes.push([x, y, ts]),
    readRotation: () => 0,
  });
  const withId = (event: Event, pointerId: number): Event => {
    (event as Event & { pointerId: number }).pointerId = pointerId;
    return event;
  };

  // First pointer starts at (10, 50); second pointer must not steal tracking or overwrite origin.
  root.dispatchEvent(withId(pointerEvent('pointerdown', 10, 50, 100), 1));
  expect(root.attrs.get('data-pressed')).toBe('true');
  root.dispatchEvent(withId(pointerEvent('pointerdown', 90, 90, 110), 2));
  root.dispatchEvent(withId(pointerEvent('pointercancel', 90, 90, 115), 2));
  root.dispatchEvent(withId(pointerEvent('lostpointercapture', 90, 90, 118), 2));
  root.dispatchEvent(withId(pointerEvent('pointerup', 90, 90, 120), 2));
  expect(captured).toEqual([1]);
  expect(root.attrs.get('data-pressed')).toBe('true');
  expect(swipes).toEqual([]);

  // First pointer still completes from its original start coordinates.
  root.dispatchEvent(withId(pointerEvent('pointerup', 60, 50, 150), 1));
  expect(root.attrs.get('data-pressed')).toBe('false');
  expect(swipes).toEqual([[0.5, 0, 150]]);

  // Unbinding while pressed resets data-pressed to 'false' without firing onSwipe and stops listening.
  root.dispatchEvent(withId(pointerEvent('pointerdown', 10, 10, 200), 3));
  expect(root.attrs.get('data-pressed')).toBe('true');
  stop();
  expect(root.attrs.get('data-pressed')).toBe('false');
  expect(swipes).toEqual([[0.5, 0, 150]]);

  root.dispatchEvent(withId(pointerEvent('pointerup', 90, 10, 220), 3));
  root.dispatchEvent(withId(pointerEvent('pointerdown', 10, 10, 230), 4));
  root.dispatchEvent(withId(pointerEvent('pointerup', 90, 10, 240), 4));
  expect(root.attrs.get('data-pressed')).toBe('false');
  expect(swipes).toEqual([[0.5, 0, 150]]);
});

test('OrientationProvider, ControllerStage, and OrientationToggle persist prefs, force portrait before join, and cycle with one button', () => {
  // Storage persistence + safe fallback on throwing storage
  const map = new Map<string, string>();
  const storage = {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
  };
  expect(readStoredOrientationPref(storage)).toBe('portrait');
  writeStoredOrientationPref('landscape-left', storage);
  expect(readStoredOrientationPref(storage)).toBe('landscape-left');
  writeStoredOrientationPref('landscape-right', storage);
  expect(readStoredOrientationPref(storage)).toBe('landscape-right');
  expect(readStoredOrientationPref({
    getItem() {
      throw new Error('blocked');
    },
  })).toBe('portrait');

  // OrientationProvider propagates orientation and rotationDeg to descendants
  const Probe = () => {
    const ctx = useControllerOrientation();
    return <span>{ctx.orientation()}:{ctx.rotationDeg()}</span>;
  };
  expect(renderToString(() => <Probe />)).toContain('portrait:0');
  expect(
    renderToString(() => (
      <OrientationProvider orientation="landscape" rotationDeg={90}>
        <Probe />
      </OrientationProvider>
    )),
  ).toContain('landscape:90');
  expect(
    renderToString(() => (
      <OrientationProvider orientation="landscape" rotationDeg={-90}>
        <Probe />
      </OrientationProvider>
    )),
  ).toContain('landscape:-90');

  // ControllerStage renders data-orientation and data-rotation attributes cleanly
  const stageHtml = renderToString(() => (
    <ControllerStage pref="landscape-left" nativePortraitOverride={true}>
      <OrientationToggle value="landscape-left" onChange={() => {}} />
    </ControllerStage>
  ));
  expect(stageHtml).toContain('data-orientation="landscape"');
  expect(stageHtml).toContain('data-rotation="90"');
  expect(stageHtml).toContain('data-pref="landscape-left"');
  expect(stageHtml).not.toContain('disabled');

  // Before join the stage always renders portrait; after join the saved pref returns
  expect(stagePref(false, 'landscape-left')).toBe('portrait');
  expect(stagePref(false, 'landscape-right')).toBe('portrait');
  expect(stagePref(true, 'landscape-right')).toBe('landscape-right');
  const preJoinHtml = renderToString(() => (
    <ControllerStage pref={stagePref(false, 'landscape-left')} nativePortraitOverride={true}>
      <span>JOIN</span>
    </ControllerStage>
  ));
  expect(preJoinHtml).toContain('data-orientation="portrait"');
  expect(preJoinHtml).toContain('data-rotation="0"');

  // One button cycles Portrait -> Land-L -> Land-R -> Portrait and names the next state
  expect(nextOrientationPref('portrait')).toBe('landscape-left');
  expect(nextOrientationPref('landscape-left')).toBe('landscape-right');
  expect(nextOrientationPref('landscape-right')).toBe('portrait');
  const cycleHtml = renderToString(() => (
    <OrientationToggle value="portrait" onChange={() => {}} />
  ));
  expect(cycleHtml.match(/<button/g)).toHaveLength(1);
  expect(cycleHtml).toContain('>PORTRAIT<');
  expect(cycleHtml).toContain('aria-label="Switch to landscape clockwise"');
  const landLeftHtml = renderToString(() => (
    <OrientationToggle value="landscape-left" onChange={() => {}} />
  ));
  expect(landLeftHtml).toContain('>LAND ↻<');
  expect(landLeftHtml).toContain('aria-label="Switch to landscape counter-clockwise"');
  const landRightHtml = renderToString(() => (
    <OrientationToggle value="landscape-right" onChange={() => {}} />
  ));
  expect(landRightHtml).toContain('>LAND ↺<');
  expect(landRightHtml).toContain('aria-label="Switch to portrait"');
});

test('controller viewport, landscape name input, and in-match bars prevent iOS zoom clipping and shrink', () => {
  const indexHtml = fs.readFileSync(path.resolve(import.meta.dirname, '../index.html'), 'utf8');
  const viewportMeta = indexHtml.match(/<meta\s+name="viewport"\s+content="([^"]+)"/i)?.[1] ?? '';
  expect(viewportMeta).toContain('maximum-scale=1');

  const controllerCss = fs.readFileSync(path.resolve(import.meta.dirname, 'styles.css'), 'utf8');
  const rootScrollBlock = controllerCss.match(/html,\s*body,\s*#root\s*\{[^}]*\}/)?.[0] ?? '';
  expect(rootScrollBlock).toContain('overflow: hidden');

  // iOS WebKit auto-zooms any focused <input> below 16px and leaves the match zoomed in.
  const landscapeNameBlock =
    controllerCss.match(/\.stage\[data-orientation='landscape'\]\s+\.name-field\s*\{[^}]*\}/)?.[0] ?? '';
  const nameFontPx = Number(landscapeNameBlock.match(/font-size:\s*([\d.]+)px/)?.[1] ?? '0');
  expect(nameFontPx).toBeGreaterThanOrEqual(16);

  // Compact landscape PlayerBadge rules must apply to in-match game views, not only .lobby-status.
  expect(controllerCss).toMatch(/\.stage\[data-orientation='landscape'\]\s+\.player-badge\s*\{/);

  const sumoCss = fs.readFileSync(
    path.resolve(import.meta.dirname, '../../games/sumo-dash/src/controller-view.css'),
    'utf8',
  );
  const sumoBarBlock = sumoCss.match(/\.sumo-bar\s*\{[^}]*\}/)?.[0] ?? '';
  const sumoReadoutBlock = sumoCss.match(/\.sumo-readout\s*\{[^}]*\}/)?.[0] ?? '';
  expect(sumoBarBlock).toContain('flex-shrink: 0');
  expect(sumoReadoutBlock).toContain('white-space: nowrap');
});

test('OrientationToggle hides and gates cycling when a game supports only one orientation', () => {
  expect(canCycleOrientation(undefined)).toBe(true);
  expect(canCycleOrientation(['portrait', 'landscape'])).toBe(true);
  expect(canCycleOrientation(['portrait'])).toBe(false);
  expect(canCycleOrientation(['landscape'])).toBe(false);

  const portraitOnlyHtml = renderToString(() => (
    <OrientationToggle
      value="portrait"
      supportedOrientations={['portrait']}
      onChange={() => {}}
    />
  ));
  expect(portraitOnlyHtml).not.toContain('<button');

  const landscapeOnlyHtml = renderToString(() => (
    <OrientationToggle
      value="landscape-left"
      supportedOrientations={['landscape']}
      onChange={() => {}}
    />
  ));
  expect(landscapeOnlyHtml).not.toContain('<button');

  const dualHtml = renderToString(() => (
    <OrientationToggle
      value="portrait"
      supportedOrientations={['portrait', 'landscape']}
      onChange={() => {}}
    />
  ));
  expect(dualHtml.match(/<button/g)).toHaveLength(1);
  expect(dualHtml).toContain('>PORTRAIT<');
});
