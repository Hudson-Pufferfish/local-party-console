import { toCanvas } from 'qrcode';
import type { BotDifficulty } from '../../shared/src/bot-difficulty.ts';
import { normalizeName } from '../../shared/src/name-service.ts';
import { qrTarget } from '../../shared/src/engine/net/sdp/index.ts';
import type { GameManifest, PlayerSlot, ScreenViewTarget } from '../../shared/src/types/game.ts';
import { standbyCopy } from './viewport/policy.ts';
import {
  createBotFill,
  createBotLobby,
  lockBotCount,
  nextBotCount,
  nextBotDifficulty,
  rosterForStart,
  type BotLobbyState,
} from '@shared/engine/participants';
import { SNAPSHOT_BYTES, createHostLoop, type HostLoop } from './host-loop.ts';
import { kickRequestFor } from './lobby-kick.ts';
import { createPeerMap, type PeerMap } from './peer.ts';
import {
  createStartGuard,
  screenGames,
  type ArenaRenderer,
  type RoundRankingAdapter,
  type RoundRankingView,
  type ScoreRow,
  type ScoreRules,
  type ScreenGameRuntime,
} from './register-games.ts';
import {
  createRoundPanelModel,
  type RoundPanelModel,
  type RoundPanelOutput,
} from './round-panel-model.ts';
import { createTabLock, type TabLockHandle } from './sim-lock.ts';
import { createIngest, type TelemetryRead } from './telemetry/ingest.ts';

export interface SessionHandlers {
  setRoomId: (value: string) => void;
  setQrUrl: (value: string) => void;
  setPlayers: (value: PlayerSlot[]) => void;
  setPrimary: (value: boolean) => void;
  setSdpWarning: (value: boolean) => void;
  setStandby: (value: string | null) => void;
  setMatch: (value: boolean) => void;
  setMatchOver: (value: boolean) => void;
  setScoreHeader?: (value: string) => void;
  setScoreRows: (value: ScoreRow[]) => void;
  setScoreRules?: (value: ScoreRules | null) => void;
  setRoundPanel?: (value: RoundPanelOutput | null) => void;
  setBanner: (value: string) => void;
  setNotice: (value: string) => void;
  setSelectedId: (value: string) => void;
  setBotLobby: (value: BotLobbyState) => void;
  setStarting?: (value: boolean) => void;
}

export interface ScreenSession {
  readonly view: ScreenViewTarget;
  selectGame: (id: string) => void;
  start: () => void;
  playAgain: () => void;
  resetLobby: () => void;
  kickPlayer: (index: number) => void;
  setBotCount: (requested: number) => void;
  setBotDifficulty: (difficulty: BotDifficulty) => void;
  readTelemetry: (slot: number) => TelemetryRead | null;
  resumeAudio: () => void;
  attachQr: (canvas: HTMLCanvasElement) => void;
  attachMatch: (canvas: HTMLCanvasElement) => void;
  stop: () => void;
}

const VIEWS: readonly ScreenViewTarget[] = ['holistic', 'team-1', 'team-2', 'team-3', 'team-4'];

export function readScreenView(raw: string | null): ScreenViewTarget {
  for (const view of VIEWS) {
    if (view === raw) return view;
  }
  return 'holistic';
}

