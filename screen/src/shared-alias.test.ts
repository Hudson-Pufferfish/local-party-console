import { describe, expect, it } from 'vitest';
import { DEFAULT_BOT_DIFFICULTY, normalizeName } from '@shared';
import { validatePlayerName } from '@shared/name-service';
import { clampRadialBoundary } from '@shared/physics-2d';
import type { PlayerSlot } from '@shared/types';
import { ArcadeButton } from '@shared/ui';

describe('@shared path alias resolution', () => {
  it('resolves barrel, file, directory, type, and ui subpaths from screen', () => {
    const slot: PlayerSlot | null = null;
    expect(slot).toBeNull();
    expect(normalizeName('  ada  ')).toBe('ADA');
    expect(DEFAULT_BOT_DIFFICULTY).toBeDefined();
    expect(validatePlayerName('Ada', []).valid).toBe(true);
    expect(typeof clampRadialBoundary).toBe('function');
    expect(typeof ArcadeButton).toBe('function');
  });
});
