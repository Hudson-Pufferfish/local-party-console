import { decode } from '@shared/engine/net/codec';
import { mungeLanSdp } from '@shared/engine/net/sdp';
import { heartbeatSlot } from '@shared/engine/net/sync';
import { replyClock } from './telemetry/clock-reply.ts';

const SLOT_COUNT = 8;

const CHANNEL: RTCDataChannelInit = {
  ordered: false,
  maxRetransmits: 0,
  negotiated: true,
  id: 0,
};

export type TransportMode = 'idle' | 'dc' | 'ws';

export interface PeerHooks {
  onPacket: (
    slot: number,
    seq: number,
    buttons: number,
    axisX: number,
    axisY: number,
    phoneTs: number,
    touchLag: number,
  ) => void;
  onHeartbeat: (slot: number) => void;
  onOffset: (slot: number, theta: number) => void;
  onTier: (slot: number, tier: '60' | '30', lowPower: boolean, cores: number) => void;
  onLongTask: (slot: number, n: number) => void;
  isPrimary: () => boolean;
  onSdp: (ok: boolean) => void;
  send: (message: { type: string; payload: unknown }) => void;
}

interface PeerRecord {
  pc: RTCPeerConnection;
  dc: RTCDataChannel;
  offered: boolean;
}

export interface PeerMap {
  offer(slot: number, lanIp: string): Promise<void>;
  close(slot: number): void;
  handleText(type: string, payload: unknown): void;
  handleBinary(data: ArrayBuffer): void;
  mode(slot: number): TransportMode;
}

export function createPeerMap(hooks: PeerHooks): PeerMap {
  const peers: Array<PeerRecord | null> = [null, null, null, null, null, null, null, null];
  const modes: TransportMode[] = ['idle', 'idle', 'idle', 'idle', 'idle', 'idle', 'idle', 'idle'];

  function ingest(slot: number, view: DataView, mode: TransportMode): void {
    if (!Number.isInteger(slot) || slot < 0 || slot >= SLOT_COUNT) return;
    const idx = slot | 0;
    const packet = decode(view);
    modes[idx] = mode;
    hooks.onPacket(
      idx,
      packet.seq,
      packet.buttons,
      packet.axisX,
      packet.axisY,
      packet.phoneTs,
      packet.touchLag,
    );
  }

  async function offer(slot: number, lanIp: string): Promise<void> {
    if (slot < 0 || slot >= SLOT_COUNT || peers[slot] !== null) return;
    const pc = new RTCPeerConnection({ iceServers: [] });
    const dc = pc.createDataChannel('input', CHANNEL);
    dc.binaryType = 'arraybuffer';
    const record: PeerRecord = { pc, dc, offered: false };
    peers[slot] = record;
    dc.onmessage = (event) => {
      if (peers[slot] !== record) return;
      const data = event.data;
      if (!(data instanceof ArrayBuffer)) return;
      if (data.byteLength === 4) {
        const parsed = heartbeatSlot(new Uint8Array(data));
        if (parsed === null || parsed !== slot) return;
        modes[slot] = 'dc';
        hooks.onHeartbeat(slot);
        return;
      }
      if (data.byteLength !== 8) return;
      ingest(slot, new DataView(data), 'dc');
    };
    pc.onicecandidate = (event) => {
      if (peers[slot] !== record) return;
      if (event.candidate === null || event.candidate.candidate === '') return;
      const raw = event.candidate.candidate;
      const line = raw.startsWith('a=') ? raw : `a=${raw}`;
      const munged = mungeLanSdp(`${line}\r\n`, lanIp);
      if (!munged.ok) return;
      const candidate = munged.sdp.trim().replace(/^a=/, '');
      hooks.send({
        type: 'signal:ice',
        payload: {
          slot,
          candidate: {
            candidate,
            sdpMid: event.candidate.sdpMid,
            sdpMLineIndex: event.candidate.sdpMLineIndex,
          },
        },
      });
    };
    try {
      const created = await pc.createOffer();
      if (peers[slot] !== record) return;
      await pc.setLocalDescription(created);
      if (peers[slot] !== record) return;
      await waitForIce(pc);
      if (peers[slot] !== record) return;
      const current = pc.localDescription?.sdp ?? created.sdp ?? '';
      const munged = mungeLanSdp(current, lanIp);
      hooks.onSdp(munged.ok);
      if (munged.ok && munged.sdp !== current) {
        if (pc.signalingState === 'have-local-offer') {
          await pc.setLocalDescription({ type: 'rollback' });
        }
        if (peers[slot] !== record) return;
        await pc.setLocalDescription({ type: 'offer', sdp: munged.sdp });
      }
      if (peers[slot] !== record) return;
      record.offered = true;
      hooks.send({
        type: 'signal:offer',
        payload: { toSlot: slot, sdp: munged.sdp },
      });
    } catch {
      if (peers[slot] !== record) return;
      hooks.onSdp(false);
      close(slot);
    }
  }

  function close(slot: number): void {
    if (!Number.isInteger(slot) || slot < 0 || slot >= SLOT_COUNT) return;
    modes[slot] = 'idle';
    const record = peers[slot];
    if (record === undefined || record === null) return;
    peers[slot] = null;
    record.dc.onmessage = null;
    record.pc.onicecandidate = null;
    record.dc.close();
    record.pc.close();
  }

  function handleText(type: string, payload: unknown): void {
    if (type === 'clock:sync') {
      const reply = replyClock(payload, performance.now(), hooks.isPrimary());
      if (reply === null) return;
      hooks.send({ type: 'clock:sample', payload: reply });
      return;
    }
    if (type === 'clock:offset') {
      const offset = readOffset(payload);
      if (offset === null) return;
      hooks.onOffset(offset.slot, offset.theta);
      return;
    }
    if (type === 'phone:tier') {
      const tier = readTier(payload);
      if (tier === null) return;
      hooks.onTier(tier.slot, tier.tier, tier.lowPower, tier.cores);
      return;
    }
    if (type === 'phone:longtask') {
      const task = readLongTask(payload);
      if (task === null) return;
      hooks.onLongTask(task.slot, task.n);
      return;
    }
    if (type === 'signal:offer') return;
    const slot = readSlot(payload);
    if (slot === null) return;
    const record = peers[slot];
    if (record === undefined || record === null || !record.offered) return;
    if (type === 'signal:answer') {
      const sdp = readSdp(payload);
      if (sdp === null) return;
      void record.pc.setRemoteDescription({ type: 'answer', sdp });
      return;
    }
    if (type === 'signal:ice') {
      const candidate = readCandidate(payload);
      if (candidate === null) return;
      void record.pc.addIceCandidate(candidate);
    }
  }

  function handleBinary(data: ArrayBuffer): void {
    if (data.byteLength === 5) {
      const bytes = new Uint8Array(data);
      const raw = bytes[0];
      if (raw === undefined || raw < 0 || raw >= SLOT_COUNT) return;
      const idx = raw | 0;
      const parsed = heartbeatSlot(bytes.subarray(1, 5));
      if (parsed === null || parsed !== idx) return;
      modes[idx] = 'ws';
      hooks.onHeartbeat(idx);
      return;
    }
    if (data.byteLength !== 9) return;
    const slot = new DataView(data).getUint8(0);
    ingest(slot, new DataView(data, 1, 8), 'ws');
  }

  return {
    offer,
    close,
    handleText,
    handleBinary,
    mode(slot: number): TransportMode {
      return modes[slot] ?? 'idle';
    },
  };
}