export function startSession(handlers: SessionHandlers): ScreenSession {
  const params = new URLSearchParams(location.search);
  const initialRoom = params.get('room');
  const view = readScreenView(params.get('view'));
  if (initialRoom === null || initialRoom === '') {
    void createRoom();
    return idleSession(view);
  }

  const roomId = initialRoom;
  const presented = params.get('hostToken');
  if (presented !== null && presented !== '') {
    localStorage.setItem(hostKey(roomId), presented);
    params.delete('hostToken');
    const query = params.toString();
    const next = query === '' ? location.pathname : `${location.pathname}?${query}`;
    history.replaceState(null, '', next);
  }
  const hostToken = localStorage.getItem(hostKey(roomId));
  handlers.setRoomId(roomId);
  const tabId = crypto.randomUUID();
  let lanIp = '';
  let qrUrl = '';
  let qrCanvas: HTMLCanvasElement | null = null;
  let matchCanvas: HTMLCanvasElement | null = null;
  let matchCtx: CanvasRenderingContext2D | null = null;
  let renderer: ArenaRenderer | null = null;
  let players: PlayerSlot[] = [];
  let botNames: string[] = ['', '', '', '', '', '', '', ''];
  let selectedId = '';
  let activeRuntime: ScreenGameRuntime | null = null;
  let loopGameId = '';
  let botLobby = createBotLobby();
  const bots = createBotFill((state, botIndex, axisX, axisY, buttons, level, auxState) => {
    const writer = activeRuntime?.writeBotInput;
    if (writer === undefined) return;
    writer(state, botIndex, axisX, axisY, buttons, level, auxState);
  }, (mask, difficulty) => {
    const levels = activeRuntime?.botLevels;
    if (levels === undefined) return new Uint8Array(8);
    return levels(mask, difficulty);
  }, (state, slot) => {
    const standby = activeRuntime?.standbyBotLevel;
    if (standby === undefined) return 0;
    return standby(state, slot);
  });
  let primary = false;
  let socket: WebSocket | null = null;
  let socketOpen = false;
  let loop: HostLoop | null = null;
  let raf = 0;
  let lastFrame = 0;
  let audio: AudioContext | null = null;
  let stopped = false;
  let heartbeat = 0;
  const queue: string[] = [];
  const publishBytes = new ArrayBuffer(SNAPSHOT_BYTES);
  const publishView = new Uint8Array(publishBytes);
  let publishAuxBytes: ArrayBuffer | null = null;
  let publishAuxView: Uint8Array | null = null;
  const connected = new Uint8Array(8);
  const activeBotMask = new Uint8Array(8);
  const mirror = new Float32Array(88);
  let mirrorAux: Uint8Array | null = null;
  let lastScoreHeader = '';
  let lastScoreRows: ScoreRow[] = [];
  let lastScoreRules: ScoreRules | null = null;
  let lastRoundPanel: RoundPanelOutput | null = null;
  let roundAdapter: RoundRankingAdapter | null = null;
  let roundAdapterRuntime: ScreenGameRuntime | null = null;
  let roundModel: RoundPanelModel = createRoundPanelModel();
  let seenEpoch = -1;
  const snapMessage: { epoch: number; bytes: ArrayBuffer; auxBytes?: ArrayBuffer } = {
    epoch: 0,
    bytes: publishBytes,
  };
  let channel: BroadcastChannel | null = null;
  let simLock: TabLockHandle | null = null;
  let antiNapLock: TabLockHandle | null = null;

  const startGuard = createStartGuard({
    load: (id) => screenGames.load(id),
    onLoadingChange: (loading) => {
      handlers.setStarting?.(loading);
    },
    onError: () => {
      handlers.setNotice('COULD NOT LOAD GAME — TRY AGAIN');
    },
  });

  const ingest = createIngest();
  const peers: PeerMap = createPeerMap({
    onPacket: (slot, seq, buttons, axisX, axisY, phoneTs, touchLag) => {
      const now = performance.now();
      ingest.onInput(slot, seq, phoneTs, touchLag, now);
      loop?.accept(slot, seq, buttons, axisX, axisY, now);
    },
    onHeartbeat: (slot) => {
      ingest.onHeartbeat(slot, performance.now());
    },
    onOffset: (slot, theta) => {
      ingest.onOffset(slot, theta);
    },
    onTier: (slot, tier, lowPower, cores) => {
      ingest.onTier(slot, tier, lowPower, cores);
    },
    onLongTask: (slot, n) => {
      ingest.onLongTask(slot, n);
    },
    isPrimary: () => primary,
    onSdp: (ok) => {
      if (!ok) handlers.setSdpWarning(true);
    },
    send: (message) => {
      send(message);
    },
  });

  if (hostToken === null) {
    handlers.setNotice('HOST ACCESS MISSING — OPEN IN THE ORIGINAL BROWSER WINDOW');
    antiNapLock = holdAntiNap(roomId, tabId);
    return {
      ...idleSession(view),
      stop() {
        antiNapLock?.release();
      },
    };
  }

  handlers.setPrimary(false);
  void loadHost(roomId);
  openSocket(roomId, hostToken);
  startAudio();
  antiNapLock = holdAntiNap(roomId, tabId);
  if (view === 'holistic') {
    holdSim(roomId);
    listenSnapshots(roomId);
  }

  function send(message: { type: string; payload: unknown }): void {
    const raw = JSON.stringify(message);
    if (socket !== null && socketOpen) socket.send(raw);
    else queue.push(raw);
  }

  function flushQueue(): void {
    if (socket === null) return;
    for (const raw of queue) socket.send(raw);
    queue.length = 0;
  }

  function paintQr(): void {
    if (qrCanvas === null || qrUrl === '') return;
    const canvas = qrCanvas;
    void toCanvas(canvas, qrUrl, {
      margin: 1,
      width: 280,
      color: { dark: '#111111', light: '#00000000' },
    }).then(() => {
      canvas.style.width = '';
      canvas.style.height = '';
    });
  }

  function currentRuntime(): ScreenGameRuntime | null {
    if (activeRuntime !== null) return activeRuntime;
    return screenGames.getLoaded(selectedId) ?? null;
  }

  function preloadGame(id: string): void {
    if (id === '' || screenGames.get(id) === undefined) return;
    void screenGames.load(id).then(
      (runtime) => {
        if (stopped || selectedId !== id) return;
        activeRuntime = runtime;
        if (matchCanvas !== null) paintMatch();
      },
      () => undefined,
    );
  }

  function destroyRenderer(): void {
    renderer?.destroy();
    renderer = null;
  }

  function mountRenderer(): void {
    if (renderer !== null || matchCanvas === null || view !== 'holistic') return;
    const runtime = currentRuntime();
    if (runtime?.createRenderer === undefined) return;
    const canvas = matchCanvas;
    renderer = runtime.createRenderer(
      canvas,
      () => {
        if (primary && loop !== null) return loop.state;
        return mirror;
      },
      () => {
        if (primary && loop !== null) return loop.auxSnapshot;
        return mirrorAux;
      },
    );
  }

  function scoreNames(): string[] {
    const names = ['', '', '', '', '', '', '', ''];
    for (let index = 0; index < names.length; index += 1) {
      names[index] = botNames[index] ?? '';
    }
    for (const player of players) {
      if (!Number.isInteger(player.index) || player.index < 0 || player.index >= names.length) continue;
      const idx = player.index | 0;
      const normalized = normalizeName(player.name);
      if (normalized !== '') names[idx] = normalized;
    }
    return names;
  }

  function publishScores(): void {
    const runtime = currentRuntime();
    if (runtime === null) return;
    const state = primary && loop !== null ? loop.state : mirror;
    const names = scoreNames();
    const header = runtime.scoreboardHeader?.(state) ?? '';
    if (lastScoreHeader !== header) {
      lastScoreHeader = header;
      handlers.setScoreHeader?.(header);
    }
    const rows = runtime.scoreboardRows?.(state, names, players) ?? [];
    if (!sameScoreRows(lastScoreRows, rows)) {
      lastScoreRows = rows;
      handlers.setScoreRows(rows);
    }
    const rules = runtime.scoreRules?.(state) ?? null;
    if (!sameScoreRules(lastScoreRules, rules)) {
      lastScoreRules = rules;
      handlers.setScoreRules?.(rules);
    }
    if (roundAdapterRuntime !== runtime) {
      roundAdapterRuntime = runtime;
      roundAdapter = runtime.createRoundRanking?.() ?? null;
      roundModel.reset();
    }
    const view = roundAdapter?.read(state, names, players) ?? null;
    const panel = roundAdapter === null ? null : roundModel.update(view, rows, performance.now());
    if (!sameRoundPanel(lastRoundPanel, panel)) {
      lastRoundPanel = panel;
      handlers.setRoundPanel?.(panel);
    }
    handlers.setBanner(runtime.bannerCopy?.(state, names) ?? '');
  }

  function clearMatch(): void {
    if (matchCanvas === null || matchCtx === null) return;
    matchCtx.fillStyle = '#EAE6DF';
    matchCtx.fillRect(0, 0, matchCanvas.width, matchCanvas.height);
  }

  function paintMatch(): void {
    publishScores();
    if (view === 'holistic') mountRenderer();
    if (renderer !== null) {
      renderer.draw();
      return;
    }
    if (matchCanvas === null) return;
    if (matchCtx === null) matchCtx = matchCanvas.getContext('2d');
    clearMatch();
  }

  function publish(): void {
    if (loop === null || channel === null) return;
    const source = new Uint8Array(loop.snapshot.buffer, loop.snapshot.byteOffset, SNAPSHOT_BYTES);
    publishView.set(source);
    const aux = loop.auxSnapshot;
    if (aux !== null && aux.byteLength > 0) {
      if (publishAuxBytes === null || publishAuxBytes.byteLength !== aux.byteLength) {
        publishAuxBytes = new ArrayBuffer(aux.byteLength);
        publishAuxView = new Uint8Array(publishAuxBytes);
      }
      publishAuxView?.set(aux);
      snapMessage.auxBytes = publishAuxBytes;
    } else {
      snapMessage.auxBytes = undefined;
    }
    snapMessage.epoch = loop.epoch;
    channel.postMessage(snapMessage);
    paintMatch();
  }

  function offerConnected(): void {
    if (!primary || lanIp === '') return;
    for (let slot = 0; slot < connected.length; slot += 1) {
      if (connected[slot] === 1) void peers.offer(slot, lanIp);
    }
  }

  function pushConnectedMask(): void {
    if (loop === null) return;
    let mask = 0;
    for (let slot = 0; slot < connected.length; slot += 1) {
      if (connected[slot] === 1 || activeBotMask[slot] === 1) {
        mask |= 1 << slot;
      }
    }
    loop.setConnectedMask(mask);
  }

  function applyPlayers(next: PlayerSlot[]): void {
    const was = connected.slice();
    connected.fill(0);
    for (const player of next) {
      if (!Number.isInteger(player.index) || player.index < 0 || player.index > 7) continue;
      const idx = player.index | 0;
      if (player.connected) connected[idx] = 1;
    }
    let reconnected = false;
    for (let slot = 0; slot < connected.length; slot += 1) {
      const before = was[slot] === 1;
      const after = connected[slot] === 1;
      if (before && !after) {
        peers.close(slot);
        loop?.clearSeq(slot);
      }
      if (!before && after) {
        reconnected = true;
        loop?.clearSeq(slot);
        if (primary && lanIp !== '') void peers.offer(slot, lanIp);
        if (primary && loop !== null && loop.inMatch) {
          const rehydrate = activeRuntime?.rehydrateEvents?.(loop.state, slot);
          if (rehydrate !== undefined) {
            for (const event of rehydrate) send(event);
          }
        }
      }
    }
    players = next;
    pushConnectedMask();
    if (reconnected && primary && loop !== null && loop.inMatch) {
      const single = (activeRuntime ?? currentRuntime())?.rehydrateEvent?.(loop.state);
      if (single !== null && single !== undefined) send(single);
    }
    handlers.setPlayers(next);
    if (matchCanvas !== null) publishScores();
  }

  function onGameMount(payload: unknown): void {
    const manifest = readManifest(payload);
    if (manifest === null) return;
    const mountedBotNames = readBotNames(payload);
    if (mountedBotNames !== null) botNames = mountedBotNames;
    const gameId = readGameId(payload);
    const local = gameId === null ? undefined : screenGames.get(gameId);
    if (local !== undefined && gameId !== null) {
      selectedId = gameId;
      activeRuntime = screenGames.getLoaded(gameId) ?? null;
      handlers.setSelectedId(gameId);
      preloadGame(gameId);
    }
    if (view === 'holistic') return;
    const config = local?.manifest.viewConfig ?? manifest.viewConfig;
    handlers.setStandby(standbyCopy(view, config));
  }

  function connectedHumans(): number {
    let count = 0;
    for (const player of players) {
      if (player.connected) count += 1;
    }
    return count;
  }

  function openLoop(gameId: string, runtime: ScreenGameRuntime): void {
    if (loop !== null && loopGameId === gameId) return;
    loop = createHostLoop(
      runtime.createSim(),
      runtime.eventsFromHeaderDiff,
      (events) => {
        for (const event of events) send(event);
      },
      (slot, sim) => bots.fill(slot, sim),
    );
    loopGameId = gameId;
  }

  function startFrames(): void {
    if (raf !== 0) return;
    lastFrame = 0;
    const frame = (now: number): void => {
      raf = window.requestAnimationFrame(frame);
      if (loop === null) return;
      const delta = lastFrame === 0 ? 0 : now - lastFrame;
      lastFrame = now;
      const steps = loop.tick(delta, now);
      if (steps > 0) {
        handlers.setMatchOver(loop.matchOver);
        publish();
      }
    };
    raf = window.requestAnimationFrame(frame);
  }

  function stopFrames(): void {
    if (raf === 0) return;
    window.cancelAnimationFrame(raf);
    raf = 0;
  }

  function rematchEventType(): string | null {
    return currentRuntime()?.rematchEventType ?? null;
  }

  function clearMatchAndLobbyState(): void {
    selectedId = '';
    activeRuntime = null;
    handlers.setSelectedId?.('');
    botLobby = createBotLobby();
    handlers.setBotLobby(botLobby);
    botNames = ['', '', '', '', '', '', '', ''];
    activeBotMask.fill(0);
    loop?.release();
    stopFrames();
    destroyRenderer();
    mirrorAux = null;
    publishAuxBytes = null;
    publishAuxView = null;
    snapMessage.auxBytes = undefined;
    matchCanvas = null;
    matchCtx = null;
    handlers.setMatch(false);
    handlers.setMatchOver(false);
    handlers.setStandby(null);
    lastScoreHeader = '';
    handlers.setScoreHeader?.('');
    lastScoreRows = [];
    handlers.setScoreRows([]);
    lastScoreRules = null;
    handlers.setScoreRules?.(null);
    lastRoundPanel = null;
    handlers.setRoundPanel?.(null);
    roundAdapter = null;
    roundAdapterRuntime = null;
    roundModel.reset();
    handlers.setBanner('');
  }

  return {
    view,
    selectGame(id: string): void {
      selectedId = id;
      activeRuntime = screenGames.getLoaded(id) ?? null;
      roundAdapter = null;
      roundAdapterRuntime = null;
      roundModel.reset();
      handlers.setSelectedId(id);
      const entry = screenGames.get(id);
      if (entry === undefined) return;
      preloadGame(id);
      if (!primary) return;
      send({
        type: 'game:mount',
        payload: { gameId: id, manifest: entry.manifest, players },
      });
    },
    start(): void {
      resumeAudio();
      if (!primary || view !== 'holistic') return;
      const targetId = selectedId;
      const entry = screenGames.get(targetId);
      if (entry === undefined) return;
      void startGuard.run(
        targetId,
        () =>
          !stopped
          && primary
          && view === 'holistic'
          && selectedId === targetId
          && rosterForStart(players, entry.manifest, botLobby.botCount) !== null,
        (runtime) => {
          const roster = rosterForStart(players, entry.manifest, botLobby.botCount);
          if (roster === null) return;
          activeRuntime = runtime;
          roundAdapterRuntime = runtime;
          roundAdapter = runtime.createRoundRanking?.() ?? null;
          roundModel.reset();
          botLobby = lockBotCount(botLobby);
          handlers.setBotLobby(botLobby);
          openLoop(targetId, runtime);
          if (loop === null) return;
          botNames = roster.botNames.slice();
          activeBotMask.set(roster.botMask);
          const activeLevels = activeRuntime?.botLevels?.(roster.botMask, botLobby.difficulty);
          bots.arm(roster.botMask, botLobby.difficulty, activeLevels);
          loop.startMatch(roster.slots, {
            botMask: roster.botMask,
            botLevels: bots.getLevels(),
          });
          pushConnectedMask();
          handlers.setMatch(true);
          handlers.setMatchOver(false);
          send({
            type: 'game:mount',
            payload: { gameId: targetId, manifest: entry.manifest, players, botNames },
          });
          send({ type: 'room:phase', payload: { phase: 'match' } });
          publish();
          startFrames();
        },
      );
    },
    playAgain(): void {
      if (!primary || loop === null) return;
      const entry = screenGames.get(selectedId);
      if (entry === undefined) return;
      const roster = rosterForStart(players, entry.manifest, botLobby.botCount);
      if (roster === null) return;
      roundModel.reset();
      botNames = roster.botNames.slice();
      activeBotMask.set(roster.botMask);
      const rematchLevels = activeRuntime?.botLevels?.(roster.botMask, botLobby.difficulty);
      bots.arm(roster.botMask, botLobby.difficulty, rematchLevels);
      loop.startMatch(roster.slots, {
        botMask: roster.botMask,
        botLevels: bots.getLevels(),
      });
      pushConnectedMask();
      handlers.setMatch(true);
      handlers.setMatchOver(false);
      send({
        type: 'game:mount',
        payload: { gameId: selectedId, manifest: entry.manifest, players, botNames },
      });
      send({ type: 'room:phase', payload: { phase: 'match' } });
      publish();
      const rematchType = rematchEventType();
      if (rematchType !== null) {
        send({ type: rematchType, payload: { action: 'restart' } });
      }
    },
    // Single common exit seam for both single-screen ('holistic') and future
    // multi-screen ('team-exclusive') game exits. Every match exit path calls
    // resetLobby() so the primary screen, secondary displays, relay, and phone
    // controllers return to an unselected lobby together.
    resetLobby(): void {
      if (!primary) return;
      clearMatchAndLobbyState();
      send({ type: 'game:unmount', payload: {} });
      send({ type: 'room:phase', payload: { phase: 'lobby' } });
    },
    kickPlayer(index: number): void {
      const request = kickRequestFor(players, index, primary, loop?.inMatch === true);
      if (request === null) return;
      send(request);
    },
    readTelemetry(slot: number): TelemetryRead | null {
      if (slot < 0 || slot > 7) return null;
      ingest.setTransport(slot, peers.mode(slot));
      return ingest.read(slot);
    },
    setBotCount(requested: number): void {
      const entry = screenGames.get(selectedId);
      botLobby = nextBotCount(botLobby, {
        requested,
        humans: connectedHumans(),
        occupied: players.length,
        maxPlayers: entry?.manifest.maxPlayers ?? 8,
        supportsBots: entry?.manifest.supportsBots === true,
      });
      handlers.setBotLobby(botLobby);
    },
    setBotDifficulty(difficulty: BotDifficulty): void {
      const entry = screenGames.get(selectedId);
      botLobby = nextBotDifficulty(
        botLobby,
        difficulty,
        entry?.manifest.supportsBots === true,
      );
      handlers.setBotLobby(botLobby);
    },
    resumeAudio,
    attachQr(canvas: HTMLCanvasElement): void {
      qrCanvas = canvas;
      paintQr();
    },
    attachMatch(canvas: HTMLCanvasElement): void {
      if (matchCanvas !== canvas) {
        destroyRenderer();
        matchCanvas = canvas;
        matchCtx = null;
      }
      paintMatch();
    },
    stop(): void {
      stopped = true;
      primary = false;
      simLock?.release();
      simLock = null;
      antiNapLock?.release();
      antiNapLock = null;
      destroyRenderer();
      stopFrames();
      if (heartbeat !== 0) window.clearInterval(heartbeat);
      socket?.close();
      channel?.close();
      void audio?.close();
    },
  };

  function listenSnapshots(room: string): void {
    channel = new BroadcastChannel(`party-snap-${room}`);
    channel.onmessage = (event: MessageEvent) => {
      if (primary) return;
      const data = event.data as { epoch?: unknown; bytes?: unknown; auxBytes?: unknown };
      if (typeof data.epoch !== 'number' || !(data.bytes instanceof ArrayBuffer)) return;
      if (data.epoch < seenEpoch || data.bytes.byteLength < SNAPSHOT_BYTES) return;
      mirror.set(new Float32Array(data.bytes, 0, 88));
      if (data.auxBytes instanceof ArrayBuffer && data.auxBytes.byteLength > 0) {
        if (mirrorAux === null || mirrorAux.byteLength !== data.auxBytes.byteLength) {
          mirrorAux = new Uint8Array(data.auxBytes.byteLength);
        }
        mirrorAux.set(new Uint8Array(data.auxBytes));
      } else if (data.auxBytes === undefined) {
        mirrorAux = null;
      }
      seenEpoch = data.epoch;
      handlers.setMatch(true);
      handlers.setMatchOver(mirror[1] === 3);
      paintMatch();
    };
  }

  function holdSim(room: string): void {
    simLock = createTabLock({
      name: `party-sim-${room}`,
      ifAvailable: true,
      onResult(acquired) {
        if (stopped) return;
        if (!acquired) {
          primary = false;
          handlers.setPrimary(false);
          return;
        }
        primary = true;
        handlers.setPrimary(true);
        send({ type: 'viewport:claim', payload: {} });
        offerConnected();
      },
    });
  }

  function openSocket(room: string, token: string): void {
    const url = `wss://${location.host}/ws?room=${encodeURIComponent(room)}&role=screen&hostToken=${encodeURIComponent(token)}`;
    socket = new WebSocket(url);
    socket.binaryType = 'arraybuffer';
    socket.addEventListener('open', () => {
      socketOpen = true;
      socket?.send(JSON.stringify({
        type: 'viewport:hello',
        payload: { tabId, view },
      }));
      flushQueue();
    });
    socket.addEventListener('message', (event) => {
      if (typeof event.data !== 'string') {
        if (event.data instanceof ArrayBuffer) peers.handleBinary(event.data);
        return;
      }
      const message = readMessage(event.data);
      if (message === null) return;
      if (message.type === 'room:players') {
        const next = readPlayers(message.payload);
        if (next !== null) applyPlayers(next);
        return;
      }
      if (message.type === 'room:joined') {
        const index = readIndex(message.payload);
        if (index !== null) loop?.clearSeq(index);
        return;
      }
      if (message.type === 'game:mount') {
        onGameMount(message.payload);
        return;
      }
      if (message.type === 'game:unmount') {
        if (!primary) clearMatchAndLobbyState();
        return;
      }
      if (message.type === 'room:phase') {
        if (!primary && readPhase(message.payload) === 'lobby') {
          clearMatchAndLobbyState();
        }
        return;
      }
      if (message.type === 'net:ping') {
        const t = readT(message.payload);
        if (t !== null) send({ type: 'net:pong', payload: { t } });
        return;
      }
      if (
        message.type === 'clock:sync'
        || message.type === 'clock:offset'
        || message.type === 'phone:tier'
        || message.type === 'phone:longtask'
      ) {
        peers.handleText(message.type, message.payload);
        return;
      }
      const rematchType = rematchEventType();
      if (rematchType !== null && message.type === rematchType && !primary) {
        const action = readAction(message.payload);
        if (action === 'lobby' && view === 'holistic') {
          clearMatchAndLobbyState();
        }
        if (action === 'restart' && view === 'holistic') {
          handlers.setMatch(true);
          handlers.setMatchOver(false);
        }
        return;
      }
      if (message.type.startsWith('signal:')) peers.handleText(message.type, message.payload);
    });
    socket.addEventListener('close', () => {
      socketOpen = false;
      if (!stopped) handlers.setNotice('SERVER CONNECTION LOST — CHECK SERVER AND RELOAD');
    });
    heartbeat = window.setInterval(() => {
      if (!socketOpen || socket === null) return;
      socket.send(JSON.stringify({
        type: 'viewport:heartbeat',
        payload: { tabId, view },
      }));
    }, 2000);
  }

  async function loadHost(room: string): Promise<void> {
    const response = await fetch('/api/host');
    if (!response.ok) {
      handlers.setNotice('SERVER OFFLINE — START THE HOST SERVER AND RELOAD');
      return;
    }
    const body = (await response.json()) as {
      lanIp?: unknown;
      publicHost?: unknown;
      port?: unknown;
    };
    if (typeof body.lanIp !== 'string' || typeof body.port !== 'number') return;
    const rawPublicHost = typeof body.publicHost === 'string' ? body.publicHost.trim() : '';
    const qrHost = rawPublicHost !== '' ? rawPublicHost : body.lanIp;
    lanIp = body.lanIp;
    qrUrl = qrTarget(qrHost, body.port, room);
    handlers.setQrUrl(qrUrl);
    paintQr();
    offerConnected();
  }

  function startAudio(): void {
    try {
      const Ctx = window.AudioContext;
      audio = new Ctx();
      const osc = audio.createOscillator();
      const gain = audio.createGain();
      gain.gain.value = 0.0001;
      osc.connect(gain);
      gain.connect(audio.destination);
      osc.start();
      window.addEventListener('pointerdown', resumeAudio);
    } catch {
      audio = null;
    }
  }

  function resumeAudio(): void {
    if (audio !== null && audio.state === 'suspended') void audio.resume();
  }
}

