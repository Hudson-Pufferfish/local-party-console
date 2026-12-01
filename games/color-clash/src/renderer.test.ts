import { afterEach, beforeEach, expect, test, vi } from 'vitest';

const calls = {
  clear: 0,
  strokeRects: [] as Array<{ x: number; y: number; width: number; height: number }>,
};

vi.mock('phaser', () => {
  const noop = (): void => {};
  const handlers = {
    clear: (): void => {
      calls.clear += 1;
    },
    strokeRect: (x: number, y: number, width: number, height: number): void => {
      calls.strokeRects.push({ x, y, width, height });
    },
  };
  const graphics = new Proxy(handlers as Record<string, unknown>, {
    get: (target, key: string) => target[key] ?? noop,
  });
  class Scene {
    textures = { addCanvas: () => null };
    add = { image: () => null, graphics: () => graphics };
  }
  class Game {
    constructor(config: { scene: new () => { create(): void } }) {
      new config.scene().create();
    }
    destroy(): void {}
  }
  return {
    default: {
      CANVAS: 1,
      Scale: { NONE: 0 },
      Textures: { FilterMode: { NEAREST: 1 } },
      Game,
      Scene,
    },
  };
});

import { createColorClashRenderer } from './renderer.ts';

beforeEach(() => {
  vi.stubGlobal('document', {
    documentElement: null,
    createElement: () => ({ width: 0, height: 0, getContext: () => null }),
  });
});

afterEach(() => {
  calls.clear = 0;
  calls.strokeRects.length = 0;
  vi.unstubAllGlobals();
});

test('renderer keeps painting the arena while hit-stop re-arms and decays shake', () => {
  const state = new Float32Array(88);
  const canvas = { width: 800, height: 800, style: {} } as unknown as HTMLCanvasElement;
  const renderer = createColorClashRenderer(canvas, () => state, () => null);
  expect(calls.strokeRects).toEqual([{ x: 24, y: 24, width: 752, height: 752 }]);

  calls.clear = 0;
  calls.strokeRects.length = 0;

  for (const hitStop of [2, 1, 2, 1, 0]) {
    state[6] = hitStop;
    renderer.draw();
  }

  expect(calls.clear).toBe(5);
  expect(
    calls.strokeRects.map((rect) => ({
      ox: rect.x - 24,
      oy: rect.y - 24,
    })),
  ).toEqual([
    { ox: 0.5, oy: 0.25 },
    { ox: 0.25, oy: 0.125 },
    { ox: 0.5, oy: 0.25 },
    { ox: 0.25, oy: 0.125 },
    { ox: 0, oy: 0 },
  ]);
  renderer.destroy();
});
