import { createEffect, createSignal, untrack, type VoidComponent } from 'solid-js';
import { ControllerShell } from '@shared/ui/widgets';
import { vibrate } from '@shared/ui/haptics';
import { SUMO_DASH_MANIFEST } from './manifest.ts';
import './controller-view.css';

export interface SumoControlMessage {
  type: string;
  payload: unknown;
}

export interface SumoHudState {
  readonly alive: boolean;
  readonly score: number;
}

export function createInitialSumoHudState(): SumoHudState {
  return {
    alive: true,
    score: 0,
  };
}

export function formatSumoReadout(alive: boolean, score: number): string {
  return `${alive ? 'ALIVE' : 'OUT'} · ${score} PTS`;
}

export function reduceSumoControl(
  prev: SumoHudState,
  message: SumoControlMessage | null,
  slot: number,
): SumoHudState {
  if (message === null) return prev;
  if (message.type === 'sumo:rematch') {
    return createInitialSumoHudState();
  }
  if (message.type === 'sumo:state') {
    const scores = readScores(message.payload);
    const mask = readAliveMask(message.payload);
    return {
      alive: mask !== null && slot >= 0 && slot < 8 ? (mask & (1 << slot)) !== 0 : prev.alive,
      score: scores !== null ? (scores[slot] ?? 0) : prev.score,
    };
  }
  if (message.type === 'sumo:round_start') {
    const scores = readScores(message.payload);
    const mask = readAliveMask(message.payload);
    return {
      alive: mask !== null && slot >= 0 && slot < 8 ? (mask & (1 << slot)) !== 0 : true,
      score: scores !== null ? (scores[slot] ?? 0) : prev.score,
    };
  }
  if (message.type === 'sumo:elimination') {
    const index = readIndex(message.payload);
    return index === slot ? { ...prev, alive: false } : prev;
  }
  if (message.type === 'sumo:round_end') {
    const scores = readScores(message.payload);
    return scores !== null ? { ...prev, score: scores[slot] ?? 0 } : prev;
  }
  return prev;
}

export const SumoController: VoidComponent<{
  color: string;
  name: string;
  slot: number;
  control: SumoControlMessage | null;
  onAxes: (x: number, y: number, timeStamp: number) => void;
  onButton: (down: boolean, timeStamp: number, bit?: number) => void;
}> = (props) => {
  const [hud, setHud] = createSignal<SumoHudState>(
    untrack(() => reduceSumoControl(createInitialSumoHudState(), props.control, props.slot)),
  );

  createEffect(() => props.control, (message) => {
    if (message === null) return;
    if (message.type === 'sumo:haptic') {
      buzz(message.payload);
      return;
    }
    setHud((current) => reduceSumoControl(current, message, props.slot));
  });

  return (
    <ControllerShell
      color={props.color}
      name={props.name}
      slot={props.slot}
      layout={SUMO_DASH_MANIFEST.controllerLayout}
      onAxes={props.onAxes}
      onButton={(down, timeStamp, bit) => props.onButton(down, timeStamp, bit)}
      customBoardClass="sumo-board"
      hud={
        <p class="sumo-readout">
          {formatSumoReadout(hud().alive, hud().score)}
        </p>
      }
    />
  );
};

function buzz(payload: unknown): void {
  const intensity = readIntensity(payload);
  if (intensity !== 'heavy' && intensity !== 'out') return;
  vibrate(25);
}

function readIntensity(payload: unknown): string {
  if (typeof payload !== 'object' || payload === null) return '';
  const intensity = (payload as { intensity?: unknown }).intensity;
  return typeof intensity === 'string' ? intensity : '';
}

function readScores(payload: unknown): number[] | null {
  if (typeof payload !== 'object' || payload === null) return null;
  const scores = (payload as { scores?: unknown }).scores;
  if (!Array.isArray(scores)) return null;
  const list = [0, 0, 0, 0, 0, 0, 0, 0];
  for (let index = 0; index < 8; index += 1) {
    const value = scores[index];
    list[index] = typeof value === 'number' && Number.isFinite(value) ? value : 0;
  }
  return list;
}

function readIndex(payload: unknown): number | null {
  if (typeof payload !== 'object' || payload === null) return null;
  const index = (payload as { playerIndex?: unknown }).playerIndex;
  if (typeof index !== 'number' || index < 0 || index > 7) return null;
  return index;
}

function readAliveMask(payload: unknown): number | null {
  if (typeof payload !== 'object' || payload === null) return null;
  const mask = (payload as { aliveMask?: unknown }).aliveMask;
  return typeof mask === 'number' && Number.isFinite(mask) ? (mask | 0) : null;
}