function idleSession(view: ScreenViewTarget): ScreenSession {
  return {
    view,
    selectGame() {},
    start() {},
    playAgain() {},
    resetLobby() {},
    kickPlayer() {},
    setBotCount() {},
    setBotDifficulty() {},
    readTelemetry() {
      return null;
    },
    resumeAudio() {},
    attachQr() {},
    attachMatch() {},
    stop() {},
  };
}

async function createRoom(): Promise<void> {
  const response = await fetch('/api/rooms', { method: 'POST' });
  if (!response.ok) return;
  const created = await response.json() as { roomId?: unknown; hostToken?: unknown };
  if (typeof created.roomId !== 'string' || typeof created.hostToken !== 'string') return;
  localStorage.setItem(hostKey(created.roomId), created.hostToken);
  location.replace(`/screen?room=${created.roomId}&view=holistic`);
}

function holdAntiNap(room: string, tabId: string): TabLockHandle {
  return createTabLock({ name: `party-antinap-${room}-${tabId}` });
}

function hostKey(roomId: string): string {
  return `party-host-${roomId}`;
}

function readMessage(raw: string): { type: string; payload: unknown } | null {
  try {
    const message = JSON.parse(raw) as { type?: unknown; payload?: unknown };
    if (typeof message.type !== 'string') return null;
    return { type: message.type, payload: message.payload };
  } catch {
    return null;
  }
}

