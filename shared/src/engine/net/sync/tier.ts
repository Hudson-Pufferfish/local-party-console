import { WINDOW_MS } from './tdma.ts';

export const CAP_MS = 1000 / 30;

export function tierFor(input: { power: 'ok' | 'low-power'; cores: number }): '60' | '30' {
  if (input.power === 'low-power') return '30';
  const cores = input.cores;
  // WebKit reports hardwareConcurrency as 4 for devices with < 8 cores, so only <= 2 cores get the 30 Hz tier.
  if (cores === (cores | 0) && cores >= 1 && cores <= 2) return '30';
  return '60';
}

export function sendIntervalMs(tier: '60' | '30'): number {
  if (tier === '30') return CAP_MS;
  return WINDOW_MS;
}
