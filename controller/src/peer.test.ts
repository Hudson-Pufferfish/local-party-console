import { afterEach, expect, test, vi } from 'vitest';
import {
  connectPhone,
  DUPLICATE_NAME_NOTICE,
  EMPTY_NAME_NOTICE,
  INVALID_CHARACTERS_NOTICE,
  UNSUPPORTED_CHARACTERS_NOTICE,
  joinNotice,
  MATCH_IN_PROGRESS_NOTICE,
  prepareJoinName,
  rejectNotice,
  storedName,
  storedSeq,
  storedToken,
} from './peer.ts';
import { sendAxes, sendButton } from './send-input.ts';

class IdleSocket extends EventTarget {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSING = 2;
  static CLOSED = 3;
  binaryType = 'blob';
  readyState = IdleSocket.CONNECTING;
  constructor(_url: string) {
    super();
  }
  send(_data: string): void {}
  close(): void {
    this.readyState = IdleSocket.CLOSED;
  }
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(globalThis, 'window');
});

test('a socket that never opens reports the link down', () => {
  globalThis.window = globalThis as unknown as Window & typeof globalThis;
  vi.stubGlobal('location', { host: '10.0.0.72:8443' });
  vi.useFakeTimers();
  const previous = globalThis.WebSocket;
  globalThis.WebSocket = IdleSocket as unknown as typeof WebSocket;
  const seen: boolean[] = [];
  try {
    const link = connectPhone('ABCD', {
      onJoined() {},
      onFull() {},
      onMount() {},
      onPong() {},
      onLink(up) {
        seen.push(up);
      },
    });
    vi.advanceTimersByTime(2000);
    link.close();
  } finally {
    globalThis.WebSocket = previous;
  }
  expect(seen).toContain(false);
});

test('a join while the socket is still connecting is queued and marked sent', () => {
  expect(joinNotice('queued')).toBe('JOINING ROOM...');
  expect(joinNotice('closed')).toBe('DISCONNECTED FROM HOST — CHECK WI-FI OR RELOAD');
  expect(joinNotice('missing')).toBe('DISCONNECTED FROM HOST — CHECK WI-FI OR RELOAD');
  expect(joinNotice('open')).toBe('');
  globalThis.window = globalThis as unknown as Window & typeof globalThis;
  vi.stubGlobal('location', { host: '10.0.0.72:8443' });
  const previous = globalThis.WebSocket;
  globalThis.WebSocket = IdleSocket as unknown as typeof WebSocket;
  try {
    const link = connectPhone('ABCD', {
      onJoined() {},
      onFull() {},
      onMount() {},
      onPong() {},
      onLink() {},
    });
    expect(link.sendText({ type: 'room:join', payload: { name: 'Ada' } })).toBe('queued');
    link.close();
  } finally {
    globalThis.WebSocket = previous;
  }
});

test('room:joined updates the phone even when the data channel cannot open', () => {
  const memory = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => memory.get(key) ?? null,
    setItem: (key: string, value: string) => {
      memory.set(key, value);
    },
  });
  vi.stubGlobal('location', { host: '10.0.0.72:8443' });
  globalThis.window = globalThis as unknown as Window & typeof globalThis;
  openSockets.length = 0;
  const previousSocket = globalThis.WebSocket;
  const previousPeer = globalThis.RTCPeerConnection;
  globalThis.WebSocket = OpenSocket as unknown as typeof WebSocket;
  globalThis.RTCPeerConnection = class {
    constructor() {
      throw new Error('no pc');
    }
  } as unknown as typeof RTCPeerConnection;
  const seen: number[] = [];
  try {
    const link = connectPhone('ABCD', {
      onJoined(slot) {
        seen.push(slot.index);
      },
      onFull() {},
      onMount() {},
      onPong() {},
      onLink() {},
    });
    const socket = openSockets[0];
    if (socket === undefined) throw new Error('missing socket');
    socket.dispatchEvent(new MessageEvent('message', {
      data: JSON.stringify({
        type: 'room:joined',
        payload: {
          index: 1,
          sessionToken: 'abc',
          players: [{ index: 1, name: 'Ada', color: '#00C853' }],
        },
      }),
    }));
    link.close();
  } finally {
    globalThis.WebSocket = previousSocket;
    globalThis.RTCPeerConnection = previousPeer;
  }
  expect(seen).toEqual([1]);
});

test('room:kicked clears stored reconnect state, closes the kicked socket without reporting link down, and allows explicit rejoin', () => {
  const memory = new Map<string, string>([
    ['party-session-ABCD', 'stale-token'],
    ['party-seq-ABCD', '42'],
  ]);
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => memory.get(key) ?? null,
    setItem: (key: string, value: string) => {
      memory.set(key, value);
    },
    removeItem: (key: string) => {
      memory.delete(key);
    },
  });
  vi.stubGlobal('location', { host: '10.0.0.72:8443' });
  globalThis.window = globalThis as unknown as Window & typeof globalThis;
  openSockets.length = 0;
  const previousSocket = globalThis.WebSocket;
  const previousPeer = globalThis.RTCPeerConnection;
  globalThis.WebSocket = OpenSocket as unknown as typeof WebSocket;
  globalThis.RTCPeerConnection = class {
    constructor() {
      throw new Error('no pc');
    }
  } as unknown as typeof RTCPeerConnection;
  let kickedCount = 0;
  const linkEvents: boolean[] = [];
  const sentBuffers: ArrayBuffer[] = [];
  const sentTexts: string[] = [];
  try {
    const link = connectPhone('ABCD', {
      onJoined() {},
      onFull() {},
      onKicked() {
        kickedCount += 1;
      },
      onMount() {},
      onPong() {},
      onLink(up) {
        linkEvents.push(up);
      },
    });
    const socket = openSockets[0];
    if (socket === undefined) throw new Error('missing socket');
    socket.send = (data: string | ArrayBuffer) => {
      if (data instanceof ArrayBuffer) sentBuffers.push(data);
    };
    socket.dispatchEvent(new MessageEvent('message', {
      data: JSON.stringify({
        type: 'room:joined',
        payload: {
          index: 0,
          sessionToken: 'stale-token',
          players: [{ index: 0, name: 'Ada', color: '#FF4D00' }],
        },
      }),
    }));
    socket.dispatchEvent(new MessageEvent('message', {
      data: JSON.stringify({
        type: 'room:kicked',
        payload: { reason: 'kicked' },
      }),
    }));
    socket.dispatchEvent(new Event('close'));
    sendAxes(1, 0, performance.now());

    // No auto-reconnect until explicit rejoin
    expect(openSockets).toHaveLength(1);
    expect(socket.readyState).toBe(OpenSocket.CLOSED);
    expect(linkEvents).not.toContain(false);

    // Explicit rejoin opens a fresh socket and sends room:join
    link.reconnect();
    expect(openSockets).toHaveLength(2);
    const freshSocket = openSockets[1];
    if (freshSocket === undefined) throw new Error('missing fresh socket');
    freshSocket.send = (data: string | ArrayBuffer) => {
      if (typeof data === 'string') sentTexts.push(data);
    };
    freshSocket.dispatchEvent(new Event('open'));
    expect(link.sendText({ type: 'room:join', payload: { name: 'Ada' } })).toBe('open');
    expect(sentTexts.some((frame) => frame.includes('"room:join"'))).toBe(true);
    link.close();
  } finally {
    globalThis.WebSocket = previousSocket;
    globalThis.RTCPeerConnection = previousPeer;
  }
  expect(kickedCount).toBe(1);
  expect(storedToken('ABCD')).toBeNull();
  expect(storedSeq('ABCD')).toBe(-1);
  expect(sentBuffers).toEqual([]);
});

