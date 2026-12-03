export const SNAP_REQUEST = 'snap:request';

export interface SnapshotMessage {
  epoch: number;
  bytes: ArrayBuffer;
  auxBytes?: ArrayBuffer;
}

export interface ReceivedSnapshot {
  readonly epoch: number;
  readonly bytes: ArrayBuffer;
  readonly auxBytes: unknown;
}

export interface SnapshotPort {
  onmessage: ((event: { readonly data: unknown }) => void) | null;
  postMessage(message: unknown): void;
  close(): void;
}

export interface SnapshotChannelOptions {
  readonly room: string;
  readonly snapshotBytes: number;
  readonly isPrimary: () => boolean;
  readonly onSnapshot: (snapshot: ReceivedSnapshot) => void;
  readonly onRequest: () => void;
  readonly open?: (name: string) => SnapshotPort;
}

export interface SnapshotChannel {
  publish(message: SnapshotMessage): void;
  request(): void;
  destroy(): void;
}

const REQUEST_MESSAGE = { type: SNAP_REQUEST } as const;

function openBroadcastChannel(name: string): SnapshotPort {
  const Channel = (globalThis as unknown as { BroadcastChannel: new (channelName: string) => SnapshotPort })
    .BroadcastChannel;
  return new Channel(name);
}

/**
 * Open a `party-snap-${room}` BroadcastChannel with late-join keyframe handshake and idempotent teardown.
 */
export function createSnapshotChannel(options: SnapshotChannelOptions): SnapshotChannel {
  const port = (options.open ?? openBroadcastChannel)(`party-snap-${options.room}`);
  let seenEpoch = -1;
  let destroyed = false;

  port.onmessage = (event) => {
    if (destroyed || typeof event.data !== 'object' || event.data === null) return;
    const data = event.data as { type?: unknown; epoch?: unknown; bytes?: unknown; auxBytes?: unknown };
    if (data.type === SNAP_REQUEST) {
      if (options.isPrimary()) options.onRequest();
      return;
    }
    if (options.isPrimary()) return;
    if (typeof data.epoch !== 'number' || !(data.bytes instanceof ArrayBuffer)) return;
    if (data.epoch < seenEpoch || data.bytes.byteLength < options.snapshotBytes) return;
    seenEpoch = data.epoch;
    options.onSnapshot({ epoch: data.epoch, bytes: data.bytes, auxBytes: data.auxBytes });
  };

  return {
    publish(message: SnapshotMessage): void {
      if (destroyed) return;
      port.postMessage(message);
    },
    request(): void {
      if (destroyed) return;
      port.postMessage(REQUEST_MESSAGE);
    },
    destroy(): void {
      if (destroyed) return;
      destroyed = true;
      port.onmessage = null;
      port.close();
    },
  };
}
