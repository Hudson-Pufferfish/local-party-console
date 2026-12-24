export interface ArcadeButtonElementLike extends EventTarget {
  setPointerCapture?(pointerId: number): void;
  setAttribute(name: string, value: string): void;
}

export interface ArcadeButtonBinding {
  /** Releases a held press without tearing down listeners (used by the `disabled` effect in `arcade-button.tsx`). */
  release: (timeStamp?: number) => void;
  unbind: () => void;
}

export function bindArcadeButton(
  el: ArcadeButtonElementLike,
  options: {
    isDisabled: () => boolean;
    onPressedChange: (pressed: boolean, timeStamp: number) => void;
    now?: () => number;
  },
): ArcadeButtonBinding {
  const readNow = options.now ?? (() => performance.now());
  let fromPointer = false;
  let pressed = false;
  let activePointer: number | undefined;

  function releasePressed(timeStamp = readNow()): void {
    if (!pressed) return;
    pressed = false;
    activePointer = undefined;
    el.setAttribute('data-pressed', 'false');
    options.onPressedChange(false, timeStamp);
  }

  function release(timeStamp = readNow()): void {
    fromPointer = false;
    releasePressed(timeStamp);
  }

  function onDown(event: Event): void {
    if (options.isDisabled() || pressed) return;
    const pointer = event as PointerEvent;
    if (pointer.cancelable) pointer.preventDefault();
    try {
      el.setPointerCapture?.(pointer.pointerId);
    } catch {
      // A cancelled pointer does not block the send.
    }
    fromPointer = true;
    pressed = true;
    activePointer = pointer.pointerId;
    el.setAttribute('data-pressed', 'true');
    options.onPressedChange(true, pointer.timeStamp);
  }

  function onClick(event: Event): void {
    if (options.isDisabled()) return;
    if (fromPointer) {
      fromPointer = false;
      return;
    }
    if (pressed) return;
    options.onPressedChange(true, event.timeStamp);
    options.onPressedChange(false, event.timeStamp);
  }

  function onUp(event: Event): void {
    if (!pressed) return;
    const pointer = event as PointerEvent;
    if (
      activePointer !== undefined &&
      pointer.pointerId !== undefined &&
      pointer.pointerId !== activePointer
    ) {
      return;
    }
    if (event.type === 'pointercancel' || event.type === 'lostpointercapture') {
      fromPointer = false;
    }
    releasePressed(pointer.timeStamp);
  }

  el.addEventListener('pointerdown', onDown);
  el.addEventListener('pointerup', onUp);
  el.addEventListener('pointercancel', onUp);
  el.addEventListener('lostpointercapture', onUp);
  el.addEventListener('click', onClick);

  return {
    release,
    unbind(): void {
      release(readNow());
      el.removeEventListener('pointerdown', onDown);
      el.removeEventListener('pointerup', onUp);
      el.removeEventListener('pointercancel', onUp);
      el.removeEventListener('lostpointercapture', onUp);
      el.removeEventListener('click', onClick);
    },
  };
}
