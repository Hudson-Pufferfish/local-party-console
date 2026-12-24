import { afterEach, expect, test, vi } from 'vitest';
import { encodeInto } from '@shared/engine/net/codec';
import { CONTROLLER_REV } from '@shared/engine/net/sdp';
import { SNAPSHOT_BYTES } from '@shared/platform/memory';
import type { HostLoop } from './host-loop.ts';
import { screenGames, type ScreenGameRuntime } from './register-games.ts';
import { startSession } from './session.ts';
import { resetTabLocksForTest } from './sim-lock.ts';

const hostLoops: HostLoop[] = [];

vi.mock('./host-loop.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./host-loop.ts')>();
  return {
    ...actual,
    createHostLoop: (...args: Parameters<typeof actual.createHostLoop>) => {
      const instance = actual.createHostLoop(...args);
      hostLoops.push(instance);
      return instance;
    },
  };
});

vi.mock('phaser', () => ({
  default: {
    CANVAS: 1,
    Scale: { NONE: 0 },
    Game: class {},
    Scene: class {},
  },
}));

class MockSocket extends EventTarget {
  static OPEN = 1;
  binaryType = 'arraybuffer';
  readyState = MockSocket.OPEN;
  sent: string[] = [];
  constructor(_url: string) {
    super();
    sockets.push(this);
  }
  send(data: string): void {
    this.sent.push(data);
  }
  close(): void {}
}

class MockChannel {
  onmessage: ((event: MessageEvent) => void) | null = null;
  constructor(_name: string) {
    channels.push(this);
  }
  postMessage(): void {}
  close(): void {}
}

class MockDataChannel {
  binaryType = 'arraybuffer';
  onmessage: ((event: MessageEvent) => void) | null = null;
  closed = false;

  close(): void {
    this.closed = true;
  }
}

class MockPeerConnection extends EventTarget {
  iceGatheringState: RTCIceGatheringState = 'complete';
  signalingState: RTCSignalingState = 'stable';
  localDescription: RTCSessionDescriptionInit | null = null;
  onicecandidate: ((event: RTCPeerConnectionIceEvent) => void) | null = null;
  dc: MockDataChannel | null = null;
  closed = false;

  constructor() {
    super();
    peerConnections.push(this);
  }

  createDataChannel(): RTCDataChannel {
    this.dc = new MockDataChannel();
    return this.dc as unknown as RTCDataChannel;
  }

  async createOffer(): Promise<RTCSessionDescriptionInit> {
    return {
      type: 'offer',
      sdp: [
        'v=0',
        'a=candidate:1 1 udp 2122260223 host-mdns.local 54321 typ host',
        '',
      ].join('\r\n'),
    };
  }

  async setLocalDescription(desc: RTCSessionDescriptionInit): Promise<void> {
    if (desc.type === 'rollback') {
      this.signalingState = 'stable';
      return;
    }
    this.localDescription = desc;
    this.signalingState = 'have-local-offer';
  }

  close(): void {
    this.closed = true;
  }
}

const sockets: MockSocket[] = [];
const channels: MockChannel[] = [];
const peerConnections: MockPeerConnection[] = [];

function setupBrowserEnv(
  hostBody: Record<string, unknown>,
  options: { primary?: boolean } = {},
): void {
  const isPrimary = options.primary ?? true;
  sockets.length = 0;
  channels.length = 0;
  peerConnections.length = 0;
  hostLoops.length = 0;
  const memory = new Map<string, string>([['party-host-ABCD', 'host-secret']]);
  const win = Object.assign(new EventTarget(), {
    requestAnimationFrame: () => 1,
    cancelAnimationFrame: () => {},
    setInterval: () => 1,
    clearInterval: () => {},
    setTimeout: () => 1,
    clearTimeout: () => {},
  });

  globalThis.window = win as unknown as Window & typeof globalThis;
  vi.stubGlobal('location', {
    search: '?room=ABCD&view=holistic',
    host: 'hudson-party.duckdns.org:8443',
    pathname: '/screen',
  });
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => memory.get(key) ?? null,
    setItem: (key: string, value: string) => {
      memory.set(key, value);
    },
  });
  vi.stubGlobal('navigator', {
    locks: {
      request: (
        _name: string,
        lockOptions: LockOptions,
        cb: (lock: Lock | null) => Promise<void> | void,
      ) => {
        if (!isPrimary && lockOptions.ifAvailable === true) {
          return Promise.resolve(cb(null));
        }
        return Promise.resolve(cb({ name: _name, mode: 'exclusive' } as Lock));
      },
    },
  });
  vi.stubGlobal('WebSocket', MockSocket);
  vi.stubGlobal('BroadcastChannel', MockChannel);
  vi.stubGlobal('RTCPeerConnection', MockPeerConnection);
  vi.stubGlobal('fetch', async () => ({
    ok: true,
    json: async () => hostBody,
  }));
}

