import type { SimInstance } from '@shared/engine/contracts';
import { decode } from '@shared/engine/net/codec';

const FRAME_BYTES = 9;
const PACKET_BYTES = 8;

export function applyHostFrame(simulation: Pick<SimInstance, 'applyInput'>, frame: Uint8Array): void {
  if (frame.byteLength !== FRAME_BYTES) return;
  const packet = decode(new DataView(frame.buffer, frame.byteOffset + 1, PACKET_BYTES));
  simulation.applyInput(frame[0], packet.buttons, packet.axisX, packet.axisY);
}