test('prepareJoinName blocks empty names and room:rejected notifies duplicate or empty without closing the socket', () => {
  expect(prepareJoinName('')).toEqual({ ok: false, notice: EMPTY_NAME_NOTICE });
  expect(prepareJoinName('   ')).toEqual({ ok: false, notice: EMPTY_NAME_NOTICE });
  expect(prepareJoinName('!!!')).toEqual({ ok: false, notice: INVALID_CHARACTERS_NOTICE });
  expect(prepareJoinName('...')).toEqual({ ok: false, notice: INVALID_CHARACTERS_NOTICE });
  expect(prepareJoinName('---')).toEqual({ ok: false, notice: INVALID_CHARACTERS_NOTICE });
  expect(prepareJoinName('Sơn')).toEqual({ ok: false, notice: UNSUPPORTED_CHARACTERS_NOTICE });
  expect(prepareJoinName('ada-01!')).toEqual({ ok: false, notice: UNSUPPORTED_CHARACTERS_NOTICE });
  expect(prepareJoinName('p_1 @#!')).toEqual({ ok: false, notice: UNSUPPORTED_CHARACTERS_NOTICE });
  expect(prepareJoinName('Player 1')).toEqual({ ok: true, name: 'PLAYER 1' });
  expect(prepareJoinName('ada-01')).toEqual({ ok: true, name: 'ADA-01' });
  expect(prepareJoinName('mr.robot')).toEqual({ ok: true, name: 'MR.ROBOT' });
  expect(prepareJoinName('p_1')).toEqual({ ok: true, name: 'P_1' });
  expect(prepareJoinName('  bob  ')).toEqual({ ok: true, name: 'BOB' });
  expect(prepareJoinName('Alice')).toEqual({ ok: true, name: 'ALICE' });
  expect(rejectNotice('EMPTY')).toBe('ENTER AT LEAST 1 CHARACTER');
  expect(rejectNotice('DUPLICATE')).toBe('NAME ALREADY TAKEN — CHOOSE ANOTHER');
  expect(rejectNotice('INVALID_CHARACTERS')).toBe('NEED AT LEAST 1 LETTER OR DIGIT');
  expect(rejectNotice('UNSUPPORTED_CHARACTERS')).toBe('NAME CONTAINS UNSUPPORTED CHARACTER');
  expect(EMPTY_NAME_NOTICE).toBe('ENTER AT LEAST 1 CHARACTER');
  expect(DUPLICATE_NAME_NOTICE).toBe('NAME ALREADY TAKEN — CHOOSE ANOTHER');
  expect(INVALID_CHARACTERS_NOTICE).toBe('NEED AT LEAST 1 LETTER OR DIGIT');
  expect(UNSUPPORTED_CHARACTERS_NOTICE).toBe('NAME CONTAINS UNSUPPORTED CHARACTER');

  const memory = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => memory.get(key) ?? null,
    setItem: (key: string, value: string) => {
      memory.set(key, value);
    },
    removeItem: (key: string) => {
      memory.delete(key);
    },
  });
  vi.stubGlobal('location', { host: '10.0.0.72:8443' });
  globalThis.window = globalThis as unknown as Window & typeof globalThis;
  openSockets.length = 0;
  const previousSocket = globalThis.WebSocket;
  const previousPeer = globalThis.RTCPeerConnection;
  globalThis.WebSocket = OpenSocket as unknown as typeof WebSocket;
  globalThis.RTCPeerConnection = class {
    constructor() {
      throw new Error('no pc');
    }
  } as unknown as typeof RTCPeerConnection;
  const notices: string[] = [];
  const joinedNames: string[] = [];
  const sentTexts: string[] = [];
  try {
    const link = connectPhone('ABCD', {
      onJoined(slot) {
        joinedNames.push(slot.name);
      },
      onFull() {},
      onRejected(reason) {
        notices.push(rejectNotice(reason));
      },
      onMount() {},
      onPong() {},
      onLink() {},
    });
    const socket = openSockets[0];
    if (socket === undefined) throw new Error('missing socket');
    socket.send = (data: string | ArrayBuffer) => {
      if (typeof data === 'string') sentTexts.push(data);
    };
    socket.dispatchEvent(new Event('open'));

    // Empty name is blocked locally and never sent over WebSocket
    const empty = prepareJoinName('   ');
    if (!empty.ok) notices.push(empty.notice);
    expect(sentTexts.some((frame) => frame.includes('"room:join"'))).toBe(false);

    // Server duplicate rejection surfaces the exact notice and keeps the socket open
    socket.dispatchEvent(new MessageEvent('message', {
      data: JSON.stringify({ type: 'room:rejected', payload: { reason: 'DUPLICATE' } }),
    }));
    socket.dispatchEvent(new MessageEvent('message', {
      data: JSON.stringify({ type: 'room:rejected', payload: { reason: 'EMPTY' } }),
    }));
    socket.dispatchEvent(new MessageEvent('message', {
      data: JSON.stringify({ type: 'room:rejected', payload: { reason: 'INVALID_CHARACTERS' } }),
    }));
    socket.dispatchEvent(new MessageEvent('message', {
      data: JSON.stringify({ type: 'room:rejected', payload: { reason: 'UNSUPPORTED_CHARACTERS' } }),
    }));
    expect(socket.readyState).toBe(OpenSocket.OPEN);

    // Retrying with a valid unique name sends uppercase BOB and succeeds
    const valid = prepareJoinName('bob');
    expect(valid).toEqual({ ok: true, name: 'BOB' });
    if (valid.ok) {
      expect(link.sendText({ type: 'room:join', payload: { name: valid.name } })).toBe('open');
    }
    expect(sentTexts).toContain(JSON.stringify({ type: 'room:join', payload: { name: 'BOB' } }));
    socket.dispatchEvent(new MessageEvent('message', {
      data: JSON.stringify({
        type: 'room:joined',
        payload: {
          index: 1,
          sessionToken: 'tok-bob',
          players: [{ index: 1, name: 'BOB', color: '#00C853' }],
        },
      }),
    }));
    link.close();
  } finally {
    globalThis.WebSocket = previousSocket;
    globalThis.RTCPeerConnection = previousPeer;
  }
  expect(notices).toEqual([
    'ENTER AT LEAST 1 CHARACTER',
    'NAME ALREADY TAKEN — CHOOSE ANOTHER',
    'ENTER AT LEAST 1 CHARACTER',
    'NEED AT LEAST 1 LETTER OR DIGIT',
    'NAME CONTAINS UNSUPPORTED CHARACTER',
  ]);
  expect(joinedNames).toEqual(['BOB']);
});

test('game:unmount and room:phase lobby reset mounted game state to null view so NO GAME / WAITING and QUIT apply', () => {
  vi.stubGlobal('location', { host: '10.0.0.72:8443' });
  globalThis.window = globalThis as unknown as Window & typeof globalThis;
  openSockets.length = 0;
  const previousSocket = globalThis.WebSocket;
  globalThis.WebSocket = OpenSocket as unknown as typeof WebSocket;

  let activeGameId: string | null = null;
  let phase: 'lobby' | 'match' = 'lobby';
  let unmountCalls = 0;

  try {
    const link = connectPhone('ABCD', {
      onJoined() {},
      onFull() {},
      onMount(id) {
        activeGameId = id;
      },
      onUnmount() {
        unmountCalls += 1;
        activeGameId = null;
      },
      onPhase(nextPhase) {
        phase = nextPhase;
        if (nextPhase === 'lobby') activeGameId = null;
      },
      onPong() {},
      onLink() {},
    });
    const socket = openSockets[0];
    if (socket === undefined) throw new Error('missing socket');

    socket.dispatchEvent(new MessageEvent('message', {
      data: JSON.stringify({ type: 'game:mount', payload: { gameId: 'sumo-dash' } }),
    }));
    socket.dispatchEvent(new MessageEvent('message', {
      data: JSON.stringify({ type: 'room:phase', payload: { phase: 'match' } }),
    }));
    expect(activeGameId).toBe('sumo-dash');
    expect(phase).toBe('match');

    // Mismatched roomId is ignored
    socket.dispatchEvent(new MessageEvent('message', {
      data: JSON.stringify({ type: 'game:unmount', payload: { roomId: 'WXYZ' } }),
    }));
    expect(activeGameId).toBe('sumo-dash');
    expect(unmountCalls).toBe(0);

    // game:unmount resets mounted game view to null
    socket.dispatchEvent(new MessageEvent('message', {
      data: JSON.stringify({ type: 'game:unmount', payload: {} }),
    }));
    expect(unmountCalls).toBe(1);
    expect(activeGameId).toBeNull();

    // Re-mounting then receiving room:phase lobby also clears active game and sets lobby phase
    socket.dispatchEvent(new MessageEvent('message', {
      data: JSON.stringify({ type: 'game:mount', payload: { gameId: 'sumo-dash' } }),
    }));
    expect(activeGameId).toBe('sumo-dash');
    socket.dispatchEvent(new MessageEvent('message', {
      data: JSON.stringify({ type: 'room:phase', payload: { phase: 'lobby' } }),
    }));
    expect(phase).toBe('lobby');
    expect(activeGameId).toBeNull();

    link.close();
  } finally {
    globalThis.WebSocket = previousSocket;
  }
});

