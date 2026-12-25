import { expect, test, vi } from 'vitest';

type MockCanvas = { parentNode: { removeChild: (node: unknown) => void } | null };

const gameDestroy = vi.hoisted(() => vi.fn());
let lastCanvas: MockCanvas | null = null;

vi.mock('phaser', () => ({
  default: {
    CANVAS: 1,
    Scale: { NONE: 0 },
    Game: class {
      constructor(config: { canvas: MockCanvas }) {
        lastCanvas = config.canvas;
      }

      destroy(removeCanvas?: boolean, noReturn?: boolean): void {
        gameDestroy(removeCanvas, noReturn);
        if (removeCanvas && lastCanvas?.parentNode) {
          lastCanvas.parentNode.removeChild(lastCanvas);
          lastCanvas.parentNode = null;
        }
      }
    },
    Scene: class {},
  },
}));

import { createFuseBoxRenderer } from './renderer.ts';

test('destroy calls game.destroy(false, false) and keeps the host-owned canvas attached', () => {
  gameDestroy.mockClear();
  const removeChild = vi.fn();
  const parent = { removeChild };
  const canvas = {
    width: 800,
    height: 800,
    style: { width: '', height: '' },
    parentNode: parent,
  } as unknown as HTMLCanvasElement;

  const renderer = createFuseBoxRenderer(canvas, () => new Float32Array(0));
  renderer.destroy();

  expect(gameDestroy).toHaveBeenCalledTimes(1);
  expect(gameDestroy).toHaveBeenCalledWith(false, false);
  expect(removeChild).not.toHaveBeenCalled();
  expect(canvas.parentNode).toBe(parent);
});
