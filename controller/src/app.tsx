import { createEffect, createSignal, Show, type VoidComponent } from 'solid-js';
import { MAX_PLAYER_NAME_LENGTH, normalizeName } from '@shared';
import type { OrientationPreference } from '@shared/platform/touch';
import { classifyPower, rfc3550Jitter } from '@shared/engine/diagnostics';
import { CONTROLLER_REV } from '@shared/engine/net/sdp';
import { tierFor } from '@shared/engine/net/sync';
import { playerStyleVars } from '@shared/ui/theme-provider';
import {
  PAD_STATE_TYPE,
  parsePadStatePayload,
  type PadStatePayload,
  type RoomPhase,
} from '@shared/engine/net';
import {
  ArcadeButton,
  GameCard,
  HudModal,
  PlayerBadge,
  SwipeZone,
  VirtualJoystick,
} from '@shared/ui';
import { ControllerStage } from './controller-stage.tsx';
import {
  OrientationToggle,
  canCycleOrientation,
  readStoredOrientationPref,
  stagePref,
  writeStoredOrientationPref,
} from './orientation-toggle.tsx';
import {
  connectPhone,
  joinNotice,
  LINK_DOWN_NOTICE,
  prepareJoinName,
  rejectNotice,
  storedName,
  storeSeq,
  storedToken,
  type PhoneLink,
  type SendResult,
} from './peer.ts';
import { JoinButton } from './join-button.tsx';
import { PreflightStrip } from './preflight-strip.tsx';
import { QuitButton, canQuitController } from './quit-button.tsx';
import {
  controllerSupportedOrientations,
  controllerView,
  loadControllerView,
  localTheme,
  type ControllerControl,
  type ControllerViewProps,
  type ThemeVars,
} from './register-games.ts';
import { lastSentSeq, readSendClock, sendAxes, sendButton, setSendClock } from './send-input.ts';

const room = typeof location === 'undefined' ? '' : (new URLSearchParams(location.search).get('room') ?? '');

export interface JoinAttemptOptions {
  readonly rawName: string;
  readonly joined: boolean;
  readonly link: PhoneLink | undefined;
  readonly token: string | null;
  readonly activeIsInput: boolean;
  readonly blurActive: () => void;
  readonly resetScroll: () => void;
  readonly setName: (next: string) => void;
  readonly setNotice: (next: string) => void;
  readonly setPending: (next: boolean) => void;
  readonly scheduleTimeout: (fn: () => void, ms: number) => void;
  readonly isJoined: () => boolean;
}

export function submitJoinAttempt(options: JoinAttemptOptions): SendResult | 'missing' | 'invalid' {
  if (options.joined) return 'invalid';
  const prepared = prepareJoinName(options.rawName);
  if (!prepared.ok) {
    options.setNotice(prepared.notice);
    return 'invalid';
  }
  options.setName(prepared.name);
  if (options.activeIsInput) {
    options.blurActive();
  } else {
    options.blurActive();
    options.resetScroll();
  }
  const current = options.link;
  current?.reconnect();
  const payload: { name: string; sessionToken?: string } = {
    name: prepared.name,
  };
  if (options.token !== null) payload.sessionToken = options.token;
  const result = current === undefined ? 'missing' : current.sendText({ type: 'room:join', payload });
  options.setPending(true);
  options.setNotice(joinNotice(result));
  options.scheduleTimeout(() => {
    if (!options.isJoined()) options.setNotice(LINK_DOWN_NOTICE);
  }, 2000);
  return result;
}

export interface AutoResumeOptions {
  readonly token: string | null;
  readonly storedName: string | null;
  readonly link: PhoneLink | undefined;
  readonly setName: (next: string) => void;
  readonly setNotice: (next: string) => void;
  readonly setPending: (next: boolean) => void;
  readonly scheduleTimeout: (fn: () => void, ms: number) => void;
  readonly isJoined: () => boolean;
}

