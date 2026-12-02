import { STEP_SECONDS, createFixedStepClock } from '@shared/platform/clock';
import { SLOT_COUNT, createInputBuffer } from '@shared/engine/input';
import type { Envelope } from '../../shared/src/types/envelope.ts';

const SNAPSHOT_FLOATS = 88;
export const SNAPSHOT_BYTES = SNAPSHOT_FLOATS * 4;
const HEADER_PHASE = 1;
const PHASE_MATCH_OVER = 3;

export interface ScreenSim {
  readonly state: Float32Array;
  readonly auxState?: Uint8Array;
  applyInput(playerIndex: number, buttons: number, axisX: number, axisY: number): void;
  step(dt: number): void;
  startMatch(slots: number[], ...args: any[]): void;
  setConnectedMask?(mask: number): void;
  getMatchTarget?(): number;
}

export interface HostLoop {
  readonly epoch: number;
  readonly inMatch: boolean;
  readonly matchOver: boolean;
  readonly state: Float32Array;
  readonly snapshot: Float32Array;
  readonly auxSnapshot: Uint8Array | null;
  startMatch(slots: readonly number[], roster?: { botMask?: Uint8Array; botLevels?: Uint8Array }): void;
  release(): void;
  accept(slot: number, seq: number, buttons: number, axisX: number, axisY: number, now: number): boolean;
  clearSeq(slot: number): void;
  setConnectedMask(mask: number): void;
  tick(frameMs: number, now: number): number;
}

export function createHostLoop(
  sim: ScreenSim,
  eventsFromHeaderDiff: ((prev: Float32Array, next: Float32Array, matchTarget?: number) => Envelope[]) | undefined,
  emit: (events: readonly Envelope[]) => void,
  fillBot?: (slot: number, sim: ScreenSim) => boolean,
): HostLoop {
  const joined = new Uint8Array(SLOT_COUNT);
  const prev = new Float32Array(SNAPSHOT_FLOATS);
  const next = new Float32Array(SNAPSHOT_FLOATS);
  const bytes = new ArrayBuffer(SNAPSHOT_BYTES);
  const snapshot = new Float32Array(bytes);
  const auxSize = sim.auxState?.byteLength ?? 0;
  const auxBytes = auxSize > 0 ? new ArrayBuffer(auxSize) : null;
  const auxSnapshot = auxBytes !== null ? new Uint8Array(auxBytes) : null;
  let epoch = 0;
  let inMatch = false;
  const clock = createFixedStepClock();
  const input = createInputBuffer();

  function copySnapshot(): void {
    const state = sim.state;
    for (let index = 0; index < SNAPSHOT_FLOATS; index += 1) {
      snapshot[index] = state[index] ?? 0;
    }
    if (auxSnapshot !== null && sim.auxState !== undefined) {
      auxSnapshot.set(sim.auxState);
    }
  }

  function startMatch(
    slots: readonly number[],
    roster?: { botMask?: Uint8Array; botLevels?: Uint8Array },
  ): void {
    input.reset();
    joined.fill(0);
    const list: number[] = [];
    for (const slot of slots) {
      if (slot !== (slot | 0) || slot < 0 || slot > 7 || joined[slot] === 1) continue;
      joined[slot] = 1;
      list.push(slot);
    }
    if (roster !== undefined) {
      sim.startMatch(list, roster);
    } else {
      sim.startMatch(list);
    }
    epoch += 1;
    inMatch = true;
    clock.reset();
    const state = sim.state;
    for (let index = 0; index < SNAPSHOT_FLOATS; index += 1) {
      prev[index] = state[index] ?? 0;
    }
    copySnapshot();
  }

  function release(): void {
    inMatch = false;
    clock.reset();
    epoch += 1;
  }

  function accept(
    slot: number,
    seq: number,
    buttons: number,
    axisX: number,
    axisY: number,
    now: number,
  ): boolean {
    return input.accept(slot, seq, buttons, axisX, axisY, now);
  }

  function clearSeq(slot: number): void {
    input.clearSeq(slot);
  }

  function setConnectedMask(mask: number): void {
    sim.setConnectedMask?.(mask & 0xff);
  }

  function applySlotInput(slot: number, buttons: number, axisX: number, axisY: number): void {
    sim.applyInput(slot, buttons, axisX, axisY);
  }

  function tick(frameMs: number, now: number): number {
    if (!inMatch) return 0;
    const substeps = clock.advance(frameMs);
    for (let step = 0; step < substeps; step += 1) {
      for (let slot = 0; slot < SLOT_COUNT; slot += 1) {
        if (joined[slot] === 0) continue;
        if (fillBot !== undefined && fillBot(slot, sim)) continue;
        input.applySlot(slot, now, applySlotInput);
      }
      sim.step(STEP_SECONDS);
    }
    if (substeps > 0) {
      copySnapshot();
      if (eventsFromHeaderDiff !== undefined) {
        for (let index = 0; index < SNAPSHOT_FLOATS; index += 1) next[index] = snapshot[index] ?? 0;
        const events = eventsFromHeaderDiff(prev, next, sim.getMatchTarget?.());
        if (events.length > 0) emit(events);
        for (let index = 0; index < SNAPSHOT_FLOATS; index += 1) prev[index] = next[index] ?? 0;
      }
    }
    return substeps;
  }

  return {
    get epoch() {
      return epoch;
    },
    get inMatch() {
      return inMatch;
    },
    get matchOver() {
      return inMatch && sim.state[HEADER_PHASE] === PHASE_MATCH_OVER;
    },
    get state() {
      return sim.state;
    },
    snapshot,
    auxSnapshot,
    startMatch,
    release,
    accept,
    clearSeq,
    setConnectedMask,
    tick,
  };
}
