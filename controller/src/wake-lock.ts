export interface WakeLockSentinelLike {
  readonly released: boolean;
  release: () => Promise<void>;
}

export interface WakeLockApi {
  request: (type: 'screen') => Promise<WakeLockSentinelLike>;
}

export type WakeLockEventType = 'pointerdown' | 'visibilitychange';

export interface WakeLockDocument {
  readonly visibilityState: DocumentVisibilityState;
  addEventListener: (
    type: WakeLockEventType,
    listener: () => void,
    options?: AddEventListenerOptions,
  ) => void;
  removeEventListener: (type: WakeLockEventType, listener: () => void) => void;
}

/**
 * Acquires a screen wake lock on pointerdown and reacquires it on visibilitychange
 * or pointerdown after the browser releases it on page hide, cleaning up listeners
 * and any held sentinel on unmount.
 */
export function attachWakeLock(
  doc: WakeLockDocument = document,
  getWakeLock: () => WakeLockApi | undefined = () => navigator.wakeLock,
): () => void {
  let wakeSentinel: WakeLockSentinelLike | null = null;
  let wakePending = false;
  let disposed = false;

  const wake = (): void => {
    if (disposed || doc.visibilityState !== 'visible') return;
    const locks = getWakeLock();
    if (locks === undefined) return;
    if (wakePending || (wakeSentinel !== null && !wakeSentinel.released)) return;
    wakePending = true;
    void locks.request('screen').then(
      (sentinel) => {
        wakePending = false;
        if (disposed) {
          void sentinel.release().catch(() => undefined);
          return;
        }
        wakeSentinel = sentinel;
      },
      () => {
        wakePending = false;
      },
    );
  };

  const onVisibilityChange = (): void => {
    if (doc.visibilityState === 'visible') wake();
  };

  doc.addEventListener('pointerdown', wake, { passive: true });
  doc.addEventListener('visibilitychange', onVisibilityChange);
  return () => {
    disposed = true;
    doc.removeEventListener('pointerdown', wake);
    doc.removeEventListener('visibilitychange', onVisibilityChange);
    const held = wakeSentinel;
    wakeSentinel = null;
    void held?.release().catch(() => undefined);
  };
}
