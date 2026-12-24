# Fuse Box (`fuse-box`) — Grid Arena Bomb Deathmatch Spec

> **AI Agent Instruction:** Read `../SPEC.md` and `./README.md` before implementing this module. **Status: Live** *(heuristic bots)*. Implement **Fuse Box** strictly as a self-contained plugin under `/games/fuse-box` conforming to `GameDefinition`. Zero game-specific logic may leak into `/server`, `/screen`, or `/controller` shells. Do not migrate Color Clash in the Fuse Box implementation PR; that migration is a separate follow-up issue.

---

## 1. Overview & `GameManifest` Contract

**Fuse Box** is a 2-to-8 player top-down 2D Bomberman-style brick-grid deathmatch. Players move along grid lanes, drop bombs, kick bombs down lanes, dash out of blasts, or activate a short shield bubble. One hit knocks a player out with no health bar and no respawn during the round. The board closes one ring at a time, starting `0:30` to `0:40` into the round (by grid size), so every round ends deterministically (the last ring starts closing between `1:26` and `1:55`). Rounds award elimination placement points (`N - 1` down to `0`) toward `scaledTargetScore(playerCount, 3, 3)`.

### Declarative Manifest (`manifest.ts`)

```typescript
import type { GameManifest } from '@shared/engine/contracts';

export const FUSE_BOX_MANIFEST: GameManifest = {
  id: 'fuse-box',
  title: 'FUSE BOX',
  minPlayers: 2,
  maxPlayers: 8,
  supportsTeams: false,
  maxTeams: 0,
  supportsBots: true,
  rendererType: 'phaser-2d',
  viewConfig: {
    mode: 'holistic',
    inputBufferMode: 'zero-buffer',
  },
  supportedOrientations: ['portrait', 'landscape'],
  controllerLayout: {
    preset: 'stick-diamond',
    buttons: [
      { bit: 0, glyph: 'A', label: 'BOMB', kind: 'tap', hapticMs: 15 },
      { bit: 2, glyph: 'B', label: 'DASH', kind: 'tap', hapticMs: 20 },
      { bit: 3, glyph: 'X', label: 'SHIELD', kind: 'tap', cooldownMs: 10000, hapticMs: 25 },
      { bit: 1, glyph: 'Y', label: 'KICK', kind: 'tap', hapticMs: 15 },
    ],
  },
  themeTokens: {
    '--bg-surface': '#EAE6DF',
    '--ink-primary': '#111111',
    '--accent-hazard': '#C88A00',
    '--accent-bomb': '#E10600',
    '--accent-spark': '#FFE14D',
    '--accent-ready': '#00C853',
    '--arena-plate': '#D6D1C7',
  },
};
```

* **Controller layout contract:** `stick-diamond` with four single-function `'tap'` buttons (`A/B/X/Y`). No tap/hold splits.
* **Required implementation registrations:**
  * Add `'fuse'` to `ALLOWED_GAME_PREFIXES` in `shared/src/engine/net/game-control.ts`.
  * Register `FUSE_BOX_MANIFEST` and the lazy game loader in `screen/src/register-games.ts` (`screenGames` array).
  * Register `FUSE_BOX_MANIFEST` and `FuseBoxController` in `controller/src/register-games.ts` (`controllerGames` map).

---

## 2. Grid Scaling, Terrain & Constants

### Arena & Grid Scaling

The host canvas is fixed at `800x800` (`ArenaRenderer` in `shared/src/engine/contracts/game-contract.ts`). Grid sizes include the outer border wall. The grid band is selected once at match start from `totalPlayers` (humans plus bots) and stays fixed for the entire match, even if a player disconnects.

| Total Players (Humans + Bots) | Grid | Inner Area | Tile Size (on 800px) | Spawns Used | Soft-Block Density |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `2–3` | `13x13` | `11x11` | `61 px` | `2` or `3` corners | `60%` |
| `4–5` | `15x15` | `13x13` | `53 px` | `4` corners, plus `5th` on edge | `60%` |
| `6–7` | `17x17` | `15x15` | `47 px` | Corners plus edge spawns | `50%` |
| `8` | `19x19` | `17x17` | `42 px` | `4` corners plus `4` edge midpoints | `50%` |