function readPlayers(payload: unknown): PlayerSlot[] | null {
  if (typeof payload !== 'object' || payload === null) return null;
  const list = (payload as { players?: unknown }).players;
  if (!Array.isArray(list)) return null;
  const players: PlayerSlot[] = [];
  for (const entry of list) {
    if (typeof entry !== 'object' || entry === null) continue;
    const row = entry as {
      index?: unknown;
      name?: unknown;
      color?: unknown;
      teamId?: unknown;
      connected?: unknown;
    };
    if (
      typeof row.index !== 'number'
      || !Number.isInteger(row.index)
      || row.index < 0
      || row.index > 7
      || typeof row.name !== 'string'
    ) {
      continue;
    }
    if (typeof row.color !== 'string' || typeof row.connected !== 'boolean') continue;
    players.push({
      index: row.index | 0,
      name: row.name,
      color: row.color,
      teamId: typeof row.teamId === 'number' ? row.teamId : null,
      connected: row.connected,
    });
  }
  return players;
}

function readManifest(payload: unknown): GameManifest | null {
  if (typeof payload !== 'object' || payload === null) return null;
  const manifest = (payload as { manifest?: unknown }).manifest;
  if (typeof manifest !== 'object' || manifest === null) return null;
  const row = manifest as GameManifest;
  if (typeof row.id !== 'string' || row.viewConfig === undefined) return null;
  if (row.viewConfig.mode !== 'holistic' && row.viewConfig.mode !== 'team-exclusive') return null;
  return row;
}

