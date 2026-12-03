# AGENTS.md

## Read first

1. [`specifications/SPEC.md`](specifications/SPEC.md) — platform seams, transport, UI invariants, Day-1 vs Stretch
2. [`specifications/games-spec/README.md`](specifications/games-spec/README.md) — `GameDefinition` contract + game index
3. [`specifications/games-spec/sumo-dash.md`](specifications/games-spec/sumo-dash.md) — when touching that game

Specs are the authority. Do not invent architecture that contradicts them.

## Tooling preference

Prefer **pstack** and **AgentKit** (`ak:*`) skills for multi-step delivery, review, planning, and parallel work. Use the live skill catalog; do not invent absent skills.

Project skills under `.agents/skills/` (stack). **Specs beat skills** when they conflict (especially Socket.IO, Phaser physics, cloud SFU WebRTC).

| Area | Skills | Notes |
|---|---|---|
| UI | `solidjs-v2` (+ migration/reviewer) | Confirm Solid major before applying |
| 2D render | Phaser 4 set (setup, scenes, graphics, cameras, audio, …) | **Renderer only** — no Arcade/Matter for authority |
| 3D render | `threejs-*` + AgentKit `ak:threejs` | No React Three Fiber |
| Server | `fastify-best-practices`, `websocket-development` | Raw `ws`, not Socket.IO |
| Transport | `webrtc`, `game-networking`, `game-state-sync` | Prefer SPEC binary DataChannel + `ws` fallback over SFU/Socket.IO examples |
| Build/test | `vite`, `vitest` | |
| Style | `tailwind-design-system`, `tailwind-4-docs` | Plus SPEC Neo-Brutalism ban list |
| HTTPS / SAB | `caddy`, `cross-origin-isolation` | Local HTTPS + COOP/COEP for Stretch SAB |
| Stretch | `rust-wasm`, `tauri-v2` | WASM physics / optional desktop wrap |
| Verify | Chrome DevTools MCP skills + AgentKit `ak:web-testing` / `ak:agent-browser` / `ak:chrome-profile` | `.cursor/mcp.json` with `--memoryDebugging` |

Intentionally **not** installed: Phaser Arcade/Matter, Telnyx WebRTC, Socket.IO-centric `websocket-engineer` (Critical Risk + SPEC conflict), React Three Fiber.

Do not commit `.cursor/mcp.json` or secrets.

## CI / Tooling

- GitHub CodeQL scans `server`, `screen`, `controller`, `shared`, and `games` on push to `main`, on pull requests to `main`, and every Monday. The workflow file is `.github/workflows/codeql.yml`. The query file is `.github/codeql/codeql-config.yml`.
- When introducing new programming languages (e.g. Rust for tauri-v2/rust-wasm, Python, or Go), update `.github/workflows/codeql.yml` matrix and `.github/codeql/codeql-config.yml` paths/queries to include the new language stack.

## Writing and tests

- Write prose in ASD-STE100 Simplified Technical English style: short sentences, active voice, simple words, one main idea per sentence. Keep technical names, code, commands, and quoted text exact.
- Write at most 1–2 tests per change, and make each one count. Test real behavior a caller can see. Each test must fail if that behavior breaks. Do not write tests that restate the implementation, mock the code under test, or check trivial details.
- NEVER write unit tests after you write the code under test.
- Prefer two layers of verification, matching the specs:
  - **Isolated sim / hot-path:** FIRST list the ways it can fail (see `sumo-dash` INV-\* and fuzz plan), THEN write the failing tests, THEN write the code. Use Vitest for deterministic physics and binary contracts.
  - **Platform / devices:** Prefer E2E or hardware checklists for lobby, WebRTC/`ws` failover, multi-monitor views, and phone controllers. End with a verifiable, repeatable artifact when practical (log, HUD dump, replay `.bin`).
- Do not treat E2E as the only tool. Do not skip sim unit tests for game physics.

## Implementation principles

