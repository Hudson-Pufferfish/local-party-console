export const FLOW_INF_COST = 0xffff;
export const FLOW_DIR_SEED = 254;
export const FLOW_DIR_NONE = 255;

export interface FlowGrid2D {
  readonly cols: number;
  readonly rows: number;
  readonly cellSize: number;
  readonly halfArena: number;
}

export interface FlowVec2Out {
  x: number;
  y: number;
}

export interface FlowField2D {
  readonly blocked: Uint8Array;
  readonly cost: Uint16Array;
  readonly flowX: Float32Array;
  readonly flowY: Float32Array;
  readonly rebuildCount: number;
  reset(): void;
  setBlocked(cx: number, cy: number, isBlocked: boolean): void;
  isBlocked(cx: number, cy: number): boolean;
  markDirty(): void;
  rebuildIfDirty(): boolean;
  sample(x: number, y: number, out: FlowVec2Out): void;
  isUnreachable(x: number, y: number): boolean;
  isCellUnreachable(cx: number, cy: number): boolean;
  writeDebugBytes(auxState: Uint8Array, offset: number): void;
}

const DIAG_INV = Math.SQRT1_2;

// Deterministic tie-break order: N, E, S, W, NE, SE, SW, NW
const DIR_DX = new Int8Array([0, 1, 0, -1, 1, 1, -1, -1]);
const DIR_DY = new Int8Array([-1, 0, 1, 0, -1, 1, 1, -1]);
const DIR_COST = new Uint8Array([10, 10, 10, 10, 14, 14, 14, 14]);
const DIR_UX = new Float32Array([0, 1, 0, -1, DIAG_INV, DIAG_INV, -DIAG_INV, -DIAG_INV]);
const DIR_UY = new Float32Array([-1, 0, 1, 0, -DIAG_INV, DIAG_INV, DIAG_INV, -DIAG_INV]);

export function flowWorldToCell(
  worldCoord: number,
  halfArena: number,
  cellSize: number,
  cellCount: number,
): number {
  const raw = Math.floor((worldCoord + halfArena) / cellSize);
  if (raw <= 0) return 0;
  if (raw >= cellCount - 1) return cellCount - 1;
  return raw;
}

export function flowCellCenter(cellIndex: number, halfArena: number, cellSize: number): number {
  return -halfArena + (cellIndex + 0.5) * cellSize;
}

/**
 * Zero-allocation grid flow field centered on the world origin. Seed cells get cost 0
 * and point straight at (0, 0); every other open cell points at its cheapest
 * 8-way neighbor (cardinal +10, diagonal +14, no diagonal corner-cutting).
 */