function readGameId(payload: unknown): string | null {
  if (typeof payload !== 'object' || payload === null) return null;
  const gameId = (payload as { gameId?: unknown }).gameId;
  return typeof gameId === 'string' && gameId !== '' ? gameId : null;
}

function readBotNames(payload: unknown): string[] | null {
  if (typeof payload !== 'object' || payload === null) return null;
  const raw = (payload as { botNames?: unknown }).botNames;
  if (!Array.isArray(raw)) return null;
  const names = ['', '', '', '', '', '', '', ''];
  for (let index = 0; index < names.length; index += 1) {
    const entry = raw[index];
    names[index] = typeof entry === 'string' ? normalizeName(entry) : '';
  }
  return names;
}

function readIndex(payload: unknown): number | null {
  if (typeof payload !== 'object' || payload === null) return null;
  const index = (payload as { index?: unknown }).index;
  if (typeof index !== 'number' || !Number.isInteger(index) || index < 0 || index > 7) return null;
  return index | 0;
}

function readAction(payload: unknown): string {
  if (typeof payload !== 'object' || payload === null) return '';
  const action = (payload as { action?: unknown }).action;
  return typeof action === 'string' ? action : '';
}

function readPhase(payload: unknown): 'lobby' | 'match' | null {
  if (typeof payload !== 'object' || payload === null) return null;
  const phase = (payload as { phase?: unknown }).phase;
  return phase === 'lobby' || phase === 'match' ? phase : null;
}

