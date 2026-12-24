import { createEffect, createSignal, Show, type VoidComponent } from 'solid-js';
import { render } from '@solidjs/web';
import { afterEach, expect, test } from 'vitest';
import {
  PAD_STATE_TYPE,
  parsePadStatePayload,
  type PadStatePayload,
} from '@shared/engine/net';
import {
  CYBER_FLAG,
  CYBER_HEADER,
  CYBER_PHASE,
  CYBER_PLAYER_OFFSET,
  CYBER_STATE_FLOATS,
} from '../../games/cyber-citadel/src/constants.ts';
import { CyberCitadelController } from '../../games/cyber-citadel/src/controller-view.tsx';
import { buildCyberRehydrateEvents } from '../../games/cyber-citadel/src/events.ts';
import { playerBase as cyberPlayerBase } from '../../games/cyber-citadel/src/state.ts';
import {
  FUSE_BOX_CONSTANTS,
  FUSE_FLAG,
  FUSE_HEADER,
  FUSE_PHASE,
  FUSE_PLAYER_OFFSET,
} from '../../games/fuse-box/src/constants.ts';
import { FuseBoxController } from '../../games/fuse-box/src/controller-view.tsx';
import { buildFuseRehydrateEvents } from '../../games/fuse-box/src/events.ts';
import { packPlayerStats, playerBase as fusePlayerBase } from '../../games/fuse-box/src/state.ts';
import {
  createControlFlusher,
  createPendingControlQueue,
  type ControlMessage,
} from './control-queue.ts';
import type { ControllerViewProps } from './register-games.ts';

class FakeNode extends EventTarget {
  readonly nodeType: number;
  parentNode: FakeNode | null = null;
  readonly childNodes: FakeNode[] = [];

  constructor(nodeType: number) {
    super();
    this.nodeType = nodeType;
  }

  get firstChild(): FakeNode | null {
    return this.childNodes[0] ?? null;
  }

  get lastChild(): FakeNode | null {
    return this.childNodes[this.childNodes.length - 1] ?? null;
  }

  get previousSibling(): FakeNode | null {
    if (this.parentNode === null) return null;
    const idx = this.parentNode.childNodes.indexOf(this);
    return idx > 0 ? (this.parentNode.childNodes[idx - 1] ?? null) : null;
  }

  get nextSibling(): FakeNode | null {
    if (this.parentNode === null) return null;
    const idx = this.parentNode.childNodes.indexOf(this);
    return idx >= 0 ? (this.parentNode.childNodes[idx + 1] ?? null) : null;
  }

  get textContent(): string {
    return this.childNodes.map((child) => child.textContent).join('');
  }

  set textContent(value: string) {
    for (const child of this.childNodes) child.parentNode = null;
    this.childNodes.length = 0;
    if (value !== '') this.appendChild(new FakeText(value));
  }

  appendChild<T extends FakeNode>(node: T): T {
    return this.insertBefore(node, null);
  }

  insertBefore<T extends FakeNode>(node: T, reference: FakeNode | null): T {
    if (node.nodeType === 11) {
      const children = node.childNodes.slice();
      for (const child of children) this.insertBefore(child, reference);
      return node;
    }
    if (node.parentNode !== null) node.parentNode.removeChild(node);
    const idx = reference === null ? -1 : this.childNodes.indexOf(reference);
    if (idx >= 0) this.childNodes.splice(idx, 0, node);
    else this.childNodes.push(node);
    node.parentNode = this;
    return node;
  }

  removeChild<T extends FakeNode>(node: T): T {
    const idx = this.childNodes.indexOf(node);
    if (idx >= 0) {
      this.childNodes.splice(idx, 1);
      node.parentNode = null;
    }
    return node;
  }

  replaceChild<T extends FakeNode>(next: FakeNode, prev: T): T {
    const idx = this.childNodes.indexOf(prev);
    if (idx >= 0) {
      if (next.parentNode !== null) next.parentNode.removeChild(next);
      this.childNodes[idx] = next;
      next.parentNode = this;
      prev.parentNode = null;
    }
    return prev;
  }