test('MATCH_IN_PROGRESS rejection maps to notice and room:joined stores player name in lpc:name:<room>', () => {
  expect(MATCH_IN_PROGRESS_NOTICE).toBe('MATCH IN PROGRESS — CANNOT JOIN MID-GAME');
  expect(rejectNotice('MATCH_IN_PROGRESS')).toBe('MATCH IN PROGRESS — CANNOT JOIN MID-GAME');

  const memory = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => memory.get(key) ?? null,
    setItem: (key: string, value: string) => {
      memory.set(key, value);
    },
    removeItem: (key: string) => {
      memory.delete(key);
    },
  });
  vi.stubGlobal('location', { host: '10.0.0.72:8443' });
  globalThis.window = globalThis as unknown as Window & typeof globalThis;
  openSockets.length = 0;
  const previousSocket = globalThis.WebSocket;
  const previousPeer = globalThis.RTCPeerConnection;
  globalThis.WebSocket = OpenSocket as unknown as typeof WebSocket;
  globalThis.RTCPeerConnection = class {
    constructor() {
      throw new Error('no pc');
    }
  } as unknown as typeof RTCPeerConnection;

  const rejected: string[] = [];
  try {
    const link = connectPhone('ABCD', {
      onJoined() {},
      onFull() {},
      onRejected(reason) {
        rejected.push(rejectNotice(reason));
      },
      onMount() {},
      onPong() {},
      onLink() {},
    });
    const socket = openSockets[0];
    if (socket === undefined) throw new Error('missing socket');

    socket.dispatchEvent(new MessageEvent('message', {
      data: JSON.stringify({ type: 'room:rejected', payload: { reason: 'MATCH_IN_PROGRESS' } }),
    }));
    expect(rejected).toEqual(['MATCH IN PROGRESS — CANNOT JOIN MID-GAME']);
    expect(socket.readyState).toBe(OpenSocket.OPEN);

    socket.dispatchEvent(new MessageEvent('message', {
      data: JSON.stringify({
        type: 'room:joined',
        payload: {
          index: 0,
          sessionToken: 'tok-ada',
          players: [{ index: 0, name: 'ada', color: '#FF4D00' }],
        },
      }),
    }));
    expect(memory.get('lpc:name:ABCD')).toBe('ADA');
    expect(storedName('ABCD')).toBe('ADA');

    link.leave();
    expect(storedName('ABCD')).toBeNull();
    link.close();
  } finally {
    globalThis.WebSocket = previousSocket;
    globalThis.RTCPeerConnection = previousPeer;
  }
});

class OpenSocket extends EventTarget {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSING = 2;
  static CLOSED = 3;
  binaryType = 'arraybuffer';
  readyState = OpenSocket.OPEN;
  constructor(_url: string) {
    super();
    openSockets.push(this);
  }
  send(_data: string | ArrayBuffer): void {}
  close(): void {
    this.readyState = OpenSocket.CLOSED;
  }
}

const openSockets: OpenSocket[] = [];

test('onControl forwards game messages for sumo, bomb, color, and future games', () => {
  const memory = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => memory.get(key) ?? null,
    setItem: (key: string, value: string) => {
      memory.set(key, value);
    },
    removeItem: (key: string) => {
      memory.delete(key);
    },
  });
  vi.stubGlobal('location', { host: '10.0.0.72:8443' });
  globalThis.window = globalThis as unknown as Window & typeof globalThis;
  openSockets.length = 0;
  const previousSocket = globalThis.WebSocket;
  const previousPeer = globalThis.RTCPeerConnection;
  globalThis.WebSocket = OpenSocket as unknown as typeof WebSocket;
  globalThis.RTCPeerConnection = class {
    constructor() {
      throw new Error('no pc');
    }
  } as unknown as typeof RTCPeerConnection;

  const controls: Array<{ type: string; payload: unknown }> = [];
  try {
    const link = connectPhone('ABCD', {
      onFull() {},
      onJoined() {},
      onLink() {},
      onMount() {},
      onPong() {},
      onControl(type, payload) {
        controls.push({ type, payload });
      },
    });

    const socket = openSockets[0];
    if (!socket) throw new Error('missing socket');

    // Send room:joined
    socket.dispatchEvent(new MessageEvent('message', {
      data: JSON.stringify({
        type: 'room:joined',
        payload: { room: 'ABCD', index: 0, sessionToken: 'tok', name: 'TEST', color: '#ff0000', phase: 'lobby' },
      }),
    }));

    // Send game control messages from various games
    socket.dispatchEvent(new MessageEvent('message', {
      data: JSON.stringify({ type: 'sumo:round_start', payload: { scores: [0, 0] } }),
    }));
    socket.dispatchEvent(new MessageEvent('message', {
      data: JSON.stringify({ type: 'bomb:holder', payload: { holderIndex: 0 } }),
    }));
    socket.dispatchEvent(new MessageEvent('message', {
      data: JSON.stringify({ type: 'color:boost', payload: { playerIndex: 0 } }),
    }));
    socket.dispatchEvent(new MessageEvent('message', {
      data: JSON.stringify({ type: 'cyber:wave_start', payload: { wave: 1 } }),
    }));

    expect(controls).toHaveLength(4);
    expect(controls.map((c) => c.type)).toEqual([
      'sumo:round_start',
      'bomb:holder',
      'color:boost',
      'cyber:wave_start',
    ]);
    link.close();
  } finally {
    globalThis.WebSocket = previousSocket;
    globalThis.RTCPeerConnection = previousPeer;
  }
});

test('a second signal:offer after a finished handshake closes the old peer and DataChannel and answers on a fresh peer', async () => {
  const memory = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => memory.get(key) ?? null,
    setItem: (key: string, value: string) => {
      memory.set(key, value);
    },
    removeItem: (key: string) => {
      memory.delete(key);
    },
  });
  vi.stubGlobal('location', { host: '10.0.0.72:8443' });
  globalThis.window = globalThis as unknown as Window & typeof globalThis;
  openSockets.length = 0;

  class FakeChannel {
    binaryType = 'blob';
    readyState: RTCDataChannelState = 'open';
    bufferedAmount = 0;
    closed = false;
    close(): void {
      this.closed = true;
      this.readyState = 'closed';
    }
    send(): void {}
  }

  class FakePeer {
    static made: FakePeer[] = [];
    signalingState: RTCSignalingState = 'stable';
    remoteDescription: RTCSessionDescription | null = null;
    localDescription: RTCSessionDescription | null = null;
    onicecandidate: ((event: RTCPeerConnectionIceEvent) => void) | null = null;
    closed = false;
    channel = new FakeChannel();

    constructor() {
      FakePeer.made.push(this);
    }

    createDataChannel(): FakeChannel {
      return this.channel;
    }

    async setRemoteDescription(desc: RTCSessionDescriptionInit): Promise<void> {
      this.remoteDescription = desc as RTCSessionDescription;
    }

    async createAnswer(): Promise<RTCSessionDescriptionInit> {
      return {
        type: 'answer',
        sdp: `answer-for-${this.remoteDescription?.sdp ?? ''}`,
      };
    }

    async setLocalDescription(desc: RTCSessionDescriptionInit): Promise<void> {
      this.localDescription = desc as RTCSessionDescription;
    }

    async addIceCandidate(): Promise<void> {}

    close(): void {
      this.closed = true;
      this.signalingState = 'closed';
    }
  }

  const previousSocket = globalThis.WebSocket;
  const previousPeer = globalThis.RTCPeerConnection;
  globalThis.WebSocket = OpenSocket as unknown as typeof WebSocket;
  globalThis.RTCPeerConnection = FakePeer as unknown as typeof RTCPeerConnection;

  const sent: string[] = [];
  try {
    const link = connectPhone('ABCD', {
      onJoined() {},
      onFull() {},
      onMount() {},
      onPong() {},
      onLink() {},
    });

    const socket = openSockets[0];
    if (socket === undefined) throw new Error('missing socket');
    socket.send = (data: string | ArrayBuffer) => {
      if (typeof data === 'string') sent.push(data);
    };

    socket.dispatchEvent(new Event('open'));
    socket.dispatchEvent(new MessageEvent('message', {
      data: JSON.stringify({
        type: 'room:joined',
        payload: {
          index: 0,
          sessionToken: 'tok',
          players: [{ index: 0, name: 'ADA', color: '#FF4D00' }],
        },
      }),
    }));

    const offer = (sdp: string) => socket.dispatchEvent(new MessageEvent('message', {
      data: JSON.stringify({ type: 'signal:offer', payload: { toSlot: 0, sdp } }),
    }));
    const answers = () => sent.filter((frame) => frame.includes('"signal:answer"'));

    offer('offer-from-first-host-tab');
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(answers()).toHaveLength(1);
    expect(FakePeer.made).toHaveLength(1);
    expect(FakePeer.made[0]!.remoteDescription?.sdp).toBe('offer-from-first-host-tab');

    // Host tab reloads: old channel closes and a new host RTCPeerConnection sends a fresh offer.
    FakePeer.made[0]!.channel.readyState = 'closed';
    offer('offer-from-reloaded-host-tab');
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(answers()).toHaveLength(2);
    expect(FakePeer.made).toHaveLength(2);
    expect(FakePeer.made[0]!.closed).toBe(true);
    expect(FakePeer.made[0]!.channel.closed).toBe(true);
    expect(FakePeer.made[0]!.onicecandidate).toBeNull();
    expect(FakePeer.made[1]!.remoteDescription?.sdp).toBe('offer-from-reloaded-host-tab');
    expect(FakePeer.made[1]!.channel.readyState).toBe('open');
    link.close();
  } finally {
    globalThis.WebSocket = previousSocket;
    globalThis.RTCPeerConnection = previousPeer;
  }
});

