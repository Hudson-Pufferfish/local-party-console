import { expect, test } from 'vitest';
import {
  createPhaserArenaConfig,
  createPhaserArenaGame,
  type PhaserArenaGameConfig,
  type PhaserBootApi,
} from './phaser-shell.ts';

function fakeCanvas(width: number, height: number): HTMLCanvasElement {
  return { width, height, style: { width: '10px', height: '10px' } } as HTMLCanvasElement;
}

function fakePhaser(): PhaserBootApi & { lastConfig: PhaserArenaGameConfig | null } {
  const api: PhaserBootApi & { lastConfig: PhaserArenaGameConfig | null } = {
    CANVAS: 1,
    Scale: { NONE: 0 },
    Game: class FakeGame {
      constructor(config: PhaserArenaGameConfig) {
        api.lastConfig = config;
      }
      destroy(): void {}
    },
    lastConfig: null,
  };
  return api;
}

test('createPhaserArenaConfig uses canvas size, shared boot flags, and omits pixelArt/antialias by default', () => {
  const canvas = fakeCanvas(640, 480);
  const phaser = fakePhaser();
  const scene = class ArenaScene {};
  const config = createPhaserArenaConfig(phaser, {
    canvas,
    scene,
    backgroundColor: '#EAE6DF',
  });
  expect(config.type).toBe(1);
  expect(config.canvas).toBe(canvas);
  expect(config.width).toBe(640);
  expect(config.height).toBe(480);
  expect(config.parent).toBeNull();
  expect(config.backgroundColor).toBe('#EAE6DF');
  expect(config.banner).toBe(false);
  expect(config.autoFocus).toBe(false);
  expect(config.input).toBe(false);
  expect(config.audio).toEqual({ noAudio: true });
  expect(config.scale).toEqual({
    mode: 0,
    parent: null,
    expandParent: false,
    width: 640,
    height: 480,
  });
  expect(config.scene).toBe(scene);
  expect('pixelArt' in config).toBe(false);
  expect('antialias' in config).toBe(false);
  config.callbacks.postBoot();
  expect(canvas.style.width).toBe('');
  expect(canvas.style.height).toBe('');
});

test('createPhaserArenaConfig falls back to 800x800 when the canvas size is 0', () => {
  const canvas = fakeCanvas(0, 0);
  const config = createPhaserArenaConfig(fakePhaser(), {
    canvas,
    scene: class {},
    backgroundColor: '#F4F1EA',
  });
  expect(config.width).toBe(800);
  expect(config.height).toBe(800);
  expect(config.scale.width).toBe(800);
  expect(config.scale.height).toBe(800);
});

test('createPhaserArenaConfig preserves Color Clash pixelArt: true and antialias: false', () => {
  const config = createPhaserArenaConfig(fakePhaser(), {
    canvas: fakeCanvas(800, 800),
    scene: class {},
    backgroundColor: '#F4F1EA',
    pixelArt: true,
    antialias: false,
  });
  expect(config.pixelArt).toBe(true);
  expect(config.antialias).toBe(false);
});

test('createPhaserArenaConfig preserves Cyber-Citadel antialias: true without adding pixelArt', () => {
  const config = createPhaserArenaConfig(fakePhaser(), {
    canvas: fakeCanvas(800, 800),
    scene: class {},
    backgroundColor: '#F4F1EA',
    antialias: true,
  });
  expect(config.antialias).toBe(true);
  expect('pixelArt' in config).toBe(false);
});

test('createPhaserArenaGame constructs Phaser.Game with the shell config', () => {
  const canvas = fakeCanvas(800, 800);
  const phaser = fakePhaser();
  const scene = class LastLightScene {};
  const game = createPhaserArenaGame(phaser, {
    canvas,
    scene,
    backgroundColor: '#F4F1EA',
  });
  expect(phaser.lastConfig?.scene).toBe(scene);
  expect(phaser.lastConfig?.backgroundColor).toBe('#F4F1EA');
  expect(phaser.lastConfig?.canvas).toBe(canvas);
  expect(typeof game.destroy).toBe('function');
});
