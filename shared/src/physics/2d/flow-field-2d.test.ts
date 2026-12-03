import { expect, test } from 'vitest';
import {
  FLOW_DIR_NONE,
  FLOW_DIR_SEED,
  createFlowField2D,
  flowCellCenter,
  flowWorldToCell,
} from './flow-field-2d.ts';

const GRID = { cols: 5, rows: 5, cellSize: 10, halfArena: 25 };
const centerSeed = (cx: number, cy: number): boolean => cx === 2 && cy === 2;

test('flow field routes toward the seed cell, never cuts blocked corners, and only rebuilds when dirty', () => {
  const field = createFlowField2D(GRID, centerSeed);
  expect(flowWorldToCell(-999, GRID.halfArena, GRID.cellSize, GRID.cols)).toBe(0);
  expect(flowWorldToCell(999, GRID.halfArena, GRID.cellSize, GRID.cols)).toBe(4);
  expect(flowCellCenter(2, GRID.halfArena, GRID.cellSize)).toBe(0);

  expect(field.rebuildIfDirty()).toBe(true);
  expect(field.rebuildIfDirty()).toBe(false);
  expect(Array.from(field.cost.slice(0, 5))).toEqual([28, 24, 20, 24, 28]);
  const out = { x: 0, y: 0 };
  field.sample(flowCellCenter(0, 25, 10), flowCellCenter(0, 25, 10), out);
  expect(out.x).toBeCloseTo(Math.SQRT1_2);
  expect(out.y).toBeCloseTo(Math.SQRT1_2);

  field.setBlocked(1, 2, true);
  expect(field.rebuildIfDirty()).toBe(true);
  expect(field.rebuildCount).toBe(2);
  field.sample(flowCellCenter(1, 25, 10), flowCellCenter(1, 25, 10), out);
  expect([out.x, out.y]).toEqual([1, 0]);
  expect(field.isBlocked(-1, 0)).toBe(true);
});

test('walled-off cells are unreachable, debug bytes use seed and none codes, and oversized grids throw', () => {
  const field = createFlowField2D(GRID, centerSeed);
  for (let cx = 0; cx < 5; cx += 1) field.setBlocked(cx, 3, true);
  field.rebuildIfDirty();
  expect(field.isCellUnreachable(0, 4)).toBe(true);
  expect(field.isUnreachable(0, 20)).toBe(true);
  expect(field.isCellUnreachable(0, 0)).toBe(false);

  const aux = new Uint8Array(2 + 25);
  field.writeDebugBytes(aux, 2);
  expect(aux[2 + 12]).toBe(FLOW_DIR_SEED);
  expect(aux[2 + 15]).toBe(FLOW_DIR_NONE);
  expect(aux[2 + 20]).toBe(FLOW_DIR_NONE);

  field.reset();
  expect(field.isCellUnreachable(0, 4)).toBe(false);
  expect(field.rebuildCount).toBe(1);
  expect(() => createFlowField2D({ cols: 300, rows: 300, cellSize: 1, halfArena: 150 }, centerSeed)).toThrow(RangeError);
});