test('reconnect cleans up prior heartbeat timer loop and PerformanceObserver without leaking', () => {
  const memory = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => memory.get(key) ?? null,
    setItem: (key: string, value: string) => {
      memory.set(key, value);
    },
    removeItem: (key: string) => {
      memory.delete(key);
    },
  });
  vi.stubGlobal('location', { host: '10.0.0.72:8443' });
  globalThis.window = globalThis as unknown as Window & typeof globalThis;
  vi.useFakeTimers();
  openSockets.length = 0;

  let dcHeartbeats = 0;

  class FakeChannel {
    binaryType = 'blob';
    readyState: RTCDataChannelState = 'open';
    bufferedAmount = 0;
    close(): void {
      this.readyState = 'closed';
    }
    send(data: ArrayBuffer): void {
      if (data.byteLength === 4) dcHeartbeats += 1;
    }
  }

  class FakePeer {
    signalingState: RTCSignalingState = 'stable';
    remoteDescription: RTCSessionDescription | null = null;
    localDescription: RTCSessionDescription | null = null;
    onicecandidate: ((event: RTCPeerConnectionIceEvent) => void) | null = null;
    channel = new FakeChannel();
    createDataChannel(): FakeChannel {
      return this.channel;
    }
    close(): void {
      this.signalingState = 'closed';
    }
  }

  class FakePerformanceObserver {
    static instances: FakePerformanceObserver[] = [];
    callback: PerformanceObserverCallback;
    observed = false;
    disconnected = false;

    constructor(callback: PerformanceObserverCallback) {
      this.callback = callback;
      FakePerformanceObserver.instances.push(this);
    }

    observe(): void {
      this.observed = true;
    }

    disconnect(): void {
      this.disconnected = true;
    }

    static triggerLongTask(duration: number): void {
      const list = {
        getEntries: () => [{ duration } as PerformanceEntry],
      } as PerformanceObserverEntryList;
      for (const instance of FakePerformanceObserver.instances) {
        if (instance.observed && !instance.disconnected) {
          instance.callback(list, instance as unknown as PerformanceObserver);
        }
      }
    }
  }

  vi.stubGlobal('WebSocket', OpenSocket);
  vi.stubGlobal('RTCPeerConnection', FakePeer);
  vi.stubGlobal('PerformanceObserver', FakePerformanceObserver);

  const sentTexts: string[] = [];
  const attachSend = (socket: OpenSocket): void => {
    socket.send = (data: string | ArrayBuffer) => {
      if (typeof data === 'string') sentTexts.push(data);
    };
  };

  const link = connectPhone('ABCD', {
    onJoined() {},
    onFull() {},
    onMount() {},
    onPong() {},
    onLink() {},
  });

  const firstSocket = openSockets[0];
  if (firstSocket === undefined) throw new Error('missing first socket');
  attachSend(firstSocket);
  firstSocket.dispatchEvent(new Event('open'));
  firstSocket.dispatchEvent(new MessageEvent('message', {
    data: JSON.stringify({
      type: 'room:joined',
      payload: {
        index: 0,
        sessionToken: 'tok-1',
        players: [{ index: 0, name: 'ADA', color: '#FF4D00' }],
      },
    }),
  }));

  const firstJoinTimerCount = vi.getTimerCount();
  expect(firstJoinTimerCount).toBeGreaterThan(0);

  dcHeartbeats = 0;
  vi.advanceTimersByTime(400);
  const firstJoinHeartbeats = dcHeartbeats;
  expect(firstJoinHeartbeats).toBeGreaterThan(0);

  // Drop the socket, reconnect, and receive a second room:joined.
  firstSocket.close();
  firstSocket.dispatchEvent(new Event('close'));
  link.reconnect();

  const secondSocket = openSockets[1];
  if (secondSocket === undefined) throw new Error('missing second socket');
  attachSend(secondSocket);
  secondSocket.dispatchEvent(new Event('open'));
  secondSocket.dispatchEvent(new MessageEvent('message', {
    data: JSON.stringify({
      type: 'room:joined',
      payload: {
        index: 0,
        sessionToken: 'tok-2',
        players: [{ index: 0, name: 'ADA', color: '#FF4D00' }],
      },
    }),
  }));

  // Reconnect must not leave a duplicate heartbeat loop running.
  expect(vi.getTimerCount()).toBe(firstJoinTimerCount);

  // Only the active PerformanceObserver reports a 30ms long task.
  sentTexts.length = 0;
  FakePerformanceObserver.triggerLongTask(30);
  const longTaskMessages = sentTexts.filter((frame) => frame.includes('"phone:longtask"'));
  expect(longTaskMessages).toHaveLength(1);

  // Heartbeat cadence matches a single loop across the same 400ms window.
  dcHeartbeats = 0;
  vi.advanceTimersByTime(400);
  expect(dcHeartbeats).toBe(firstJoinHeartbeats);

  // Closing the link disconnects every PerformanceObserver and leaves no leaked timers.
  link.close();
  expect(FakePerformanceObserver.instances.length).toBeGreaterThanOrEqual(2);
  expect(FakePerformanceObserver.instances.every((instance) => instance.disconnected)).toBe(true);
  expect(vi.getTimerCount()).toBe(0);

  dcHeartbeats = 0;
  vi.advanceTimersByTime(1000);
  expect(dcHeartbeats).toBe(0);
  expect(vi.getTimerCount()).toBe(0);
});

test('watchLongTasks disconnects and clears observer if observe() throws', () => {
  const memory = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => memory.get(key) ?? null,
    setItem: (key: string, value: string) => {
      memory.set(key, value);
    },
    removeItem: (key: string) => {
      memory.delete(key);
    },
  });
  vi.stubGlobal('location', { host: '10.0.0.72:8443' });
  globalThis.window = globalThis as unknown as Window & typeof globalThis;
  vi.useFakeTimers();
  openSockets.length = 0;

  class FakeChannel {
    binaryType = 'blob';
    readyState: RTCDataChannelState = 'open';
    bufferedAmount = 0;
    close(): void {
      this.readyState = 'closed';
    }
    send(): void {}
  }

  class FakePeer {
    signalingState: RTCSignalingState = 'stable';
    remoteDescription: RTCSessionDescription | null = null;
    localDescription: RTCSessionDescription | null = null;
    onicecandidate: ((event: RTCPeerConnectionIceEvent) => void) | null = null;
    channel = new FakeChannel();
    createDataChannel(): FakeChannel {
      return this.channel;
    }
    close(): void {
      this.signalingState = 'closed';
    }
  }

  const created: Array<{ disconnected: boolean }> = [];
  class ThrowingObserver {
    disconnected = false;
    constructor(_callback: PerformanceObserverCallback) {
      created.push(this);
    }
    observe(): void {
      throw new Error('longtask unsupported');
    }
    disconnect(): void {
      this.disconnected = true;
    }
  }

  vi.stubGlobal('WebSocket', OpenSocket);
  vi.stubGlobal('RTCPeerConnection', FakePeer);
  vi.stubGlobal('PerformanceObserver', ThrowingObserver);

  const link = connectPhone('ABCD', {
    onJoined() {},
    onFull() {},
    onMount() {},
    onPong() {},
    onLink() {},
  });
  const socket = openSockets[0];
  if (socket === undefined) throw new Error('missing socket');
  socket.dispatchEvent(new Event('open'));
  socket.dispatchEvent(new MessageEvent('message', {
    data: JSON.stringify({
      type: 'room:joined',
      payload: {
        index: 0,
        sessionToken: 'tok-throw',
        players: [{ index: 0, name: 'ADA', color: '#FF4D00' }],
      },
    }),
  }));

  expect(created).toHaveLength(1);
  expect(created[0]!.disconnected).toBe(true);
  link.close();
  expect(vi.getTimerCount()).toBe(0);
});

