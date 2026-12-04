import fs from 'node:fs';
import path from 'node:path';
import { afterEach, expect, test, vi } from 'vitest';
import {
  attemptAutoResume,
  submitJoinAttempt,
} from './app.tsx';
import {
  attachWakeLock,
  type WakeLockDocument,
  type WakeLockEventType,
  type WakeLockSentinelLike,
} from './wake-lock.ts';
import {
  INVALID_CHARACTERS_NOTICE,
  LINK_DOWN_NOTICE,
  UNSUPPORTED_CHARACTERS_NOTICE,
  type PhoneLink,
  type SendResult,
} from './peer.ts';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test('onJoin with open socket sends room:join without flashing a transient notice and avoids double-scroll on blur', () => {
  vi.useFakeTimers();
  const notices: string[] = [];
  const names: string[] = [];
  const sent: Array<{ type: string; payload: unknown }> = [];
  let blurCalls = 0;
  let scrollCalls = 0;
  let pending = false;
  let joined = false;

  const link: PhoneLink = {
    sendText(message): SendResult {
      sent.push(message);
      return 'open';
    },
    leave() {},
    reconnect() {},
    close() {},
  };

  let timer = 0;
  const resetScroll = (): void => {
    scrollCalls += 1;
  };
  const fakeInput = {
    blur() {
      blurCalls += 1;
      resetScroll();
    },
  };

  const result = submitJoinAttempt({
    rawName: '  hudson ',
    joined,
    link,
    token: null,
    activeIsInput: true,
    blurActive: () => fakeInput.blur(),
    resetScroll,
    setName: (next) => names.push(next),
    setNotice: (next) => notices.push(next),
    setPending: (next) => {
      pending = next;
    },
    scheduleTimeout: (fn, ms) => {
      timer = Number(setTimeout(fn, ms));
    },
    isJoined: () => joined,
  });

  expect(result).toBe('open');
  expect(pending).toBe(true);
  expect(names).toEqual(['HUDSON']);
  expect(sent).toEqual([{ type: 'room:join', payload: { name: 'HUDSON' } }]);
  expect(notices).toEqual(['']);
  expect(notices).not.toContain('JOINING ROOM...');
  expect(blurCalls).toBe(1);
  expect(scrollCalls).toBe(1);

  // If still not joined after timeout, link-down notice appears
  vi.advanceTimersByTime(2000);
  expect(notices.at(-1)).toBe(LINK_DOWN_NOTICE);
  clearTimeout(timer);

  // When disconnected, immediate link-down notice appears and non-input blur scrolls once
  notices.length = 0;
  scrollCalls = 0;
  joined = false;
  const closedLink: PhoneLink = {
    ...link,
    sendText: () => 'closed',
  };
  submitJoinAttempt({
    rawName: 'Ada',
    joined,
    link: closedLink,
    token: null,
    activeIsInput: false,
    blurActive: () => {},
    resetScroll,
    setName: () => {},
    setNotice: (next) => notices.push(next),
    setPending: () => {},
    scheduleTimeout: () => {},
    isJoined: () => joined,
  });
  expect(notices).toEqual([LINK_DOWN_NOTICE]);
  expect(scrollCalls).toBe(1);
});

test('controller notice banner overlays out of flex flow so it cannot push or shrink the lobby board', () => {
  const controllerCss = fs.readFileSync(path.resolve(import.meta.dirname, 'styles.css'), 'utf8');
  const noticeBlocks = controllerCss.match(/(?:^|\n)\.notice\s*\{[^}]*\}/g) ?? [];
  const combined = noticeBlocks.join('\n');
  expect(combined).toContain('position: absolute');
  expect(combined).toContain('pointer-events: none');
  expect(combined).not.toContain('backdrop-filter');
});

