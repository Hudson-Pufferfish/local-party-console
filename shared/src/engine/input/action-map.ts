export const STICK_AXIS_SCALE = 127;
export const STICK_DEADZONE = 0.12;

export interface StickVec2 {
  x: number;
  y: number;
}

export function createStickVec2(): StickVec2 {
  return { x: 0, y: 0 };
}

/**
 * Decodes int8 stick axes into `out` and applies a radial deadzone.
 * Does not allocate; the caller must pass a pre-allocated `out`.
 */
export function decodeStick(
  axisX: number,
  axisY: number,
  out: StickVec2,
  deadzone: number = STICK_DEADZONE,
  clampToUnit = false,
): StickVec2 {
  let x = axisX / STICK_AXIS_SCALE;
  let y = axisY / STICK_AXIS_SCALE;
  if (clampToUnit) {
    if (x > 1) x = 1;
    else if (x < -1) x = -1;
    if (y > 1) y = 1;
    else if (y < -1) y = -1;
  }
  if (Math.hypot(x, y) < deadzone) {
    out.x = 0;
    out.y = 0;
  } else {
    out.x = x;
    out.y = y;
  }
  return out;
}
