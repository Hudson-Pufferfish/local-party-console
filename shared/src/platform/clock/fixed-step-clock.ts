export const STEP_MS = 1000 / 120;
export const STEP_SECONDS = 1 / 120;
export const MAX_FRAME_MS = 100;
export const MAX_SUBSTEPS = 4;

export interface FixedStepClock {
  readonly accumulator: number;
  readonly alpha: number;
  reset(): void;
  advance(frameMs: number): number;
}

export function createFixedStepClock(): FixedStepClock {
  let accumulator = 0;

  return {
    get accumulator() {
      return accumulator;
    },
    get alpha() {
      return accumulator / STEP_MS;
    },
    reset() {
      accumulator = 0;
    },
    advance(frameMs: number) {
      let frame = frameMs;
      if (frame > MAX_FRAME_MS) frame = MAX_FRAME_MS;
      if (frame < 0) frame = 0;
      accumulator += frame;
      let substeps = 0;
      while (accumulator >= STEP_MS && substeps < MAX_SUBSTEPS) {
        accumulator -= STEP_MS;
        substeps += 1;
      }
      // Drop the backlog only when a whole extra step is still waiting. A sub-step
      // remainder is normal frame jitter and must carry over (30 Hz rAF = 4 steps).
      // Dropping `accumulator` when `accumulator >= STEP_MS` after `MAX_SUBSTEPS`
      // is intentional spiral-of-death clamping, so sustained frame rates below ~24 Hz
      // slow down rather than building unbounded lag.
      if (substeps === MAX_SUBSTEPS && accumulator >= STEP_MS) accumulator = 0;
      return substeps;
    },
  };
}
