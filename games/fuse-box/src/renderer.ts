import Phaser from 'phaser';
import { createPhaserArenaGame } from '@shared/engine/scene';
import { PLAYER_COLORS } from '@shared/ui/player-colors';
import { resolveThemeHex } from '@shared/ui/theme-provider';
import {
  GRID_DIR_DX,
  GRID_DIR_DY,
  GRID_TERRAIN,
  gridCellIndex,
  gridReadAuxPayload,
  gridReadAuxTerrain,
} from '@shared/physics/2d';
import {
  FUSE_BOX_CONSTANTS as C,
  FUSE_CELL_PAYLOAD,
  FUSE_FLAG,
  FUSE_HEADER,
  FUSE_PHASE,
  FUSE_PLAYER_OFFSET,
  FUSE_POWERUP,
} from './constants.ts';
import { shrinkTimerText } from './ring-schedule.ts';
import { playerBase, readGridSize } from './state.ts';

const SURFACE_FALLBACK = '#EAE6DF';
const INK_FALLBACK = '#111111';
const PLATE_FALLBACK = '#D6D1C7';
const HAZARD_FALLBACK = '#C88A00';
const BOMB_FALLBACK = '#E10600';
const SPARK_FALLBACK = '#FFE14D';
const READY_FALLBACK = '#00C853';

const PLAYER_HEX = PLAYER_COLORS.map((c) => Number.parseInt(c.slice(1), 16));