- Do not preserve backward compatibility. Remove obsolete paths instead of adding compatibility layers, fallbacks, or migrations.
- Choose the simplest implementation that fully meets the current requirements. Avoid speculative abstractions, configuration, and indirection.
- Grow the system in layers. Ship the smallest version that works end to end (v1 shell + `sumo-dash`), then add Stretch capabilities from `SPEC.md` on top of a product that already works. Never trade a working product for unfinished complexity.
- Day-1 seams in `SPEC.md` (`GameTransport`, `GameSimulation`, `GameDefinition`) are intentional upgrade paths, not throwaway shims. Implement the seam; do not hardcode a Stretch-2 design into Day-1 code.
- **Multi-game from day one in structure, not in scope.** `sumo-dash` is only the first registered game. More games (different genres, Phaser/Three renderers, controller layouts, player/bot caps, `holistic` vs `team-exclusive` views) will be added. Design the Console OS so a new game is a new module + `games-spec/<id>.md` entry — never a fork of platform code. Do not hardcode `sumo-dash` rules, physics, controllers, or camera logic into `/server`, `/screen`, or `/controller`.
- Whenever writing or modifying code in relevant areas, check all `TODO(@agents)` markers to verify if adjacent multi-screen or coordinated behaviors need implementation.
- Keep components modular and concerns clearly separated. Games are plugins under `/games/<id>`. Do not leak game logic into shells.
- Prefer established, well-maintained libraries when they reduce overall complexity or improve reliability. Do not reimplement common functionality without a clear reason.
- Lean on dependencies already in the project before writing your own implementation or adding packages. Check docs and types before assuming a gap.
- Always follow existing codebase conventions for design style, file structure, patterns, and libraries.
- If you want to add a new dependency, or do something that goes against codebase convention or the specs, discuss with me first. Do not proceed until I agree.
- If you see bad practice in the codebase, tell me. Keep the note short and concrete. Do not silently copy the bad practice into new work.
- Make architectural decisions for the long term. Do not accept a stopgap that only works for now and is meant to be rewritten later. Phased Stretch work is allowed only when it sits behind the Day-1 seams.

## Shared Engine Map (`@shared/*`)

Check `shared/package.json` for live subpath exports. Before writing game-local helpers or designing a new game, reuse what exists here:

| Subpath | What belongs here |
|---|---|
| `@shared/engine/contracts` | `GameDefinition`, `SimInstance`, `GameManifest`, `HeadlessSim` |
| `@shared/engine/arbiter` | Scoreboard shell, threshold/leader math, round ranking |
| `@shared/engine/net` | Envelopes, game-control messages, sync, transport, `SnapshotChannel` |
| `@shared/engine/participants` | `name-service`, `bot-fill`, `slot-manager`, bot difficulty |
| `@shared/engine/input` | Input action maps, stick/axis quantization |
| `@shared/engine/scene` | `phaser-shell`, `camera-rig` (future Three.js helpers go here too) |
| `@shared/engine/audio` | Shared audio unlock/lifecycle helpers |
| `@shared/physics/2d` | Shared 2D grid/flow-field/physics (future 3D physics goes in `@shared/physics/3d`) |
| `@shared/platform/*` | `clock`, `memory` (`flat-buffer`), `touch` (`orientation`) |
| `@shared/ui/*` | `widgets`, `haptics`, `theme-provider`, `player-colors` |

- **Reuse first:** check `@shared/*` barrels before adding new math, net, UI, or physics helpers in a game.
- **Extract when shared:** keep game-specific rules in `games/<id>/src/`; move code to `@shared/*` once two or more games share it (or it is a platform/contract seam).

## Hard rules (from specs)

- Preserve `GameTransport`: reliable control plane (`ws`) vs unordered data plane (WebRTC UDP / binary `ws` fallback).
- v1: one sim in the host Chrome `/screen` tab. That tab is the WebRTC peer. Other monitor tabs are read-only (`BroadcastChannel`). Fastify relays signaling and the binary `ws` fallback. It does not simulate.
- v1 players are human only. Heuristic bots are v1.1. ONNX bots are Stretch 4. Both must call `applyInput`.
- Enforce strict binary view modes (`holistic` vs `team-exclusive`); no hybrid fallbacks inside one game module.
- Respect the Industrial Neo-Brutalism ban list and the six `/shared/ui` primitives in `SPEC.md` Part 4.
- Zero heap allocations on the gameplay hot path (`pointermove` send + `simulation.step`).

## Module imports and path aliases