test('link.close() clears the send-input timer loop and stale held input state', () => {
  const memory = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => memory.get(key) ?? null,
    setItem: (key: string, value: string) => {
      memory.set(key, value);
    },
    removeItem: (key: string) => {
      memory.delete(key);
    },
  });
  vi.stubGlobal('location', { host: '10.0.0.72:8443' });
  globalThis.window = globalThis as unknown as Window & typeof globalThis;
  vi.useFakeTimers();
  openSockets.length = 0;

  const previousSocket = globalThis.WebSocket;
  const previousPeer = globalThis.RTCPeerConnection;
  globalThis.WebSocket = OpenSocket as unknown as typeof WebSocket;
  globalThis.RTCPeerConnection = class {
    constructor() {
      throw new Error('no pc');
    }
  } as unknown as typeof RTCPeerConnection;

  try {
    const link = connectPhone('ABCD', {
      onJoined() {},
      onFull() {},
      onMount() {},
      onPong() {},
      onLink() {},
    });
    const socket = openSockets[0];
    if (socket === undefined) throw new Error('missing socket');
    const sentAfterClose: ArrayBuffer[] = [];
    let closed = false;
    socket.send = (data: string | ArrayBuffer) => {
      if (closed && data instanceof ArrayBuffer) sentAfterClose.push(data);
    };
    socket.dispatchEvent(new Event('open'));
    socket.dispatchEvent(new MessageEvent('message', {
      data: JSON.stringify({
        type: 'room:joined',
        payload: {
          index: 0,
          sessionToken: 'tok-close',
          players: [{ index: 0, name: 'ADA', color: '#FF4D00' }],
        },
      }),
    }));

    sendAxes(1, 0, performance.now());
    sendButton(true, performance.now());

    closed = true;
    link.close();
    vi.advanceTimersByTime(1000);

    expect(vi.getTimerCount()).toBe(0);
    expect(sentAfterClose).toEqual([]);

    // Rejoining on a fresh link must not inherit stale held/toggle button bits from before close().
    const nextLink = connectPhone('ABCD', {
      onJoined() {},
      onFull() {},
      onMount() {},
      onPong() {},
      onLink() {},
    });
    const nextSocket = openSockets[1];
    if (nextSocket === undefined) throw new Error('missing next socket');
    const nextBuffers: Uint8Array[] = [];
    nextSocket.send = (data: string | ArrayBuffer) => {
      if (data instanceof ArrayBuffer) nextBuffers.push(new Uint8Array(data.slice(0)));
    };
    nextSocket.dispatchEvent(new Event('open'));
    nextSocket.dispatchEvent(new MessageEvent('message', {
      data: JSON.stringify({
        type: 'room:joined',
        payload: {
          index: 0,
          sessionToken: 'tok-next',
          players: [{ index: 0, name: 'ADA', color: '#FF4D00' }],
        },
      }),
    }));

    sendAxes(0, 0, performance.now());
    vi.advanceTimersByTime(20);
    expect(nextBuffers.length).toBeGreaterThan(0);
    const buttonsByte = new DataView(nextBuffers[0]!.buffer).getUint8(5);
    expect(buttonsByte).toBe(0);

    nextLink.close();
    // Simulate widget unmount cleanup sending release frames after close().
    sendAxes(0, 0, performance.now());
    sendButton(false, performance.now());
    vi.advanceTimersByTime(1000);
    expect(vi.getTimerCount()).toBe(0);
  } finally {
    globalThis.WebSocket = previousSocket;
    globalThis.RTCPeerConnection = previousPeer;
  }
});

test('failed createAnswer and setLocalDescription reset the peer so a later signal:offer succeeds', async () => {
  const memory = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => memory.get(key) ?? null,
    setItem: (key: string, value: string) => {
      memory.set(key, value);
    },
    removeItem: (key: string) => {
      memory.delete(key);
    },
  });
  vi.stubGlobal('location', { host: '10.0.0.72:8443' });
  globalThis.window = globalThis as unknown as Window & typeof globalThis;
  openSockets.length = 0;

  class FakeChannel {
    binaryType = 'blob';
    readyState: RTCDataChannelState = 'open';
    bufferedAmount = 0;
    closed = false;
    close(): void {
      this.closed = true;
      this.readyState = 'closed';
    }
    send(): void {}
  }

  class FakePeer {
    static made: FakePeer[] = [];
    readonly attempt: number;
    signalingState: RTCSignalingState = 'stable';
    remoteDescription: RTCSessionDescription | null = null;
    localDescription: RTCSessionDescription | null = null;
    onicecandidate: ((event: RTCPeerConnectionIceEvent) => void) | null = null;
    closed = false;
    channel = new FakeChannel();

    constructor() {
      FakePeer.made.push(this);
      this.attempt = FakePeer.made.length;
    }

    createDataChannel(): FakeChannel {
      return this.channel;
    }

    async setRemoteDescription(desc: RTCSessionDescriptionInit): Promise<void> {
      this.remoteDescription = desc as RTCSessionDescription;
      this.signalingState = 'have-remote-offer';
    }

    async createAnswer(): Promise<RTCSessionDescriptionInit> {
      if (this.attempt === 1) throw new Error('createAnswer failed');
      return {
        type: 'answer',
        sdp: `answer-for-${this.remoteDescription?.sdp ?? ''}`,
      };
    }

    async setLocalDescription(desc: RTCSessionDescriptionInit): Promise<void> {
      if (this.attempt === 2) throw new Error('setLocalDescription failed');
      this.localDescription = desc as RTCSessionDescription;
      this.signalingState = 'stable';
    }

    async addIceCandidate(): Promise<void> {}

    close(): void {
      this.closed = true;
      this.signalingState = 'closed';
    }
  }

  const previousSocket = globalThis.WebSocket;
  const previousPeer = globalThis.RTCPeerConnection;
  globalThis.WebSocket = OpenSocket as unknown as typeof WebSocket;
  globalThis.RTCPeerConnection = FakePeer as unknown as typeof RTCPeerConnection;

  const sent: string[] = [];
  let link: ReturnType<typeof connectPhone> | null = null;
  try {
    link = connectPhone('ABCD', {
      onJoined() {},
      onFull() {},
      onMount() {},
      onPong() {},
      onLink() {},
    });

    const socket = openSockets[0];
    if (socket === undefined) throw new Error('missing socket');
    socket.send = (data: string | ArrayBuffer) => {
      if (typeof data === 'string') sent.push(data);
    };

    socket.dispatchEvent(new Event('open'));
    socket.dispatchEvent(new MessageEvent('message', {
      data: JSON.stringify({
        type: 'room:joined',
        payload: {
          index: 0,
          sessionToken: 'tok',
          players: [{ index: 0, name: 'ADA', color: '#FF4D00' }],
        },
      }),
    }));

    const offer = (sdp: string) => socket.dispatchEvent(new MessageEvent('message', {
      data: JSON.stringify({ type: 'signal:offer', payload: { toSlot: 0, sdp } }),
    }));
    const answers = () => sent.filter((frame) => frame.includes('"signal:answer"'));

    // First offer fails in createAnswer after setRemoteDescription moves state to have-remote-offer.
    offer('offer-1');
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(answers()).toHaveLength(0);
    expect(FakePeer.made).toHaveLength(2);
    expect(FakePeer.made[0]!.closed).toBe(true);
    expect(FakePeer.made[0]!.channel.closed).toBe(true);
    expect(FakePeer.made[0]!.onicecandidate).toBeNull();
    expect(FakePeer.made[1]!.signalingState).toBe('stable');

    // Second offer fails in setLocalDescription after setRemoteDescription moves state to have-remote-offer.
    offer('offer-2');
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(answers()).toHaveLength(0);
    expect(FakePeer.made).toHaveLength(3);
    expect(FakePeer.made[1]!.closed).toBe(true);
    expect(FakePeer.made[1]!.channel.closed).toBe(true);
    expect(FakePeer.made[1]!.onicecandidate).toBeNull();
    expect(FakePeer.made[2]!.signalingState).toBe('stable');

    // Third offer succeeds on the fresh peer and emits signal:answer.
    offer('offer-3');
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(answers()).toHaveLength(1);
    expect(JSON.parse(answers()[0]!)).toEqual({
      type: 'signal:answer',
      payload: { slot: 0, sdp: 'answer-for-offer-3' },
    });
    expect(FakePeer.made[2]!.remoteDescription?.sdp).toBe('offer-3');
    expect(FakePeer.made[2]!.signalingState).toBe('stable');
  } finally {
    link?.close();
    globalThis.WebSocket = previousSocket;
    globalThis.RTCPeerConnection = previousPeer;
  }
});