function readT(payload: unknown): number | null {
  if (typeof payload !== 'object' || payload === null) return null;
  const t = (payload as { t?: unknown }).t;
  return typeof t === 'number' && Number.isFinite(t) ? t : null;
}

function sameScoreRows(a: readonly ScoreRow[], b: readonly ScoreRow[]): boolean {
  if (a.length !== b.length) return false;
  for (let index = 0; index < a.length; index += 1) {
    const left = a[index];
    const right = b[index];
    if (left === undefined || right === undefined) return false;
    if (
      left.slot !== right.slot
      || left.color !== right.color
      || left.name !== right.name
      || left.score !== right.score
      || left.ratio !== right.ratio
      || left.status !== right.status
    ) {
      return false;
    }
  }
  return true;
}

function sameScoreRules(a: ScoreRules | null, b: ScoreRules | null): boolean {
  if (a === b) return true;
  if (a === null || b === null) return false;
  if (a.rows.length !== b.rows.length) return false;
  for (let index = 0; index < a.rows.length; index += 1) {
    const left = a.rows[index];
    const right = b.rows[index];
    if (left === undefined || right === undefined) return false;
    if (left.label !== right.label || left.value !== right.value) return false;
  }
  return true;
}

function sameRoundPanel(a: RoundPanelOutput | null, b: RoundPanelOutput | null): boolean {
  if (a === b) return true;
  if (a === null || b === null) return false;
  if (a.mode !== b.mode) return false;
  if (a.rankRows.length !== b.rankRows.length) return false;
  for (let index = 0; index < a.rankRows.length; index += 1) {
    const left = a.rankRows[index];
    const right = b.rankRows[index];
    if (left === undefined || right === undefined) return false;
    if (
      left.slot !== right.slot
      || left.color !== right.color
      || left.name !== right.name
      || left.place !== right.place
      || left.value !== right.value
      || left.finalized !== right.finalized
      || left.preview !== right.preview
      || left.earned !== right.earned
      || left.status !== right.status
      || left.marker !== right.marker
    ) {
      return false;
    }
  }
  if (a.totalRows.length !== b.totalRows.length) return false;
  for (let index = 0; index < a.totalRows.length; index += 1) {
    const left = a.totalRows[index];
    const right = b.totalRows[index];
    if (left === undefined || right === undefined) return false;
    if (
      left.slot !== right.slot
      || left.color !== right.color
      || left.name !== right.name
      || left.score !== right.score
      || left.ratio !== right.ratio
      || left.status !== right.status
      || left.incoming !== right.incoming
    ) {
      return false;
    }
  }
  return true;
}