test('attemptAutoResume dispatches room:join with stored token and name on load, or skips when no token exists', () => {
  vi.useFakeTimers();
  const sent: Array<{ type: string; payload: unknown }> = [];
  const notices: string[] = [];
  const names: string[] = [];
  let pending = false;
  let joined = false;
  const link: PhoneLink = {
    sendText(message): SendResult {
      sent.push(message);
      return 'queued';
    },
    leave() {},
    reconnect() {},
    close() {},
  };

  // Without stored token, auto-resume is skipped
  expect(attemptAutoResume({
    token: null,
    storedName: 'ADA',
    link,
    setName: (next) => names.push(next),
    setNotice: (next) => notices.push(next),
    setPending: (next) => {
      pending = next;
    },
    scheduleTimeout: () => {},
    isJoined: () => joined,
  })).toBe('skipped');
  expect(sent).toEqual([]);
  expect(pending).toBe(false);

  // With stored token and stored name, auto-resume pre-fills name and queues room:join
  let timer = 0;
  expect(attemptAutoResume({
    token: 'tok-ada',
    storedName: 'ada',
    link,
    setName: (next) => names.push(next),
    setNotice: (next) => notices.push(next),
    setPending: (next) => {
      pending = next;
    },
    scheduleTimeout: (fn, ms) => {
      timer = Number(setTimeout(fn, ms));
    },
    isJoined: () => joined,
  })).toBe('queued');
  expect(names).toEqual(['ADA']);
  expect(sent).toEqual([
    { type: 'room:join', payload: { name: 'ADA', sessionToken: 'tok-ada' } },
  ]);
  expect(pending).toBe(true);
  expect(notices).toEqual(['JOINING ROOM...']);

  vi.advanceTimersByTime(2000);
  expect(notices.at(-1)).toBe(LINK_DOWN_NOTICE);
  clearTimeout(timer);

  // With stored token and no stored name, auto-resume still dispatches token rejoin with empty name
  sent.length = 0;
  expect(attemptAutoResume({
    token: 'tok-ada',
    storedName: null,
    link,
    setName: () => {},
    setNotice: () => {},
    setPending: () => {},
    scheduleTimeout: () => {},
    isJoined: () => false,
  })).toBe('queued');
  expect(sent).toEqual([
    { type: 'room:join', payload: { name: '', sessionToken: 'tok-ada' } },
  ]);
});

test('submitJoinAttempt accepts valid names with allowed punctuation and blocks symbol-only or unsupported names', () => {
  const sent: Array<{ type: string; payload: unknown }> = [];
  const names: string[] = [];
  const notices: string[] = [];
  const link: PhoneLink = {
    sendText(message): SendResult {
      sent.push(message);
      return 'open';
    },
    leave() {},
    reconnect() {},
    close() {},
  };

  expect(submitJoinAttempt({
    rawName: '  ada-01 ',
    joined: false,
    link,
    token: null,
    activeIsInput: false,
    blurActive: () => {},
    resetScroll: () => {},
    setName: (next) => names.push(next),
    setNotice: (next) => notices.push(next),
    setPending: () => {},
    scheduleTimeout: () => {},
    isJoined: () => false,
  })).toBe('open');
  expect(names).toEqual(['ADA-01']);
  expect(sent).toEqual([{ type: 'room:join', payload: { name: 'ADA-01' } }]);

  notices.length = 0;
  sent.length = 0;
  expect(submitJoinAttempt({
    rawName: '!!!',
    joined: false,
    link,
    token: null,
    activeIsInput: false,
    blurActive: () => {},
    resetScroll: () => {},
    setName: () => {},
    setNotice: (next) => notices.push(next),
    setPending: () => {},
    scheduleTimeout: () => {},
    isJoined: () => false,
  })).toBe('invalid');
  expect(sent).toEqual([]);
  expect(notices).toEqual([INVALID_CHARACTERS_NOTICE]);

  notices.length = 0;
  expect(submitJoinAttempt({
    rawName: 'Sơn',
    joined: false,
    link,
    token: null,
    activeIsInput: false,
    blurActive: () => {},
    resetScroll: () => {},
    setName: () => {},
    setNotice: (next) => notices.push(next),
    setPending: () => {},
    scheduleTimeout: () => {},
    isJoined: () => false,
  })).toBe('invalid');
  expect(sent).toEqual([]);
  expect(notices).toEqual([UNSUPPORTED_CHARACTERS_NOTICE]);
});

