import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test } from 'vitest';
import { CONTROLLER_REV } from '../../shared/src/sdp/qr-target.ts';
import { loadLocalEnv, resolvePublicHost } from './index.ts';
import { screenLinkLines } from './screen-links.ts';

test('formats categorized startup banner with standalone clickable URLs', () => {
  const host = 'living-room.duckdns.org';
  const lines = screenLinkLines(host, 8443, 'ABCD', 'abc');

  const headerLines = lines.slice(0, 4);
  expect(new Set(headerLines.map((line) => line.length)).size).toBe(1);
  expect(headerLines.some((line) => line.includes(`[ROOM: ABCD] | Host Domain: ${host}`))).toBe(true);

  const headings = [
    '1. MAIN DISPLAY (TV / Living Room Holistic View)',
    '2. LOCAL HOST (Laptop Loopback 127.0.0.1)',
    '3. MULTI-SCREEN (Optional Team Monitors: team-1, team-2)',
    '4. DIRECT CONTROLLER URL (phone fallback)',
  ];
  const headingIndices = headings.map((heading) => lines.indexOf(heading));
  expect(headingIndices.every((index) => index > 3)).toBe(true);
  expect(headingIndices).toEqual([...headingIndices].sort((a, b) => a - b));

  const urlLines = lines.filter((line) => line.includes('https://'));
  expect(urlLines).toEqual([
    `https://${host}:8443/screen/?room=ABCD&view=holistic&hostToken=abc`,
    'https://127.0.0.1:8443/screen/?room=ABCD&view=holistic&hostToken=abc',
    `https://${host}:8443/screen/?room=ABCD&view=team-1&hostToken=abc`,
    `https://${host}:8443/screen/?room=ABCD&view=team-2&hostToken=abc`,
    `https://${host}:8443/controller?rev=${CONTROLLER_REV}&room=ABCD`,
  ]);
  expect(urlLines.every((line) => line === line.trim() && !/\s/.test(line))).toBe(true);

  expect(lines[headingIndices[0] + 1]).toBe(urlLines[0]);
  expect(lines[headingIndices[1] + 1]).toBe(urlLines[1]);
  expect(lines[headingIndices[2] + 1]).toBe(urlLines[2]);
  expect(lines[headingIndices[2] + 2]).toBe(urlLines[3]);
  expect(lines[headingIndices[3] + 1]).toBe(urlLines[4]);
});

test('resolves public host with DUCKDNS_DOMAIN > HOST_DOMAIN > LAN IP fallback', () => {
  const lanFallback = (): string => '10.0.0.72';

  expect(
    resolvePublicHost({ DUCKDNS_DOMAIN: '  party-box  ', HOST_DOMAIN: 'custom.local' }, lanFallback),
  ).toBe('party-box.duckdns.org');
  expect(
    resolvePublicHost({ DUCKDNS_DOMAIN: 'party-box.duckdns.org' }, lanFallback),
  ).toBe('party-box.duckdns.org');
  expect(
    resolvePublicHost({ DUCKDNS_DOMAIN: 'party-box.DUCKDNS.ORG' }, lanFallback),
  ).toBe('party-box.duckdns.org');
  expect(
    resolvePublicHost({ DUCKDNS_DOMAIN: '   ', HOST_DOMAIN: '  arcade.local  ' }, lanFallback),
  ).toBe('arcade.local');
  expect(
    resolvePublicHost({ DUCKDNS_DOMAIN: '.duckdns.org', HOST_DOMAIN: 'arcade.local' }, lanFallback),
  ).toBe('arcade.local');
  expect(
    resolvePublicHost({ DUCKDNS_DOMAIN: '', HOST_DOMAIN: '   ' }, lanFallback),
  ).toBe('10.0.0.72');
  expect(
    resolvePublicHost({}, () => '127.0.0.1'),
  ).toBe('127.0.0.1');
});

test('loads .env.local without overwriting existing env vars and ignores missing file', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'lpc-env-'));
  const prevDomain = process.env.DUCKDNS_DOMAIN;
  const prevHost = process.env.HOST_DOMAIN;
  try {
    expect(() => loadLocalEnv(path.join(dir, 'missing.env'))).not.toThrow();

    const envFile = path.join(dir, '.env.local');
    writeFileSync(envFile, '# DuckDNS config\nDUCKDNS_DOMAIN=dorm-party\nHOST_DOMAIN=file.local\n');
    delete process.env.DUCKDNS_DOMAIN;
    process.env.HOST_DOMAIN = 'shell.local';

    loadLocalEnv(envFile);
    expect(process.env.DUCKDNS_DOMAIN).toBe('dorm-party');
    expect(process.env.HOST_DOMAIN).toBe('shell.local');
    expect(resolvePublicHost(process.env, () => '10.0.0.1')).toBe('dorm-party.duckdns.org');
  } finally {
    if (prevDomain === undefined) delete process.env.DUCKDNS_DOMAIN;
    else process.env.DUCKDNS_DOMAIN = prevDomain;
    if (prevHost === undefined) delete process.env.HOST_DOMAIN;
    else process.env.HOST_DOMAIN = prevHost;
    rmSync(dir, { recursive: true, force: true });
  }
});
