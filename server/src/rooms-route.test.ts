import { afterEach, expect, test, vi } from 'vitest';
import { buildApp } from './index.ts';
import { createRoom, createRoomStore, MAX_ROOMS } from './rooms.ts';

afterEach(() => {
  vi.useRealTimers();
});

test('POST /api/rooms rate-limits non-loopback IPs after 10 rooms in 5 minutes while loopback and existing rooms keep working', async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'));

  const store = createRoomStore();
  const app = buildApp(store);
  try {
    const clientIp = '192.168.1.42';
    let firstRoomId = '';
    for (let i = 0; i < 10; i += 1) {
      const res = await app.inject({
        method: 'POST',
        url: '/api/rooms',
        remoteAddress: clientIp,
      });
      expect(res.statusCode).toBe(200);
      const body = res.json<{ roomId: string; hostToken: string }>();
      if (i === 0) firstRoomId = body.roomId;
    }

    const blocked = await app.inject({
      method: 'POST',
      url: '/api/rooms',
      remoteAddress: clientIp,
    });
    expect(blocked.statusCode).toBe(429);
    expect(blocked.json()).toEqual({ error: 'RATE_LIMITED' });
    expect(store.rooms.has(firstRoomId)).toBe(true);

    for (const loopbackIp of ['127.0.0.1', '::1', '::ffff:127.0.0.1']) {
      for (let i = 0; i < 12; i += 1) {
        const res = await app.inject({
          method: 'POST',
          url: '/api/rooms',
          remoteAddress: loopbackIp,
        });
        expect(res.statusCode).toBe(200);
      }
    }

    vi.advanceTimersByTime(5 * 60 * 1000 + 1);
    const recovered = await app.inject({
      method: 'POST',
      url: '/api/rooms',
      remoteAddress: clientIp,
    });
    expect(recovered.statusCode).toBe(200);
  } finally {
    await app.close();
  }
});

test('POST /api/rooms returns 503 ROOM_LIMIT when MAX_ROOMS is reached', async () => {
  const store = createRoomStore();
  for (let i = 0; i < MAX_ROOMS; i += 1) createRoom(store);

  const app = buildApp(store);
  try {
    const res = await app.inject({
      method: 'POST',
      url: '/api/rooms',
      remoteAddress: '192.168.1.99',
    });
    expect(res.statusCode).toBe(503);
    expect(res.json()).toEqual({ error: 'ROOM_LIMIT' });
  } finally {
    await app.close();
  }
});
