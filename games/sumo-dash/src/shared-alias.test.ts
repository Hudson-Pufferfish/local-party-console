import { describe, expect, it } from 'vitest';
import { normalizeName } from '@shared';
import { clampRadialBoundary } from '@shared/physics-2d';
import type { PlayerSlot } from '@shared/types';

describe('@shared path alias resolution', () => {
  it('resolves @shared and @shared/* subpaths from a nested game package', () => {
    const slot: PlayerSlot | null = null;
    expect(slot).toBeNull();
    expect(normalizeName('  bob  ')).toBe('BOB');
    expect(typeof clampRadialBoundary).toBe('function');
  });
});