function waitForIce(pc: RTCPeerConnection): Promise<void> {
  if (pc.iceGatheringState === 'complete') return Promise.resolve();
  return new Promise((resolve) => {
    const finish = (): void => {
      window.clearTimeout(timer);
      pc.removeEventListener('icegatheringstatechange', onChange);
      resolve();
    };
    const onChange = (): void => {
      if (pc.iceGatheringState === 'complete') finish();
    };
    const timer = window.setTimeout(finish, 1500);
    pc.addEventListener('icegatheringstatechange', onChange);
  });
}

function readOffset(payload: unknown): { slot: number; theta: number } | null {
  if (typeof payload !== 'object' || payload === null) return null;
  const row = payload as { slot?: unknown; theta?: unknown };
  if (typeof row.slot !== 'number' || row.slot < 0 || row.slot > 7) return null;
  if (typeof row.theta !== 'number' || !Number.isFinite(row.theta)) return null;
  return { slot: row.slot, theta: row.theta };
}

function readTier(payload: unknown): {
  slot: number;
  tier: '60' | '30';
  lowPower: boolean;
  cores: number;
} | null {
  if (typeof payload !== 'object' || payload === null) return null;
  const row = payload as { slot?: unknown; tier?: unknown; lowPower?: unknown; cores?: unknown };
  if (typeof row.slot !== 'number' || row.slot < 0 || row.slot > 7) return null;
  if (row.tier !== '60' && row.tier !== '30') return null;
  if (typeof row.lowPower !== 'boolean' || typeof row.cores !== 'number' || !Number.isFinite(row.cores)) return null;
  return { slot: row.slot, tier: row.tier, lowPower: row.lowPower, cores: row.cores };
}

function readLongTask(payload: unknown): { slot: number; n: number } | null {
  if (typeof payload !== 'object' || payload === null) return null;
  const row = payload as { slot?: unknown; n?: unknown };
  if (typeof row.slot !== 'number' || row.slot < 0 || row.slot > 7) return null;
  if (typeof row.n !== 'number' || !Number.isFinite(row.n)) return null;
  return { slot: row.slot, n: row.n };
}

function readSlot(payload: unknown): number | null {
  if (typeof payload !== 'object' || payload === null) return null;
  const record = payload as { slot?: unknown; toSlot?: unknown };
  const value = typeof record.slot === 'number' ? record.slot : record.toSlot;
  if (typeof value !== 'number' || value < 0 || value > 7) return null;
  return value;
}

function readSdp(payload: unknown): string | null {
  if (typeof payload !== 'object' || payload === null) return null;
  const sdp = (payload as { sdp?: unknown }).sdp;
  return typeof sdp === 'string' && sdp !== '' ? sdp : null;
}

function readCandidate(payload: unknown): RTCIceCandidateInit | null {
  if (typeof payload !== 'object' || payload === null) return null;
  const candidate = (payload as { candidate?: unknown }).candidate;
  if (typeof candidate !== 'object' || candidate === null) return null;
  const record = candidate as { candidate?: unknown; sdpMid?: unknown; sdpMLineIndex?: unknown };
  if (typeof record.candidate !== 'string') return null;
  return {
    candidate: record.candidate,
    sdpMid: typeof record.sdpMid === 'string' ? record.sdpMid : null,
    sdpMLineIndex: typeof record.sdpMLineIndex === 'number' ? record.sdpMLineIndex : null,
  };
}