test('onOffer replaces a non-stable peer when idle and close ignores stale answer rejections', async () => {
  const memory = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => memory.get(key) ?? null,
    setItem: (key: string, value: string) => {
      memory.set(key, value);
    },
    removeItem: (key: string) => {
      memory.delete(key);
    },
  });
  vi.stubGlobal('location', { host: '10.0.0.72:8443' });
  globalThis.window = globalThis as unknown as Window & typeof globalThis;
  openSockets.length = 0;

  const pending: { reject: ((err: Error) => void) | null } = { reject: null };

  class FakeChannel {
    binaryType = 'blob';
    readyState: RTCDataChannelState = 'open';
    bufferedAmount = 0;
    closed = false;
    close(): void {
      this.closed = true;
      this.readyState = 'closed';
    }
    send(): void {}
  }

  class FakePeer {
    static made: FakePeer[] = [];
    readonly index: number;
    signalingState: RTCSignalingState = 'stable';
    remoteDescription: RTCSessionDescription | null = null;
    localDescription: RTCSessionDescription | null = null;
    onicecandidate: ((event: RTCPeerConnectionIceEvent) => void) | null = null;
    closed = false;
    channel = new FakeChannel();

    constructor() {
      FakePeer.made.push(this);
      this.index = FakePeer.made.length;
    }

    createDataChannel(): FakeChannel {
      return this.channel;
    }

    async setRemoteDescription(desc: RTCSessionDescriptionInit): Promise<void> {
      this.remoteDescription = desc as RTCSessionDescription;
      this.signalingState = 'have-remote-offer';
    }

    async createAnswer(): Promise<RTCSessionDescriptionInit> {
      if (this.index === 3) {
        return await new Promise<RTCSessionDescriptionInit>((_resolve, reject) => {
          pending.reject = reject;
        });
      }
      return {
        type: 'answer',
        sdp: `answer-for-${this.remoteDescription?.sdp ?? ''}`,
      };
    }

    async setLocalDescription(desc: RTCSessionDescriptionInit): Promise<void> {
      this.localDescription = desc as RTCSessionDescription;
      this.signalingState = 'stable';
    }

    async addIceCandidate(): Promise<void> {}

    close(): void {
      this.closed = true;
      this.signalingState = 'closed';
    }
  }

  const previousSocket = globalThis.WebSocket;
  const previousPeer = globalThis.RTCPeerConnection;
  globalThis.WebSocket = OpenSocket as unknown as typeof WebSocket;
  globalThis.RTCPeerConnection = FakePeer as unknown as typeof RTCPeerConnection;

  const sent: string[] = [];
  let link: ReturnType<typeof connectPhone> | null = null;
  try {
    link = connectPhone('ABCD', {
      onJoined() {},
      onFull() {},
      onMount() {},
      onPong() {},
      onLink() {},
    });

    const socket = openSockets[0];
    if (socket === undefined) throw new Error('missing socket');
    socket.send = (data: string | ArrayBuffer) => {
      if (typeof data === 'string') sent.push(data);
    };

    socket.dispatchEvent(new Event('open'));
    socket.dispatchEvent(new MessageEvent('message', {
      data: JSON.stringify({
        type: 'room:joined',
        payload: {
          index: 0,
          sessionToken: 'tok',
          players: [{ index: 0, name: 'ADA', color: '#FF4D00' }],
        },
      }),
    }));

    const offer = (sdp: string) => socket.dispatchEvent(new MessageEvent('message', {
      data: JSON.stringify({ type: 'signal:offer', payload: { toSlot: 0, sdp } }),
    }));
    const answers = () => sent.filter((frame) => frame.includes('"signal:answer"'));

    // Peer 1 becomes non-stable without answering in flight; onOffer must replace it.
    FakePeer.made[0]!.signalingState = 'have-remote-offer';
    offer('offer-after-wedged-state');
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(answers()).toHaveLength(1);
    expect(FakePeer.made).toHaveLength(2);
    expect(FakePeer.made[0]!.closed).toBe(true);
    expect(FakePeer.made[1]!.remoteDescription?.sdp).toBe('offer-after-wedged-state');

    // A stale rejection after link.close() must not recreate a peer.
    offer('offer-pending-during-close');
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(FakePeer.made).toHaveLength(3);
    expect(pending.reject).not.toBeNull();
    link.close();
    pending.reject!(new Error('aborted on close'));
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(FakePeer.made).toHaveLength(3);
    expect(FakePeer.made[2]!.closed).toBe(true);
  } finally {
    link?.close();
    globalThis.WebSocket = previousSocket;
    globalThis.RTCPeerConnection = previousPeer;
  }
});

test('signal:ice ignores other slots, missing slot, and pre-offer candidates while remoteDescription is null', async () => {
  const memory = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => memory.get(key) ?? null,
    setItem: (key: string, value: string) => {
      memory.set(key, value);
    },
    removeItem: (key: string) => {
      memory.delete(key);
    },
  });
  vi.stubGlobal('location', { host: '10.0.0.72:8443' });
  globalThis.window = globalThis as unknown as Window & typeof globalThis;
  openSockets.length = 0;

  const added: RTCIceCandidateInit[] = [];
  class IcePeer {
    signalingState: RTCSignalingState = 'stable';
    remoteDescription: RTCSessionDescription | null = null;
    localDescription: RTCSessionDescription | null = null;
    onicecandidate: ((event: RTCPeerConnectionIceEvent) => void) | null = null;
    createDataChannel() {
      return { binaryType: 'blob', readyState: 'open', bufferedAmount: 0, close() {}, send() {} };
    }
    async setRemoteDescription(desc: RTCSessionDescriptionInit): Promise<void> {
      this.remoteDescription = desc as RTCSessionDescription;
    }
    async createAnswer(): Promise<RTCSessionDescriptionInit> {
      return { type: 'answer', sdp: 'ans' };
    }
    async setLocalDescription(desc: RTCSessionDescriptionInit): Promise<void> {
      this.localDescription = desc as RTCSessionDescription;
    }
    async addIceCandidate(candidate: RTCIceCandidateInit): Promise<void> {
      added.push(candidate);
    }
    close(): void {}
  }

  const previousSocket = globalThis.WebSocket;
  const previousPeer = globalThis.RTCPeerConnection;
  globalThis.WebSocket = OpenSocket as unknown as typeof WebSocket;
  globalThis.RTCPeerConnection = IcePeer as unknown as typeof RTCPeerConnection;

  const candidate = {
    candidate: 'candidate:1 1 udp 2122260223 10.0.0.72 54321 typ host',
    sdpMid: '0',
    sdpMLineIndex: 0,
  };

  try {
    const link = connectPhone('ABCD', {
      onJoined() {},
      onFull() {},
      onMount() {},
      onPong() {},
      onLink() {},
    });
    const socket = openSockets[0];
    if (socket === undefined) throw new Error('missing socket');

    socket.dispatchEvent(new MessageEvent('message', {
      data: JSON.stringify({
        type: 'room:joined',
        payload: {
          index: 0,
          sessionToken: 'tok',
          players: [{ index: 0, name: 'ADA', color: '#FF4D00' }],
        },
      }),
    }));

    // Before offer (remoteDescription === null): other slot, missing slot, and own slot must all be ignored.
    socket.dispatchEvent(new MessageEvent('message', {
      data: JSON.stringify({ type: 'signal:ice', payload: { slot: 1, candidate } }),
    }));
    socket.dispatchEvent(new MessageEvent('message', {
      data: JSON.stringify({ type: 'signal:ice', payload: { candidate } }),
    }));
    socket.dispatchEvent(new MessageEvent('message', {
      data: JSON.stringify({ type: 'signal:ice', payload: { slot: 0, candidate } }),
    }));
    expect(added).toEqual([]);

    // After offer sets remoteDescription: other slot and missing slot must still be ignored.
    socket.dispatchEvent(new MessageEvent('message', {
      data: JSON.stringify({ type: 'signal:offer', payload: { toSlot: 0, sdp: 'offer-sdp' } }),
    }));
    await new Promise((resolve) => setTimeout(resolve, 0));

    socket.dispatchEvent(new MessageEvent('message', {
      data: JSON.stringify({ type: 'signal:ice', payload: { slot: 1, candidate } }),
    }));
    socket.dispatchEvent(new MessageEvent('message', {
      data: JSON.stringify({ type: 'signal:ice', payload: { candidate } }),
    }));
    expect(added).toEqual([]);

    link.close();
  } finally {
    globalThis.WebSocket = previousSocket;
    globalThis.RTCPeerConnection = previousPeer;
  }
});

