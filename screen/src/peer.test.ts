import { afterEach, expect, test, vi } from 'vitest';
import { encodeHeartbeat } from '@shared/engine/net/sync';
import { createPeerMap } from './peer.ts';

const LAN_IP = '192.168.1.5';
const VALID_HOST_CANDIDATE = `candidate:1 1 udp 2122260223 ${LAN_IP} 50000 typ host`;
const VALID_HOST_SDP = `v=0\r\na=${VALID_HOST_CANDIDATE}\r\n`;

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason?: unknown) => void;
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

class FakeDataChannel {
  binaryType = '';
  onmessage: ((event: MessageEvent) => void) | null = null;
  closed = false;

  close(): void {
    this.closed = true;
  }
}

class FakePeerConnection {
  iceGatheringState: RTCIceGatheringState = 'complete';
  signalingState: RTCSignalingState = 'stable';
  localDescription: RTCSessionDescriptionInit | null = null;
  onicecandidate: ((event: RTCPeerConnectionIceEvent) => void) | null = null;
  dc = new FakeDataChannel();
  closed = false;

  private readonly onCreateOffer: () => Promise<RTCSessionDescriptionInit>;
  private readonly onSetLocalDescription?: (desc: RTCSessionDescriptionInit) => Promise<void>;

  constructor(
    onCreateOffer: () => Promise<RTCSessionDescriptionInit>,
    onSetLocalDescription?: (desc: RTCSessionDescriptionInit) => Promise<void>,
  ) {
    this.onCreateOffer = onCreateOffer;
    this.onSetLocalDescription = onSetLocalDescription;
  }

  createDataChannel(): FakeDataChannel {
    return this.dc;
  }

  createOffer(): Promise<RTCSessionDescriptionInit> {
    return this.onCreateOffer();
  }

  async setLocalDescription(desc: RTCSessionDescriptionInit): Promise<void> {
    this.localDescription = desc;
    this.signalingState = desc.type === 'rollback' ? 'stable' : 'have-local-offer';
    if (this.onSetLocalDescription !== undefined) {
      await this.onSetLocalDescription(desc);
    }
  }

  close(): void {
    this.closed = true;
  }
}

afterEach(() => {
  vi.unstubAllGlobals();
});

function dcHeartbeatFrame(slot: number, phoneTs: number): ArrayBuffer {
  const bytes = new Uint8Array(4);
  encodeHeartbeat(bytes, slot, phoneTs);
  return bytes.buffer;
}

function wsHeartbeatFrame(prefixSlot: number, innerSlot: number, phoneTs: number): ArrayBuffer {
  const bytes = new Uint8Array(5);
  bytes[0] = prefixSlot;
  encodeHeartbeat(bytes.subarray(1, 5), innerSlot, phoneTs);
  return bytes.buffer;
}

test('handleBinary accepts matching 5-byte WS heartbeats and ignores mismatched or out-of-range slots', () => {
  const heartbeats: number[] = [];
  const peers = createPeerMap({
    onPacket() {},
    onHeartbeat(slot) {
      heartbeats.push(slot);
    },
    onOffset() {},
    onTier() {},
    onLongTask() {},
    isPrimary: () => true,
    onSdp() {},
    send() {},
  });

  // Out-of-range prefix slot is ignored.
  peers.handleBinary(wsHeartbeatFrame(8, 2, 100));
  expect(heartbeats).toEqual([]);
  expect(peers.mode(2)).toBe('idle');

  // Mismatched prefix slot vs inner heartbeat slot is ignored.
  peers.handleBinary(wsHeartbeatFrame(2, 3, 100));
  expect(heartbeats).toEqual([]);
  expect(peers.mode(2)).toBe('idle');

  // Matching prefix slot and inner heartbeat slot updates mode and triggers callback.
  peers.handleBinary(wsHeartbeatFrame(2, 2, 100));
  expect(heartbeats).toEqual([2]);
  expect(peers.mode(2)).toBe('ws');
});

test('stale offer() rejection does not close a newly reconnected peer or trip onSdp(false)', async () => {
  const pc1Offer = deferred<RTCSessionDescriptionInit>();
  const pc1 = new FakePeerConnection(() => pc1Offer.promise);
  const pc2 = new FakePeerConnection(() => Promise.resolve({ type: 'offer', sdp: VALID_HOST_SDP }));
  const queue = [pc1, pc2];

  vi.stubGlobal(
    'RTCPeerConnection',
    vi.fn(function () {
      const next = queue.shift();
      if (next === undefined) throw new Error('unexpected RTCPeerConnection');
      return next;
    }),
  );

  const sdpResults: boolean[] = [];
  const sent: Array<{ type: string; payload: unknown }> = [];
  const peers = createPeerMap({
    onPacket() {},
    onHeartbeat() {},
    onOffset() {},
    onTier() {},
    onLongTask() {},
    isPrimary: () => true,
    onSdp(ok) {
      sdpResults.push(ok);
    },
    send(message) {
      sent.push(message);
    },
  });

  const offer1 = peers.offer(0, LAN_IP);
  peers.close(0);
  await peers.offer(0, LAN_IP);

  pc1Offer.reject(new DOMException('Peer closed', 'InvalidStateError'));
  await offer1;

  expect(pc1.closed).toBe(true);
  expect(pc2.closed).toBe(false);
  expect(pc2.dc.closed).toBe(false);
  expect(sdpResults).toEqual([true]);
  expect(sent).toEqual([
    {
      type: 'signal:offer',
      payload: { toSlot: 0, sdp: VALID_HOST_SDP },
    },
  ]);
});

