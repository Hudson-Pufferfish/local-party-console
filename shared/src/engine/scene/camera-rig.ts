export interface CameraShakeOptions {
  readonly max: number;
  readonly decay: number;
}

export interface CameraShakeOffset {
  readonly ox: number;
  readonly oy: number;
}

export interface CameraShakeRig {
  set(magnitude: number): void;
  raise(magnitude: number): void;
  tick(): void;
  offset(): CameraShakeOffset;
  value(): number;
}

/**
 * Shared camera-shake decay used by Sumo Dash, Color Clash, and Bomb Pass.
 * Offset is always `ox = mag`, `oy = mag * 0.5`, with `mag` clamped to `max`.
 * Decay matches the previous inlined formula:
 * `if (shake > 0) shake = shake > decay ? shake - decay : 0`.
 */
export function createCameraShakeRig(options: CameraShakeOptions): CameraShakeRig {
  let shake = 0;
  const max = options.max;
  const decay = options.decay;
  return {
    set(magnitude: number): void {
      shake = magnitude;
    },
    raise(magnitude: number): void {
      if (shake < magnitude) shake = magnitude;
    },
    tick(): void {
      if (shake > 0) shake = shake > decay ? shake - decay : 0;
    },
    offset(): CameraShakeOffset {
      const mag = shake > max ? max : shake;
      return { ox: mag, oy: mag * 0.5 };
    },
    value(): number {
      return shake;
    },
  };
}