test('signal:ice adds own-slot candidates after remoteDescription is set and catches addIceCandidate rejections', async () => {
  const memory = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => memory.get(key) ?? null,
    setItem: (key: string, value: string) => {
      memory.set(key, value);
    },
    removeItem: (key: string) => {
      memory.delete(key);
    },
  });
  vi.stubGlobal('location', { host: '10.0.0.72:8443' });
  globalThis.window = globalThis as unknown as Window & typeof globalThis;
  openSockets.length = 0;

  const added: RTCIceCandidateInit[] = [];
  let shouldReject = false;
  class IcePeer {
    signalingState: RTCSignalingState = 'stable';
    remoteDescription: RTCSessionDescription | null = null;
    localDescription: RTCSessionDescription | null = null;
    onicecandidate: ((event: RTCPeerConnectionIceEvent) => void) | null = null;
    createDataChannel() {
      return { binaryType: 'blob', readyState: 'open', bufferedAmount: 0, close() {}, send() {} };
    }
    async setRemoteDescription(desc: RTCSessionDescriptionInit): Promise<void> {
      this.remoteDescription = desc as RTCSessionDescription;
    }
    async createAnswer(): Promise<RTCSessionDescriptionInit> {
      return { type: 'answer', sdp: 'ans' };
    }
    async setLocalDescription(desc: RTCSessionDescriptionInit): Promise<void> {
      this.localDescription = desc as RTCSessionDescription;
    }
    addIceCandidate(candidate: RTCIceCandidateInit): Promise<void> {
      added.push(candidate);
      if (shouldReject) {
        return Promise.reject(new Error('OperationError: stale candidate'));
      }
      return Promise.resolve();
    }
    close(): void {}
  }

  const previousSocket = globalThis.WebSocket;
  const previousPeer = globalThis.RTCPeerConnection;
  globalThis.WebSocket = OpenSocket as unknown as typeof WebSocket;
  globalThis.RTCPeerConnection = IcePeer as unknown as typeof RTCPeerConnection;

  const unhandled: unknown[] = [];
  const onUnhandled = (reason: unknown): void => {
    unhandled.push(reason);
  };
  process.on('unhandledRejection', onUnhandled);

  const first = {
    candidate: 'candidate:1 1 udp 2122260223 10.0.0.72 54321 typ host',
    sdpMid: '0',
    sdpMLineIndex: 0,
  };
  const stale = {
    candidate: 'candidate:2 1 udp 2122260223 10.0.0.72 54322 typ host',
    sdpMid: '0',
    sdpMLineIndex: 0,
  };

  try {
    const link = connectPhone('ABCD', {
      onJoined() {},
      onFull() {},
      onMount() {},
      onPong() {},
      onLink() {},
    });
    const socket = openSockets[0];
    if (socket === undefined) throw new Error('missing socket');

    socket.dispatchEvent(new MessageEvent('message', {
      data: JSON.stringify({
        type: 'room:joined',
        payload: {
          index: 0,
          sessionToken: 'tok',
          players: [{ index: 0, name: 'ADA', color: '#FF4D00' }],
        },
      }),
    }));
    socket.dispatchEvent(new MessageEvent('message', {
      data: JSON.stringify({ type: 'signal:offer', payload: { toSlot: 0, sdp: 'offer-sdp' } }),
    }));
    await new Promise((resolve) => setTimeout(resolve, 0));

    socket.dispatchEvent(new MessageEvent('message', {
      data: JSON.stringify({ type: 'signal:ice', payload: { slot: 0, candidate: first } }),
    }));
    shouldReject = true;
    socket.dispatchEvent(new MessageEvent('message', {
      data: JSON.stringify({ type: 'signal:ice', payload: { slot: 0, candidate: stale } }),
    }));
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(added).toEqual([first, stale]);
    expect(unhandled).toEqual([]);
    link.close();
  } finally {
    process.off('unhandledRejection', onUnhandled);
    globalThis.WebSocket = previousSocket;
    globalThis.RTCPeerConnection = previousPeer;
  }
});

test('signal:ice buffers own-slot candidates while setRemoteDescription is pending and flushes them once it resolves', async () => {
  const memory = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => memory.get(key) ?? null,
    setItem: (key: string, value: string) => {
      memory.set(key, value);
    },
    removeItem: (key: string) => {
      memory.delete(key);
    },
  });
  vi.stubGlobal('location', { host: '10.0.0.72:8443' });
  globalThis.window = globalThis as unknown as Window & typeof globalThis;
  openSockets.length = 0;

  const added: RTCIceCandidateInit[] = [];
  const sent: string[] = [];
  let releaseRemote: (() => void) | null = null;
  let pendingDesc: RTCSessionDescriptionInit | null = null;

  class DeferredIcePeer {
    signalingState: RTCSignalingState = 'stable';
    remoteDescription: RTCSessionDescription | null = null;
    localDescription: RTCSessionDescription | null = null;
    onicecandidate: ((event: RTCPeerConnectionIceEvent) => void) | null = null;
    createDataChannel() {
      return { binaryType: 'blob', readyState: 'open', bufferedAmount: 0, close() {}, send() {} };
    }
    setRemoteDescription(desc: RTCSessionDescriptionInit): Promise<void> {
      pendingDesc = desc;
      return new Promise((resolve) => {
        releaseRemote = () => {
          this.remoteDescription = pendingDesc as RTCSessionDescription;
          resolve();
        };
      });
    }
    async createAnswer(): Promise<RTCSessionDescriptionInit> {
      return { type: 'answer', sdp: 'ans' };
    }
    async setLocalDescription(desc: RTCSessionDescriptionInit): Promise<void> {
      this.localDescription = desc as RTCSessionDescription;
    }
    addIceCandidate(candidate: RTCIceCandidateInit): Promise<void> {
      added.push(candidate);
      if (candidate.candidate?.includes('54322')) {
        return Promise.reject(new Error('OperationError: late candidate rejected'));
      }
      return Promise.resolve();
    }
    close(): void {
      this.signalingState = 'closed';
    }
  }

  const previousSocket = globalThis.WebSocket;
  const previousPeer = globalThis.RTCPeerConnection;
  globalThis.WebSocket = OpenSocket as unknown as typeof WebSocket;
  globalThis.RTCPeerConnection = DeferredIcePeer as unknown as typeof RTCPeerConnection;

  const unhandled: unknown[] = [];
  const onUnhandled = (reason: unknown): void => {
    unhandled.push(reason);
  };
  process.on('unhandledRejection', onUnhandled);

  const first = {
    candidate: 'candidate:1 1 udp 2122260223 10.0.0.72 54321 typ host',
    sdpMid: '0',
    sdpMLineIndex: 0,
  };
  const second = {
    candidate: 'candidate:2 1 udp 2122260223 10.0.0.72 54322 typ host',
    sdpMid: '0',
    sdpMLineIndex: 0,
  };
  const otherSlot = {
    candidate: 'candidate:3 1 udp 2122260223 10.0.0.72 54323 typ host',
    sdpMid: '0',
    sdpMLineIndex: 0,
  };

  try {
    const link = connectPhone('ABCD', {
      onJoined() {},
      onFull() {},
      onMount() {},
      onPong() {},
      onLink() {},
    });
    const socket = openSockets[0];
    if (socket === undefined) throw new Error('missing socket');
    socket.send = (data: string | ArrayBuffer) => {
      if (typeof data === 'string') sent.push(data);
    };
    socket.dispatchEvent(new Event('open'));
    socket.dispatchEvent(new MessageEvent('message', {
      data: JSON.stringify({
        type: 'room:joined',
        payload: {
          index: 0,
          sessionToken: 'tok',
          players: [{ index: 0, name: 'ADA', color: '#FF4D00' }],
        },
      }),
    }));

    // Deliver offer, then deliver ICE candidates while setRemoteDescription is still pending.
    socket.dispatchEvent(new MessageEvent('message', {
      data: JSON.stringify({ type: 'signal:offer', payload: { toSlot: 0, sdp: 'offer-sdp' } }),
    }));
    socket.dispatchEvent(new MessageEvent('message', {
      data: JSON.stringify({ type: 'signal:ice', payload: { slot: 0, candidate: first } }),
    }));
    socket.dispatchEvent(new MessageEvent('message', {
      data: JSON.stringify({ type: 'signal:ice', payload: { slot: 1, candidate: otherSlot } }),
    }));
    socket.dispatchEvent(new MessageEvent('message', {
      data: JSON.stringify({ type: 'signal:ice', payload: { slot: 0, candidate: second } }),
    }));
    expect(added).toEqual([]);

    // Resolve setRemoteDescription: own-slot buffered candidates flush in order, rejections are caught, answer still sends.
    const release = releaseRemote as (() => void) | null;
    if (release === null) throw new Error('setRemoteDescription was not called');
    release();
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(added).toEqual([first, second]);
    expect(unhandled).toEqual([]);
    expect(sent.some((frame) => frame.includes('"signal:answer"'))).toBe(true);
    link.close();
  } finally {
    process.off('unhandledRejection', onUnhandled);
    globalThis.WebSocket = previousSocket;
    globalThis.RTCPeerConnection = previousPeer;
  }
});

