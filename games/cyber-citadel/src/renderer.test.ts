import { expect, test, vi } from 'vitest';

interface CircleDraw {
  x: number;
  y: number;
  radius: number;
  color: number;
}

const phaserMock = vi.hoisted(() => {
  const circles: CircleDraw[] = [];
  let currentFillColor = 0;

  const mockGraphics = {
    clear: () => {},
    fillStyle: (color: number) => {
      currentFillColor = color;
    },
    lineStyle: () => {},
    fillRect: () => {},
    strokeRect: () => {},
    lineBetween: () => {},
    beginPath: () => {},
    arc: () => {},
    strokePath: () => {},
    fillCircle: (x: number, y: number, radius: number) => {
      circles.push({ x, y, radius, color: currentFillColor });
    },
    strokeCircle: () => {},
    fillTriangle: () => {},
    strokeTriangle: () => {},
  };

  class MockScene {
    add = { graphics: () => mockGraphics };
  }

  class MockGame {
    constructor(config: { scene: new () => MockScene & { create(): void } }) {
      const scene = new config.scene();
      scene.create();
    }
    destroy(): void {}
  }

  return {
    circles,
    reset() {
      circles.length = 0;
      currentFillColor = 0;
    },
    MockScene,
    MockGame,
  };
});

vi.mock('phaser', () => ({
  default: {
    CANVAS: 1,
    Scale: { NONE: 0 },
    Game: phaserMock.MockGame,
    Scene: phaserMock.MockScene,
  },
}));

import {
  AUX_LAYOUT,
  BOSS_WEAK_FLAG,
  CYBER_CITADEL_CONSTANTS as C,
  CYBER_STATE_FLOATS,
  ENEMY_STATE_FLAG,
  ENEMY_TYPE,
} from './constants.ts';
import { CYBER_PALETTE, createCyberCitadelRenderer, worldToScreen } from './renderer.ts';
import { encodeCoordU16 } from './state.ts';

function renderBossFlankMarkers(weakMask: number): CircleDraw[] {
  phaserMock.reset();

  const canvas = { width: 800, height: 800 } as HTMLCanvasElement;
  const arenaPx = 800 - 40;
  const scale = arenaPx / C.arenaSize;
  const expectedRadius = 6 * scale;

  const state = new Float32Array(CYBER_STATE_FLOATS);
  const aux = new Uint8Array(AUX_LAYOUT.AUX_CORE_BYTES);
  const view = new DataView(aux.buffer);

  // Place boss at enemy index 0, world (0, 0)
  view.setUint16(AUX_LAYOUT.ENEMIES_OFFSET, encodeCoordU16(0), true);
  view.setUint16(AUX_LAYOUT.ENEMIES_OFFSET + 2, encodeCoordU16(0), true);
  aux[AUX_LAYOUT.ENEMIES_OFFSET + 4] = 255; // hpPct
  aux[AUX_LAYOUT.ENEMIES_OFFSET + 5] = ENEMY_TYPE.BOSS;
  aux[AUX_LAYOUT.ENEMIES_OFFSET + 6] = ENEMY_STATE_FLAG.ALIVE;
  aux[AUX_LAYOUT.META_BOSS_WEAK_MASK] = weakMask;
  aux[AUX_LAYOUT.META_BOSS_SLOTS] = 1; // enemyIdx + 1
  aux[AUX_LAYOUT.META_BOSS_SLOTS + 1] = weakMask;

  const renderer = createCyberCitadelRenderer(
    canvas,
    () => state,
    () => aux,
  );
  renderer.destroy();

  return phaserMock.circles.filter((c) => Math.abs(c.radius - expectedRadius) < 1e-6);
}

test('renderer palette excludes reserved console yellow #F5C518 and maps world coordinates cleanly', () => {
  for (const hex of Object.values(CYBER_PALETTE)) {
    expect(hex).not.toBe(0xf5c518);
  }
  expect(CYBER_PALETTE.paper).toBe(0xf4f1ea);
  expect(CYBER_PALETTE.ink).toBe(0x111111);

  const center = worldToScreen(0, 0, 400, 400, 1);
  expect(center).toEqual({ x: 400, y: 400 });
  const corner = worldToScreen(-400, 400, 400, 400, 0.5);
  expect(corner).toEqual({ x: 200, y: 600 });
});

test('boss flank marker colors reflect FLANK_A_HIT and FLANK_B_HIT independently', () => {
  const markers = renderBossFlankMarkers(BOSS_WEAK_FLAG.FLANK_A_HIT);
  expect(markers).toHaveLength(2);
  expect(markers[0]!.color).toBe(CYBER_PALETTE.warningRed);
  expect(markers[1]!.color).toBe(CYBER_PALETTE.hazardOrange);
});

test('boss flank marker colors reflect FLANK_B_HIT alone', () => {
  const markers = renderBossFlankMarkers(BOSS_WEAK_FLAG.FLANK_B_HIT);
  expect(markers).toHaveLength(2);
  expect(markers[0]!.color).toBe(CYBER_PALETTE.hazardOrange);
  expect(markers[1]!.color).toBe(CYBER_PALETTE.warningRed);
});

test('boss flank markers are both hazardOrange when no flags are set', () => {
  const markers = renderBossFlankMarkers(0);
  expect(markers).toHaveLength(2);
  expect(markers[0]!.color).toBe(CYBER_PALETTE.hazardOrange);
  expect(markers[1]!.color).toBe(CYBER_PALETTE.hazardOrange);
});

test('boss flank markers are both warningRed when FLANK_A_HIT and FLANK_B_HIT are set', () => {
  const markers = renderBossFlankMarkers(BOSS_WEAK_FLAG.FLANK_A_HIT | BOSS_WEAK_FLAG.FLANK_B_HIT);
  expect(markers).toHaveLength(2);
  expect(markers[0]!.color).toBe(CYBER_PALETTE.warningRed);
  expect(markers[1]!.color).toBe(CYBER_PALETTE.warningRed);
});
