import type { NameRejectReason } from '../participants/name-service.ts';

export interface Envelope {
  type: string;
  roomId: string;
  payload: unknown;
}

export type RoomPhase = 'lobby' | 'match';

export interface RoomPhasePayload {
  phase: RoomPhase;
}

export interface RoomKickPayload {
  index: number;
}

export interface RoomKickedPayload {
  reason: 'kicked';
}

export type RoomRejectReason = NameRejectReason | 'MATCH_IN_PROGRESS';

export interface RoomRejectedPayload {
  reason: RoomRejectReason;
}