test('buffered signal:ice candidates are discarded when setRemoteDescription rejects or the peer closes before resolution', async () => {
  const memory = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => memory.get(key) ?? null,
    setItem: (key: string, value: string) => {
      memory.set(key, value);
    },
    removeItem: (key: string) => {
      memory.delete(key);
    },
  });
  vi.stubGlobal('location', { host: '10.0.0.72:8443' });
  globalThis.window = globalThis as unknown as Window & typeof globalThis;
  openSockets.length = 0;

  const added: RTCIceCandidateInit[] = [];
  const pendingRemotes: Array<{
    resolve: () => void;
    reject: (error: Error) => void;
  }> = [];

  class ControlledPeer {
    signalingState: RTCSignalingState = 'stable';
    remoteDescription: RTCSessionDescription | null = null;
    localDescription: RTCSessionDescription | null = null;
    onicecandidate: ((event: RTCPeerConnectionIceEvent) => void) | null = null;
    createDataChannel() {
      return { binaryType: 'blob', readyState: 'open', bufferedAmount: 0, close() {}, send() {} };
    }
    setRemoteDescription(desc: RTCSessionDescriptionInit): Promise<void> {
      return new Promise((resolve, reject) => {
        pendingRemotes.push({
          resolve: () => {
            this.remoteDescription = desc as RTCSessionDescription;
            resolve();
          },
          reject,
        });
      });
    }
    async createAnswer(): Promise<RTCSessionDescriptionInit> {
      return { type: 'answer', sdp: 'ans' };
    }
    async setLocalDescription(desc: RTCSessionDescriptionInit): Promise<void> {
      this.localDescription = desc as RTCSessionDescription;
    }
    async addIceCandidate(candidate: RTCIceCandidateInit): Promise<void> {
      added.push(candidate);
    }
    close(): void {
      this.signalingState = 'closed';
    }
  }

  const previousSocket = globalThis.WebSocket;
  const previousPeer = globalThis.RTCPeerConnection;
  globalThis.WebSocket = OpenSocket as unknown as typeof WebSocket;
  globalThis.RTCPeerConnection = ControlledPeer as unknown as typeof RTCPeerConnection;

  const stale = {
    candidate: 'candidate:1 1 udp 2122260223 10.0.0.72 54321 typ host',
    sdpMid: '0',
    sdpMLineIndex: 0,
  };
  const closedCandidate = {
    candidate: 'candidate:2 1 udp 2122260223 10.0.0.72 54322 typ host',
    sdpMid: '0',
    sdpMLineIndex: 0,
  };

  try {
    // Case 1: setRemoteDescription rejects -> buffered candidate is not flushed and does not leak to a later offer.
    const link1 = connectPhone('ABCD', {
      onJoined() {},
      onFull() {},
      onMount() {},
      onPong() {},
      onLink() {},
    });
    const socket1 = openSockets[0];
    if (socket1 === undefined) throw new Error('missing socket1');
    socket1.dispatchEvent(new MessageEvent('message', {
      data: JSON.stringify({
        type: 'room:joined',
        payload: {
          index: 0,
          sessionToken: 'tok1',
          players: [{ index: 0, name: 'ADA', color: '#FF4D00' }],
        },
      }),
    }));
    socket1.dispatchEvent(new MessageEvent('message', {
      data: JSON.stringify({ type: 'signal:offer', payload: { toSlot: 0, sdp: 'bad-offer' } }),
    }));
    socket1.dispatchEvent(new MessageEvent('message', {
      data: JSON.stringify({ type: 'signal:ice', payload: { slot: 0, candidate: stale } }),
    }));
    pendingRemotes[0]!.reject(new Error('InvalidStateError'));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(added).toEqual([]);

    socket1.dispatchEvent(new MessageEvent('message', {
      data: JSON.stringify({ type: 'signal:offer', payload: { toSlot: 0, sdp: 'good-offer' } }),
    }));
    pendingRemotes[1]!.resolve();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(added).toEqual([]);
    link1.close();

    // Case 2: peer closes while setRemoteDescription is pending -> resolving later must not flush into the closed peer.
    const link2 = connectPhone('WXYZ', {
      onJoined() {},
      onFull() {},
      onMount() {},
      onPong() {},
      onLink() {},
    });
    const socket2 = openSockets[1];
    if (socket2 === undefined) throw new Error('missing socket2');
    socket2.dispatchEvent(new MessageEvent('message', {
      data: JSON.stringify({
        type: 'room:joined',
        payload: {
          index: 0,
          sessionToken: 'tok2',
          players: [{ index: 0, name: 'ADA', color: '#FF4D00' }],
        },
      }),
    }));
    socket2.dispatchEvent(new MessageEvent('message', {
      data: JSON.stringify({ type: 'signal:offer', payload: { toSlot: 0, sdp: 'closing-offer' } }),
    }));
    socket2.dispatchEvent(new MessageEvent('message', {
      data: JSON.stringify({ type: 'signal:ice', payload: { slot: 0, candidate: closedCandidate } }),
    }));
    link2.close();
    pendingRemotes[2]!.resolve();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(added).toEqual([]);
  } finally {
    globalThis.WebSocket = previousSocket;
    globalThis.RTCPeerConnection = previousPeer;
  }
});

class ConnectingSocket extends EventTarget {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSING = 2;
  static CLOSED = 3;
  binaryType = 'blob';
  readyState = ConnectingSocket.CONNECTING;
  readonly sent: string[] = [];
  constructor(_url: string) {
    super();
    connectingSockets.push(this);
  }
  send(data: string | ArrayBuffer): void {
    if (typeof data === 'string') this.sent.push(data);
  }
  close(): void {
    this.readyState = ConnectingSocket.CLOSED;
  }
}

const connectingSockets: ConnectingSocket[] = [];

test('reconnect after a failed connecting socket clears stale queued room:join frames', () => {
  globalThis.window = globalThis as unknown as Window & typeof globalThis;
  vi.stubGlobal('location', { host: '10.0.0.72:8443' });
  connectingSockets.length = 0;
  const previousSocket = globalThis.WebSocket;
  globalThis.WebSocket = ConnectingSocket as unknown as typeof WebSocket;

  try {
    const link = connectPhone('ABCD', {
      onJoined() {},
      onFull() {},
      onMount() {},
      onPong() {},
      onLink() {},
    });

    const first = connectingSockets[0];
    if (first === undefined) throw new Error('missing first socket');
    expect(link.sendText({ type: 'room:join', payload: { name: 'ALICE' } })).toBe('queued');

    first.readyState = ConnectingSocket.CLOSED;
    first.dispatchEvent(new Event('close'));

    link.reconnect();
    expect(connectingSockets).toHaveLength(2);
    const second = connectingSockets[1];
    if (second === undefined) throw new Error('missing second socket');

    expect(link.sendText({ type: 'room:join', payload: { name: 'BOB' } })).toBe('queued');
    second.readyState = ConnectingSocket.OPEN;
    second.dispatchEvent(new Event('open'));

    const joins = second.sent.filter((frame) => frame.includes('"room:join"'));
    expect(first.sent).toEqual([]);
    expect(joins).toEqual([JSON.stringify({ type: 'room:join', payload: { name: 'BOB' } })]);
    link.close();
  } finally {
    globalThis.WebSocket = previousSocket;
  }
});

test('reconnect while previous socket is closing clears stale queue and preserves new queued frames across late close', () => {
  globalThis.window = globalThis as unknown as Window & typeof globalThis;
  vi.stubGlobal('location', { host: '10.0.0.72:8443' });
  connectingSockets.length = 0;
  const previousSocket = globalThis.WebSocket;
  globalThis.WebSocket = ConnectingSocket as unknown as typeof WebSocket;

  try {
    const link = connectPhone('ABCD', {
      onJoined() {},
      onFull() {},
      onMount() {},
      onPong() {},
      onLink() {},
    });

    const first = connectingSockets[0];
    if (first === undefined) throw new Error('missing first socket');
    expect(link.sendText({ type: 'room:join', payload: { name: 'ALICE' } })).toBe('queued');

    first.readyState = ConnectingSocket.CLOSING;
    link.reconnect();
    expect(connectingSockets).toHaveLength(2);
    const second = connectingSockets[1];
    if (second === undefined) throw new Error('missing second socket');

    expect(link.sendText({ type: 'room:join', payload: { name: 'BOB' } })).toBe('queued');

    // Late close from WS #1 must not clear messages queued for WS #2.
    first.readyState = ConnectingSocket.CLOSED;
    first.dispatchEvent(new Event('close'));

    second.readyState = ConnectingSocket.OPEN;
    second.dispatchEvent(new Event('open'));

    const joins = second.sent.filter((frame) => frame.includes('"room:join"'));
    expect(first.sent).toEqual([]);
    expect(joins).toEqual([JSON.stringify({ type: 'room:join', payload: { name: 'BOB' } })]);
    link.close();
  } finally {
    globalThis.WebSocket = previousSocket;
  }
});
