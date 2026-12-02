import { expect, test } from 'vitest';
import type { GameManifest } from '../../types/game.ts';
import { createLazyGameLoader, createStartGuard } from './game-loader.ts';

const TEST_MANIFEST: GameManifest = {
  id: 'alpha-arena',
  title: 'ALPHA ARENA',
  minPlayers: 2,
  maxPlayers: 8,
  supportsTeams: false,
  maxTeams: 0,
  supportsBots: true,
  rendererType: 'phaser-2d',
  viewConfig: { mode: 'holistic', inputBufferMode: 'zero-buffer' },
  controllerLayout: {
    preset: 'stick-single',
    buttons: [{ bit: 0, glyph: 'A', label: 'ACTION', kind: 'tap' }],
  },
  themeTokens: {},
};

test('createLazyGameLoader rejects unknown ids, retries after failure, and deduplicates in-flight loads', async () => {
  const runtime = { id: 'runtime' };
  let calls = 0;
  let shouldFail = true;
  let resolveSecond!: (value: typeof runtime) => void;
  const loader = createLazyGameLoader([
    {
      manifest: TEST_MANIFEST,
      load: () => {
        calls += 1;
        if (shouldFail) return Promise.reject(new Error('network blip'));
        return new Promise<typeof runtime>((resolve) => {
          resolveSecond = resolve;
        });
      },
    },
  ]);

  expect(loader.listManifests().map((m) => m.id)).toEqual(['alpha-arena']);
  expect(loader.get('alpha-arena')?.manifest.id).toBe('alpha-arena');
  expect(loader.getLoaded('alpha-arena')).toBeUndefined();
  await expect(loader.load('missing')).rejects.toThrow('Unknown game: missing');
  await expect(loader.load('alpha-arena')).rejects.toThrow('network blip');
  expect(loader.getLoaded('alpha-arena')).toBeUndefined();

  shouldFail = false;
  const first = loader.load('alpha-arena');
  const second = loader.load('alpha-arena');
  expect(calls).toBe(2);
  resolveSecond(runtime);
  const [r1, r2] = await Promise.all([first, second]);
  expect(r1).toBe(runtime);
  expect(r2).toBe(runtime);
  expect(loader.getLoaded('alpha-arena')).toBe(runtime);
  expect(await loader.load('alpha-arena')).toBe(runtime);
  expect(calls).toBe(2);
});

test('createLazyGameLoader uses a custom unknownMessage and exposes entries for register/preload', async () => {
  const runtime = { id: 'beta' };
  const beta: GameManifest = { ...TEST_MANIFEST, id: 'beta-arena', title: 'BETA ARENA' };
  const loader = createLazyGameLoader<{ id: string }>([], {
    unknownMessage: (id) => `Unknown controller game: ${id}`,
  });

  await expect(loader.load('beta-arena')).rejects.toThrow('Unknown controller game: beta-arena');
  loader.register({
    manifest: beta,
    load: async () => runtime,
  });
  expect(loader.entries.get('beta-arena')?.manifest.title).toBe('BETA ARENA');
  expect(loader.listManifests().map((m) => m.id)).toEqual(['beta-arena']);

  loader.preload('beta-arena');
  expect(await loader.load('beta-arena')).toBe(runtime);
  expect(loader.getLoaded('beta-arena')).toBe(runtime);
});

test('createStartGuard prevents duplicate START launches while loading and aborts stale launches', async () => {
  const runtime = { id: 'runtime' };
  let resolveLoad!: (value: typeof runtime) => void;
  const loadingStates: boolean[] = [];
  let launched = 0;
  let stillValid = true;
  const errors: unknown[] = [];

  const guard = createStartGuard({
    load: () =>
      new Promise<typeof runtime>((resolve) => {
        resolveLoad = resolve;
      }),
    onLoadingChange: (loading) => loadingStates.push(loading),
    onError: (error) => errors.push(error),
  });

  const pending = guard.run('alpha-arena', () => stillValid, () => {
    launched += 1;
  });
  expect(guard.loading).toBe(true);
  expect(loadingStates).toEqual([true]);

  const duplicate = await guard.run('alpha-arena', () => stillValid, () => {
    launched += 1;
  });
  expect(duplicate).toBe(false);

  resolveLoad(runtime);
  expect(await pending).toBe(true);
  expect(launched).toBe(1);
  expect(guard.loading).toBe(false);
  expect(loadingStates).toEqual([true, false]);

  const stalePending = guard.run('alpha-arena', () => stillValid, () => {
    launched += 1;
  });
  stillValid = false;
  resolveLoad(runtime);
  expect(await stalePending).toBe(false);
  expect(launched).toBe(1);
  expect(guard.loading).toBe(false);

  let rejectLoad!: (error: Error) => void;
  const failing = createStartGuard({
    load: () =>
      new Promise<typeof runtime>((_resolve, reject) => {
        rejectLoad = reject;
      }),
    onLoadingChange: () => {},
    onError: (error) => errors.push(error),
  });
  const failed = failing.run('alpha-arena', () => true, () => {
    launched += 1;
  });
  rejectLoad(new Error('load failed'));
  expect(await failed).toBe(false);
  expect(errors).toHaveLength(1);
  expect((errors[0] as Error).message).toBe('load failed');
  expect(launched).toBe(1);
});