async function flushMicrotasks(): Promise<void> {
  for (let i = 0; i < 6; i += 1) {
    await Promise.resolve();
  }
}

afterEach(() => {
  resetTabLocksForTest();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(globalThis, 'window');
});

test('uses publicHost for QR target while keeping numeric lanIp for WebRTC SDP munging', async () => {
  setupBrowserEnv({
    lanIp: '192.168.1.42',
    publicHost: 'hudson-party.duckdns.org',
    port: 8443,
  });

  let qrUrl = '';
  const session = startSession({
    setRoomId() {},
    setQrUrl(value) {
      qrUrl = value;
    },
    setPlayers() {},
    setPrimary() {},
    setSdpWarning() {},
    setStandby() {},
    setMatch() {},
    setMatchOver() {},
    setScoreRows() {},
    setBanner() {},
    setNotice() {},
    setSelectedId() {},
    setBotLobby() {},
  });

  try {
    const socket = sockets[0];
    if (socket === undefined) throw new Error('missing socket');
    socket.dispatchEvent(new Event('open'));
    await flushMicrotasks();

    expect(qrUrl).toBe(`https://hudson-party.duckdns.org:8443/controller?rev=${CONTROLLER_REV}&room=ABCD`);

    socket.dispatchEvent(new MessageEvent('message', {
      data: JSON.stringify({
        type: 'room:players',
        payload: {
          players: [{ index: 0, name: 'ADA', color: '#FF4D00', teamId: null, connected: true }],
        },
      }),
    }));
    await flushMicrotasks();

    const offerFrame = socket.sent
      .map((raw) => JSON.parse(raw) as { type: string; payload?: { toSlot?: number; sdp?: string } })
      .find((frame) => frame.type === 'signal:offer');
    expect(offerFrame).toBeDefined();
    expect(offerFrame?.payload?.toSlot).toBe(0);
    expect(offerFrame?.payload?.sdp).toContain('192.168.1.42');
    expect(offerFrame?.payload?.sdp).not.toContain('hudson-party.duckdns.org');
  } finally {
    session.stop();
  }
});

test('falls back to numeric lanIp for QR target when publicHost is absent or blank', async () => {
  for (const hostBody of [
    { lanIp: '192.168.1.42', port: 8443 },
    { lanIp: '10.0.0.72', publicHost: '   ', port: 8443 },
  ]) {
    resetTabLocksForTest();
    setupBrowserEnv(hostBody);

    let qrUrl = '';
    const session = startSession({
      setRoomId() {},
      setQrUrl(value) {
        qrUrl = value;
      },
      setPlayers() {},
      setPrimary() {},
      setSdpWarning() {},
      setStandby() {},
      setMatch() {},
      setMatchOver() {},
      setScoreRows() {},
      setBanner() {},
      setNotice() {},
      setSelectedId() {},
      setBotLobby() {},
    });

    try {
      await flushMicrotasks();
      expect(qrUrl).toBe(`https://${hostBody.lanIp}:8443/controller?rev=${CONTROLLER_REV}&room=ABCD`);
    } finally {
      session.stop();
    }
  }
});

function wsInputFrame(slot: number, seq: number, phoneTs: number, touchLag: number): ArrayBuffer {
  const buf = new ArrayBuffer(9);
  new DataView(buf).setUint8(0, slot);
  encodeInto(
    { seq, phoneTs, touchLag, buttons: 0, axisX: 0, axisY: 0 },
    new DataView(buf, 1, 8),
  );
  return buf;
}

