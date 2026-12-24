export interface ControlMessage {
  type: string;
  payload: unknown;
}

export interface PendingControlQueue {
  enqueue(msg: ControlMessage): void;
  drain(): ControlMessage[];
  clear(): void;
  readonly size: number;
}

export function createPendingControlQueue(limit = 32): PendingControlQueue {
  const cap = Math.max(0, Math.trunc(limit));
  const items: ControlMessage[] = [];

  return {
    enqueue(msg: ControlMessage): void {
      if (cap === 0) return;
      if (items.length >= cap) items.shift();
      items.push(msg);
    },
    drain(): ControlMessage[] {
      if (items.length === 0) return [];
      const batch = items.slice();
      items.length = 0;
      return batch;
    },
    clear(): void {
      items.length = 0;
    },
    get size(): number {
      return items.length;
    },
  };
}

export interface ControlFlusher {
  route(msg: ControlMessage, ready: boolean): void;
  flush(isValid: () => boolean): void;
  cancel(): void;
  readonly flushing: boolean;
}

export function createControlFlusher(
  queue: PendingControlQueue,
  deliver: (msg: ControlMessage) => void,
  schedule: (fn: () => void) => void = queueMicrotask,
): ControlFlusher {
  let activeBatch: ControlMessage[] = [];
  let batchIndex = 0;
  let isFlushing = false;
  let flushToken = 0;

  function resetActive(): void {
    activeBatch = [];
    batchIndex = 0;
    isFlushing = false;
  }

  return {
    route(msg: ControlMessage, ready: boolean): void {
      if (!ready || isFlushing) {
        queue.enqueue(msg);
        return;
      }
      deliver(msg);
    },
    flush(isValid: () => boolean): void {
      flushToken += 1;
      const token = flushToken;
      activeBatch = [];
      batchIndex = 0;
      isFlushing = true;

      const step = (): void => {
        if (token !== flushToken) return;
        if (!isValid()) {
          resetActive();
          return;
        }
        if (batchIndex >= activeBatch.length) {
          activeBatch = queue.drain();
          batchIndex = 0;
        }
        if (batchIndex >= activeBatch.length) {
          resetActive();
          return;
        }
        const next = activeBatch[batchIndex]!;
        batchIndex += 1;
        deliver(next);
        if (token !== flushToken) return;
        if (!isValid()) {
          resetActive();
          return;
        }
        schedule(step);
      };

      schedule(step);
    },
    cancel(): void {
      flushToken += 1;
      resetActive();
    },
    get flushing(): boolean {
      return isFlushing;
    },
  };
}