export function createFlowField2D(
  grid: FlowGrid2D,
  isSeedCell: (cx: number, cy: number) => boolean,
): FlowField2D {
  const { cols, rows, cellSize, halfArena } = grid;
  const cells = cols * rows;
  if (!Number.isInteger(cols) || !Number.isInteger(rows) || cols < 1 || rows < 1 || cells > 0x10000) {
    throw new RangeError(`flow field grid must be 1..65536 cells, got ${cols}x${rows}`);
  }
  const blocked = new Uint8Array(cells);
  const cost = new Uint16Array(cells);
  const flowX = new Float32Array(cells);
  const flowY = new Float32Array(cells);
  const dirCode = new Uint8Array(cells);
  const queue = new Uint16Array(cells);
  const inQueue = new Uint8Array(cells);
  const seed = new Uint8Array(cells);

  for (let cy = 0; cy < rows; cy += 1) {
    const rowOff = cy * cols;
    for (let cx = 0; cx < cols; cx += 1) {
      if (isSeedCell(cx, cy)) {
        seed[rowOff + cx] = 1;
      }
    }
  }

  let dirty = true;
  let rebuildCount = 0;

  function reset(): void {
    blocked.fill(0);
    dirty = true;
    rebuildCount = 0;
    rebuildIfDirty();
  }

  function setBlocked(cx: number, cy: number, isBlocked: boolean): void {
    if (cx < 0 || cx >= cols || cy < 0 || cy >= rows) return;
    const idx = cy * cols + cx;
    const next = isBlocked ? 1 : 0;
    if (blocked[idx] !== next) {
      blocked[idx] = next;
      dirty = true;
    }
  }

  function isBlocked(cx: number, cy: number): boolean {
    if (cx < 0 || cx >= cols || cy < 0 || cy >= rows) return true;
    return blocked[cy * cols + cx] === 1;
  }

  function markDirty(): void {
    dirty = true;
  }

  function rebuildIfDirty(): boolean {
    if (!dirty) return false;
    dirty = false;
    rebuildCount += 1;

    cost.fill(FLOW_INF_COST);
    inQueue.fill(0);
    flowX.fill(0);
    flowY.fill(0);
    dirCode.fill(FLOW_DIR_NONE);

    let head = 0;
    let tail = 0;
    let qCount = 0;

    for (let idx = 0; idx < cells; idx += 1) {
      if (seed[idx] === 1 && blocked[idx] === 0) {
        cost[idx] = 0;
        dirCode[idx] = FLOW_DIR_SEED;
        queue[tail] = idx;
        tail = (tail + 1) % cells;
        inQueue[idx] = 1;
        qCount += 1;
      }
    }

    while (qCount > 0) {
      const idx = queue[head]!;
      head = (head + 1) % cells;
      qCount -= 1;
      inQueue[idx] = 0;

      const baseCost = cost[idx]!;
      const cx = idx % cols;
      const cy = (idx - cx) / cols;

      for (let d = 0; d < 8; d += 1) {
        const nx = cx + DIR_DX[d]!;
        const ny = cy + DIR_DY[d]!;
        if (nx < 0 || nx >= cols || ny < 0 || ny >= rows) continue;
        const nIdx = ny * cols + nx;
        if (blocked[nIdx] === 1) continue;
        if (d >= 4) {
          if (blocked[cy * cols + nx] === 1 || blocked[ny * cols + cx] === 1) continue;
        }

        const nextCost = baseCost + DIR_COST[d]!;
        if (nextCost < cost[nIdx]!) {
          cost[nIdx] = nextCost;
          if (inQueue[nIdx] === 0) {
            queue[tail] = nIdx;
            tail = (tail + 1) % cells;
            inQueue[nIdx] = 1;
            qCount += 1;
          }
        }
      }
    }

    for (let cy = 0; cy < rows; cy += 1) {
      const rowOff = cy * cols;
      for (let cx = 0; cx < cols; cx += 1) {
        const idx = rowOff + cx;
        if (blocked[idx] === 1) {
          dirCode[idx] = FLOW_DIR_NONE;
          continue;
        }
        const selfCost = cost[idx]!;
        if (selfCost === 0) {
          dirCode[idx] = FLOW_DIR_SEED;
          const xc = flowCellCenter(cx, halfArena, cellSize);
          const yc = flowCellCenter(cy, halfArena, cellSize);
          const len = Math.hypot(xc, yc);
          if (len > 1e-4) {
            flowX[idx] = -xc / len;
            flowY[idx] = -yc / len;
          }
          continue;
        }
        if (selfCost === FLOW_INF_COST) {
          dirCode[idx] = FLOW_DIR_NONE;
          continue;
        }

        let bestDir = -1;
        let bestCost = selfCost;
        for (let d = 0; d < 8; d += 1) {
          const nx = cx + DIR_DX[d]!;
          const ny = cy + DIR_DY[d]!;
          if (nx < 0 || nx >= cols || ny < 0 || ny >= rows) continue;
          const nIdx = ny * cols + nx;
          if (blocked[nIdx] === 1) continue;
          if (d >= 4) {
            if (blocked[cy * cols + nx] === 1 || blocked[ny * cols + cx] === 1) continue;
          }
          const nCost = cost[nIdx]!;
          if (nCost < bestCost) {
            bestCost = nCost;
            bestDir = d;
          }
        }

        if (bestDir >= 0) {
          flowX[idx] = DIR_UX[bestDir]!;
          flowY[idx] = DIR_UY[bestDir]!;
          dirCode[idx] = bestDir;
        }
      }
    }

    return true;
  }

  function cellIndexAt(x: number, y: number): number {
    const cx = flowWorldToCell(x, halfArena, cellSize, cols);
    const cy = flowWorldToCell(y, halfArena, cellSize, rows);
    return cy * cols + cx;
  }

  function sample(x: number, y: number, out: FlowVec2Out): void {
    const idx = cellIndexAt(x, y);
    out.x = flowX[idx]!;
    out.y = flowY[idx]!;
  }

  function isCellUnreachable(cx: number, cy: number): boolean {
    if (cx < 0 || cx >= cols || cy < 0 || cy >= rows) return true;
    return cost[cy * cols + cx] === FLOW_INF_COST;
  }

  function isUnreachable(x: number, y: number): boolean {
    return cost[cellIndexAt(x, y)] === FLOW_INF_COST;
  }

  function writeDebugBytes(auxState: Uint8Array, offset: number): void {
    if (auxState.byteLength < offset + cells) return;
    auxState.set(dirCode, offset);
  }

  return {
    blocked,
    cost,
    flowX,
    flowY,
    get rebuildCount() {
      return rebuildCount;
    },
    reset,
    setBlocked,
    isBlocked,
    markDirty,
    rebuildIfDirty,
    sample,
    isUnreachable,
    isCellUnreachable,
    writeDebugBytes,
  };
}
