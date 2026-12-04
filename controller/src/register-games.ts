import type { JSX } from '@solidjs/web';
import type { VoidComponent } from 'solid-js';
import { BOMB_PASS_MANIFEST } from '../../games/bomb-pass/src/manifest.ts';
import { COLOR_CLASH_MANIFEST } from '../../games/color-clash/src/manifest.ts';
import { CYBER_CITADEL_MANIFEST } from '../../games/cyber-citadel/src/manifest.ts';
import { FUSE_BOX_MANIFEST } from '../../games/fuse-box/src/manifest.ts';
import { LAST_LIGHT_MANIFEST } from '../../games/last-light/src/manifest.ts';
import { SUMO_DASH_MANIFEST } from '../../games/sumo-dash/src/manifest.ts';
import {
  createLazyGameLoader,
  type ControllerOrientation,
  type GameModuleEntry,
  type LazyGameLoader,
} from '@shared/engine/contracts';
import type { PadStatePayload } from '@shared/engine/net';

export interface ControllerControl {
  type: string;
  payload: unknown;
}

export interface ControllerViewProps {
  color: string;
  name: string;
  slot: number;
  control: ControllerControl | null;
  padState?: PadStatePayload | null;
  onAxes: (x: number, y: number, timeStamp: number) => void;
  onButton: (down: boolean, timeStamp: number, buttonIndex?: number) => void;
}

export type ControllerGameEntry = GameModuleEntry<VoidComponent<ControllerViewProps>>;
export type ControllerGameLoader = Pick<
  LazyGameLoader<VoidComponent<ControllerViewProps>>,
  'entries' | 'register' | 'get' | 'getLoaded' | 'load'
>;

export function createControllerGameLoader(
  initial: readonly ControllerGameEntry[] = [],
): ControllerGameLoader {
  return createLazyGameLoader(initial, {
    unknownMessage: (id) => `Unknown controller game: ${id}`,
  });
}

export const controllerGameLoader = createControllerGameLoader([
  {
    manifest: SUMO_DASH_MANIFEST,
    load: async () => {
      const mod = await import('../../games/sumo-dash/src/controller-view.tsx');
      return mod.SumoController;
    },
  },
  {
    manifest: BOMB_PASS_MANIFEST,
    load: async () => {
      const mod = await import('../../games/bomb-pass/src/controller-view.tsx');
      return mod.BombPassController;
    },
  },
  {
    manifest: COLOR_CLASH_MANIFEST,
    load: async () => {
      const mod = await import('../../games/color-clash/src/controller-view.tsx');
      return mod.ColorClashController;
    },
  },
  {
    manifest: LAST_LIGHT_MANIFEST,
    load: async () => {
      const mod = await import('../../games/last-light/src/controller-view.tsx');
      return mod.LastLightController;
    },
  },
  {
    manifest: CYBER_CITADEL_MANIFEST,
    load: async () => {
      const mod = await import('../../games/cyber-citadel/src/controller-view.tsx');
      return mod.CyberCitadelController;
    },
  },
  {
    manifest: FUSE_BOX_MANIFEST,
    load: async () => {
      const mod = await import('../../games/fuse-box/src/controller-view.tsx');
      return mod.FuseBoxController;
    },
  },
]);

export const controllerGames = controllerGameLoader.entries;

export type ThemeVars = JSX.CSSProperties;

export function localTheme(gameId: string): ThemeVars {
  const game = controllerGames.get(gameId);
  if (game === undefined) return {};
  const theme: ThemeVars = {};
  const tokens = game.manifest.themeTokens;
  for (const [key, value] of Object.entries(tokens)) {
    if (!key.startsWith('--') || typeof value !== 'string') continue;
    theme[key as `-${string}`] = value;
  }
  return theme;
}

export function controllerView(gameId: string): VoidComponent<ControllerViewProps> | null {
  return controllerGameLoader.getLoaded(gameId) ?? null;
}

export function loadControllerView(gameId: string): Promise<VoidComponent<ControllerViewProps>> {
  return controllerGameLoader.load(gameId);
}

export function controllerSupportedOrientations(
  gameId: string,
): readonly ControllerOrientation[] | undefined {
  return controllerGames.get(gameId)?.manifest.supportedOrientations;
}