export function createFuseBoxRenderer(
  canvas: HTMLCanvasElement,
  readState: () => Float32Array,
  readAux?: () => Uint8Array | null,
): { draw(): void; destroy(): void } {
  const surfaceHex = resolveThemeHex('--bg-surface', SURFACE_FALLBACK);
  const inkHex = resolveThemeHex('--ink-primary', INK_FALLBACK);
  const plateHex = resolveThemeHex('--arena-plate', PLATE_FALLBACK);
  const hazardHex = resolveThemeHex('--accent-hazard', HAZARD_FALLBACK);
  const bombHex = resolveThemeHex('--accent-bomb', BOMB_FALLBACK);
  const sparkHex = resolveThemeHex('--accent-spark', SPARK_FALLBACK);
  const readyHex = resolveThemeHex('--accent-ready', READY_FALLBACK);
  const softHex = 0x8d7b68;
  const closedHex = 0x261d1d;

  let board: Phaser.GameObjects.Graphics | null = null;
  let timerText: Phaser.GameObjects.Text | null = null;
  let lastTimerText = '';
  let gone = false;

  class FuseBoxScene extends Phaser.Scene {
    constructor() {
      super('fuse-box-arena');
    }

    create(): void {
      board = this.add.graphics();
      const surfaceCss = `#${surfaceHex.toString(16).padStart(6, '0')}`;
      timerText = this.add
        .text(10, 8, '', { fontFamily: 'monospace', fontSize: '22px', color: surfaceCss })
        .setDepth(10)
        .setVisible(false);
      if (!gone) draw();
    }
  }

  const game = createPhaserArenaGame(Phaser, {
    canvas,
    scene: FuseBoxScene,
    backgroundColor: SURFACE_FALLBACK,
  });

  function draw(): void {
    const gfx = board;
    if (gfx === null || gone) return;

    const state = readState();
    const aux = readAux?.() ?? null;
    const n = readGridSize(state);
    const cellSize = C.arenaSize / n;
    const tick = state[FUSE_HEADER.tickId] ?? 0;

    gfx.clear();
    gfx.fillStyle(surfaceHex, 1);
    gfx.fillRect(0, 0, C.arenaSize, C.arenaSize);

    // Draw grid floor & terrain
    for (let row = 0; row < n; row += 1) {
      for (let col = 0; col < n; col += 1) {
        const px = col * cellSize;
        const py = row * cellSize;
        const idx = gridCellIndex(col, row, n);
        const terrain = aux !== null ? gridReadAuxTerrain(aux, idx, 2, 0) : GRID_TERRAIN.empty;
        const payload = aux !== null ? gridReadAuxPayload(aux, idx, 2, 0) : 0;

        if (terrain === GRID_TERRAIN.hard) {
          gfx.fillStyle(inkHex, 1);
          gfx.fillRect(px, py, cellSize, cellSize);
          continue;
        }
        if (terrain === GRID_TERRAIN.closedWall) {
          gfx.fillStyle(closedHex, 1);
          gfx.fillRect(px, py, cellSize, cellSize);
          gfx.lineStyle(2, bombHex, 0.9);
          gfx.strokeRect(px + 2, py + 2, cellSize - 4, cellSize - 4);
          continue;
        }

        // Checkerboard lane tint
        gfx.fillStyle((col + row) % 2 === 0 ? surfaceHex : plateHex, 1);
        gfx.fillRect(px, py, cellSize, cellSize);

        if (terrain === GRID_TERRAIN.soft) {
          gfx.fillStyle(softHex, 1);
          gfx.fillRect(px + 2, py + 2, cellSize - 4, cellSize - 4);
          gfx.lineStyle(2, inkHex, 1);
          gfx.strokeRect(px + 2, py + 2, cellSize - 4, cellSize - 4);
        }

        // Ring telegraph
        if ((payload & FUSE_CELL_PAYLOAD.telegraph) !== 0) {
          const pulse = 0.45 + 0.45 * Math.sin(tick * 0.25);
          gfx.lineStyle(3, hazardHex, pulse);
          gfx.strokeRect(px + 3, py + 3, cellSize - 6, cellSize - 6);
        }

        // Power-up
        const pu = (payload & FUSE_CELL_PAYLOAD.powerUpMask) >>> FUSE_CELL_PAYLOAD.powerUpShift;
        if (pu !== FUSE_POWERUP.none) {
          const cx = px + cellSize * 0.5;
          const cy = py + cellSize * 0.5;
          const r = cellSize * 0.26;
          if (pu === FUSE_POWERUP.bomb) {
            gfx.fillStyle(bombHex, 1);
            gfx.fillCircle(cx, cy, r);
          } else if (pu === FUSE_POWERUP.range) {
            gfx.fillStyle(sparkHex, 1);
            gfx.fillRect(cx - r, cy - r, r * 2, r * 2);
          } else {
            gfx.fillStyle(readyHex, 1);
            gfx.fillTriangle(cx, cy - r, cx + r, cy + r, cx - r, cy + r);
          }
          gfx.lineStyle(2, inkHex, 1);
          gfx.strokeRect(cx - r, cy - r, r * 2, r * 2);
        }

        // Active flame
        if ((payload & FUSE_CELL_PAYLOAD.flame) !== 0) {
          gfx.fillStyle(bombHex, 0.9);
          gfx.fillRect(px + 3, py + 3, cellSize - 6, cellSize - 6);
          gfx.fillStyle(sparkHex, 0.95);
          gfx.fillRect(px + cellSize * 0.22, py + cellSize * 0.22, cellSize * 0.56, cellSize * 0.56);
        }
      }
    }

    // Draw bombs from auxState bomb list (smooth positions + fuse pulse ring)
    if (aux !== null) {
      const bombCount = Math.min(C.maxBombs, aux[C.auxBombCountOffset] ?? 0);
      for (let i = 0; i < bombCount; i += 1) {
        const bBase = C.auxBombListOffset + i * C.auxBombStride;
        const owner = aux[bBase] ?? 0;
        const fuseByte = aux[bBase + 1] ?? 255;
        const bx = ((aux[bBase + 2] ?? 128) / 255) * C.arenaSize;
        const by = ((aux[bBase + 3] ?? 128) / 255) * C.arenaSize;
        const ownerColor = PLAYER_HEX[owner % PLAYER_HEX.length] ?? 0xe10600;
        const pulse = 1 + 0.16 * Math.sin((1 - fuseByte / 255) * Math.PI * 10);
        const r = cellSize * 0.3 * pulse;

        gfx.fillStyle(inkHex, 1);
        gfx.fillCircle(bx, by, r);
        gfx.lineStyle(3, ownerColor, 1);
        gfx.strokeCircle(bx, by, r + 2);
        // Fuse spark dot
        gfx.fillStyle(sparkHex, 1);
        gfx.fillCircle(bx + r * 0.45, by - r * 0.45, Math.max(3, cellSize * 0.08));
      }
    }

    // Draw players
    for (let slot = 0; slot < C.maxPlayers; slot += 1) {
      const base = playerBase(slot);
      const flags = (state[base + FUSE_PLAYER_OFFSET.flags] ?? 0) | 0;
      if ((flags & FUSE_FLAG.joined) === 0 || (flags & FUSE_FLAG.alive) === 0) continue;

      const sx = (state[base + FUSE_PLAYER_OFFSET.x] ?? 0) + C.halfArena;
      const sy = (state[base + FUSE_PLAYER_OFFSET.y] ?? 0) + C.halfArena;
      const facing = ((state[base + FUSE_PLAYER_OFFSET.facing] ?? 0) | 0) & 3;
      const color = PLAYER_HEX[slot % PLAYER_HEX.length] ?? 0x111111;
      const r = cellSize * 0.34;

      // Dash streak
      if ((flags & FUSE_FLAG.dashing) !== 0) {
        const dx = GRID_DIR_DX[facing] ?? 0;
        const dy = GRID_DIR_DY[facing] ?? 0;
        gfx.fillStyle(color, 0.35);
        gfx.fillCircle(sx - dx * cellSize * 0.4, sy - dy * cellSize * 0.4, r * 0.85);
        gfx.fillCircle(sx - dx * cellSize * 0.8, sy - dy * cellSize * 0.8, r * 0.65);
      }

      // Player body
      gfx.fillStyle(color, 1);
      gfx.fillCircle(sx, sy, r);
      gfx.lineStyle(3, inkHex, 1);
      gfx.strokeCircle(sx, sy, r);

      // Facing eye/pip
      const fx = sx + (GRID_DIR_DX[facing] ?? 0) * r * 0.55;
      const fy = sy + (GRID_DIR_DY[facing] ?? 0) * r * 0.55;
      gfx.fillStyle(0xffffff, 1);
      gfx.fillCircle(fx, fy, Math.max(3, r * 0.28));

      // Shield bubble
      if ((flags & FUSE_FLAG.shielded) !== 0) {
        gfx.fillStyle(color, 0.25);
        gfx.fillCircle(sx, sy, cellSize * 0.48);
        gfx.lineStyle(3, color, 0.95);
        gfx.strokeCircle(sx, sy, cellSize * 0.48);
      }
    }

    // Small shrink countdown in the top-left corner, active phase only
    if (timerText !== null) {
      const phase = state[FUSE_HEADER.phaseEnum] ?? FUSE_PHASE.countdown;
      const nextIn = state[FUSE_HEADER.nextRingIn] ?? 0;
      if (phase === FUSE_PHASE.active && nextIn > 0) {
        const text = shrinkTimerText(nextIn);
        if (text !== lastTimerText) {
          lastTimerText = text;
          timerText.setText(text);
        }
        timerText.setVisible(true);
      } else {
        timerText.setVisible(false);
      }
    }
  }

  function destroy(): void {
    gone = true;
    board = null;
    timerText = null;
    game.destroy(false, false);
  }

  return { draw, destroy };
}