* **Hard pillars:** A fixed hard pillar sits at every even `(col, row)` inside the grid (classic Bomberman pattern).
* **Spawn pockets:** Each spawn tile has an L-shaped pocket of `3` clear tiles (the spawn tile plus `2` orthogonal neighbours). Those tiles never contain soft blocks.
* **Soft-block density:** Percentage of remaining eligible inner tiles filled with destructible soft blocks. Density drops to `50%` for `6–8` players so crowds have room to escape.
* **Seeded spawn shuffle:** Spawns are assigned from a deterministic seeded shuffle each round so no slot owns a fixed corner.
* **v1 terrain:** Outer walls, hard pillars, and soft blocks only. Keys and doors belong to v2.

### Fixed Gameplay Constants (Invariant Across Grid Sizes)

| Constant | Value | Notes |
| :--- | :--- | :--- |
| Simulation tick rate | `120 Hz` ($\Delta t = 1/120\text{ s}$) | `shared/src/platform/clock/fixed-step-clock.ts` |
| Bomb fuse | `2.5 s` | Constant across all grid bands |
| Flame duration | `0.5 s` | Active flame window on affected tiles |
| Base walk speed | `4 tiles/s` | Fixed speed; no analog tilt-as-speed |
| Speed power-up | `+1` step (max `3` steps) | Increases walk speed per pickup |
| Dash distance & duration | `2 tiles` in `0.2 s` | `4.0 s` cooldown |
| Kick cooldown | `1.0 s` | Kicks the bomb under the player or an adjacent bomb in the facing direction |
| Kick press buffer | `0.15 s` | A KICK press that finds no kickable bomb is retried for this long |
| Shield duration & cooldown | `1.0 s` bubble, `10.0 s` cooldown | Blocks flames; does not block closing walls |
| Ring close schedule | First ring closes at `30 s` (`13x13`), `33 s` (`15x15`), `37 s` (`17x17`), `40 s` (`19x19`). Later rings start `15, 13, 11, 9, 8, 7 s` after the previous one, then every `6 s` | The last ring starts at `1:26`, `1:36`, `1:46`, `1:55`. Rings: `6, 7, 8, 9` |
| Ring sweep | `1.0 s` per ring, tile by tile in spiral order | The first tile closes on the start tick |
| Ring warning | The next ring is outlined from `10 s` before the first close, then from the end of the previous sweep | The TV shows `NEXT SHRINK m:ss` while a ring is pending and `BOX SHRINKING IN 3`, `2`, `1` for the last `3 s` |
| Duel cap | With exactly `2` players alive, the next gap is at most `8 s` | A timer that is already running is never shortened |
| Max bombs / max range | `6` bombs / `8` tiles | Starting defaults: `1` bomb, `2` tile range |

---

## 3. Movement, Abilities & Power-Ups

### Lane-Locked Free Movement

* **Continuous lane motion:** Players move freely along grid lanes (not discrete tile-by-tile steps) at one fixed walk speed (`4 tiles/s` base, scaled only by speed pickups).
* **Axis selection:** The larger of the two decoded stick axes selects the active cardinal lane.
* **Corner assist:** Near an intersection, perpendicular stick input smoothly slides the player onto the lane centre so players do not snag on hard pillars.
* **Stick decoding:** Phones send signed `Int8` axes (`[-127, 127]`, `shared/src/engine/net/codec/input-packet.ts`). Decode with `decodeStick` (`STICK_AXIS_SCALE = 127`, `STICK_DEADZONE = 0.12` in `shared/src/engine/input/action-map.ts`). Ignore analog magnitude for speed.
* **Input cadence & dropout safety:** Phones send at `30` or `60 Hz`; the simulation steps at `120 Hz`. After `100 ms` of no input, the host zeroes axes and buttons while delivering one latched button press if one arrived right before the gap (`shared/src/engine/input/input-buffer.ts`).
* **Pass-through players:** Players pass through each other with zero body-blocking and zero shoving.

### Buttons (`A`, `B`, `X`, `Y`)