test('resets slot telemetry on disconnect so a new player starting at seq 0 has clean metrics', async () => {
  setupBrowserEnv({
    lanIp: '192.168.1.42',
    port: 8443,
  });

  const session = startSession({
    setRoomId() {},
    setQrUrl() {},
    setPlayers() {},
    setPrimary() {},
    setSdpWarning() {},
    setStandby() {},
    setMatch() {},
    setMatchOver() {},
    setScoreRows() {},
    setBanner() {},
    setNotice() {},
    setSelectedId() {},
    setBotLobby() {},
  });

  try {
    const socket = sockets[0];
    if (socket === undefined) throw new Error('missing socket');
    socket.dispatchEvent(new Event('open'));
    await flushMicrotasks();

    // Player 0 connects and sends telemetry + high seq input over WS fallback.
    socket.dispatchEvent(new MessageEvent('message', {
      data: JSON.stringify({
        type: 'room:players',
        payload: {
          players: [{ index: 0, name: 'ADA', color: '#FF4D00', teamId: null, connected: true }],
        },
      }),
    }));
    await flushMicrotasks();

    socket.dispatchEvent(new MessageEvent('message', {
      data: JSON.stringify({ type: 'clock:offset', payload: { slot: 0, theta: 12 } }),
    }));
    socket.dispatchEvent(new MessageEvent('message', {
      data: JSON.stringify({ type: 'phone:tier', payload: { slot: 0, tier: '30', lowPower: true, cores: 4 } }),
    }));
    socket.dispatchEvent(new MessageEvent('message', {
      data: JSON.stringify({ type: 'phone:longtask', payload: { slot: 0, n: 5 } }),
    }));
    socket.dispatchEvent(new MessageEvent('message', {
      data: wsInputFrame(0, 40000, 1000, 8),
    }));

    const beforeDisconnect = session.readTelemetry(0);
    expect(beforeDisconnect?.hz).toBe(1);
    expect(beforeDisconnect?.hasOffset).toBe(true);
    expect(beforeDisconnect?.tier).toBe('30');
    expect(beforeDisconnect?.longTasks).toBe(5);
    expect(beforeDisconnect?.transport).toBe('ws');

    // Player 0 leaves / is kicked -> slot telemetry resets to defaults.
    socket.dispatchEvent(new MessageEvent('message', {
      data: JSON.stringify({
        type: 'room:players',
        payload: { players: [] },
      }),
    }));

    expect(session.readTelemetry(0)).toEqual({
      hz: 0,
      tier: '60',
      lowPower: false,
      cores: 0,
      touchMs: 0,
      netP50: null,
      netP99: null,
      jitter: 0,
      lossPct: 0,
      longTasks: 0,
      transport: 'idle',
      hasOffset: false,
    });

    // New player joins slot 0 starting at seq 0 -> accepted with 0% loss and no leaked state.
    socket.dispatchEvent(new MessageEvent('message', {
      data: JSON.stringify({
        type: 'room:players',
        payload: {
          players: [{ index: 0, name: 'BOB', color: '#FF4D00', teamId: null, connected: true }],
        },
      }),
    }));
    socket.dispatchEvent(new MessageEvent('message', {
      data: wsInputFrame(0, 0, 2000, 4),
    }));
    socket.dispatchEvent(new MessageEvent('message', {
      data: wsInputFrame(0, 1, 2016, 4),
    }));

    const afterRejoin = session.readTelemetry(0);
    expect(afterRejoin?.hz).toBe(2);
    expect(afterRejoin?.lossPct).toBe(0);
    expect(afterRejoin?.longTasks).toBe(0);
    expect(afterRejoin?.hasOffset).toBe(false);
    expect(afterRejoin?.tier).toBe('60');
  } finally {
    session.stop();
  }
});

