/**
 * Shared Phaser 4 boot config for the 800x800 arena canvas.
 * Pass the game's `Phaser` import in so `shared` does not depend on the
 * `phaser` package (the server must not pull it in).
 */

export interface PhaserScaleMode {
  NONE: number;
}

export interface PhaserArenaGame {
  destroy(removeCanvas?: boolean, noReturn?: boolean): void;
}

export interface PhaserArenaGameConfig {
  type: number;
  canvas: HTMLCanvasElement;
  width: number;
  height: number;
  parent: null;
  backgroundColor: string;
  banner: false;
  autoFocus: false;
  input: false;
  audio: { noAudio: true };
  scale: {
    mode: number;
    parent: null;
    expandParent: false;
    width: number;
    height: number;
  };
  scene: unknown;
  callbacks: { postBoot: () => void };
  pixelArt?: boolean;
  antialias?: boolean;
}

export interface PhaserBootApi {
  CANVAS: number;
  Scale: PhaserScaleMode;
  // `config` is `any` so the real `Phaser.Game` constructor (which expects
  // `Phaser.Types.Core.GameConfig`) is assignable without `shared` depending
  // on the `phaser` package.
  Game: new (config: any) => PhaserArenaGame;
}

export interface PhaserArenaShellOptions {
  canvas: HTMLCanvasElement;
  scene: unknown;
  backgroundColor: string;
  pixelArt?: boolean;
  antialias?: boolean;
}

export function createPhaserArenaConfig(
  phaser: PhaserBootApi,
  options: PhaserArenaShellOptions,
): PhaserArenaGameConfig {
  const canvas = options.canvas;
  const width = canvas.width > 0 ? canvas.width : 800;
  const height = canvas.height > 0 ? canvas.height : 800;
  const config: PhaserArenaGameConfig = {
    type: phaser.CANVAS,
    canvas,
    width,
    height,
    parent: null,
    backgroundColor: options.backgroundColor,
    banner: false,
    autoFocus: false,
    input: false,
    audio: { noAudio: true },
    scale: {
      mode: phaser.Scale.NONE,
      parent: null,
      expandParent: false,
      width,
      height,
    },
    scene: options.scene,
    callbacks: {
      postBoot: () => {
        canvas.style.width = '';
        canvas.style.height = '';
      },
    },
  };
  if (options.pixelArt !== undefined) config.pixelArt = options.pixelArt;
  if (options.antialias !== undefined) config.antialias = options.antialias;
  return config;
}

export function createPhaserArenaGame(
  phaser: PhaserBootApi,
  options: PhaserArenaShellOptions,
): PhaserArenaGame {
  return new phaser.Game(createPhaserArenaConfig(phaser, options));
}
