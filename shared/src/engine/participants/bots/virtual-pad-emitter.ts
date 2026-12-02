export function clampAxis(value: number): number {
  const rounded = Math.round(value);
  if (rounded > 127) return 127;
  if (rounded < -127) return -127;
  return rounded;
}
