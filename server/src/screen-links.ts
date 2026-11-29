import { qrTarget } from '../../shared/src/sdp/qr-target.ts';

const TEAM_VIEWS = [
  { label: 'Team 1:', view: 'team-1' },
  { label: 'Team 2:', view: 'team-2' },
] as const;
const MIN_BOX_INNER_WIDTH = 58;

export function screenLinkLines(
  host: string,
  port: number,
  roomId: string,
  hostToken: string,
): string[] {
  const title = 'LOCAL PARTY CONSOLE';
  const meta = `[ROOM: ${roomId}] | Host Domain: ${host}`;
  const innerWidth = Math.max(MIN_BOX_INNER_WIDTH, title.length, meta.length);
  const border = '═'.repeat(innerWidth + 4);

  return [
    `╔${border}╗`,
    `║  ${title.padEnd(innerWidth, ' ')}  ║`,
    `║  ${meta.padEnd(innerWidth, ' ')}  ║`,
    `╚${border}╝`,
    '',
    '1. MAIN DISPLAY (TV / Living Room Holistic View)',
    screenUrl(host, port, roomId, hostToken, 'holistic'),
    '',
    '2. LOCAL HOST (Laptop Loopback 127.0.0.1)',
    screenUrl('127.0.0.1', port, roomId, hostToken, 'holistic'),
    '',
    '3. MULTI-SCREEN (Optional Team Monitors: team-1, team-2)',
    ...TEAM_VIEWS.flatMap(({ label, view }) => [
      label,
      screenUrl(host, port, roomId, hostToken, view),
    ]),
    '',
    '4. DIRECT CONTROLLER URL (phone fallback)',
    qrTarget(host, port, encodeURIComponent(roomId)),
    '',
    '👉 COPY ONE OF THE LINKS ABOVE DEPENDING ON YOUR GAME SETUP TO YOUR BROWSER:',
    '   • Standard Living Room / TV: Copy Link #1 (Main Display - Holistic View)',
    '   • Laptop Solo Testing: Copy Link #2 (Local Host)',
    '   • Multi-Monitor / Split-Screen: Copy Team 1 or Team 2 for dedicated monitors',
  ];
}

function screenUrl(
  host: string,
  port: number,
  roomId: string,
  hostToken: string,
  view: string,
): string {
  const query = `room=${encodeURIComponent(roomId)}&view=${encodeURIComponent(view)}&hostToken=${encodeURIComponent(hostToken)}`;
  return `https://${host}:${port}/screen/?${query}`;
}
