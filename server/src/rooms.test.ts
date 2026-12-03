import { expect, test } from 'vitest';
import { createRoom, createRoomStore, joinRoom, MAX_ROOMS, ROOM_ALPHABET } from './rooms.ts';

const ROOM_ID_PATTERN = /^[ABCDEFGHJKLMNPQRSTUVWXYZ]{4}$/;

test('createRoom generates unique 4-character room IDs from ROOM_ALPHABET', () => {
  const store = createRoomStore();
  const allowed = new Set(ROOM_ALPHABET);
  const seen = new Set<string>();

  for (let i = 0; i < 100; i += 1) {
    const { roomId } = createRoom(store);
    expect(roomId).toHaveLength(4);
    expect(roomId).toMatch(ROOM_ID_PATTERN);
    for (const ch of roomId) {
      expect(allowed.has(ch)).toBe(true);
    }
    seen.add(roomId);
  }

  expect(seen.size).toBe(100);
  expect(store.rooms.size).toBe(100);
});

test('joinRoom accepts A-Z, 0-9, spaces, . _ - names and rejects missing alnum or unsupported characters', () => {
  const store = createRoomStore();
  const { roomId } = createRoom(store);
  const room = store.rooms.get(roomId);
  if (room === undefined) throw new Error('missing room');

  expect(joinRoom(room, '!!!')).toEqual({ kind: 'rejected', reason: 'INVALID_CHARACTERS' });
  expect(joinRoom(room, '---')).toEqual({ kind: 'rejected', reason: 'INVALID_CHARACTERS' });
  expect(joinRoom(room, 'Sơn')).toEqual({ kind: 'rejected', reason: 'UNSUPPORTED_CHARACTERS' });
  expect(joinRoom(room, 'ada-01!')).toEqual({ kind: 'rejected', reason: 'UNSUPPORTED_CHARACTERS' });
  expect(joinRoom(room, 'ada-01').kind).toBe('joined');
  expect(joinRoom(room, 'MR.ROBOT').kind).toBe('joined');
  expect(joinRoom(room, 'Player 1').kind).toBe('joined');
});

test('createRoom throws instead of looping forever when every room id is taken', () => {
  const store = createRoomStore();
  const first = createRoom(store);
  const room = store.rooms.get(first.roomId);
  if (room === undefined) throw new Error('missing room');
  for (const a of ROOM_ALPHABET) {
    for (const b of ROOM_ALPHABET) {
      for (const c of ROOM_ALPHABET) {
        for (const d of ROOM_ALPHABET) store.rooms.set(a + b + c + d, room);
      }
    }
  }
  expect(() => createRoom(store)).toThrow();
}, 10_000);

test('createRoom stops at MAX_ROOMS rooms', () => {
  const store = createRoomStore();
  for (let i = 0; i < MAX_ROOMS; i += 1) createRoom(store);
  expect(store.rooms.size).toBe(MAX_ROOMS);
  expect(() => createRoom(store)).toThrow('room limit reached');
});
