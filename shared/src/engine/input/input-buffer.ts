export const SLOT_COUNT = 8;
export const SILENCE_MS = 100;

export function seqAccepted(last: number | null, seq: number): boolean {
  if (last === null) return true;
  const delta = (seq - last) & 0xffff;
  return delta >= 1 && delta <= 32767;
}

export type ApplySlotInput = (slot: number, buttons: number, axisX: number, axisY: number) => void;

export interface InputBuffer {
  reset(): void;
  accept(slot: number, seq: number, buttons: number, axisX: number, axisY: number, now: number): boolean;
  clearSeq(slot: number): void;
  applySlot(slot: number, now: number, applyInput: ApplySlotInput): void;
}

export function createInputBuffer(): InputBuffer {
  const lastSeq = new Int32Array(SLOT_COUNT);
  const lastButtons = new Uint8Array(SLOT_COUNT);
  const lastToggles = new Uint8Array(SLOT_COUNT);
  const lastAxisX = new Int8Array(SLOT_COUNT);
  const lastAxisY = new Int8Array(SLOT_COUNT);
  const lastAt = new Float64Array(SLOT_COUNT);
  const latch = new Uint8Array(SLOT_COUNT);
  const saw = new Uint8Array(SLOT_COUNT);
  const maskHold = new Uint8Array(SLOT_COUNT);
  lastSeq.fill(-1);

  function reset(): void {
    lastSeq.fill(-1);
    lastButtons.fill(0);
    lastToggles.fill(0);
    lastAxisX.fill(0);
    lastAxisY.fill(0);
    lastAt.fill(0);
    latch.fill(0);
    saw.fill(0);
    maskHold.fill(0);
  }

  function accept(
    slot: number,
    seq: number,
    buttons: number,
    axisX: number,
    axisY: number,
    now: number,
  ): boolean {
    if (slot !== (slot | 0) || slot < 0 || slot > 7) return false;
    const stored = lastSeq[slot] ?? -1;
    if (!seqAccepted(stored < 0 ? null : stored, seq)) return false;
    const incomingHeld = buttons & 0x0f;
    const incomingToggles = (buttons >> 4) & 0x0f;

    if (saw[slot] === 0) {
      // First packet baseline: adopt incoming toggles without counting as edge flips
      // to prevent phantom presses across match restarts or phone rejoins.
      lastButtons[slot] = incomingHeld;
      lastToggles[slot] = incomingToggles;
      latch[slot] = incomingHeld;
      maskHold[slot] = 0;
      lastAxisX[slot] = axisX;
      lastAxisY[slot] = axisY;
      lastAt[slot] = now;
      lastSeq[slot] = seq;
      saw[slot] = 1;
      return true;
    }

    const priorHeld = lastButtons[slot] ?? 0;
    const priorToggles = lastToggles[slot] ?? 0;

    // Detect new presses via toggle bit changes:
    const toggleFlips = incomingToggles ^ priorToggles;
    // Also detect direct 0->1 rising edges on held state:
    const directRising = incomingHeld & ~priorHeld;
    const newEdges = toggleFlips | directRising;

    // Accumulate into latch for all buttons 0..3:
    latch[slot] |= newEdges;

    // Clear maskHold for buttons that are no longer held:
    maskHold[slot] &= incomingHeld;

    lastButtons[slot] = incomingHeld;
    lastToggles[slot] = incomingToggles;
    lastAxisX[slot] = axisX;
    lastAxisY[slot] = axisY;
    lastAt[slot] = now;
    lastSeq[slot] = seq;
    return true;
  }

  function clearSeq(slot: number): void {
    if (!Number.isInteger(slot) || slot < 0 || slot > 7) return;
    const idx = slot | 0;
    lastSeq[idx] = -1;
    saw[idx] = 0;
  }

  function applySlot(slot: number, now: number, applyInput: ApplySlotInput): void {
    const at = lastAt[slot] ?? 0;
    const silent = at === 0 || now - at >= SILENCE_MS;
    const latchedBits = latch[slot] ?? 0;
    if (silent && latchedBits !== 0) {
      applyInput(slot, (lastButtons[slot] ?? 0) | latchedBits, lastAxisX[slot] ?? 0, lastAxisY[slot] ?? 0);
      latch[slot] = 0;
      maskHold[slot] = 0;
    } else if (silent) {
      applyInput(slot, 0, 0, 0);
      maskHold[slot] |= lastButtons[slot] ?? 0;
    } else {
      let buttons = lastButtons[slot] ?? 0;
      // Suppress held buttons that were masked out during silence until released or latched
      buttons &= ~(maskHold[slot] ?? 0);
      if (latchedBits !== 0) {
        buttons |= latchedBits;
        latch[slot] = 0;
        maskHold[slot] &= ~latchedBits;
      }
      applyInput(slot, buttons, lastAxisX[slot] ?? 0, lastAxisY[slot] ?? 0);
    }
  }

  return { reset, accept, clearSeq, applySlot };
}
