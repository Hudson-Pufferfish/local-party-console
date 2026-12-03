import { expect, test } from 'vitest';
import {
  SNAP_REQUEST,
  createSnapshotChannel,
  type ReceivedSnapshot,
  type SnapshotPort,
} from './snapshot-channel.ts';

function createHub(): { open: (name: string) => SnapshotPort; names: string[]; closeCounts: number[] } {
  const ports: Array<SnapshotPort & { name: string; closed: boolean }> = [];
  const names: string[] = [];
  const closeCounts: number[] = [];
  return {
    names,
    closeCounts,
    open(name: string) {
      const index = ports.length;
      names.push(name);
      closeCounts.push(0);
      const port = {
        name,
        closed: false,
        onmessage: null as SnapshotPort['onmessage'],
        postMessage(message: unknown) {
          if (port.closed) throw new Error('posted after close');
          for (const other of ports) {
            if (other !== port && other.name === name && !other.closed) {
              other.onmessage?.({ data: message });
            }
          }
        },
        close() {
          closeCounts[index] += 1;
          if (port.closed) throw new Error('closed more than once');
          port.closed = true;
        },
      };
      ports.push(port);
      return port;
    },
  };
}

test('a late-joining mirror asks for a keyframe, the primary answers, and stale or short frames are dropped', () => {
  const hub = createHub();
  const received: ReceivedSnapshot[] = [];
  let requests = 0;
  const primary = createSnapshotChannel({
    room: 'ABCD',
    snapshotBytes: 8,
    isPrimary: () => true,
    onSnapshot: () => {},
    onRequest: () => {
      requests += 1;
      primary.publish({ epoch: 2, bytes: new ArrayBuffer(8) });
    },
    open: hub.open,
  });
  const mirror = createSnapshotChannel({
    room: 'ABCD',
    snapshotBytes: 8,
    isPrimary: () => false,
    onSnapshot: (snapshot) => received.push(snapshot),
    onRequest: () => {
      throw new Error('a mirror must not answer keyframe requests');
    },
    open: hub.open,
  });
  expect(hub.names).toEqual(['party-snap-ABCD', 'party-snap-ABCD']);

  mirror.request();
  expect(requests).toBe(1);
  expect(received.map((snapshot) => snapshot.epoch)).toEqual([2]);

  primary.publish({ epoch: 1, bytes: new ArrayBuffer(8) });
  primary.publish({ epoch: 3, bytes: new ArrayBuffer(4) });
  primary.publish({ epoch: 3, bytes: new ArrayBuffer(8), auxBytes: new ArrayBuffer(2) });
  expect(received.map((snapshot) => snapshot.epoch)).toEqual([2, 3]);
  expect(received[1]?.auxBytes).toBeInstanceOf(ArrayBuffer);
  expect(() => {
    primary.publish(null as never);
    primary.publish(undefined as never);
    mirror.publish(null as never);
    mirror.publish(undefined as never);
  }).not.toThrow();
  expect(requests).toBe(1);
  expect(received.map((snapshot) => snapshot.epoch)).toEqual([2, 3]);
  expect(SNAP_REQUEST).toBe('snap:request');
});

test('destroy closes the port once, stops callbacks, and makes publish and request no-ops', () => {
  const hub = createHub();
  const received: ReceivedSnapshot[] = [];
  const primary = createSnapshotChannel({
    room: 'ROOM',
    snapshotBytes: 8,
    isPrimary: () => true,
    onSnapshot: () => {},
    onRequest: () => {},
    open: hub.open,
  });
  const mirror = createSnapshotChannel({
    room: 'ROOM',
    snapshotBytes: 8,
    isPrimary: () => false,
    onSnapshot: (snapshot) => received.push(snapshot),
    onRequest: () => {},
    open: hub.open,
  });
  mirror.destroy();
  mirror.destroy();
  expect(hub.closeCounts).toEqual([0, 1]);
  primary.publish({ epoch: 1, bytes: new ArrayBuffer(8) });
  expect(received).toEqual([]);
  expect(() => mirror.request()).not.toThrow();
  primary.destroy();
  expect(hub.closeCounts).toEqual([1, 1]);
  expect(() => primary.publish({ epoch: 2, bytes: new ArrayBuffer(8) })).not.toThrow();
});