test('emits bomb:state when a player reconnects mid-match in a bomb-pass session', async () => {
  setupBrowserEnv({
    lanIp: '192.168.1.42',
    port: 8443,
  });

  const session = startSession({
    setRoomId() {},
    setQrUrl() {},
    setPlayers() {},
    setPrimary() {},
    setSdpWarning() {},
    setStandby() {},
    setMatch() {},
    setMatchOver() {},
    setScoreRows() {},
    setBanner() {},
    setNotice() {},
    setSelectedId() {},
    setBotLobby() {},
  });

  try {
    const socket = sockets[0];
    if (socket === undefined) throw new Error('missing socket');
    socket.dispatchEvent(new Event('open'));
    await flushMicrotasks();

    const dispatchPlayers = (connected0: boolean, connected1: boolean): void => {
      socket.dispatchEvent(new MessageEvent('message', {
        data: JSON.stringify({
          type: 'room:players',
          payload: {
            players: [
              { index: 0, name: 'ADA', color: '#FF4D00', teamId: null, connected: connected0 },
              { index: 1, name: 'BEAU', color: '#00C853', teamId: null, connected: connected1 },
            ],
          },
        }),
      }));
    };

    const sentBombStates = () =>
      socket.sent
        .map((raw) => JSON.parse(raw) as { type: string; payload?: unknown })
        .filter((frame) => frame.type === 'bomb:state');

    dispatchPlayers(true, true);
    session.selectGame('bomb-pass');
    session.start();

    await vi.waitFor(() => {
      const started = socket.sent.some(
        (raw) => raw.includes('"type":"room:phase"') && raw.includes('"phase":"match"'),
      );
      expect(started).toBe(true);
    });

    expect(sentBombStates()).toHaveLength(0);

    dispatchPlayers(true, false);
    expect(sentBombStates()).toHaveLength(0);

    dispatchPlayers(true, true);
    const states = sentBombStates();
    expect(states).toHaveLength(1);
    expect(states[0]).toEqual({
      type: 'bomb:state',
      roomId: '',
      payload: {
        holderIndex: -1,
        remainingMs: 0,
        aliveMask: 0b00000011,
        scores: [0, 0, 0, 0, 0, 0, 0, 0],
      },
    });
  } finally {
    session.stop();
  }
});

function createFakeCanvas(): HTMLCanvasElement {
  return {
    width: 800,
    height: 800,
    style: { width: '', height: '' },
    getContext: () => ({
      fillStyle: '',
      fillRect() {},
    }),
  } as unknown as HTMLCanvasElement;
}

function createFakeScreenRuntime(): {
  runtime: ScreenGameRuntime;
  createRenderer: ReturnType<typeof vi.fn>;
  draw: ReturnType<typeof vi.fn>;
  destroy: ReturnType<typeof vi.fn>;
  lastReadState: () => Float32Array | null;
  lastReadAux: () => Uint8Array | null | undefined;
} {
  let stateReader: (() => Float32Array) | null = null;
  let auxReader: (() => Uint8Array | null) | undefined;
  const draw = vi.fn();
  const destroy = vi.fn();
  const createRenderer = vi.fn(
    (
      _canvas: HTMLCanvasElement,
      readState: () => Float32Array,
      readAux?: () => Uint8Array | null,
    ) => {
      stateReader = readState;
      auxReader = readAux;
      return { draw, destroy };
    },
  );
  const runtime: ScreenGameRuntime = {
    createSim: () => ({
      state: new Float32Array(SNAPSHOT_BYTES / 4),
      applyInput() {},
      step() {},
      startMatch() {},
    }),
    createRenderer,
  };
  return {
    runtime,
    createRenderer,
    draw,
    destroy,
    lastReadState: () => stateReader?.() ?? null,
    lastReadAux: () => auxReader?.(),
  };
}

