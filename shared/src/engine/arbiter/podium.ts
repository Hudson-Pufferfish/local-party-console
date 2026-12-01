export function scaledTargetScore(
  playerCount: number,
  targetMultiplier: number,
  minTargetScore: number,
): number {
  const scaled = (playerCount - 1) * targetMultiplier;
  return scaled > minTargetScore ? scaled : minTargetScore;
}
