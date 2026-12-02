export const STICK_AXIS_SCALE = 127;
export const STICK_DEADZONE = 0.12;

export function decodeStick(
  axisX: number,
  axisY: number,
  deadzone: number = STICK_DEADZONE,
  clampToUnit = false,
): { x: number; y: number } {
  let x = axisX / STICK_AXIS_SCALE;
  let y = axisY / STICK_AXIS_SCALE;
  if (clampToUnit) {
    if (x > 1) x = 1;
    else if (x < -1) x = -1;
    if (y > 1) y = 1;
    else if (y < -1) y = -1;
  }
  if (Math.hypot(x, y) < deadzone) {
    x = 0;
    y = 0;
  }
  return { x, y };
}