| Button | Action | Cost / Cooldown | Counterplay | TV Readability |
| :--- | :--- | :--- | :--- | :--- |
| **A — BOMB** | Drops a bomb on the tile under the player's centre | Uses `1` bomb carry count (refills on detonation) | Read the fuse or trap | Bomb in player colour with visible fuse ring |
| **B — DASH** | Moves `2` tiles in `0.2 s` along facing (path checked at dash start) | `4.0 s` cooldown (only on successful dash) | Cut to a side lane or wall | Short colour streak behind player |
| **X — SHIELD** | Raises a `1.0 s` protective bubble | `10.0 s` cooldown (starts on press; `9.0 s` after bubble ends) | Wait out the bubble or pressure with closing wall | Big bubble in player colour |
| **Y — KICK** | Kicks the bomb under the player, or an adjacent bomb in the player's facing direction; a still-sliding bomb can be kicked back | `1.0 s` cooldown (only when a bomb is kicked) | Dodge or block the slide | Bomb slides down the lane with motion trail |

### Locked Dash Rules

* **Facing:** Last movement direction (including a previous dash). Standing still preserves facing. At spawn, players face inward toward the arena centre.
* **Obstacle stops:** Hard walls and soft blocks stop a dash. A bomb stops a dash **one tile short** of the bomb's tile; a player never enters a bomb's tile by dashing.
* **Zero-tile failure:** If the path cannot advance even `1` tile (blocked immediately by wall, soft block, or bomb), the dash fails and does **not** start the `4.0 s` cooldown.
* **No flame immunity or push:** Dashing does not protect against flames and does not push other players.
* **Closing-wall hazard:** Dashing into a tile as a closing ring reaches it, or landing on a closed tile, knocks the dasher out.
* **Mid-dash restrictions:** While dashing, a player cannot activate `BOMB`, `KICK`, or another `DASH`, but **can** activate `SHIELD`.

### Power-Ups (v1)

* **Drop rate:** `30%` of broken soft blocks reveal a power-up after that tick's flames clear.
* **Drop mix:** `40%` `+1 bomb` (max `6`), `40%` `+1 range` (max `8`), `20%` `+1 speed` (`3` steps).
* **Non-pickups:** Kick, shield, and dash are always-available buttons; remote detonator (`BOOM`) is v2 only.

---

## 4. Authoritative Tick Order & Edge-Case Catalogue

Within a single `120 Hz` tick, events in the same phase are simultaneous. No rule may use packet arrival order or slot iteration order to break a tie.

### Tick Order (11 Phases)

1. **Apply inputs:** Latch decoded stick axes and rising-edge button presses for each active slot (zeroed if `COUNTDOWN` or `ELIMINATED`).
2. **Ability activations:** Resolve in strict sub-order:
   1. `SHIELD` start (allowed even mid-dash; starts `10.0 s` cooldown on press).
   2. `DASH` start (rejected if mid-dash at tick start or blocked before tile `1` at dash start).
   3. `KICK` (judged from the player's position at tick start; rejected if mid-dash at tick start; kicks the bomb on the player's own tile first, else the adjacent bomb (if the bomb under the player cannot move, the adjacent bomb is not tried) in the facing direction, including a bomb that is still sliding; no cooldown if the tile beyond the bomb in the facing direction is out of bounds, solid, holds another bomb, or holds a living player; a press that finds no bomb stays buffered for `0.15 s` and is retried each tick).
   4. `BOMB` place on the tile containing the player's centre (rejected if mid-dash at tick start or tile already has a bomb; `BOMB` and `DASH` pressed in the same tick both execute because `midDash` is read at tick start).
3. **Movement:** Advance walking players and active dash travel.
4. **Bomb slides:** Advance bombs sliding from kicks this tick or earlier ticks.
5. **Fuse countdown:** Decrement active bomb fuses by `dt`.
6. **Explosions & chain ignitions:** Detonate bombs with `fuse <= 0`, then ignite and detonate any bombs reached by flames, iterating inside this same tick until nothing new ignites.
7. **Damage:** Resolve flames against unshielded living players, including any player whose dash path or landing tile has flame this tick.
8. **Soft blocks & power-up reveal:** Break soft blocks struck by flames; reveal newly dropped power-ups only after this tick's flames have cleared.
9. **Pickups:** Grant floor power-ups to living players occupying those tiles.
10. **Closing rings:** Advance `roundElapsed`. Start the next ring when its scheduled time is reached (the gap is chosen at that moment, capped at `8 s` if exactly `2` players are alive). Close the due tiles of the ring that is sweeping. Knock out any player standing or landing on a newly walled tile (shield does not protect), destroy bombs on that tile without exploding, and destroy power-ups on that tile. Update `nextRingIn` and the `ringSweeping` flag.
11. **Round end check:** Evaluate remaining living players and transition to `ROUND_END` if `aliveCount <= 1`.

