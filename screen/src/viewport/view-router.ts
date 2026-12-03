import type { ScreenViewTarget } from '@shared/engine/contracts';

const VIEWS: readonly ScreenViewTarget[] = ['holistic', 'team-1', 'team-2', 'team-3', 'team-4'];

export function readScreenView(raw: string | null): ScreenViewTarget {
  for (const view of VIEWS) {
    if (view === raw) return view;
  }
  return 'holistic';
}
