import { expect, test, vi } from 'vitest';
import { WebSocket, type RawData } from 'ws';
import { startRelay } from './index.ts';

interface PlayerEntry {
  index: number;
  connected: boolean;
}

interface TextFrame {
  type: string;
  payload?: {
    index?: number;
    sessionToken?: string;
    phase?: string;
    players?: PlayerEntry[];
  };
}

async function postRoom(port: number): Promise<{ roomId: string; hostToken: string }> {
  const response = await fetch(`http://127.0.0.1:${port}/api/rooms`, { method: 'POST' });
  expect(response.status).toBe(200);
  return response.json() as Promise<{ roomId: string; hostToken: string }>;
}

function connect(port: number, query: string): Promise<WebSocket> {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(`ws://127.0.0.1:${port}/ws?${query}`);
    socket.once('open', () => resolve(socket));
    socket.once('error', reject);
  });
}

function waitForText(socket: WebSocket, type: string): Promise<TextFrame> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off('message', onMessage);
      reject(new Error(`timed out waiting for ${type}`));
    }, 4000);
    const onMessage = (data: RawData, isBinary: boolean) => {
      if (isBinary) return;
      const frame = JSON.parse(data.toString()) as TextFrame;
      if (frame.type !== type) return;
      clearTimeout(timer);
      socket.off('message', onMessage);
      resolve(frame);
    };
    socket.on('message', onMessage);
  });
}

function waitForClose(socket: WebSocket): Promise<{ code: number; reason: string }> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error('timed out waiting for socket close'));
    }, 4000);
    socket.once('close', (code, reason) => {
      clearTimeout(timer);
      resolve({ code, reason: reason.toString() });
    });
  });
}

test('resuming a slot while the old socket is still open emits an AWAY -> LIVE edge and closes the old socket', async () => {
  const relay = await startRelay();
  const sockets: WebSocket[] = [];
  try {
    const created = await postRoom(relay.port);
    const screen = await connect(
      relay.port,
      `room=${created.roomId}&role=screen&hostToken=${created.hostToken}`,
    );
    const oldPhone = await connect(relay.port, `room=${created.roomId}&role=controller`);
    sockets.push(screen, oldPhone);

    const screenJoined = waitForText(screen, 'room:players');
    const oldJoined = waitForText(oldPhone, 'room:joined');
    oldPhone.send(JSON.stringify({ type: 'room:join', payload: { name: 'Ada' } }));
    const joinedFrame = await oldJoined;
    await screenJoined;
    const token = joinedFrame.payload?.sessionToken;
    expect(typeof token).toBe('string');

    const otherPhone = await connect(relay.port, `room=${created.roomId}&role=controller`);
    sockets.push(otherPhone);
    const otherJoined = waitForText(otherPhone, 'room:joined');
    const screenSawOther = waitForText(screen, 'room:players');
    otherPhone.send(JSON.stringify({ type: 'room:join', payload: { name: 'Bea' } }));
    await otherJoined;
    await screenSawOther;

    const states: boolean[] = [];
    screen.on('message', (data, isBinary) => {
      if (isBinary) return;
      const frame = JSON.parse(data.toString()) as TextFrame;
      if (frame.type !== 'room:players') return;
      const slot0 = frame.payload?.players?.find((p) => p.index === 0);
      if (slot0 !== undefined) states.push(slot0.connected);
    });

    const otherStates: boolean[] = [];
    otherPhone.on('message', (data, isBinary) => {
      if (isBinary) return;
      const frame = JSON.parse(data.toString()) as TextFrame;
      if (frame.type !== 'room:players') return;
      const slot0 = frame.payload?.players?.find((p) => p.index === 0);
      if (slot0 !== undefined) otherStates.push(slot0.connected);
    });

    const oldClosed = waitForClose(oldPhone);
    const newPhone = await connect(relay.port, `room=${created.roomId}&role=controller`);
    sockets.push(newPhone);

    const newJoined = waitForText(newPhone, 'room:joined');
    newPhone.send(JSON.stringify({ type: 'room:join', payload: { name: 'Ada', sessionToken: token } }));
    const newJoinedFrame = await newJoined;
    expect(newJoinedFrame.payload?.index).toBe(0);

    const closed = await oldClosed;
    expect(closed.code).toBe(4001);
    expect(closed.reason).toBe('replaced');

    await vi.waitFor(() => {
      expect(states.length).toBeGreaterThanOrEqual(2);
      expect(otherStates.length).toBeGreaterThanOrEqual(1);
    }, { timeout: 4000 });
    expect(states).toEqual([false, true]);
    expect(otherStates).toEqual([true]);
  } finally {
    for (const socket of sockets) socket.close();
    await relay.close();
  }
});

test('resuming a slot mid-match while the old socket is open routes binary input from the new socket', async () => {
  const relay = await startRelay();
  const sockets: WebSocket[] = [];
  try {
    const created = await postRoom(relay.port);
    const screen = await connect(
      relay.port,
      `room=${created.roomId}&role=screen&hostToken=${created.hostToken}`,
    );
    screen.send(JSON.stringify({ type: 'viewport:claim', payload: {} }));

    const oldPhone = await connect(relay.port, `room=${created.roomId}&role=controller`);
    sockets.push(screen, oldPhone);

    const oldJoined = waitForText(oldPhone, 'room:joined');
    oldPhone.send(JSON.stringify({ type: 'room:join', payload: { name: 'Ada' } }));
    const joinedFrame = await oldJoined;
    const token = joinedFrame.payload?.sessionToken;

    const matchNotice = waitForText(oldPhone, 'room:phase');
    screen.send(JSON.stringify({ type: 'room:phase', payload: { phase: 'match' } }));
    await matchNotice;

    const oldClosed = waitForClose(oldPhone);
    const newPhone = await connect(relay.port, `room=${created.roomId}&role=controller`);
    sockets.push(newPhone);

    const newJoined = waitForText(newPhone, 'room:joined');
    newPhone.send(JSON.stringify({ type: 'room:join', payload: { name: 'Ada', sessionToken: token } }));
    const newJoinedFrame = await newJoined;
    expect(newJoinedFrame.payload?.phase).toBe('match');
    await oldClosed;

    const receivedBinary = new Promise<Buffer>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('timed out waiting for binary')), 4000);
      screen.on('message', (data, isBinary) => {
        if (!isBinary) return;
        clearTimeout(timer);
        resolve(Buffer.from(data as Buffer));
      });
    });

    const input = Buffer.alloc(8, 0x2a);
    newPhone.send(input);
    const forwarded = await receivedBinary;
    expect(forwarded.length).toBe(9);
    expect(forwarded[0]).toBe(0);
    expect(forwarded[1]).toBe(0x2a);
  } finally {
    for (const socket of sockets) socket.close();
    await relay.close();
  }
});
