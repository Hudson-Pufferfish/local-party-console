import type { GridTerrain } from './types.ts';

export function gridPackAux(
  terrain: Uint8Array,
  payload: Uint8Array,
  out: Uint8Array,
  bytesPerCell: 1 | 2 = 2,
  offset = 0,
  count: number = terrain.length,
): void {
  if (bytesPerCell === 1) {
    for (let i = 0; i < count; i += 1) {
      out[offset + i] = ((terrain[i] ?? 0) & 0x03) | (((payload[i] ?? 0) & 0x3f) << 2);
    }
    return;
  }
  for (let i = 0; i < count; i += 1) {
    const base = offset + i * 2;
    out[base] = terrain[i] ?? 0;
    out[base + 1] = payload[i] ?? 0;
  }
}

export function gridUnpackAux(
  aux: Uint8Array,
  outTerrain: Uint8Array,
  outPayload: Uint8Array,
  bytesPerCell: 1 | 2 = 2,
  offset = 0,
  count: number = outTerrain.length,
): void {
  if (bytesPerCell === 1) {
    for (let i = 0; i < count; i += 1) {
      const byte = aux[offset + i] ?? 0;
      outTerrain[i] = byte & 0x03;
      outPayload[i] = (byte >>> 2) & 0x3f;
    }
    return;
  }
  for (let i = 0; i < count; i += 1) {
    const base = offset + i * 2;
    outTerrain[i] = (aux[base] ?? 0) & 0x03;
    outPayload[i] = aux[base + 1] ?? 0;
  }
}

export function gridReadAuxTerrain(
  aux: Uint8Array,
  cellIndex: number,
  bytesPerCell: 1 | 2 = 2,
  offset = 0,
): GridTerrain {
  if (bytesPerCell === 1) {
    return ((aux[offset + cellIndex] ?? 0) & 0x03) as GridTerrain;
  }
  return ((aux[offset + cellIndex * 2] ?? 0) & 0x03) as GridTerrain;
}

export function gridReadAuxPayload(
  aux: Uint8Array,
  cellIndex: number,
  bytesPerCell: 1 | 2 = 2,
  offset = 0,
): number {
  if (bytesPerCell === 1) {
    return ((aux[offset + cellIndex] ?? 0) >>> 2) & 0x3f;
  }
  return aux[offset + cellIndex * 2 + 1] ?? 0;
}