export function attemptAutoResume(
  options: AutoResumeOptions,
): SendResult | 'missing' | 'skipped' {
  if (options.token === null || options.token === '') return 'skipped';
  const normalized = options.storedName === null ? '' : normalizeName(options.storedName);
  if (normalized !== '') options.setName(normalized);
  const current = options.link;
  current?.reconnect();
  const payload = {
    name: normalized,
    sessionToken: options.token,
  };
  const result = current === undefined ? 'missing' : current.sendText({ type: 'room:join', payload });
  options.setPending(true);
  options.setNotice(joinNotice(result));
  options.scheduleTimeout(() => {
    if (!options.isJoined()) options.setNotice(LINK_DOWN_NOTICE);
  }, 2000);
  return result;
}

function resetViewportScroll(): void {
  if (window.scrollX !== 0 || window.scrollY !== 0) {
    window.scrollTo(0, 0);
  }
}

export interface WakeLockSentinelLike {
  readonly released: boolean;
  release: () => Promise<void>;
}

export interface WakeLockApi {
  request: (type: 'screen') => Promise<WakeLockSentinelLike>;
}

export interface WakeLockDocument {
  readonly visibilityState: DocumentVisibilityState;
  addEventListener: (
    type: 'pointerdown',
    listener: () => void,
    options?: AddEventListenerOptions,
  ) => void;
  removeEventListener: (type: 'pointerdown', listener: () => void) => void;
}

/**
 * Acquires a screen wake lock on pointerdown and reacquires it after the browser
 * releases it on page hide, cleaning up the listener and sentinel on unmount.
 */
export function attachWakeLock(
  doc: WakeLockDocument = document,
  getWakeLock: () => WakeLockApi | undefined = () => navigator.wakeLock,
): () => void {
  let wakeSentinel: WakeLockSentinelLike | null = null;
  let wakePending = false;
  let disposed = false;

  const wake = (): void => {
    if (disposed || doc.visibilityState !== 'visible') return;
    const locks = getWakeLock();
    if (locks === undefined) return;
    if (wakePending || (wakeSentinel !== null && !wakeSentinel.released)) return;
    wakePending = true;
    void locks.request('screen').then(
      (sentinel) => {
        wakePending = false;
        if (disposed) {
          void sentinel.release().catch(() => undefined);
          return;
        }
        wakeSentinel = sentinel;
      },
      () => {
        wakePending = false;
      },
    );
  };

  doc.addEventListener('pointerdown', wake, { passive: true });
  return () => {
    disposed = true;
    doc.removeEventListener('pointerdown', wake);
    const held = wakeSentinel;
    wakeSentinel = null;
    void held?.release().catch(() => undefined);
  };
}

