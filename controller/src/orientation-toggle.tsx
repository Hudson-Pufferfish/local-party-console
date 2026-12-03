import { Show, type VoidComponent } from 'solid-js';
import {
  normalizeOrientationPreference,
  type ControllerOrientation,
  type OrientationPreference,
} from '@shared/platform/touch';

export const ORIENTATION_STORAGE_KEY = 'party-controller-orientation';

const CYCLE: Record<
  OrientationPreference,
  { label: string; next: OrientationPreference; nextAriaLabel: string }
> = {
  portrait: { label: 'PORTRAIT', next: 'landscape-left', nextAriaLabel: 'Switch to landscape clockwise' },
  'landscape-left': {
    label: 'LAND ↻',
    next: 'landscape-right',
    nextAriaLabel: 'Switch to landscape counter-clockwise',
  },
  'landscape-right': { label: 'LAND ↺', next: 'portrait', nextAriaLabel: 'Switch to portrait' },
};

export function canCycleOrientation(
  supportedOrientations?: readonly ControllerOrientation[],
): boolean {
  if (supportedOrientations === undefined || supportedOrientations.length === 0) return true;
  return (
    supportedOrientations.includes('portrait') && supportedOrientations.includes('landscape')
  );
}

export function nextOrientationPref(pref: OrientationPreference): OrientationPreference {
  return CYCLE[pref].next;
}

export function stagePref(joined: boolean, saved: OrientationPreference): OrientationPreference {
  return joined ? saved : 'portrait';
}

export function readStoredOrientationPref(
  storage?: Pick<Storage, 'getItem'>,
): OrientationPreference {
  try {
    const target = storage ?? (typeof localStorage !== 'undefined' ? localStorage : undefined);
    if (target === undefined) return 'portrait';
    return normalizeOrientationPreference(target.getItem(ORIENTATION_STORAGE_KEY));
  } catch {
    return 'portrait';
  }
}

export function writeStoredOrientationPref(
  pref: OrientationPreference,
  storage?: Pick<Storage, 'setItem'>,
): void {
  try {
    const target = storage ?? (typeof localStorage !== 'undefined' ? localStorage : undefined);
    target?.setItem(ORIENTATION_STORAGE_KEY, pref);
  } catch {
    // Ignore storage quota or private browsing errors.
  }
}

export const OrientationToggle: VoidComponent<{
  value: OrientationPreference;
  supportedOrientations?: readonly ControllerOrientation[];
  onChange: (next: OrientationPreference) => void;
}> = (props) => {
  return (
    <Show when={canCycleOrientation(props.supportedOrientations)}>
      <button
        type="button"
        class="orient-btn"
        data-pref={props.value}
        aria-label={CYCLE[props.value].nextAriaLabel}
        onMouseDown={(event) => {
          event.preventDefault();
        }}
        onClick={() => {
          if (!canCycleOrientation(props.supportedOrientations)) return;
          props.onChange(nextOrientationPref(props.value));
        }}
      >
        {CYCLE[props.value].label}
      </button>
    </Show>
  );
};
