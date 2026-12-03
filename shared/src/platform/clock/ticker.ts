export type FrameCallback = (deltaMs: number, now: number) => void;

export interface FrameTicker {
  start(): void;
  stop(): void;
}

/**
 * Drives `onFrame` from `window.requestAnimationFrame`.
 * The first frame after `start()` reports `deltaMs = 0`.
 * Later frames report the time since the previous frame.
 * `start()` does nothing while the ticker runs. `stop()` does nothing while it is stopped.
 */
export function createFrameTicker(onFrame: FrameCallback): FrameTicker {
  let raf = 0;
  let lastFrame = 0;
  const frame = (now: number): void => {
    raf = window.requestAnimationFrame(frame);
    const delta = lastFrame === 0 ? 0 : now - lastFrame;
    lastFrame = now;
    onFrame(delta, now);
  };
  return {
    start(): void {
      if (raf !== 0) return;
      lastFrame = 0;
      raf = window.requestAnimationFrame(frame);
    },
    stop(): void {
      if (raf === 0) return;
      window.cancelAnimationFrame(raf);
      raf = 0;
    },
  };
}
