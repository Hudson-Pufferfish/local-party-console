import { createEffect, createSignal, type VoidComponent } from 'solid-js';
import { ORDINALS } from '@shared';
import type { PadStatePayload } from '@shared/engine/net';
import { pulseHaptic } from '@shared/ui/haptics';
import { ControllerShell } from '@shared/ui/widgets';
import { FUSE_BOX_CONSTANTS as C } from './constants.ts';
import './controller-view.css';
import { FUSE_BOX_MANIFEST } from './manifest.ts';
import type { FuseControlMessage } from './types.ts';

export interface FuseHudState {
  readonly carry: number;
  readonly maxBombs: number;
  readonly range: number;
  readonly speed: number;
  readonly alive: boolean;
  readonly watching: boolean;
  readonly outRank: number | null;
}

export function createInitialFuseHudState(): FuseHudState {
  return {
    carry: C.startBombs,
    maxBombs: C.startBombs,
    range: C.startRange,
    speed: 0,
    alive: true,
    watching: false,
    outRank: null,
  };
}

export function formatFuseBombDots(carry: number, maxBombs: number): string {
  const max = Math.max(1, Math.min(C.maxBombsPerPlayer, Math.trunc(maxBombs)));
  const avail = Math.max(0, Math.min(max, Math.trunc(carry)));
  return `${'●'.repeat(avail)}${'○'.repeat(max - avail)}`;
}

export function formatFuseAlert(alive: boolean, outRank: number | null, watching = false): string {
  if (watching) return 'WATCHING';
  if (alive) return '';
  if (outRank !== null && outRank >= 1 && outRank <= ORDINALS.length) {
    return `OUT, ${ORDINALS[outRank - 1]}`;
  }
  return 'OUT';
}

function readNum(payload: unknown, key: string): number | null {
  if (typeof payload !== 'object' || payload === null) return null;
  const val = (payload as Record<string, unknown>)[key];
  return typeof val === 'number' && Number.isFinite(val) ? val : null;
}

export function reduceFuseControl(
  prev: FuseHudState,
  message: FuseControlMessage | null,
  slot: number,
): FuseHudState {
  if (message === null) return prev;

  if (message.type === 'fuse:round_start' || message.type === 'fuse:rematch') {
    return {
      carry: C.startBombs,
      maxBombs: C.startBombs,
      range: C.startRange,
      speed: 0,
      alive: true,
      watching: false,
      outRank: null,
    };
  }

  if (message.type === 'fuse:hud') {
    const targetSlot = readNum(message.payload, 'slot');
    if (targetSlot !== slot) return prev;
    const aliveVal = (message.payload as { alive?: unknown })?.alive;
    const alive = typeof aliveVal === 'boolean' ? aliveVal : prev.alive;
    const watchingVal = (message.payload as { watching?: unknown })?.watching;
    const watching = typeof watchingVal === 'boolean' ? watchingVal : prev.watching;
    return {
      carry: readNum(message.payload, 'carry') ?? prev.carry,
      maxBombs: readNum(message.payload, 'maxBombs') ?? prev.maxBombs,
      range: readNum(message.payload, 'range') ?? prev.range,
      speed: readNum(message.payload, 'speed') ?? prev.speed,
      alive,
      watching,
      outRank: alive ? null : (readNum(message.payload, 'place') ?? prev.outRank),
    };
  }

  if (message.type === 'fuse:knockout') {
    const targetSlot = readNum(message.payload, 'slot');
    if (targetSlot !== slot) return prev;
    return {
      ...prev,
      alive: false,
      outRank: readNum(message.payload, 'place') ?? prev.outRank,
    };
  }

  return prev;
}

export const FuseBoxController: VoidComponent<{
  color: string;
  name: string;
  slot: number;
  control: FuseControlMessage | null;
  padState?: PadStatePayload | null;
  onAxes: (x: number, y: number, timeStamp: number) => void;
  onButton: (down: boolean, timeStamp: number, bit?: number) => void;
}> = (props) => {
  const [hud, setHud] = createSignal<FuseHudState>(createInitialFuseHudState());
  let iosHapticLabel: HTMLLabelElement | undefined;

  createEffect(
    () => props.control,
    (message) => {
      if (message === null) return;
      if (message.type === 'fuse:knockout' && readNum(message.payload, 'slot') === props.slot) {
        pulseHaptic(55, iosHapticLabel);
      } else if (message.type === 'fuse:shield' && readNum(message.payload, 'slot') === props.slot) {
        pulseHaptic(25, iosHapticLabel);
      }
      setHud((prev) => reduceFuseControl(prev, message, props.slot));
    },
  );

  const alertText = () => formatFuseAlert(hud().alive, hud().outRank, hud().watching);

  return (
    <>
      <ControllerShell
        color={props.color}
        name={props.name}
        slot={props.slot}
        layout={FUSE_BOX_MANIFEST.controllerLayout}
        padState={props.padState}
        onAxes={props.onAxes}
        onButton={(down, timeStamp, bit) => props.onButton(down, timeStamp, bit)}
        customBoardClass="fuse-board"
        hud={
          <div class="fuse-hud-strip">
            <span class="fuse-bomb-dots">{formatFuseBombDots(hud().carry, hud().maxBombs)}</span>
            <span>RNG {hud().range}</span>
            <span>SPD {hud().speed + 1}</span>
          </div>
        }
        alert={
          alertText() !== '' ? <span class="fuse-alert-pill">{alertText()}</span> : undefined
        }
      />
      <label
        class="fuse-haptic-switch"
        aria-hidden="true"
        ref={(el) => {
          iosHapticLabel = el;
        }}
      >
        <input
          type="checkbox"
          tabindex={-1}
          ref={(el) => {
            el.setAttribute('switch', '');
          }}
        />
      </label>
    </>
  );
};