  remove(): void {
    this.parentNode?.removeChild(this);
  }

  cloneNode(_deep = false): FakeNode {
    return new FakeNode(this.nodeType);
  }
}

class FakeText extends FakeNode {
  data: string;

  constructor(data: string) {
    super(3);
    this.data = data;
  }

  override get textContent(): string {
    return this.data;
  }

  override set textContent(value: string) {
    this.data = value;
  }

  override cloneNode(): FakeText {
    return new FakeText(this.data);
  }
}

class FakeComment extends FakeNode {
  data: string;

  constructor(data: string) {
    super(8);
    this.data = data;
  }

  override get textContent(): string {
    return '';
  }

  override cloneNode(): FakeComment {
    return new FakeComment(this.data);
  }
}

class FakeFragment extends FakeNode {
  constructor() {
    super(11);
  }

  override cloneNode(deep = false): FakeFragment {
    const copy = new FakeFragment();
    if (deep) {
      for (const child of this.childNodes) copy.appendChild(child.cloneNode(true));
    }
    return copy;
  }
}

class FakeStyle {
  readonly values = new Map<string, string>();
  transform = '';

  setProperty(name: string, value: string): void {
    this.values.set(name, value);
  }

  removeProperty(name: string): void {
    this.values.delete(name);
  }
}

const VOID_TAGS = new Set(['input', 'br', 'hr', 'img', 'meta', 'link']);

class FakeElement extends FakeNode {
  readonly localName: string;
  readonly tagName: string;
  readonly nodeName: string;
  readonly attributes = new Map<string, string>();
  readonly style = new FakeStyle();
  draggable = false;
  disabled = false;

  constructor(tag: string) {
    super(1);
    this.localName = tag.toLowerCase();
    this.tagName = tag.toUpperCase();
    this.nodeName = this.tagName;
  }

  get className(): string {
    return this.attributes.get('class') ?? '';
  }

  set className(value: string) {
    this.attributes.set('class', value);
  }

  setAttribute(name: string, value: string): void {
    this.attributes.set(name, String(value));
  }

  getAttribute(name: string): string | null {
    return this.attributes.get(name) ?? null;
  }

  removeAttribute(name: string): void {
    this.attributes.delete(name);
  }

  getBoundingClientRect(): { left: number; top: number; width: number; height: number } {
    return { left: 0, top: 0, width: 100, height: 100 };
  }

  click(): void {}

  override cloneNode(deep = false): FakeElement {
    const copy = new FakeElement(this.localName);
    for (const [k, v] of this.attributes) copy.attributes.set(k, v);
    copy.draggable = this.draggable;
    copy.disabled = this.disabled;
    if (deep) {
      for (const child of this.childNodes) copy.appendChild(child.cloneNode(true));
    }
    return copy;
  }

  findByClass(cls: string): FakeElement | null {
    const classes = this.className.split(/\s+/);
    if (classes.includes(cls)) return this;
    for (const child of this.childNodes) {
      if (child instanceof FakeElement) {
        const match = child.findByClass(cls);
        if (match !== null) return match;
      }
    }
    return null;
  }
}