test('destroys stale renderer and resets mirrorAux when secondary holistic mirror switches games without game:unmount', async () => {
  setupBrowserEnv({ lanIp: '192.168.1.42', port: 8443 }, { primary: false });

  const sumo = createFakeScreenRuntime();
  const bomb = createFakeScreenRuntime();
  const loaded = new Map<string, ScreenGameRuntime>();
  vi.spyOn(screenGames, 'getLoaded').mockImplementation((id) => loaded.get(id));
  vi.spyOn(screenGames, 'load').mockImplementation(async (id) => {
    const runtime = id === 'sumo-dash' ? sumo.runtime : bomb.runtime;
    loaded.set(id, runtime);
    return runtime;
  });

  let primaryFlag = true;
  const session = startSession({
    setRoomId() {},
    setQrUrl() {},
    setPlayers() {},
    setPrimary(value) {
      primaryFlag = value;
    },
    setSdpWarning() {},
    setStandby() {},
    setMatch() {},
    setMatchOver() {},
    setScoreRows() {},
    setBanner() {},
    setNotice() {},
    setSelectedId() {},
    setBotLobby() {},
  });

  try {
    const socket = sockets[0];
    const channel = channels[0];
    if (socket === undefined || channel === undefined) throw new Error('missing socket or channel');
    socket.dispatchEvent(new Event('open'));
    await flushMicrotasks();
    expect(primaryFlag).toBe(false);

    const sumoManifest = screenGames.get('sumo-dash')?.manifest;
    const bombManifest = screenGames.get('bomb-pass')?.manifest;
    if (sumoManifest === undefined || bombManifest === undefined) throw new Error('missing manifests');

    socket.dispatchEvent(new MessageEvent('message', {
      data: JSON.stringify({
        type: 'game:mount',
        payload: { gameId: 'sumo-dash', manifest: sumoManifest, players: [] },
      }),
    }));
    session.attachMatch(createFakeCanvas());
    await flushMicrotasks();

    const snap1 = new ArrayBuffer(SNAPSHOT_BYTES);
    new Float32Array(snap1)[0] = 7;
    const aux1 = new Uint8Array([9, 8, 7]).buffer;
    channel.onmessage?.({ data: { epoch: 1, bytes: snap1, auxBytes: aux1 } } as MessageEvent);

    expect(sumo.createRenderer).toHaveBeenCalledTimes(1);
    expect(sumo.draw).toHaveBeenCalled();
    expect(sumo.destroy).toHaveBeenCalledTimes(0);
    expect(Array.from(sumo.lastReadAux() ?? [])).toEqual([9, 8, 7]);
    const sumoDrawsBeforeSwitch = sumo.draw.mock.calls.length;

    // Switch games directly via game:mount without an intervening game:unmount.
    socket.dispatchEvent(new MessageEvent('message', {
      data: JSON.stringify({
        type: 'game:mount',
        payload: { gameId: 'bomb-pass', manifest: bombManifest, players: [] },
      }),
    }));
    expect(sumo.destroy).toHaveBeenCalledTimes(1);
    await flushMicrotasks();

    // Even before a new snapshot arrives, bomb-pass mounts with cleared mirrorAux.
    expect(bomb.createRenderer).toHaveBeenCalledTimes(1);
    expect(bomb.lastReadAux()).toBeNull();
    const bombDrawsBeforeSnap = bomb.draw.mock.calls.length;

    const snap2 = new ArrayBuffer(SNAPSHOT_BYTES);
    new Float32Array(snap2)[0] = 42;
    channel.onmessage?.({ data: { epoch: 2, bytes: snap2 } } as MessageEvent);

    expect(sumo.draw).toHaveBeenCalledTimes(sumoDrawsBeforeSwitch);
    expect(bomb.createRenderer).toHaveBeenCalledTimes(1);
    expect(bomb.draw.mock.calls.length).toBeGreaterThan(bombDrawsBeforeSnap);
    expect(bomb.lastReadState()?.[0]).toBe(42);
    expect(bomb.lastReadAux()).toBeNull();
  } finally {
    session.stop();
  }
});

test('keeps existing renderer when secondary holistic mirror receives repeated game:mount for the same game', async () => {
  setupBrowserEnv({ lanIp: '192.168.1.42', port: 8443 }, { primary: false });

  const sumo = createFakeScreenRuntime();
  vi.spyOn(screenGames, 'getLoaded').mockReturnValue(sumo.runtime);
  vi.spyOn(screenGames, 'load').mockResolvedValue(sumo.runtime);

  const session = startSession({
    setRoomId() {},
    setQrUrl() {},
    setPlayers() {},
    setPrimary() {},
    setSdpWarning() {},
    setStandby() {},
    setMatch() {},
    setMatchOver() {},
    setScoreRows() {},
    setBanner() {},
    setNotice() {},
    setSelectedId() {},
    setBotLobby() {},
  });

  try {
    const socket = sockets[0];
    const channel = channels[0];
    if (socket === undefined || channel === undefined) throw new Error('missing socket or channel');
    socket.dispatchEvent(new Event('open'));
    await flushMicrotasks();

    const sumoManifest = screenGames.get('sumo-dash')?.manifest;
    if (sumoManifest === undefined) throw new Error('missing sumo-dash manifest');

    socket.dispatchEvent(new MessageEvent('message', {
      data: JSON.stringify({
        type: 'game:mount',
        payload: { gameId: 'sumo-dash', manifest: sumoManifest, players: [] },
      }),
    }));
    session.attachMatch(createFakeCanvas());
    await flushMicrotasks();

    const snap1 = new ArrayBuffer(SNAPSHOT_BYTES);
    channel.onmessage?.({ data: { epoch: 1, bytes: snap1 } } as MessageEvent);
    expect(sumo.createRenderer).toHaveBeenCalledTimes(1);
    expect(sumo.destroy).toHaveBeenCalledTimes(0);
    const drawsBeforeRematch = sumo.draw.mock.calls.length;

    // Play Again sends a repeated game:mount for the same gameId.
    socket.dispatchEvent(new MessageEvent('message', {
      data: JSON.stringify({
        type: 'game:mount',
        payload: { gameId: 'sumo-dash', manifest: sumoManifest, players: [], botNames: [] },
      }),
    }));
    await flushMicrotasks();

    const snap2 = new ArrayBuffer(SNAPSHOT_BYTES);
    channel.onmessage?.({ data: { epoch: 2, bytes: snap2 } } as MessageEvent);

    expect(sumo.destroy).toHaveBeenCalledTimes(0);
    expect(sumo.createRenderer).toHaveBeenCalledTimes(1);
    expect(sumo.draw.mock.calls.length).toBeGreaterThan(drawsBeforeRematch);
  } finally {
    session.stop();
  }
});

