import { describe, expect, expectTypeOf, it } from 'vitest';
import { normalizeName } from '@shared';
import { clampRadialBoundary } from '@shared/physics/2d';
import type { PlayerSlot } from '@shared/engine/contracts';

describe('@shared path alias resolution', () => {
  it('resolves @shared and @shared/* subpaths from a nested game package', () => {
    expectTypeOf<PlayerSlot>().toMatchObjectType<{
      index: number;
      name: string;
      color: string;
      teamId: number | null;
      connected: boolean;
    }>();
    expect(normalizeName('  bob  ')).toBe('BOB');
    expect(typeof clampRadialBoundary).toBe('function');
  });
});