function parseTemplateHtml(html: string): FakeFragment {
  const fragment = new FakeFragment();
  const stack: FakeNode[] = [fragment];
  let cursor = 0;

  while (cursor < html.length) {
    const nextTag = html.indexOf('<', cursor);
    if (nextTag === -1) {
      const text = html.slice(cursor);
      if (text !== '') stack[stack.length - 1]!.appendChild(new FakeText(text));
      break;
    }
    if (nextTag > cursor) {
      stack[stack.length - 1]!.appendChild(new FakeText(html.slice(cursor, nextTag)));
    }
    if (html.startsWith('<!--', nextTag)) {
      const endComment = html.indexOf('-->', nextTag + 4);
      const data = endComment === -1 ? html.slice(nextTag + 4) : html.slice(nextTag + 4, endComment);
      stack[stack.length - 1]!.appendChild(new FakeComment(data));
      cursor = endComment === -1 ? html.length : endComment + 3;
      continue;
    }
    if (html.startsWith('<!', nextTag)) {
      const closeComment = html.indexOf('>', nextTag + 2);
      const data =
        closeComment === -1 ? html.slice(nextTag + 2) : html.slice(nextTag + 2, closeComment);
      stack[stack.length - 1]!.appendChild(new FakeComment(data));
      cursor = closeComment === -1 ? html.length : closeComment + 1;
      continue;
    }
    const closeTag = html.indexOf('>', nextTag + 1);
    if (closeTag === -1) break;
    const raw = html.slice(nextTag + 1, closeTag).trim();
    cursor = closeTag + 1;

    if (raw.startsWith('/')) {
      if (stack.length > 1) stack.pop();
      continue;
    }

    const selfClosing = raw.endsWith('/');
    const body = selfClosing ? raw.slice(0, -1).trim() : raw;
    const tagMatch = /^([a-zA-Z0-9-]+)/.exec(body);
    if (tagMatch === null) continue;
    const tagName = tagMatch[1]!.toLowerCase();
    const el = new FakeElement(tagName);
    const attrSource = body.slice(tagName.length);
    const attrPattern = /([a-zA-Z0-9_:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g;
    let attrMatch: RegExpExecArray | null;
    while ((attrMatch = attrPattern.exec(attrSource)) !== null) {
      const name = attrMatch[1]!;
      const value = attrMatch[2] ?? attrMatch[3] ?? attrMatch[4] ?? '';
      el.setAttribute(name, value);
    }

    stack[stack.length - 1]!.appendChild(el);
    if (!selfClosing && !VOID_TAGS.has(tagName)) {
      stack.push(el);
    }
  }

  return fragment;
}

class FakeTemplateElement extends FakeElement {
  content = new FakeFragment();

  constructor() {
    super('template');
  }

  set innerHTML(html: string) {
    this.content = parseTemplateHtml(html);
  }
}

function installTestDom(): { container: FakeElement; restore: () => void } {
  const prevDocument = globalThis.document;
  const body = new FakeElement('body');
  const container = new FakeElement('div');
  body.appendChild(container);

  const fakeDocument = {
    body,
    head: new FakeElement('head'),
    baseURI: 'https://localhost/controller',
    readyState: 'complete',
    createElement(tag: string): FakeElement {
      if (tag.toLowerCase() === 'template') return new FakeTemplateElement();
      return new FakeElement(tag);
    },
    createElementNS(_ns: string, tag: string): FakeElement {
      return new FakeElement(tag);
    },
    createTextNode(text: string): FakeText {
      return new FakeText(String(text));
    },
    createComment(text: string): FakeComment {
      return new FakeComment(String(text));
    },
    importNode(node: FakeNode, deep = false): FakeNode {
      return node.cloneNode(deep);
    },
    addEventListener(): void {},
    removeEventListener(): void {},
  };

  Object.defineProperty(globalThis, 'document', {
    value: fakeDocument,
    configurable: true,
    writable: true,
  });

  return {
    container,
    restore: () => {
      if (prevDocument === undefined) {
        delete (globalThis as { document?: unknown }).document;
      } else {
        Object.defineProperty(globalThis, 'document', {
          value: prevDocument,
          configurable: true,
          writable: true,
        });
      }
    },
  };
}

async function flushMicrotasks(turns = 20): Promise<void> {
  for (let i = 0; i < turns; i += 1) {
    await Promise.resolve();
  }
}

let cleanupFns: Array<() => void> = [];

afterEach(() => {
  while (cleanupFns.length > 0) {
    cleanupFns.pop()?.();
  }
});

test('mounted CyberCitadelController and FuseBoxController observe every replayed queued message under Solid microtask scheduling', async () => {
  const dom = installTestDom();
  cleanupFns.push(dom.restore);

  const [slot, setSlot] = createSignal(0);
  const [gameId, setGameId] = createSignal('');
  const [control, setControl] = createSignal<ControlMessage | null>(null);
  const [padState, setPadState] = createSignal<PadStatePayload | null>(null);
  const [loadedView, setLoadedView] = createSignal<VoidComponent<ControllerViewProps> | null>(null);

  const queue = createPendingControlQueue();
  const flusher = createControlFlusher(queue, (msg) => setControl(msg));
  let viewLoadNonce = 0;
  let viewMounted = false;

  const cachedViews = new Map<string, VoidComponent<ControllerViewProps>>([
    ['fuse-box', FuseBoxController],
  ]);
  let resolveCyberLoad: ((view: VoidComponent<ControllerViewProps>) => void) | null = null;

  function receiveControl(type: string, payload: unknown): void {
    const viewReady = viewMounted && loadedView() !== null;
    if (type === PAD_STATE_TYPE) {
      const parsed = parsePadStatePayload(payload);
      if (parsed !== null && parsed.slot === slot()) {
        setPadState(parsed);
        flusher.route({ type, payload }, viewReady);
      }
      return;
    }
    flusher.route({ type, payload }, viewReady);
  }

  const dispose = render(() => {
    createEffect(
      () => gameId(),
      (id) => {
        viewLoadNonce += 1;
        const nonce = viewLoadNonce;
        if (id === '') {
          flusher.cancel();
          queue.clear();
          viewMounted = false;
          setLoadedView(() => null);
          return;
        }
        const cached = cachedViews.get(id) ?? null;
        if (cached !== null) {
          setLoadedView(() => cached);
          viewMounted = true;
          flusher.flush(() => nonce === viewLoadNonce);
          return;
        }
        viewMounted = false;
        setLoadedView(() => null);
        void new Promise<VoidComponent<ControllerViewProps>>((resolve) => {
          resolveCyberLoad = resolve;
        }).then((View) => {
          if (nonce !== viewLoadNonce || gameId() !== id) return;
          setLoadedView(() => View);
          viewMounted = true;
          flusher.flush(() => nonce === viewLoadNonce);
        });
      },
    );

    return (
      <Show when={loadedView()} keyed>
        {(Active) => (
          <Active
            color="#FF4D00"
            name="Ada"
            slot={slot()}
            control={control()}
            padState={padState()}
            onAxes={() => {}}
            onButton={() => {}}
          />
        )}
      </Show>
    );
  }, dom.container as unknown as HTMLElement);
  cleanupFns.push(dispose);

  // 1. Async view load path: CyberCitadelController rehydrates wave 4 + downed=true.
  // If Solid batched cyber:wave_start and cyber:downed together, wave would stay 1.
  setSlot(0);
  setGameId('cyber-citadel');
  await flushMicrotasks(2);

  const cyberState = new Float32Array(CYBER_STATE_FLOATS);
  cyberState[CYBER_HEADER.phaseEnum] = CYBER_PHASE.WAVE_ACTIVE;
  cyberState[CYBER_HEADER.wave] = 4;
  cyberState[cyberPlayerBase(0) + CYBER_PLAYER_OFFSET.flags] =
    CYBER_FLAG.JOINED | CYBER_FLAG.DOWNED;
  for (const ev of buildCyberRehydrateEvents(cyberState, 0, 10_000)) {
    receiveControl(ev.type, ev.payload);
  }

  expect(resolveCyberLoad).not.toBeNull();
  resolveCyberLoad!(CyberCitadelController);
  await flushMicrotasks();

  const cyberReadout = dom.container.findByClass('cyber-readout');
  expect(cyberReadout).not.toBeNull();
  expect(cyberReadout?.textContent).toBe('WAVE 4/8 · DOWNED');
  expect(cyberReadout?.getAttribute('data-downed')).toBe('true');

  // 2. Cached view path inside createEffect: FuseBoxController rehydrates pad:state -> fuse:hud -> fuse:state.
  // If fuse:hud were overwritten by trailing fuse:state before Solid's effect ran, RNG/SPD/OUT would stay default.
  flusher.cancel();
  queue.clear();
  setControl(null);
  setPadState(null);
  viewLoadNonce += 1;
  viewMounted = false;
  setSlot(1);
  setGameId('fuse-box');

  const fuseState = new Float32Array(FUSE_BOX_CONSTANTS.stateFloats);
  fuseState[FUSE_HEADER.phaseEnum] = FUSE_PHASE.active;
  fuseState[fusePlayerBase(1) + FUSE_PLAYER_OFFSET.flags] = packPlayerStats(
    FUSE_FLAG.joined | FUSE_FLAG.contender,
    1,
    3,
    4,
    2,
    3,
  );
  for (const ev of buildFuseRehydrateEvents(fuseState, 1, 10_000)) {
    receiveControl(ev.type, ev.payload);
  }

  await flushMicrotasks();

  const fuseHud = dom.container.findByClass('fuse-hud-strip');
  const fuseAlert = dom.container.findByClass('fuse-alert-pill');
  expect(fuseHud?.textContent).toContain('●○○');
  expect(fuseHud?.textContent).toContain('RNG 4');
  expect(fuseHud?.textContent).toContain('SPD 3');
  expect(fuseAlert?.textContent).toBe('OUT, 3RD');
});

test('mounted component observes queued + mid-flush live messages in strict FIFO order and ignores null control on same-game Play Again', async () => {
  const dom = installTestDom();
  cleanupFns.push(dom.restore);

  const [control, setControl] = createSignal<ControlMessage | null>(null);
  const [padState, setPadState] = createSignal<PadStatePayload | null>(null);
  const [loadedView, setLoadedView] = createSignal<VoidComponent<ControllerViewProps> | null>(null);

  const queue = createPendingControlQueue();
  const flusher = createControlFlusher(queue, (msg) => setControl(msg));
  const observed: Array<string | null> = [];
  let viewMounted = false;

  const SpyController: VoidComponent<ControllerViewProps> = (props) => {
    createEffect(
      () => props.control,
      (message) => {
        observed.push(message === null ? null : message.type);
        if (message?.type === 'cyber:wave_start') {
          flusher.route({ type: 'cyber:revived', payload: { slot: 0 } }, viewMounted);
        }
      },
    );

    return (
      <CyberCitadelController
        color={props.color}
        name={props.name}
        slot={props.slot}
        control={props.control}
        padState={props.padState}
        onAxes={props.onAxes}
        onButton={props.onButton}
      />
    );
  };

  const dispose = render(
    () => (
      <Show when={loadedView()} keyed>
        {(Active) => (
          <Active
            color="#FF4D00"
            name="Ada"
            slot={0}
            control={control()}
            padState={padState()}
            onAxes={() => {}}
            onButton={() => {}}
          />
        )}
      </Show>
    ),
    dom.container as unknown as HTMLElement,
  );
  cleanupFns.push(dispose);

  flusher.route({ type: 'cyber:wave_start', payload: { wave: 4 } }, false);
  flusher.route({ type: 'cyber:downed', payload: { slot: 0 } }, false);

  setLoadedView(() => SpyController);
  viewMounted = true;
  flusher.flush(() => true);
  await flushMicrotasks();

  // Mounted component observed initial null, then wave_start, then queued downed, then mid-flush live revived.
  expect(observed).toEqual([null, 'cyber:wave_start', 'cyber:downed', 'cyber:revived']);
  const readout = dom.container.findByClass('cyber-readout');
  expect(readout?.textContent).toBe('WAVE 4/8');
  expect(readout?.getAttribute('data-downed')).toBe('false');

  // Same-game Play Again: onMount clears pending controls and resets control/padState to null before rematch arrives.
  flusher.route({ type: 'cyber:downed', payload: { slot: 0 } }, true);
  await flushMicrotasks(2);
  expect(readout?.getAttribute('data-downed')).toBe('true');

  flusher.cancel();
  queue.clear();
  setControl(null);
  setPadState(null);
  await flushMicrotasks(2);
  // Null control does not corrupt or reset the mounted HUD unexpectedly before rematch arrives.
  expect(readout?.textContent).toBe('WAVE 4/8 · DOWNED');

  flusher.route({ type: 'cyber:rematch', payload: { action: 'restart' } }, true);
  await flushMicrotasks(2);
  expect(readout?.getAttribute('data-downed')).toBe('false');
  flusher.route({ type: 'cyber:wave_start', payload: { wave: 1 } }, true);
  await flushMicrotasks(2);
  expect(readout?.textContent).toBe('WAVE 1/8');
});
