import { afterEach, expect, test, vi } from 'vitest';

const calls = { clear: 0 };

vi.mock('phaser', () => {
  const noop = (): void => {};
  const graphics = new Proxy(
    { clear: () => { calls.clear += 1; } } as Record<string, () => void>,
    { get: (target, key: string) => target[key] ?? noop },
  );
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

vi.stubGlobal('document', {
  createElement: () => ({ width: 0, height: 0, getContext: () => null }),
});

import { createColorClashRenderer } from './renderer.ts';

afterEach(() => {
  calls.clear = 0;
});

test('renderer keeps painting the arena while hit-stop is active', () => {
  const state = new Float32Array(88);
  const canvas = { width: 800, height: 800, style: {} } as unknown as HTMLCanvasElement;
  const renderer = createColorClashRenderer(canvas, () => state, () => null);
  calls.clear = 0;

  state[6] = 2;
  renderer.draw();
  state[6] = 1;
  renderer.draw();
  state[6] = 2;
  renderer.draw();

  expect(calls.clear).toBe(3);
  renderer.destroy();
});