test('stop() closes open WebRTC peers, detaches their handlers, and releases HostLoop', async () => {
  setupBrowserEnv({
    lanIp: '192.168.1.42',
    port: 8443,
  });

  const session = startSession({
    setRoomId() {},
    setQrUrl() {},
    setPlayers() {},
    setPrimary() {},
    setSdpWarning() {},
    setStandby() {},
    setMatch() {},
    setMatchOver() {},
    setScoreRows() {},
    setBanner() {},
    setNotice() {},
    setSelectedId() {},
    setBotLobby() {},
  });

  const socket = sockets[0];
  if (socket === undefined) throw new Error('missing socket');
  socket.dispatchEvent(new Event('open'));
  await flushMicrotasks();

  socket.dispatchEvent(new MessageEvent('message', {
    data: JSON.stringify({
      type: 'room:players',
      payload: {
        players: [
          { index: 0, name: 'ADA', color: '#FF4D00', teamId: null, connected: true },
          { index: 1, name: 'BEAU', color: '#00C853', teamId: null, connected: true },
        ],
      },
    }),
  }));
  await flushMicrotasks();

  session.selectGame('sumo-dash');
  session.start();

  await vi.waitFor(() => {
    const started = socket.sent.some(
      (raw) => raw.includes('"type":"room:phase"') && raw.includes('"phase":"match"'),
    );
    expect(started).toBe(true);
  });

  expect(peerConnections).toHaveLength(2);
  const pc0 = peerConnections[0];
  const dc0 = pc0?.dc;
  const loop = hostLoops[0];
  if (pc0 === undefined || dc0 === null || dc0 === undefined || loop === undefined) {
    throw new Error('expected active peer connection, data channel, and host loop');
  }
  expect(pc0.closed).toBe(false);
  expect(dc0.closed).toBe(false);
  expect(pc0.onicecandidate).not.toBeNull();
  expect(dc0.onmessage).not.toBeNull();
  expect(loop.inMatch).toBe(true);

  const sentBeforeStop = socket.sent.length;
  const staleIce = pc0.onicecandidate;
  const staleMessage = dc0.onmessage;
  session.stop();

  for (const pc of peerConnections) {
    expect(pc.closed).toBe(true);
    expect(pc.dc?.closed).toBe(true);
    expect(pc.onicecandidate).toBeNull();
    expect(pc.dc?.onmessage).toBeNull();
  }
  expect(loop.inMatch).toBe(false);
  expect(loop.tick(20, performance.now())).toBe(0);

  // Late queued events firing through stale handler references must not mutate state or send.
  staleIce?.({
    candidate: {
      candidate: 'candidate:1 1 udp 2122260223 192.168.1.42 50000 typ host',
      sdpMid: '0',
      sdpMLineIndex: 0,
    },
  } as RTCPeerConnectionIceEvent);
  staleMessage?.({ data: new ArrayBuffer(8) } as MessageEvent);
  expect(socket.sent).toHaveLength(sentBeforeStop);
  expect(session.readTelemetry(0)?.hz).toBe(0);

  // Repeated stop() calls are idempotent.
  expect(() => session.stop()).not.toThrow();
});