### Edge-Case Catalogue (36 Testable Rules)

Every rule below must have a deterministic unit test that fails if the behaviour breaks:

1. **Same-tick chain explosions:** Chain explosions resolve completely in the same tick so all chain victims share the same elimination tick and placement, independent of slot order.
2. **Flame stops on bomb:** A flame ray reaching a bomb stops on that bomb's tile and ignites that bomb.
3. **Flame stops on soft block:** A flame ray reaching a soft block stops on that tile and breaks that one block.
4. **One bomb per tile:** Placing a second bomb on a tile that already holds a bomb fails and consumes no bomb carry count.
5. **Shared-tile bomb placement & walk-off:** A player may place a bomb on a tile shared with another living player. Players already on that tile may walk off, but no player may walk back onto an occupied bomb tile. Bombs placed on or kicked into an already-burning tile do not ignite from lingering flames; only detonation rays trigger chain explosions.
6. **Self-trap has no auto-save:** Being trapped by your own bomb has no automatic rescue; `SHIELD` is the intended escape.
7. **Pass-through players:** Players never collide with or shove one another.
8. **Kicked bomb vs player:** A sliding bomb meeting a player stops on the tile before that player with no damage and no push.
9. **Kicked bomb vs bomb:** A sliding bomb meeting another bomb stops on the tile before it with no chain push.
10. **Simultaneous opposing/agreeing kicks:** Two kicks on the same bomb in the same tick move the bomb once if both kicks agree on direction, or leave it stationary if they disagree. If the bomb is already sliding, disagreeing kicks stop it.
11. **Sliding bomb rules:** A sliding bomb can be kicked; it then slides in the kicker's facing direction, and Rule 10 still applies to same-tick kicks. A kick never resets the fuse. If the fuse expires mid-slide, the bomb explodes on its nearest tile. A slide passes over power-ups without collecting them.
12. **Same-tick DASH and KICK:** Because `DASH` resolves before `KICK` and both use the player's facing, pressing both into an adjacent bomb rejects the `DASH` on tile 1 (with no cooldown) and executes the `KICK`.
13. **Dash through flame:** Dashing through a flame tile knocks the dasher out unless `SHIELD` is active during the damage phase.
14. **Dash onto power-up:** Dashing onto a power-up collects it during the pickup phase if the pickup still exists.
15. **Shared dash/walk destination:** Two players dashing or walking onto the same tile in the same tick are both allowed because players pass through each other.
16. **Blocked 0-tile dash:** A dash blocked on the very first tile ahead (wall, soft block, or bomb) fails and does not start the `4.0 s` cooldown.
17. **Dashing into closing wall:** Occupying a tile as its ring closes it (mid-dash or landing) knocks the player out; `SHIELD` does not protect.
18. **Bomb carry refill on detonation:** A player's bomb carry count increments when their bomb explodes, even if the owner is already eliminated.
19. **SHIELD vs chains and walls:** `SHIELD` blocks every flame during its `1.0 s` window (including full chains), but never blocks closing rings.
20. **Simultaneous final wipe (no replay):** Same-tick deaths from bombs or flames share placement (closing wall deaths follow rule 21). If all remaining living players die in the same tick, they share the top remaining points and the round is **not** replayed (unlike Bomb Pass) (a final wipe by the closing wall follows rule 21).
21. **Closing wall destruction & final close:** A closing ring knocks out players on newly walled tiles, destroys bombs on those tiles without exploding, and destroys power-ups on those tiles. If the closing wall knocks out several living players on the same tick (for example everyone hiding on the center tile), they split the points of the places they fill, rounded down. A lone survivor on the last tile gets the full top points. A bomb or flame death on the same tick is not part of the split. It scores under the bomb and flame rule.
22. **Power-up reveal timing:** A power-up revealed by a broken soft block appears after that tick's flames clear; flames destroy power-ups that were already on the floor before the blast.
23. **Simultaneous pickup tie:** If two players pick up the same power-up in the same tick, both receive the upgrade.
24. **Countdown lockout:** During the `3-2-1` countdown, all movement and ability inputs are ignored and spawn pockets stay clear.
25. **Dying-tick activation:** An ability press on the tick a player dies still executes if the player was alive at tick start, because activations run before damage.
26. **Bomb tile & mid-dash rejection:** Bomb placement uses the tile containing the player's centre during the placement phase; mid-dash placement is rejected.
27. **AWAY mid-round standby:** If a human goes `AWAY` mid-round, a standby bot plays that slot (`standbyLevelFor` in `shared/src/engine/participants/bot-fill.ts`), their live bombs remain active, and earned points still go to that slot.
28. **Reconnect takeover:** A reconnecting human regains control on the next tick, or spectates until the next round if already eliminated.
29. **Mid-match join rejection:** Joining mid-match without a valid session token is rejected with `MATCH_IN_PROGRESS` (`shared/src/engine/net/envelope.ts`).
30. **All humans AWAY:** Pause the round when all human slots are `AWAY` until one reconnects or the host quits. The simulation returns before `stepActive`, so `roundElapsed` and the ring schedule stop while paused (`simulation.ts` `step`, test in `simulation.test.ts`).
31. **Bot parity & full-state visibility:** Bots obey every human rule and cooldown. They may read full `state` and `auxState`. Difficulty never alters fuse time, blast range, or cooldowns.
32. **8-player crowd spacing:** An `8`-player match uses the `19x19` grid, `50%` soft-block density, and pass-through players.
33. **No v1 doors/keys:** v1 has no doors or keys. (If added in v2, doors block flames like hard walls.)
34. **Ring schedule:** Rings close outermost first. Ring `k` has `4 * (s - 1)` tiles (`s = gridSize - 2 - 2k`, `1` tile when `s = 1`). Each ring sweeps closed over `1.0 s`. The gap between ring starts is fixed when a ring starts.
35. **Duel cap:** If exactly `2` players are alive when a ring starts, the next gap is at most `8 s`. A countdown that is already running is never shortened.
36. **Round end cancels the shrink:** When the round ends, the outline, the timer and the banner disappear on the same tick and no more tiles close.

