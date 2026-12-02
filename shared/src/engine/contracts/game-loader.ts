import type { GameManifest } from '../../types/game.ts';

export interface GameModuleEntry<TRuntime> {
  readonly manifest: GameManifest;
  readonly load: () => Promise<TRuntime>;
}

export interface LazyGameLoader<TRuntime> {
  readonly entries: Map<string, GameModuleEntry<TRuntime>>;
  register(entry: GameModuleEntry<TRuntime>): void;
  get(id: string): GameModuleEntry<TRuntime> | undefined;
  getLoaded(id: string): TRuntime | undefined;
  load(id: string): Promise<TRuntime>;
  preload(id: string): void;
  listManifests(): GameManifest[];
}

export interface CreateLazyGameLoaderOptions {
  unknownMessage?: (id: string) => string;
}

/**
 * Shared lazy game-module loader used by the screen and controller registries.
 * Caches successful loads, shares in-flight promises, and retries after failure.
 */
export function createLazyGameLoader<TRuntime>(
  initial: readonly GameModuleEntry<TRuntime>[] = [],
  options: CreateLazyGameLoaderOptions = {},
): LazyGameLoader<TRuntime> {
  const unknownMessage = options.unknownMessage ?? ((id: string) => `Unknown game: ${id}`);
  const entries = new Map<string, GameModuleEntry<TRuntime>>();
  const loaded = new Map<string, TRuntime>();
  const inflight = new Map<string, Promise<TRuntime>>();

  for (const entry of initial) {
    entries.set(entry.manifest.id, entry);
  }

  function load(id: string): Promise<TRuntime> {
    const cached = loaded.get(id);
    if (cached !== undefined) return Promise.resolve(cached);

    const pending = inflight.get(id);
    if (pending !== undefined) return pending;

    const entry = entries.get(id);
    if (entry === undefined) {
      return Promise.reject(new Error(unknownMessage(id)));
    }

    const promise = entry.load().then((runtime) => {
      loaded.set(id, runtime);
      inflight.delete(id);
      return runtime;
    }, (error: unknown) => {
      inflight.delete(id);
      throw error;
    });

    inflight.set(id, promise);
    return promise;
  }

  return {
    entries,
    register(entry: GameModuleEntry<TRuntime>): void {
      entries.set(entry.manifest.id, entry);
    },
    get(id: string): GameModuleEntry<TRuntime> | undefined {
      return entries.get(id);
    },
    getLoaded(id: string): TRuntime | undefined {
      return loaded.get(id);
    },
    load,
    preload(id: string): void {
      void load(id).catch(() => {});
    },
    listManifests(): GameManifest[] {
      return Array.from(entries.values()).map((entry) => entry.manifest);
    },
  };
}

export interface StartGuardOptions<TRuntime> {
  load: (id: string) => Promise<TRuntime>;
  onLoadingChange: (loading: boolean) => void;
  onError?: (error: unknown) => void;
}

export interface StartGuard<TRuntime> {
  readonly loading: boolean;
  run: (
    id: string,
    canLaunch: () => boolean,
    launch: (runtime: TRuntime) => void,
  ) => Promise<boolean>;
}

/**
 * Start-button gate: rejects duplicate launches while a load is in flight
 * and aborts if `canLaunch()` becomes false after the load finishes.
 */
export function createStartGuard<TRuntime>(options: StartGuardOptions<TRuntime>): StartGuard<TRuntime> {
  let loading = false;
  return {
    get loading() {
      return loading;
    },
    async run(
      id: string,
      canLaunch: () => boolean,
      launch: (runtime: TRuntime) => void,
    ): Promise<boolean> {
      if (loading || !canLaunch()) return false;
      loading = true;
      options.onLoadingChange(true);
      try {
        const runtime = await options.load(id);
        if (!canLaunch()) return false;
        launch(runtime);
        return true;
      } catch (error: unknown) {
        options.onError?.(error);
        return false;
      } finally {
        loading = false;
        options.onLoadingChange(false);
      }
    },
  };
}
