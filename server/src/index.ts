import { existsSync, readFileSync } from 'node:fs';
import type { Server as HttpsServer } from 'node:https';
import { networkInterfaces } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import Fastify, { type FastifyInstance } from 'fastify';
import { attachRelay, type RelayOptions } from './relay.ts';
import { createRoom, createRoomStore, type RoomStore } from './rooms.ts';
import { screenLinkLines } from './screen-links.ts';

const CERT_PATH = path.resolve(import.meta.dirname, '../../certs/dev.pem');
const KEY_PATH = path.resolve(import.meta.dirname, '../../certs/dev-key.pem');
const ENV_LOCAL_PATH = path.resolve(import.meta.dirname, '../../.env.local');

export function loadLocalEnv(envPath: string = ENV_LOCAL_PATH): void {
  if (!existsSync(envPath)) return;
  process.loadEnvFile(envPath);
}

export interface RelayHandle {
  port: number;
  close(): Promise<void>;
}

export function isRfc1918(address: string): boolean {
  const parts = address.split('.');
  if (parts.length !== 4) return false;
  const numbers = parts.map((part) => Number(part));
  if (numbers.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return false;
  const a = numbers[0];
  const b = numbers[1];
  if (a === 10) return true;
  if (a === 192 && b === 168) return true;
  if (a === 172 && b !== undefined && b >= 16 && b <= 31) return true;
  return false;
}

export function firstNonInternalIpv4(): string {
  const nets = networkInterfaces();
  for (const list of Object.values(nets)) {
    for (const entry of list ?? []) {
      if (entry.family === 'IPv4' && !entry.internal) return entry.address;
    }
  }
  return '127.0.0.1';
}

const DUCKDNS_SUFFIX = '.duckdns.org';

export function resolvePublicHost(
  env: Readonly<Record<string, string | undefined>> = process.env,
  fallbackHost: () => string = firstNonInternalIpv4,
): string {
  const duckdnsRaw = env.DUCKDNS_DOMAIN?.trim() ?? '';
  if (duckdnsRaw !== '') {
    const base = duckdnsRaw.toLowerCase().endsWith(DUCKDNS_SUFFIX)
      ? duckdnsRaw.slice(0, -DUCKDNS_SUFFIX.length)
      : duckdnsRaw;
    if (base !== '') return `${base}${DUCKDNS_SUFFIX}`;
  }
  const hostDomain = env.HOST_DOMAIN?.trim() ?? '';
  if (hostDomain !== '') return hostDomain;
  return fallbackHost();
}

function listenPort(): number {
  const raw = process.env.PORT;
  if (raw === undefined || raw === '') return 8443;
  const port = Number(raw);
  if (!Number.isInteger(port) || port < 0 || port > 65535) return 8443;
  return port;
}

const ROOM_RATE_WINDOW_MS = 5 * 60 * 1000;
const ROOM_RATE_LIMIT = 10;
const MAX_RATE_LIMIT_IPS = 1024;

function isLoopbackIp(ip: string): boolean {
  return ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1';
}

function addRoutes(app: FastifyInstance, store: RoomStore): void {
  const ipHits = new Map<string, number[]>();

  app.get('/favicon.ico', async (_request, reply) => reply.code(204).send());
  app.post('/api/rooms', async (request, reply) => {
    const ip = request.ip;
    const loopback = isLoopbackIp(ip);
    const now = Date.now();
    let recent: number[] = [];

    if (!loopback) {
      const cutoff = now - ROOM_RATE_WINDOW_MS;
      const existing = ipHits.get(ip);
      recent = existing ? existing.filter((t) => t > cutoff) : [];
      if (recent.length === 0) {
        ipHits.delete(ip);
      } else {
        ipHits.set(ip, recent);
      }
      if (recent.length >= ROOM_RATE_LIMIT) {
        return reply.code(429).send({ error: 'RATE_LIMITED' });
      }
    }

    let created: { roomId: string; hostToken: string };
    try {
      created = createRoom(store);
    } catch {
      return reply.code(503).send({ error: 'ROOM_LIMIT' });
    }

    if (!loopback) {
      if (!ipHits.has(ip) && ipHits.size >= MAX_RATE_LIMIT_IPS) {
        const oldest = ipHits.keys().next().value;
        if (oldest !== undefined) ipHits.delete(oldest);
      }
      recent.push(now);
      ipHits.set(ip, recent);
    }

    return created;
  });
  app.get('/api/host', async (request) => {
    const lanIp = isRfc1918(request.hostname) ? request.hostname : firstNonInternalIpv4();
    const publicHost = resolvePublicHost(process.env, () => lanIp);
    const address = app.server.address();
    const port = typeof address === 'object' && address !== null ? address.port : listenPort();
    return { lanIp, publicHost, port };
  });
}

export function buildApp(store: RoomStore): FastifyInstance {
  const app = Fastify({ logger: false });
  addRoutes(app, store);
  return app;
}

function buildHttpsApp(store: RoomStore): FastifyInstance<HttpsServer> {
  const app = Fastify({
    logger: false,
    https: {
      key: readFileSync(KEY_PATH),
      cert: readFileSync(CERT_PATH),
    },
  });
  addRoutes(app, store);
  return app;
}

export async function startRelay(options?: RelayOptions): Promise<RelayHandle> {
  const store = createRoomStore();
  const app = buildApp(store);
  await app.listen({ port: 0, host: '127.0.0.1' });
  const relay = attachRelay(app.server, store, options);
  const address = app.server.address();
  if (address === null || typeof address === 'string') {
    throw new Error('relay did not bind a TCP port');
  }
  return {
    port: address.port,
    async close() {
      relay.close();
      await app.close();
    },
  };
}

export async function start(): Promise<void> {
  loadLocalEnv();
  if (!existsSync(CERT_PATH) || !existsSync(KEY_PATH)) {
    throw new Error('Refusing to start. Missing certs/dev.pem or certs/dev-key.pem.');
  }
  const store = createRoomStore();
  const app = buildHttpsApp(store);
  const { mountDevFrontends } = await import('./dev-frontends.ts');
  await mountDevFrontends(app);
  await app.listen({ port: listenPort(), host: '0.0.0.0' });
  attachRelay(app.server, store);
  const address = app.server.address();
  const port = typeof address === 'object' && address !== null ? address.port : listenPort();
  const created = createRoom(store);
  const publicHost = resolvePublicHost();
  for (const line of screenLinkLines(publicHost, port, created.roomId, created.hostToken)) {
    console.log(line);
  }
}

function isMainModule(): boolean {
  const entry = process.argv[1];
  return entry !== undefined && import.meta.url === pathToFileURL(entry).href;
}

if (isMainModule()) {
  start().catch((error: unknown) => {
    const message = error instanceof Error ? error.message : 'server failed to start';
    console.error(message);
    process.exit(1);
  });
}
