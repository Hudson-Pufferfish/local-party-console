export interface EntityPool {
  readonly capacity: number;
  acquire(): number;
  release(index: number): void;
  reset(): void;
  isActive(index: number): boolean;
  activeCount(): number;
}

export function createEntityPool(capacity: number): EntityPool {
  const stack = new Int16Array(capacity);
  const active = new Uint8Array(capacity);
  let top = capacity;

  function reset(): void {
    active.fill(0);
    // Push in reverse so lowest index is acquired first (deterministic).
    for (let i = 0; i < capacity; i += 1) {
      stack[i] = capacity - 1 - i;
    }
    top = capacity;
  }

  reset();

  return {
    capacity,
    acquire(): number {
      if (top <= 0) return -1;
      top -= 1;
      const idx = stack[top]!;
      active[idx] = 1;
      return idx;
    },
    release(index: number): void {
      if (index < 0 || index >= capacity || active[index] === 0) return;
      active[index] = 0;
      stack[top] = index;
      top += 1;
    },
    reset,
    isActive(index: number): boolean {
      return index >= 0 && index < capacity && active[index] === 1;
    },
    activeCount(): number {
      return capacity - top;
    },
  };
}
