import { BOMB_PASS_MANIFEST } from '../../games/bomb-pass/src/manifest.ts';
import { COLOR_CLASH_MANIFEST } from '../../games/color-clash/src/manifest.ts';
import { CYBER_CITADEL_MANIFEST } from '../../games/cyber-citadel/src/manifest.ts';
import { FUSE_BOX_MANIFEST } from '../../games/fuse-box/src/manifest.ts';
import { LAST_LIGHT_MANIFEST } from '../../games/last-light/src/manifest.ts';
import { SUMO_DASH_MANIFEST } from '../../games/sumo-dash/src/manifest.ts';
import type { ScoreRuleRow, ScoreRules } from '@shared';
import {
  createLazyGameLoader,
  createStartGuard as createSharedStartGuard,
  type GameModuleEntry,
  type LazyGameLoader,
  type ScreenGameRuntime,
  type StartGuard as SharedStartGuard,
  type StartGuardOptions as SharedStartGuardOptions,
} from '@shared/engine/contracts';
import type { GameManifest } from '@shared/engine/contracts';

export type { ScoreRuleRow, ScoreRules };
export type {
  ArenaRenderer,
  RoundRankRow,
  RoundRankingAdapter,
  RoundRankingView,
  RoundStage,
  ScoreRow,
  ScreenGameRuntime,
} from '@shared/engine/contracts';

export type ScreenGameEntry = GameModuleEntry<ScreenGameRuntime>;
export type ScreenGameLoader = Omit<LazyGameLoader<ScreenGameRuntime>, 'entries'>;

export function createScreenGameLoader(entries: readonly ScreenGameEntry[] = []): ScreenGameLoader {
  return createLazyGameLoader(entries, {
    unknownMessage: (id) => `Unknown game: ${id}`,
  });
}

export type StartGuardOptions = SharedStartGuardOptions<ScreenGameRuntime>;
export type StartGuard = SharedStartGuard<ScreenGameRuntime>;

export function createStartGuard(options: StartGuardOptions): StartGuard {
  return createSharedStartGuard(options);
}

export const screenGames = createScreenGameLoader([
  {
    manifest: SUMO_DASH_MANIFEST,
    load: async () => {
      const mod = await import('../../games/sumo-dash/src/screen-runtime.ts');
      return mod.createSumoScreenRuntime();
    },
  },
  {
    manifest: BOMB_PASS_MANIFEST,
    load: async () => {
      const mod = await import('../../games/bomb-pass/src/screen-runtime.ts');
      return mod.createBombPassScreenRuntime();
    },
  },
  {
    manifest: COLOR_CLASH_MANIFEST,
    load: async () => {
      const mod = await import('../../games/color-clash/src/screen-runtime.ts');
      return mod.createColorClashScreenRuntime();
    },
  },
  {
    manifest: LAST_LIGHT_MANIFEST,
    load: async () => {
      const mod = await import('../../games/last-light/src/screen-runtime.ts');
      return mod.createLastLightScreenRuntime();
    },
  },
  {
    manifest: CYBER_CITADEL_MANIFEST,
    load: async () => {
      const mod = await import('../../games/cyber-citadel/src/screen-runtime.ts');
      return mod.createCyberCitadelScreenRuntime();
    },
  },
  {
    manifest: FUSE_BOX_MANIFEST,
    load: async () => {
      const mod = await import('../../games/fuse-box/src/screen-runtime.ts');
      return mod.createFuseBoxScreenRuntime();
    },
  },
]);

export function listScreenManifests(): GameManifest[] {
  return screenGames.listManifests();
}