test('stale offer munge and late peer callbacks do not affect a replaced slot', async () => {
  const pc1SetLocal = deferred<void>();
  const pc1 = new FakePeerConnection(
    () => Promise.resolve({ type: 'offer', sdp: 'v=0\r\n' }),
    () => pc1SetLocal.promise,
  );
  const pc2 = new FakePeerConnection(() => Promise.resolve({ type: 'offer', sdp: VALID_HOST_SDP }));
  const queue = [pc1, pc2];

  vi.stubGlobal(
    'RTCPeerConnection',
    vi.fn(function () {
      const next = queue.shift();
      if (next === undefined) throw new Error('unexpected RTCPeerConnection');
      return next;
    }),
  );

  const sdpResults: boolean[] = [];
  const heartbeats: number[] = [];
  const sent: Array<{ type: string; payload: unknown }> = [];
  const peers = createPeerMap({
    onPacket() {},
    onHeartbeat(slot) {
      heartbeats.push(slot);
    },
    onOffset() {},
    onTier() {},
    onLongTask() {},
    isPrimary: () => true,
    onSdp(ok) {
      sdpResults.push(ok);
    },
    send(message) {
      sent.push(message);
    },
  });

  const offer1 = peers.offer(0, LAN_IP);
  await Promise.resolve();
  peers.close(0);
  await peers.offer(0, LAN_IP);

  // Stale offer finishes with an unmappable SDP after slot 0 was replaced.
  pc1SetLocal.resolve();
  await offer1;

  // Late ICE candidate and DataChannel message from stale pc1/dc1 must be ignored.
  pc1.onicecandidate?.({
    candidate: {
      candidate: VALID_HOST_CANDIDATE,
      sdpMid: '0',
      sdpMLineIndex: 0,
    },
  } as RTCPeerConnectionIceEvent);
  pc1.dc.onmessage?.({ data: dcHeartbeatFrame(0, 100) } as MessageEvent);

  expect(sdpResults).toEqual([true]);
  expect(heartbeats).toEqual([]);
  expect(peers.mode(0)).toBe('idle');
  expect(sent).toEqual([
    {
      type: 'signal:offer',
      payload: { toSlot: 0, sdp: VALID_HOST_SDP },
    },
  ]);

  // Active pc2/dc2 callbacks still work normally.
  pc2.onicecandidate?.({
    candidate: {
      candidate: VALID_HOST_CANDIDATE,
      sdpMid: '0',
      sdpMLineIndex: 0,
    },
  } as RTCPeerConnectionIceEvent);
  pc2.dc.onmessage?.({ data: dcHeartbeatFrame(0, 200) } as MessageEvent);

  expect(heartbeats).toEqual([0]);
  expect(peers.mode(0)).toBe('dc');
  expect(sent).toHaveLength(2);
  expect(sent[1]?.type).toBe('signal:ice');
});

test('close() detaches dc.onmessage and pc.onicecandidate before closing the peer', async () => {
  const events: string[] = [];
  const pc = new FakePeerConnection(() => Promise.resolve({ type: 'offer', sdp: VALID_HOST_SDP }));
  pc.dc.close = () => {
    events.push(`dc.close:onmessage=${pc.dc.onmessage === null ? 'null' : 'set'}`);
    pc.dc.closed = true;
  };
  pc.close = () => {
    events.push(`pc.close:onicecandidate=${pc.onicecandidate === null ? 'null' : 'set'}`);
    pc.closed = true;
  };

  vi.stubGlobal(
    'RTCPeerConnection',
    vi.fn(function () {
      return pc;
    }),
  );

  const onHeartbeat = vi.fn();
  const send = vi.fn();
  const peers = createPeerMap({
    onPacket() {},
    onHeartbeat,
    onOffset() {},
    onTier() {},
    onLongTask() {},
    isPrimary: () => true,
    onSdp() {},
    send,
  });

  await peers.offer(0, LAN_IP);
  const staleIce = pc.onicecandidate;
  const staleMessage = pc.dc.onmessage;
  expect(staleMessage).not.toBeNull();
  expect(staleIce).not.toBeNull();
  send.mockClear();

  peers.close(0);

  expect(pc.dc.closed).toBe(true);
  expect(pc.closed).toBe(true);
  expect(pc.dc.onmessage).toBeNull();
  expect(pc.onicecandidate).toBeNull();
  expect(peers.mode(0)).toBe('idle');
  expect(events).toEqual([
    'dc.close:onmessage=null',
    'pc.close:onicecandidate=null',
  ]);

  // Late queued events firing through stale handler references must be ignored.
  staleIce?.({
    candidate: {
      candidate: VALID_HOST_CANDIDATE,
      sdpMid: '0',
      sdpMLineIndex: 0,
    },
  } as RTCPeerConnectionIceEvent);
  staleMessage?.({ data: dcHeartbeatFrame(0, 100) } as MessageEvent);
  expect(send).not.toHaveBeenCalled();
  expect(onHeartbeat).not.toHaveBeenCalled();
  expect(peers.mode(0)).toBe('idle');
});