test('attachWakeLock reacquires after visibility hide/release, skips duplicate requests while held, and releases on cleanup', async () => {
  const listeners: Record<WakeLockEventType, Set<() => void>> = {
    pointerdown: new Set(),
    visibilitychange: new Set(),
  };
  let pointerAddOptions: AddEventListenerOptions | undefined;
  let visibilityState: DocumentVisibilityState = 'visible';

  const doc: WakeLockDocument = {
    get visibilityState() {
      return visibilityState;
    },
    addEventListener(type, listener, options) {
      if (type === 'pointerdown') pointerAddOptions = options;
      listeners[type].add(listener);
    },
    removeEventListener(type, listener) {
      listeners[type].delete(listener);
    },
  };

  const sentinels: Array<{ released: boolean; releaseCalls: number }> = [];
  let requestCalls = 0;
  const emit = (type: WakeLockEventType): void => {
    for (const listener of listeners[type]) listener();
  };

  const detach = attachWakeLock(doc, () => ({
    request: async () => {
      requestCalls += 1;
      const state = { released: false, releaseCalls: 0 };
      sentinels.push(state);
      const sentinel: WakeLockSentinelLike = {
        get released() {
          return state.released;
        },
        release: async () => {
          state.releaseCalls += 1;
          state.released = true;
        },
      };
      return sentinel;
    },
  }));

  expect(pointerAddOptions).toEqual({ passive: true });
  expect(listeners.pointerdown.size).toBe(1);
  expect(listeners.visibilitychange.size).toBe(1);

  // Initial tap acquires wake lock
  emit('pointerdown');
  await vi.waitFor(() => expect(requestCalls).toBe(1));
  await vi.waitFor(() => expect(sentinels).toHaveLength(1));

  // Second tap while sentinel is still held does not issue a duplicate request
  emit('pointerdown');
  expect(requestCalls).toBe(1);

  // Simulate browser hiding page and releasing the wake lock
  visibilityState = 'hidden';
  sentinels[0]!.released = true;
  emit('visibilitychange');
  emit('pointerdown');
  expect(requestCalls).toBe(1);

  // Returning to visible and tapping reacquires a new wake lock
  visibilityState = 'visible';
  emit('pointerdown');
  await vi.waitFor(() => expect(requestCalls).toBe(2));
  await vi.waitFor(() => expect(sentinels).toHaveLength(2));

  // Cleanup removes both listeners and releases held sentinel
  detach();
  expect(listeners.pointerdown.size).toBe(0);
  expect(listeners.visibilitychange.size).toBe(0);
  expect(sentinels[1]!.releaseCalls).toBe(1);
  emit('pointerdown');
  emit('visibilitychange');
  expect(requestCalls).toBe(2);
});

test('attachWakeLock reacquires on visibilitychange back to visible after sentinel release', async () => {
  const listeners: Record<WakeLockEventType, Set<() => void>> = {
    pointerdown: new Set(),
    visibilitychange: new Set(),
  };
  let visibilityState: DocumentVisibilityState = 'visible';

  const doc: WakeLockDocument = {
    get visibilityState() {
      return visibilityState;
    },
    addEventListener(type, listener) {
      listeners[type].add(listener);
    },
    removeEventListener(type, listener) {
      listeners[type].delete(listener);
    },
  };

  const sentinels: Array<{ released: boolean; releaseCalls: number }> = [];
  let requestCalls = 0;
  const emit = (type: WakeLockEventType): void => {
    for (const listener of listeners[type]) listener();
  };

  const detach = attachWakeLock(doc, () => ({
    request: async () => {
      requestCalls += 1;
      const state = { released: false, releaseCalls: 0 };
      sentinels.push(state);
      const sentinel: WakeLockSentinelLike = {
        get released() {
          return state.released;
        },
        release: async () => {
          state.releaseCalls += 1;
          state.released = true;
        },
      };
      return sentinel;
    },
  }));

  emit('pointerdown');
  await vi.waitFor(() => expect(requestCalls).toBe(1));

  // Browser hides tab and releases sentinel, then tab becomes visible again without a tap
  visibilityState = 'hidden';
  sentinels[0]!.released = true;
  emit('visibilitychange');
  expect(requestCalls).toBe(1);

  visibilityState = 'visible';
  emit('visibilitychange');
  await vi.waitFor(() => expect(requestCalls).toBe(2));

  detach();
  expect(sentinels[1]!.releaseCalls).toBe(1);
});

test('attachWakeLock deduplicates in-flight requests, recovers from rejection, and releases if cleaned up mid-request', async () => {
  const listeners: Record<WakeLockEventType, Set<() => void>> = {
    pointerdown: new Set(),
    visibilitychange: new Set(),
  };
  const doc: WakeLockDocument = {
    visibilityState: 'visible',
    addEventListener(type, listener) {
      listeners[type].add(listener);
    },
    removeEventListener(type, listener) {
      listeners[type].delete(listener);
    },
  };

  const deferred: Array<{
    resolve: (s: WakeLockSentinelLike) => void;
    reject: (err: unknown) => void;
  }> = [];
  let requestCalls = 0;
  const tap = (): void => {
    for (const listener of listeners.pointerdown) listener();
  };

  const detach = attachWakeLock(doc, () => ({
    request: () => {
      requestCalls += 1;
      return new Promise<WakeLockSentinelLike>((resolve, reject) => {
        deferred.push({ resolve, reject });
      });
    },
  }));

  // Two taps while request is in-flight only issue one request
  tap();
  tap();
  expect(requestCalls).toBe(1);

  // Rejection resets pending state so a later tap can try again
  deferred[0]!.reject(new Error('not allowed'));
  await vi.waitFor(() => {
    tap();
    expect(requestCalls).toBe(2);
  });

  // Cleanup before the second request resolves releases the sentinel once it arrives
  detach();
  let releasedOnArrival = 0;
  deferred[1]!.resolve({
    released: false,
    release: async () => {
      releasedOnArrival += 1;
    },
  });
  await vi.waitFor(() => expect(releasedOnArrival).toBe(1));
});