---

## 5. Simulation State, Scoring & Sudden Death

### Flat Simulation Buffer & `auxState`

* **Header + Per-Player Buffer (`Float32Array`, `88` floats = `352` bytes):** Uses the platform snapshot size (`shared/src/platform/memory/flat-buffer.ts`) with an `8`-float global header (`tickId`, `phaseEnum`, `phaseTimer`, `gridSize`, `nextRingIn`, `roundElapsed`, `roundFlags`, `suddenDeathMask`); `nextRingIn` is the seconds until the next ring starts closing (`0` when none is pending); `roundFlags` has a `ringSweeping` bit, and `8` slots $\times$ `10` floats (`x`, `y`, `vx`, `vy`, `facing`, `dashCooldown`, `shieldCooldown`, `kickCooldown`, `flags`, `score`). Bits `19` to `21` of a knocked-out player's `flags` hold the place the player fills minus `1`, and bit `22` is set when the closing wall knocked the player out (read with `readDeathPlace` and `readDeathByWall` in `state.ts`; only valid while the alive bit is clear). Bit `23` is free, and `flags` must stay below `1 << 24` so the `Float32Array` keeps it exact.
* **Grid Payload (`SimInstance.auxState` `Uint8Array`, `964` bytes):** Packs the `gridSize x gridSize` board (`19 * 19 * 2 = 722` bytes) via the shared `grid-arena` pack/unpack helpers: terrain type (`empty`, `hard`, `soft`, `closed-wall`), plus per-cell flags/data for bomb occupant, flame active, power-up type, and closing-wall telegraph. The telegraph bit marks the ring being swept and the next ring during its warning. Only one ring is outlined at a time. Followed by a `2`-byte active bomb count (`offset 722`) and up to `48` bomb records of `5` bytes each (`owner, fuse, x, y, range`, `offset 724..963`), totaling `19 * 19 * 2 + 2 + 48 * 5 = 964` bytes.

### Scoring & Sudden Death

