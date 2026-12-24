import { createEffect, createSignal, onCleanup, untrack, type VoidComponent } from 'solid-js';
import type { PadStatePayload } from '@shared/engine/net';
import { ControllerShell } from '@shared/ui/widgets';
import { clickTaptic, vibrate } from '@shared/ui/haptics';
import { CYBER_CITADEL_CONSTANTS as C } from './constants.ts';
import './controller-view.css';
import { CYBER_CITADEL_MANIFEST } from './manifest.ts';

export interface CyberControlMessage {
  type: string;
  payload: unknown;
}

export interface CyberHudState {
  readonly wave: number;
  readonly downed: boolean;
}

export function createInitialCyberHudState(): CyberHudState {
  return {
    wave: 1,
    downed: false,
  };
}

export function formatCyberReadout(wave: number, downed: boolean, empFlash: boolean): string {
  const safeWave = Math.max(1, Math.min(C.totalWaves, Math.trunc(wave || 1)));
  if (empFlash) return `WAVE ${safeWave}/${C.totalWaves} · SUPER BOMB`;
  if (downed) return `WAVE ${safeWave}/${C.totalWaves} · DOWNED`;
  return `WAVE ${safeWave}/${C.totalWaves}`;
}

export function reduceCyberControl(
  prev: CyberHudState,
  message: CyberControlMessage | null,
  slot: number,
): CyberHudState {
  if (message === null) return prev;
  if (message.type === 'cyber:rematch' || message.type === 'game:mount') {
    return createInitialCyberHudState();
  }
  if (message.type === 'cyber:wave_start') {
    const target = readNum(message.payload, 'targetSlot', -1);
    if (target !== -1 && target !== slot) return prev;
    return {
      wave: readNum(message.payload, 'wave', prev.wave),
      downed: false,
    };
  }
  if (message.type === 'cyber:wave_end') {
    return {
      wave: readNum(message.payload, 'wave', prev.wave),
      downed: false,
    };
  }
  if (message.type === 'cyber:downed') {
    const target = readNum(message.payload, 'slot', -1);
    if (target === slot) {
      return { ...prev, downed: true };
    }
    return prev;
  }
  if (message.type === 'cyber:revived') {
    const target = readNum(message.payload, 'slot', -1);
    if (target === slot) {
      return { ...prev, downed: false };
    }
    return prev;
  }
  return prev;
}

function readNum(payload: unknown, key: string, fallback: number): number {
  if (typeof payload !== 'object' || payload === null) return fallback;
  const val = (payload as Record<string, unknown>)[key];
  return typeof val === 'number' && Number.isFinite(val) ? val : fallback;
}

export const CyberCitadelController: VoidComponent<{
  color: string;
  name: string;
  slot: number;
  control: CyberControlMessage | null;
  padState?: PadStatePayload | null;
  onAxes: (x: number, y: number, timeStamp: number) => void;
  onButton: (down: boolean, timeStamp: number, bit?: number) => void;
}> = (props) => {
  const [hud, setHud] = createSignal<CyberHudState>(
    untrack(() => reduceCyberControl(createInitialCyberHudState(), props.control, props.slot)),
  );
  const [empFlash, setEmpFlash] = createSignal(false);
  let flashTimer: ReturnType<typeof setTimeout> | null = null;
  let tapticRef: HTMLInputElement | undefined;

  function clearFlash(): void {
    if (flashTimer !== null) {
      clearTimeout(flashTimer);
      flashTimer = null;
    }
  }

  onCleanup(clearFlash);

  createEffect(
    () => props.control,
    (message) => {
      if (message === null) return;
      setHud((current) => reduceCyberControl(current, message, props.slot));
      if (message.type === 'cyber:rematch' || message.type === 'game:mount') {
        clearFlash();
        setEmpFlash(false);
        return;
      }
      if (message.type === 'cyber:wave_start') {
        const target = readNum(message.payload, 'targetSlot', -1);
        if (target === -1 || target === props.slot) vibrate(20);
        return;
      }
      if (message.type === 'cyber:downed') {
        const target = readNum(message.payload, 'slot', -1);
        if (target === props.slot) vibrate([40, 30, 40]);
        return;
      }
      if (message.type === 'cyber:revived') {
        const target = readNum(message.payload, 'slot', -1);
        if (target === props.slot) vibrate(25);
        return;
      }
      if (message.type === 'cyber:emp') {
        vibrate([35, 25, 65]);
        clickTaptic(tapticRef);
        clearFlash();
        setEmpFlash(true);
        flashTimer = setTimeout(() => {
          flashTimer = null;
          setEmpFlash(false);
        }, 220);
      }
    },
  );

  return (
    <>
      <input
        ref={tapticRef}
        class="cyber-taptic-switch"
        type="checkbox"
        aria-hidden="true"
        tabindex={-1}
        {...({ switch: '' } as Record<string, string>)}
      />
      <ControllerShell
        color={props.color}
        name={props.name}
        slot={props.slot}
        layout={CYBER_CITADEL_MANIFEST.controllerLayout}
        control={props.control}
        padState={props.padState}
        onAxes={props.onAxes}
        onButton={props.onButton}
        customBoardClass="cyber-board"
        customBoardAttrs={{
          'data-emp-flash': empFlash() ? 'true' : 'false',
        }}
        hud={
          <p class="cyber-readout" data-downed={hud().downed ? 'true' : 'false'}>
            {formatCyberReadout(hud().wave, hud().downed, empFlash())}
          </p>
        }
      />
    </>
  );
};
