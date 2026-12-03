# Folder Architecture

This guide explains the repository layout and module boundaries for human developers.

> **Authority:** Normative requirements live in [`specifications/SPEC.md`](../specifications/SPEC.md), [`specifications/games-spec/README.md`](../specifications/games-spec/README.md), and [`specifications/screen-shell.md`](../specifications/screen-shell.md). Architecture decisions and protocol rationale live in [`docs/architecture-decision.md`](architecture-decision.md).

## Repository Tree

Items marked `(planned)` come from [Issue #83](https://github.com/Hudson-Pufferfish/local-party-console/issues/83) and do not exist on disk yet.

```text
local-party-console/
├── shared/src/                         # Shared TypeScript core (@shared/*)
│   ├── index.ts                        # Root package barrel
│   │
│   ├── platform/                       # Tier 1: Low-level runtime foundations
│   │   ├── clock/                      # Fixed-step 120Hz/60Hz clock & rAF ticker
│   │   ├── memory/                     # Zero-alloc FlatBuffer helpers & O(1) EntityPool
│   │   └── touch/                      # Mobile orientation watcher & touch guards
│   │
│   ├── engine/                         # Tier 2: Core party engine subsystems
│   │   ├── contracts/                  # GameDefinition, SimInstance, GameManifest, game loader
│   │   ├── arbiter/                    # MatchArbiter, scoreboard, podium, banner copy, round ranking
│   │   ├── input/                      # ActionMap, InputBuffer (seqAccepted), stick quantization
│   │   ├── participants/               # SlotManager (0..7), name service, bot-fill & bots/ helpers
│   │   ├── net/                        # Envelopes, game-control, SnapshotChannel, codec/, sdp/, sync/, transport/
│   │   ├── scene/                      # Phaser boot shell (phaser-shell.ts) & CameraRig
│   │   ├── audio/                      # Host browser audio unlock helper (mixer/bank planned)
│   │   └── diagnostics/                # PerfMonitor & preflight checks (replay recorder planned)
│   │
│   ├── physics/                        # Tier 3: Pure physics, steering & geometry math
│   │   ├── index.ts                    # Physics barrel
│   │   ├── 2d/                         # Bounds, colliders, raycasts, GridHash2D, integrator, flow-field, steering/
│   │   └── 3d/                         # (planned) Vec3, Quat, 3D colliders, or Rapier3D WASM adapter
│   │
│   ├── assets/                         # (planned) Shared fonts, console SFX cues, procedural primitives
│   │
│   └── ui/                             # Tier 4: Shared SolidJS UI, theme tokens & haptics
│       ├── theme.css                   # Industrial Neo-Brutalism color & typography tokens
│       ├── layout.css                  # Multi-desktop scaling & lobby width (--lobby-max-w)
│       ├── theme-provider.ts           # Runtime theme helpers
│       ├── player-colors.ts            # 8-slot player color palette
│       ├── haptics/                    # HapticEngine (navigator.vibrate + visual fallback)
│       └── widgets/                    # Shared SolidJS widgets (VirtualJoystick, ArcadeButton, PlayerBadge, HudModal, etc.)
│
├── screen/src/                         # Host TV / multi-monitor SolidJS app
│   ├── main.tsx / app.tsx              # Host app shell & lobby
│   ├── register-games.ts               # Eager GameManifest list + lazy game runtime loaders
│   ├── host-loop.ts                    # Wires FixedStepClock, SimInstance, and snapshot fan-out
│   ├── peer.ts                         # Host WebRTC DataChannel peer & signaling client
│   ├── sim-lock.ts                     # Single-sim ownership lock in the primary Chrome tab
│   ├── viewport/                       # View router (?view=holistic | team-1 | team-2) & policy
│   ├── components/holistic/            # Holistic match shell overlay
│   └── telemetry/                      # On-screen FPS & transport diagnostics HUD
│
├── controller/src/                     # Phone browser SolidJS controller app
│   ├── main.tsx / app.tsx              # QR join flow, lobby standby & match shell
│   ├── register-games.ts               # Maps gameId to lazy per-game controller views
│   ├── controller-stage.tsx            # Soft-rotation stage (portrait / landscape) & orientation context
│   ├── orientation-toggle.tsx          # Top-left 1-button layout cycle & saved layout preference
│   ├── quit-button.tsx                 # Lobby-only QUIT button (leave room to change name)
│   ├── peer.ts                         # Phone WebRTC DataChannel peer & WS fallback
│   ├── send-input.ts                   # Binary input packet transmitter
│   └── preflight-strip.tsx             # Connection & orientation readiness strip
│
├── server/src/                         # Fastify + raw ws control plane (no simulation)
│   ├── index.ts                        # HTTPS/HTTP Fastify server & static/dev frontend serving
│   ├── rooms.ts                        # Room/session state & host/player slot binding
│   ├── relay.ts                        # WebSocket signaling & binary fallback relay
│   ├── player-slot.ts                  # Slot assignment & reconnect state
│   ├── screen-links.ts                 # Prints LAN & DuckDNS multi-view URLs on startup
│   └── dev-frontends.ts                # Vite dev middleware integration
│
├── games/                              # Self-contained game modules
│   ├── sumo-dash/src/                  # 2D ring brawler (manifest, simulation, renderer, heuristic, controller-view)
│   ├── bomb-pass/src/                  # 2D hot-potato tag
│   ├── color-clash/src/                # 2D territory painting
│   ├── last-light/src/                 # 2D timing & darkness push-your-luck
│   ├── cyber-citadel/src/              # 2D co-op wave defense (player bots + wave/boss NPCs)
│   └── <future-3d-game>/               # (planned) Three.js 3D game modules
│
├── docs/                               # Human-oriented guides, ADRs & ops docs
└── specifications/                     # Normative platform & game specifications
```

## Module Explanations

### `shared/src/` (`@shared/*`)

Shared code is organized into four tiers. Every feature folder exposes an `index.ts` barrel and is mapped in `shared/package.json`.

- **`shared/src/platform/` (Tier 1 — Foundations):** Low-level primitives with no game or UI knowledge. Includes `clock/` (`FixedStepClock` and `requestAnimationFrame` ticker), `memory/` (`FlatBuffer` typed-array helpers and `EntityPool`), and `touch/` (mobile orientation tracking).
- **`shared/src/engine/` (Tier 2 — Core Engine):** Reusable multiplayer game services:
  - `contracts/`: `GameDefinition`, `SimInstance`, `HeadlessSim`, `GameManifest`, and lazy game loading.
  - `arbiter/`: Shared match lifecycle (`MatchArbiter`), sorted scoreboards, podium math, round ranking, and TV banner copy.
  - `input/`: `ActionMap`, `InputBuffer` sequence deduplication (`seqAccepted`), and stick quantization.
  - `participants/`: 8-slot player registry (`SlotManager`), player naming, `bot-fill`, and `bots/` emulation (`bot-difficulty`, `virtual-pad-emitter`).
  - `net/`: Binary input packet `codec/`, LAN `sdp/` munging and `qr-target` (`CONTROLLER_REV`), clock `sync/`, `transport/` policy (WebRTC DataChannel vs `ws` fallback), `game-control`, `envelope`, and `SnapshotChannel` (`BroadcastChannel` fan-out).
  - `scene/`: Shared `phaser-shell.ts` bootstrapper and `CameraRig` (screen shake, framing). Future Three.js scene helpers belong here.
  - `audio/` & `diagnostics/`: Browser audio unlock (`unlock-audio.ts`), `PerfMonitor`, and preflight checks. Multi-bus mixing, spatial sound banks, and replay recording are planned additions.
- **`shared/src/physics/` (Tier 3 — Physics & Steering):** Pure deterministic math with zero DOM or renderer dependencies.
  - `2d/`: Bounds, circle/AABB colliders, raycasts, `GridHash2D` broadphase, kinematics integrator, `flow-field-2d`, and `steering/` (`steer-seek-2d`).
  - `3d/` *(planned)*: 3D vectors, quaternions, colliders, and an optional Rust/WASM adapter (such as Rapier3D) for future 3D games.
- **`shared/src/ui/` (Tier 4 — Shared UI):** SolidJS components, `theme.css`, `layout.css`, 8-slot `player-colors.ts`, and `haptics/`.

### `games/<id>/src/`

Each game is a self-contained plugin package under `games/`. A typical game contains:

- `manifest.ts`: Static `GameManifest` metadata (ID, title, player limits, view mode, controller layout hints). Kept small so the lobby loads it eagerly.
- `simulation.ts` & `constants.ts`: Pure headless game rules and fixed-step physics.
- `renderer.ts` & `screen-runtime.ts`: Phaser 4 visual renderer and screen lifecycle wrapper (`screen.css`).
- `controller-view.tsx`: Game-specific SolidJS phone layout (`controller-view.css`).
- `heuristic.ts`: Optional bot logic that reads state and emits virtual pad inputs through `applyInput`.
- Game-local helpers such as `events.ts`, `scoreboard.ts`, `banner.ts`, `round-ranking.ts`, or `cyber-citadel` wave/boss modules.

### `screen/`

The host Chrome application shown on the laptop, TV, or external monitors.

- Only one primary tab owns the `SimInstance` loop (`sim-lock.ts` and `host-loop.ts`).
- `register-games.ts` imports `GameManifest` eagerly for the lobby, then dynamically imports each game's runtime and CSS on selection or match start.
- `viewport/view-router.ts` routes `?view=holistic`, `?view=team-1`, or `?view=team-2`. Secondary monitor tabs receive binary snapshots over `BroadcastChannel` as read-only renderers.

### `controller/`

The mobile browser application opened when a player scans the lobby QR code.

- Connects to `server/` over WebSocket for signaling and control, then upgrades gameplay inputs to a WebRTC DataChannel to the host `/screen` tab (falling back to binary `ws` if needed).
- `register-games.ts` lazy-loads the active game's `controller-view.tsx` without dropping the connection.

### `server/`

A lightweight Fastify + raw `ws` server running under Node.js (`--experimental-strip-types`).

- Serves the `screen` and `controller` frontends over HTTPS (`8443`).
- Manages rooms, player slots, WebRTC SDP/ICE signaling, and binary `ws` input fallback.
- **Does not run game simulation.** All gameplay physics run on the host `/screen` tab.

## Key Architectural Boundaries

1. **Pure Headless `SimInstance`:** `simulation.ts` must have zero imports from `phaser`, `three`, `solid-js`, `window`, `document`, or any DOM/canvas API. It runs identically in the host browser tab, a Web Worker, or Node.js tests.
2. **Typed-Array Binary Snapshots:** Simulation state crosses to renderers and secondary viewports as compact binary snapshots (`flat-buffer.ts` and `engine/net/codec/`). Renderers read `(snapshot, alpha)` and never mutate simulation state.
3. **Strict Binary View Modes:** Every game declares either `holistic` (shared TV screen) or `team-exclusive` (dedicated per-team monitors via `BroadcastChannel` `SnapshotChannel`). Games do not mix hybrid view fallbacks inside one module.
4. **Eager Manifests, Lazy Game Bundles:** `screen/src/register-games.ts` keeps `GameManifest` eager so the lobby boots fast. Game simulations, renderers, CSS, and controller views load via dynamic `import()` on demand.
5. **Specifications Are Authority:** If code, docs, and specs ever disagree, `specifications/` is the source of truth.