- Prefer root path aliases (`@shared` and `@shared/*`) over deep relative paths (`../../../shared/src/...`) in `screen`, `controller`, and `games/*`.
- Check `tsconfig.base.json`, `shared/package.json` (`exports`), and the package Vite or Vitest configs before you write cross-package imports.
- Do not override `compilerOptions.paths` in child `tsconfig.json` files. TypeScript replaces inherited `paths` instead of merging them.
- Keep `resolve: { tsconfigPaths: true }` in Vite and Vitest configs for `screen`, `controller`, and `games/*` so bundlers and tests read `tsconfig.base.json`.
- Update `shared/package.json` (`exports`) when you add a new public entry point under `shared/src/`.
- In `server/src/`, use `@shared` and `@shared/*` for `import type` only. Use relative `.ts` paths (`../../shared/src/...`) for runtime value imports. `server` runs directly under `node --experimental-strip-types`, which does not resolve `tsconfig.json` `paths` or `@shared` specifiers.
- Inside `shared/src/`, keep internal imports relative with explicit `.ts` or `.tsx` extensions so `server` can load `shared/src/*` directly under Node.js.

## Shared subfolder barrels (`index.ts`)

- Every feature subfolder under `shared/src/` (for example `shared/src/engine/arbiter/`, `shared/src/platform/memory/`, `shared/src/physics/2d/`, and `shared/src/physics/2d/steering/`) must provide an `index.ts` barrel that re-exports its public API. Use `index.tsx` only when the barrel must re-export JSX.
- Expose that barrel in `shared/package.json` (`exports`) and, when needed, in `shared/src/index.ts`, so file moves or refactors inside the subfolder do not break external callers.
- Keep `index.ts` barrels strictly re-export-only. Do not put runtime logic, side effects, or circular re-exports in a barrel, so bundlers can tree-shake cleanly.
- Respect `verbatimModuleSyntax`. Use `export type { ... }` for type-only re-exports and `export { ... }` for values.
- Callers outside a subfolder should import from that subfolder's `index.ts` barrel once it exists. Files inside the same subfolder must import sibling files directly to avoid circular imports.

## Screen bundle and shared CSS rules

- Keep only `GameManifest` eager in `screen/src/register-games.ts`. Load each game runtime and its game-specific CSS with Vite dynamic `import()` on game selection and `START`. This keeps new games out of the initial lobby bundle.
- Put reusable colors and typography tokens in `shared/src/ui/theme.css`.
- Put reusable spacing, sizing, and multi-desktop scaling tokens in `shared/src/ui/layout.css`. Cap the lobby width with `--lobby-max-w` so ultrawide monitors stay centered and balanced.

## Controller versioning (`CONTROLLER_REV`)

- `CONTROLLER_REV` in `shared/src/engine/net/sdp/qr-target.ts` uses semver (`X.Y.Z`) and busts the phone QR cache (`?rev=...`).
- Bump `CONTROLLER_REV` on every change that affects the phone controller.
- Do not bump `CONTROLLER_REV` for screen-only or server-only changes.
- Use **PATCH** (`x.y.Z`) for bug, CSS, or copy fixes.
- Use **MINOR** (`x.Y.0`) for backwards-compatible controller features.
- Use **MAJOR** (`X.0.0`) for breaking phone-to-server protocol or input changes.

## Project context (local-party-console)

- Local party game console: M4 Mac host in Chrome drives the TVs. Up to 8 phones join via QR in Safari or Chrome (no native app).
- Stack (see `SPEC.md`): TypeScript + Vite, SolidJS 2, Tailwind, Phaser 4 / Three.js, Fastify + raw `ws`, WebRTC DataChannel whose peer is the host Chrome tab.
- v1: shell + `sumo-dash` (holistic, zero-buffer, humans only). v1.1 heuristic bots. Stretch 1 HUD and RF timing. Stretch 2 SharedWorker / SAB / WASM. Stretch 3 flight recorder. Stretch 4 ONNX. Do not pull a later phase into v1.
- More games ship later through `GameDefinition` (`games-spec/` index).
- When adding a game: follow `games-spec/README.md` (manifest, sim, renderer, controller), register the manifest and loader in `screen/src/register-games.ts` (the `screenGames` array) and add it to the `controllerGames` map in `controller/src/register-games.ts`, keep platform shells game-agnostic.
- Source of truth: `specifications/`. Evergreen setup/ops docs will live under `docs/` when added. Do not treat chat history as authority over specs.
- Do not commit secrets, `.env`, private keys, or local MCP config.