* **Elimination placement points:** Each round awards `N - 1 - better` points (`games/sumo-dash/src/simulation.ts` pattern), where `better` is the count of players still alive or eliminated on a strictly later tick. Same-tick bomb or flame deaths share a placement. Same-tick deaths from a closing wall split the points of the places they fill, rounded down (rule 21).
* **Round ranking panel and knockout place:** The TV round ranking panel and the `fuse:knockout` event show the place the simulation stamped when the player was knocked out, so they match the points no matter how often the screen reads the state. Same-tick deaths share one ordinal place. While the round is live, the panel preview of a closing wall tie is the split points.
* **Match target:** `scaledTargetScore(playerCount, 3, 3)` (`max(3, 3 * (N - 1))` from `shared/src/engine/arbiter/podium.ts`), using the live human+bot count locked at match start.
* **Sudden-death tiebreaker:** When multiple leaders tie at or above the target (`isLeaderTie` / `hasSoleLeader` in `shared/src/engine/arbiter/match-arbiter.ts`), play enters sudden death (`banner-copy.ts` `SUDDEN DEATH`): `13x13` grid, the first ring is outlined from `0:00` and starts closing at `0:10`, then a ring starts every `8 s` (`0:10` to `0:50`), only tied leaders spawn. Fuse Box always produces one match winner.

---

## 6. Shared `grid-arena` Module & Color Clash Follow-Up

### Why a New Shared Module

Color Clash (`games/color-clash/`) stores a `40x40` paint-ownership byte array in `auxState`, inlines world-to-cell math in `simulation.ts` and `heuristic.ts`, and uses continuous puck physics (`integrateMotion` + `clampBoxBoundary`). It has no terrain types, blockers, bomb occupancy, lane movement, or flame raycasts. Rather than extending Color Clash's paint buffer in place, Fuse Box introduces a generic shared tile-grid module that both games can share.

### Location & Barrel Exports

* **Folder:** `shared/src/physics/2d/grid-arena/` with its own `index.ts` barrel, re-exported from `shared/src/physics/2d/index.ts`.

### Required Capabilities

1. **Configurable dimensions:** Square grids (`cols === rows`; Fuse Box: `13x13`, `15x15`, `17x17`, `19x19`; Color Clash follow-up: `40x40`, `cellSize = 20`, `halfArena = 400`).
2. **Pluggable cell types & payloads:** Optional built-in terrain (`empty`, `hard`, `soft`) plus game-defined per-cell byte/nibble payload (Color Clash: paint owner `0..8`; Fuse Box: bomb/flame/power-up/telegraph/closing-wall).
3. **World-to-tile & tile-to-world converters:** Arena-centre origin matching `flowWorldToCell` / `flowCellCenter` (`shared/src/physics/2d/flow-field-2d.ts`):
   * `colOrRow = floor((world + halfArena) / cellSize)` (with bounds clamp)
   * `center = -halfArena + (index + 0.5) * cellSize`
   * Linear index from `(col, row)` and tile-under-world-point helpers.
4. **Neighbour & lane helpers:** Cardinal neighbours, straight-lane check, next tile in facing, and walkability check against caller-supplied blocker rules.
5. **Optional lane movement with corner assist:** Enabled for Bomberman-style lane movement (Fuse Box); disabled for continuous puck games (Color Clash).
6. **Line / flame walk:** Cardinal ray walk from an origin tile stopping at configured blockers (hard wall stops; soft block stops and reports hit; bombs can act as stoppers).
7. **`auxState` serialization:** Pack and unpack terrain + per-cell payload into `Uint8Array` for `SimInstance.auxState` without adding a second snapshot channel.
8. **Spawn layout helper:** Given grid size and player count, return corner/edge spawn tiles and their `3`-tile L-pockets.
9. **Deterministic seeded generator:** Given size, density, spawn pockets, and seed, place hard pillars and soft blocks deterministically (supports custom/no-op predicates for wall-free boards).

Keep bomb entities, kick sliding, dash, shield, power-up tables, and closing-wall cadence game-local inside `/games/fuse-box`.

### Color Clash Migration Follow-Up (Separate Issue, Not This PR)

When a follow-up issue migrates Color Clash onto `shared/src/physics/2d/grid-arena/`:

* Replace the inlined world-to-cell and cell-centre math in `games/color-clash/src/simulation.ts` and `games/color-clash/src/heuristic.ts` with the shared converters.
* Store paint owner bytes through `grid-arena` `auxState` pack/unpack.
* Keep paint stamping, `cellCounts`, golden-tile search, the canvas texture renderer, and continuous puck movement (`decodeStick` + `integrateMotion` + `clampBoxBoundary`) game-local. Do not add walls, lane movement, or flame walks to Color Clash.

---

## 7. Existing Reusable Platform Pieces

