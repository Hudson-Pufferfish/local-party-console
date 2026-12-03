import { describe, expect, expectTypeOf, it } from 'vitest';
import { DEFAULT_BOT_DIFFICULTY, normalizeName } from '@shared';
import { validatePlayerName } from '@shared/engine/participants/name-service';
import { clampRadialBoundary } from '@shared/physics/2d';
import type { PlayerSlot } from '@shared/engine/contracts';
import { ArcadeButton } from '@shared/ui';

describe('@shared path alias resolution', () => {
  it('resolves barrel, file, directory, type, and ui subpaths from screen', () => {
    expectTypeOf<PlayerSlot>().toMatchObjectType<{
      index: number;
      name: string;
      color: string;
      teamId: number | null;
      connected: boolean;
    }>();
    expect(normalizeName('  ada  ')).toBe('ADA');
    expect(DEFAULT_BOT_DIFFICULTY).toBeDefined();
    expect(validatePlayerName('Ada', []).valid).toBe(true);
    expect(typeof clampRadialBoundary).toBe('function');
    expect(typeof ArcadeButton).toBe('function');
  });
});