export const App: VoidComponent = () => {
  const [name, setName] = createSignal('');
  const [joined, setJoined] = createSignal(false);
  const [slot, setSlot] = createSignal(-1);
  const [color, setColor] = createSignal('var(--theme-yellow)');
  const [notice, setNotice] = createSignal('');
  const [power, setPower] = createSignal<'ok' | 'low-power'>('ok');
  const [powerReady, setPowerReady] = createSignal(false);
  const [cores, setCores] = createSignal(-1);
  const [layoutPref, setLayoutPref] = createSignal<OrientationPreference>(
    readStoredOrientationPref(),
  );
  const [orientationOk, setOrientationOk] = createSignal(true);
  const [rttMs, setRttMs] = createSignal<number | null>(null);
  const [jitterMs, setJitterMs] = createSignal<number | null>(null);
  const [modal, setModal] = createSignal(false);
  const [gameId, setGameId] = createSignal('');
  const [phase, setPhase] = createSignal<RoomPhase>('lobby');
  const [theme, setTheme] = createSignal<ThemeVars>({});
  const [control, setControl] = createSignal<ControllerControl | null>(null);
  const [padState, setPadState] = createSignal<PadStatePayload | null>(null);
  const [loadedView, setLoadedView] = createSignal<VoidComponent<ControllerViewProps> | null>(null);
  let link: PhoneLink | undefined;
  let knownSlot = -1;
  let joinPending = false;
  let joinTimer = 0;
  let viewLoadNonce = 0;

  createEffect(
    () => undefined,
    () => {
      if (room === '') {
        setNotice('NO ROOM CODE — SCAN QR CODE TO JOIN');
        return;
      }
      let raf = 0;
      let knownPower: 'ok' | 'low-power' = 'ok';
      let knownCores = 0;
      let probeDone = false;
      const publishTier = (): void => {
        const tier = tierFor({ power: knownPower, cores: knownCores });
        const clock = readSendClock();
        setSendClock({
          slot: knownSlot < 0 ? clock.slot : knownSlot,
          offsetMs: clock.offsetMs,
          tier,
        });
        if (!probeDone || knownSlot < 0 || link === undefined) return;
        link.sendText({
          type: 'phone:tier',
          payload: {
            slot: knownSlot,
            tier,
            lowPower: knownPower === 'low-power',
            cores: knownCores,
          },
        });
      };
      let samples = 0;
      let firstSent = 0;
      let firstRecv = 0;
      const deltas = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
      let count = 0;
      let last = 0;
      const frame = (now: number): void => {
        if (last !== 0 && count < 10) {
          deltas[count] = now - last;
          count += 1;
        }
        last = now;
        if (count >= 10) {
          knownPower = classifyPower(deltas);
          knownCores = navigator.hardwareConcurrency;
          probeDone = true;
          setPower(knownPower);
          setCores(knownCores);
          setPowerReady(true);
          publishTier();
          return;
        }
        raf = window.requestAnimationFrame(frame);
      };
      raf = window.requestAnimationFrame(frame);
      const persist = (): void => {
        if (document.visibilityState !== 'hidden') return;
        const seq = lastSentSeq();
        if (seq >= 0) storeSeq(room, seq);
      };
      document.addEventListener('visibilitychange', persist);
      // The browser releases a screen wake lock whenever the page is hidden,
      // so take it again on the next tap after the player comes back.
      const detachWakeLock = attachWakeLock();
      link = connectPhone(room, {
        onJoined: (next) => {
          joinPending = false;
          window.clearTimeout(joinTimer);
          setJoined(true);
          setPhase(next.phase);
          knownSlot = next.index;
          setSlot(next.index);
          setColor(next.color);
          publishTier();
          if (next.name !== '') setName(normalizeName(next.name));
          setNotice('');
        },
        onFull: () => {
          joinPending = false;
          window.clearTimeout(joinTimer);
          setNotice('CANNOT JOIN, ROOM IS ALREADY FULL (8 PLAYERS)');
        },
        onRejected: (reason) => {
          joinPending = false;
          window.clearTimeout(joinTimer);
          setNotice(rejectNotice(reason));
        },
        onKicked: () => {
          joinPending = false;
          window.clearTimeout(joinTimer);
          knownSlot = -1;
          setJoined(false);
          setSlot(-1);
          setColor('var(--theme-yellow)');
          setGameId('');
          setPhase('lobby');
          setTheme({});
          setControl(null);
          setPadState(null);
          setNotice('TYPE YOUR NAME AND TAP JOIN');
        },
        onMount: (id) => {
          if (!joined()) return;
          setPadState(null);
          setTheme(localTheme(id));
          setGameId(id);
          window.scrollTo(0, 0);
        },
        onUnmount: () => {
          setGameId('');
          setTheme({});
          setControl(null);
          setPadState(null);
        },
        onPhase: (nextPhase) => {
          setPhase(nextPhase);
          if (nextPhase !== 'lobby') return;
          setGameId('');
          setTheme({});
          setControl(null);
          setPadState(null);
        },
        onControl: (type, payload) => {
          if (type === PAD_STATE_TYPE) {
            const parsed = parsePadStatePayload(payload);
            if (parsed !== null && parsed.slot === knownSlot) {
              setPadState(parsed);
              setControl({ type, payload });
            }
            return;
          }
          setControl({ type, payload });
        },
        onPong: (sent, received) => {
          if (samples === 0) {
            firstSent = sent;
            firstRecv = received;
            setRttMs(received - sent);
            samples = 1;
            return;
          }
          if (samples >= 2) return;
          let aSent = firstSent;
          let aRecv = firstRecv;
          let bSent = sent;
          let bRecv = received;
          if (sent < firstSent) {
            aSent = sent;
            aRecv = received;
            bSent = firstSent;
            bRecv = firstRecv;
          }
          setJitterMs(rfc3550Jitter(aSent, aRecv, bSent, bRecv));
          setRttMs(bRecv - bSent);
          samples = 2;
        },
        onLink: (up) => {
          if (!up) setNotice(LINK_DOWN_NOTICE);
          else if (!joinPending) {
            setNotice((current) => (current === LINK_DOWN_NOTICE ? '' : current));
          }
        },
      });
      attemptAutoResume({
        token: storedToken(room),
        storedName: storedName(room),
        link,
        setName,
        setNotice,
        setPending: (next) => {
          joinPending = next;
        },
        scheduleTimeout: (fn, ms) => {
          window.clearTimeout(joinTimer);
          joinTimer = window.setTimeout(fn, ms);
        },
        isJoined: joined,
      });
      return () => {
        window.clearTimeout(joinTimer);
        window.cancelAnimationFrame(raf);
        document.removeEventListener('visibilitychange', persist);
        detachWakeLock();
        const seq = lastSentSeq();
        if (seq >= 0) storeSeq(room, seq);
        link?.close();
      };
    },
  );

  createEffect(
    () => ({ isJoined: joined(), id: gameId() }),
    ({ isJoined, id }) => {
      viewLoadNonce += 1;
      const nonce = viewLoadNonce;
      if (!isJoined || id === '') {
        setLoadedView(() => null);
        return;
      }
      const cached = controllerView(id);
      if (cached !== null) {
        setLoadedView(() => cached);
        return;
      }
      setLoadedView(() => null);
      void loadControllerView(id).then(
        (View) => {
          if (nonce !== viewLoadNonce || !joined() || gameId() !== id) return;
          setLoadedView(() => View);
        },
        () => {
          if (nonce !== viewLoadNonce) return;
          setNotice('COULD NOT LOAD CONTROLLER — RETRY');
        },
      );
    },
  );

  const view = (): VoidComponent<ControllerViewProps> | null => {
    if (!joined() || gameId() === '') return null;
    return loadedView();
  };

  const supportedOrientations = () => {
    if (!joined()) return undefined;
    const id = gameId();
    return id === '' ? undefined : controllerSupportedOrientations(id);
  };

  function onOrientationChange(next: OrientationPreference): void {
    if (!joined() || !canCycleOrientation(supportedOrientations())) return;
    setLayoutPref(next);
    writeStoredOrientationPref(next);
  }

  function onQuit(): void {
    if (!canQuitController(joined(), phase())) return;
    joinPending = false;
    window.clearTimeout(joinTimer);
    knownSlot = -1;
    link?.leave();
    setJoined(false);
    setSlot(-1);
    setColor('var(--theme-yellow)');
    setGameId('');
    setPhase('lobby');
    setTheme({});
    setControl(null);
    setPadState(null);
    setNotice('');
    window.scrollTo(0, 0);
  }

  function onJoin(): void {
    if (joined()) return;
    const active = document.activeElement;
    const activeIsInput = active instanceof HTMLInputElement;
    submitJoinAttempt({
      rawName: name(),
      joined: joined(),
      link,
      token: storedToken(room),
      activeIsInput,
      blurActive: () => {
        if (active instanceof HTMLElement && active !== document.body) active.blur();
      },
      resetScroll: resetViewportScroll,
      setName,
      setNotice,
      setPending: (next) => {
        joinPending = next;
      },
      scheduleTimeout: (fn, ms) => {
        window.clearTimeout(joinTimer);
        joinTimer = window.setTimeout(fn, ms);
      },
      isJoined: joined,
    });
  }

  const shellStyle = (): ThemeVars => {
    if (!joined() || slot() < 0) return theme();
    return { ...theme(), ...playerStyleVars(slot(), color()) };
  };

  return (
    <ControllerStage
      pref={stagePref(joined(), layoutPref())}
      supportedOrientations={supportedOrientations()}
      joined={joined()}
      style={shellStyle()}
      onResolved={(resolved) => setOrientationOk(resolved.supported)}
    >
      <div class="top-bar">
        <header class="mast">
          <Show when={joined() && canCycleOrientation(supportedOrientations())}>
            <OrientationToggle
              value={layoutPref()}
              supportedOrientations={supportedOrientations()}
              onChange={onOrientationChange}
            />
          </Show>
          <p class="room-code">
            {room === '' ? '----' : room}
            <span class="rev">REV {CONTROLLER_REV}</span>
          </p>
          <QuitButton
            visible={canQuitController(joined(), phase())}
            onQuit={onQuit}
          />
        </header>
        <PreflightStrip
          power={power()}
          powerReady={powerReady()}
          cores={cores()}
          rttMs={rttMs()}
          jitterMs={jitterMs()}
          orientationOk={orientationOk()}
        />
      </div>
      <Show when={notice() !== ''}>
        <p class="notice">{notice().toUpperCase()}</p>
      </Show>
      <Show when={view() === null}>
        <section class="lobby-board">
          <header class="lobby-status">
            <PlayerBadge
              name={normalizeName(name()) === '' ? 'OPEN' : normalizeName(name())}
              label={slot() < 0 ? 'P-' : `P${slot() + 1}`}
            />
            <Show
              when={!joined() && room !== ''}
              fallback={<GameCard title="NO GAME" detail="WAITING" />}
            >
              <div class="join-row">
                <input
                  class="name-field"
                  placeholder="NAME"
                  maxlength={MAX_PLAYER_NAME_LENGTH}
                  autocomplete="off"
                  value={name()}
                  onInput={(event) => {
                    const upper = event.currentTarget.value.toUpperCase().slice(0, MAX_PLAYER_NAME_LENGTH);
                    setName(upper);
                  }}
                  onBlur={resetViewportScroll}
                />
                <JoinButton onJoin={onJoin} />
              </div>
            </Show>
          </header>
          <div class="controller-hands lobby-hands">
            <VirtualJoystick label="MOVE" onAxes={sendAxes} />
            <div class="lobby-right">
              <SwipeZone label="SWIPE" />
              <div class="lobby-actions">
                <ArcadeButton label="BUTTON" onPressedChange={sendButton} />
                <ArcadeButton
                  label="STATUS"
                  onPressedChange={(pressed) => {
                    if (!pressed) setModal(true);
                  }}
                />
              </div>
            </div>
          </div>
        </section>
      </Show>
      <Show when={view()} keyed>
        {(Active) => (
          <Active
            color={color()}
            name={name()}
            slot={slot()}
            control={control()}
            padState={padState()}
            onAxes={sendAxes}
            onButton={sendButton}
          />
        )}
      </Show>
      <HudModal
        open={modal()}
        title="PRE-FLIGHT"
        body={modalBody(cores(), powerReady(), power())}
        onClose={() => setModal(false)}
      />
    </ControllerStage>
  );
};

function modalBody(cores: number, ready: boolean, power: 'ok' | 'low-power'): string {
  const coreText = cores < 0 ? '--' : String(cores);
  const powerText = !ready ? 'POWER --' : power === 'low-power' ? 'LOW POWER' : 'POWER OK';
  const tier = tierFor({ power: ready && power === 'low-power' ? 'low-power' : 'ok', cores });
  const send = tier === '30' ? 'SEND 30HZ' : 'SEND 60HZ';
  return `CORES: ${coreText} — ${powerText}. ${send}.`;
}
