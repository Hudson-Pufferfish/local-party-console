export type HapticPattern = number | number[];

export interface TapticSwitch {
  click(): void;
}

/**
 * Runs `navigator.vibrate(pattern)` when the Vibration API exists.
 * Returns `true` when the API exists, even if the call throws.
 * Returns `false` when the API is missing (iOS Safari, Node, SSR).
 */
export function vibrate(pattern: HapticPattern): boolean {
  if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return false;
  try {
    navigator.vibrate(pattern);
  } catch {
    // ignore unsupported browsers
  }
  return true;
}

/**
 * iOS 18 Safari Taptic Engine fallback: clicking a hidden
 * `<input type="checkbox" switch>` (or its `<label>`) fires one tap.
 */
export function clickTaptic(taptic: TapticSwitch | null | undefined): void {
  if (taptic === undefined || taptic === null) return;
  try {
    taptic.click();
  } catch {
    // ignore in SSR/headless environments
  }
}

/** Vibrates when the API exists. Otherwise clicks the iOS hidden switch once. */
export function pulseHaptic(pattern: HapticPattern, taptic: TapticSwitch | null | undefined): void {
  if (vibrate(pattern)) return;
  clickTaptic(taptic);
}
