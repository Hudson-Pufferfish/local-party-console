import { afterEach, expect, test } from 'vitest';
import { createAudioUnlock } from './unlock-audio.ts';

class FakeAudioContext {
  static last: FakeAudioContext | null = null;
  state: AudioContextState = 'suspended';
  readonly destination = {};
  gainValue = -1;
  started = false;
  resumes = 0;
  closes = 0;
  constructor() {
    FakeAudioContext.last = this;
  }
  createOscillator() {
    return {
      connect: () => {},
      start: () => {
        this.started = true;
      },
    };
  }
  createGain() {
    const gain = { value: 0 };
    const ctx = this;
    return {
      gain: {
        get value() {
          return gain.value;
        },
        set value(next: number) {
          gain.value = next;
          ctx.gainValue = next;
        },
      },
      connect: () => {},
    };
  }
  async resume(): Promise<void> {
    this.resumes += 1;
    this.state = 'running';
  }
  async close(): Promise<void> {
    this.closes += 1;
  }
}

afterEach(() => {
  FakeAudioContext.last = null;
  Reflect.deleteProperty(globalThis, 'window');
});

test('plays a silent oscillator and resumes a suspended context on pointerdown', () => {
  const win = Object.assign(new EventTarget(), { AudioContext: FakeAudioContext });
  globalThis.window = win as unknown as Window & typeof globalThis;
  const unlock = createAudioUnlock();
  const ctx = FakeAudioContext.last;
  expect(ctx?.started).toBe(true);
  expect(ctx?.gainValue).toBe(0.0001);
  win.dispatchEvent(new Event('pointerdown'));
  expect(ctx?.resumes).toBe(1);
  unlock.resume();
  expect(ctx?.resumes).toBe(1);
  unlock.close();
  expect(ctx?.closes).toBe(1);
});

test('returns a no-op handle when AudioContext is missing', () => {
  globalThis.window = new EventTarget() as unknown as Window & typeof globalThis;
  const unlock = createAudioUnlock();
  expect(() => {
    unlock.resume();
    unlock.close();
  }).not.toThrow();
});

test('close removes the pointerdown listener from window', () => {
  const win = Object.assign(new EventTarget(), { AudioContext: FakeAudioContext });
  globalThis.window = win as unknown as Window & typeof globalThis;
  const unlock = createAudioUnlock();
  const ctx = FakeAudioContext.last;
  unlock.close();
  win.dispatchEvent(new Event('pointerdown'));
  expect(ctx?.closes).toBe(1);
  expect(ctx?.resumes).toBe(0);
});