| Area | Reusable File / Symbol |
| :--- | :--- |
| **Controller & Input** | `ButtonSpec` / `stick-diamond` (`shared/src/engine/contracts/manifest.ts`), `pad:state` (`shared/src/engine/net/game-control.ts`; pattern in `games/cyber-citadel/src/events.ts`), `decodeStick` / `STICK_AXIS_SCALE` / `STICK_DEADZONE` (`shared/src/engine/input/action-map.ts`), `Int8` input packet (`shared/src/engine/net/codec/input-packet.ts`), `100 ms` silence zeroing (`shared/src/engine/input/input-buffer.ts`), controller HUD/alert slots (`shared/src/ui/widgets/controller-shell.tsx`), haptics (`shared/src/ui/haptics/haptic-engine.ts`). |
| **Scoring & HUD** | `scaledTargetScore` (`shared/src/engine/arbiter/podium.ts`), `isLeaderTie` / `hasSoleLeader` (`shared/src/engine/arbiter/match-arbiter.ts`), placement scoring pattern (`games/sumo-dash/src/simulation.ts`, `games/color-clash/src/simulation.ts`), `banner-copy.ts`, `scoreboard.ts` (`LIVE` / `AWAY`), `RoundRankingAdapter` (`shared/src/engine/contracts/game-contract.ts`). |
| **Bots** | `createBotFill`, `WriteBotInput`, `standbyLevelFor` (`shared/src/engine/participants/bot-fill.ts`), `bot-difficulty.ts`, 4-way BFS in `heuristic.ts` for safe-tile pathing. |
| **Simulation Plumbing** | `fixed-step-clock.ts` (`120 Hz`), `flat-buffer.ts` (`88` floats), `SimInstance` & `setConnectedMask` (`game-contract.ts`), `PLAYER_COLORS` (`shared/src/ui/player-colors.ts`). |
| **Rendering** | `phaser-shell.ts` (`CANVAS` renderer inside `<HolisticMatchShell>`). |

---

## 8. Bots, Presentation & Phone Controller

### Heuristic Bot Contract

* Uses `createBotFill` / `WriteBotInput` and `bot-difficulty.ts` (`1..100` scale).
* Reads full `state` and `auxState` (nothing is hidden) and uses a 4-way BFS to path toward safe tiles away from fuses and closing walls. The bot avoids ending a path inside an outlined ring during the warning and treats the ring as urgent danger only in the last `3 s` and during the sweep.
* Difficulty tunes reaction delay, danger-map accuracy, and aggression—never fuse time, blast range, walk speed, or cooldowns.
* Standby `AWAY` takeover uses `standbyLevelFor` so a mid-round Wi-Fi drop does not eliminate a human slot.

### Screen & Phone Presentation

* **TV (`<HolisticMatchShell>`):** Procedural Neo-Brutalist Phaser 4 rendering (zero art assets). The arena shows a small `NEXT SHRINK m:ss` timer while a ring is pending. The top banner shows `BOX SHRINKING IN 3`, `2`, `1` for the last `3 s`. Left column shows `ScoreRulesPanel` + `RoundRanking`; right column shows `MatchRejoinQr`, `THRESHOLD` / `SUDDEN DEATH`, and `ScoreboardPanel` (`LIVE` / `AWAY`). Top-right `[x]` uses `MatchExitControl`.
* **Phone (`ControllerView`):** `stick-diamond` with `MOVE` joystick and `A/B/X/Y` buttons (`SHIELD` uses `cooldownMs`; `KICK` and `DASH` sweeps are driven by `pad:state.cooldownEndsAt`). Uses `pad:state` to disable `A (BOMB)` when carry count is `0` and disable `B (DASH)` while dashing.
* **Phone HUD & Alerts:** Top HUD strip (`props.hud` in `controller-shell.tsx`) displays current bomb dots, blast range, and speed level. Alert slot shows elimination rank (for example, `OUT, 3RD`).
* **Haptics:** Trigger `vibrate` / `pulseHaptic` (`shared/src/ui/haptics/haptic-engine.ts`) on knockout and when `SHIELD` activates.

---

## 9. v2-Only Non-Goals (Out of Scope for v1)

* **Keys and locks:** Colored keys and matching doors (if added in v2, doors block flames like hard walls).
* **Remote detonator (`BOOM`):** Rare pickup only in v2, never a dedicated controller button.
* **2v2 teams:** `supportsTeams` remains `false` in v1.
