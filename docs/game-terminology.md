# Game Terminology

A plain-language reference for common game-design, UX, simulation, and networking terms.

## Game Feel & Mechanics

### Coyote Time
A short grace window after a character walks off a ledge during which a jump input still succeeds. It compensates for human reaction time so platforming feels fair rather than finicky.

*Example:* A player runs off a cliff edge and presses Jump 80 ms later, and the character still jumps instead of falling.

### Hitstop
A brief pause in animation or simulation—often 2 to 6 frames—right when a heavy attack lands. It gives collisions weight and lets the player's eye register the hit.

*Example:* When a sword strike connects with a boss, both fighters freeze for 4 frames while sparks fly before the enemy recoils.

### Impact Frame
A single high-contrast or stylized visual frame inserted at the moment of a hit to emphasize power. Unlike hitstop, which controls timing, an impact frame is a visual flash.

*Example:* On a critical punch, the screen flashes to a black-and-white silhouette for one frame before returning to normal color.

### Input Buffering
Storing a player's button press for a short window before an action can start, then firing it on the first valid frame. It prevents dropped inputs when a player presses a button slightly too early.

*Example:* A player presses Jump 5 frames before landing on the ground, and the character jumps immediately upon touching down.

### Screen Shake
A brief, controlled offset applied to the game camera to sell force, explosions, or damage. Good screen shake decays quickly so it adds punch without hurting readability.

*Example:* A grenade explodes nearby, jostling the camera by a few pixels for 150 ms and settling smoothly back to center.

### Telegraphing
Giving players a clear visual or audio cue before a dangerous attack or event happens. It turns sudden damage into a readable test of skill.

*Example:* A boss raises its hammer and glows red for one second before slamming the floor, giving players time to dodge.

### Knockback / Impulse
An instant change in velocity applied to an entity on impact, pushing it away from a source of force. Unlike steady acceleration, an impulse applies all at once in a single step.

*Example:* A shotgun blast applies an instantaneous backward impulse to a target, sliding it across the floor before friction slows it down.

### I-Frames (Invincibility Frames)
A temporary window during which an entity cannot take damage or be hit. They prevent unfair instant-kill chains and reward well-timed dodges.

*Example:* After taking damage, a player character blinks for one second and passes safely through nearby hazards until the blinking stops.

### Hitstun / Blockstun
A short recovery lock that prevents a character from acting after being hit (`hitstun`) or after blocking an attack (`blockstun`). The difference between stun duration and the attacker's recovery determines who can act first.

*Example:* A heavy kick puts a defender in 18 frames of hitstun, leaving them open to a follow-up combo, while blocking it causes only 8 frames of blockstun.

### Squash and Stretch
Deforming a sprite or mesh along its motion axis while preserving its overall volume. It makes movement feel elastic, lively, and physical.

*Example:* A slime flattens wide as it hits the floor, then stretches tall as it springs upward into its next jump.

### Easing / Tweening
Interpolating a value from a start state to an end state over time (`tweening`) using a non-linear curve (`easing`) instead of constant speed. It makes UI panels, cameras, and animations feel natural rather than robotic.

*Example:* A victory banner slides onto the screen fast and slows gently into place using an ease-out curve.

### Kiting
Moving away from a pursuer while attacking or keeping them at a preferred range. It lets slower or fragile characters deal damage without taking hits.

*Example:* An archer fires an arrow, sprints backward while the enemy chases, turns to shoot again, and repeats.

### Choke Point
A narrow passage or bottleneck in a map that forces players or units through a tight area. Choke points concentrate combat and make area-denial abilities stronger.

*Example:* A single narrow bridge connects two halves of an arena, so defenders place traps there to block the opposing team.

### Snowballing
A feedback loop where an early advantage creates resources or map control that makes gaining further advantages easier. Left unchecked, snowballing can make the rest of a match feel decided too early.

*Example:* Winning the first skirmish grants extra gold for stronger gear, which helps the leading team win every later fight even more easily.

### Comeback Mechanic
A rule or bonus that helps trailing players close the gap and stay competitive. Good comeback mechanics create tension without erasing the value of playing well early.

*Example:* A kart racer in last place receives faster boost items than the racer in first place.

### Rubber-Banding
A specific comeback technique that adjusts AI speed or physics behind the scenes to keep rivals close to the player. Excessive rubber-banding feels unfair because a lead never seems to stick.

*Example:* An AI opponent far behind the player gets a hidden top-speed boost until it catches up to within view.

### Pacing
The rhythm of tension, action, and rest across a round, level, or match. Strong pacing gives players time to breathe between intense moments so peaks still feel exciting.

*Example:* A survival wave shooter follows two minutes of heavy swarms with a 20-second shop break before the next boss wave.

---

## UX & Perceived Latency

### Perceived Latency
How fast or responsive a system feels to the user, regardless of the true round-trip time on the wire. Visual feedback, sound, and animation timing often shape perceived latency more than raw milliseconds.

*Example:* Playing a crisp click sound and button press animation the instant a player taps "Ready" makes a 60 ms network round trip feel instantaneous.

### Optimistic UI
Updating the interface immediately when the user acts, before the server confirms the change, and rolling back only if the request fails. It removes awkward pauses in menus and controls.

*Example:* When a player toggles their ready state, the checkmark lights up right away while the confirmation packet is still in flight.

### Graceful Degradation
Continuing to work with reduced fidelity or fewer features when a preferred capability is unavailable, instead of crashing or blocking the user.

*Example:* If high-detail particle effects or a fast peer-to-peer connection fail, the game automatically falls back to simpler visuals or a relay connection so play continues.

### Progressive Disclosure
Showing only the essential controls or options up front, and revealing advanced settings only when the user asks for them. It keeps first-time screens calm and easy to scan.

*Example:* A lobby screen shows only "Start" and "Players," while match timers and physics modifiers sit behind an "Advanced Rules" drawer.

### Information Scent
Clear visual, textual, or spatial cues that tell a user what a control or path will do before they commit to it. Strong scent reduces guesswork and wrong turns.

*Example:* A glowing doorway framed by ammo icons signals that stepping through leads to a supply room or next combat zone.

### Affordance
A design property of an object or UI element that signals how it can be used. Good affordances match what players already expect from shape, color, and motion.

*Example:* A raised, brightly lit pad on the floor suggests stepping on it will trigger a launch or switch, whereas a flat dark tile looks like background floor.

### Deadzone
A small threshold around a joystick or touch-pad center where tiny movements are ignored. It prevents accidental drift caused by worn hardware or resting thumbs.

*Example:* Ignoring thumbstick tilt below 12% stops a character from creeping sideways when the player takes their thumb off the stick.

---

## Simulation, Systems & Networking

### Fixed-Step Loop
A game loop that advances physics and gameplay rules in constant time slices (for example, every 16.67 ms) regardless of how fast the screen renders. It keeps movement, collisions, and timers consistent across 60 Hz and 144 Hz displays.

*Example:* A physics world steps in fixed 1/60 s increments, accumulating elapsed frame time and running zero, one, or more steps per render frame.

### Spiral-of-Death Clamping
Capping the maximum elapsed frame time or maximum simulation steps per render frame so a slow frame does not trigger an ever-growing backlog of catch-up steps. Without clamping, each slow frame causes more simulation work, which makes the next frame even slower.

*Example:* After a laptop wakes from sleep with a 2-second delta, the loop clamps elapsed time to 100 ms so the game does not freeze trying to simulate 120 catch-up ticks at once.

### Client-Side Prediction
Running the player's movement locally as soon as they press a control, instead of waiting for the server to confirm the new position. If the server later disagrees, the client reconciles its state to match the server.

*Example:* A player pushes forward on a 50 ms connection and sees their character move immediately, while the client quietly corrects any small mismatch when the server's snapshot arrives.

### Interpolation / Extrapolation
Two ways to render remote entities smoothly between discrete network snapshots. **Interpolation** renders slightly in the past between two known snapshots; **extrapolation** guesses future movement from velocity when no newer snapshot has arrived yet.

*Example:* A client renders remote players 50 ms behind real time by blending between the last two snapshots (interpolation), and briefly projects forward along their velocity vector if one packet arrives late (extrapolation).

### Rollback Netcode
A technique where each client predicts remote inputs and simulates immediately, then rewinds and re-simulates from an earlier tick if a late input packet contradicts the prediction. It preserves zero-delay local feel in fast action games without waiting on round-trip latency.

*Example:* In a fighting game, a punch starts on frame 10 locally; when the opponent's block input from frame 9 arrives two frames later, the engine rewinds to frame 9, applies the block, and replays to frame 11 in one frame.

### Authoritative Host / Server
A single source of truth that owns the official game state, validates player inputs, and resolves collisions and scores. Clients send inputs and render what the authority confirms, which prevents cheating and conflicting world states.

*Example:* Two players claim to grab the same power-up on their own screens, and the authoritative host decides who reached it first and broadcasts the official winner.

### Tick Rate
The frequency at which a simulation advances its game state, measured in Hertz (ticks per second). Higher tick rates reduce input-to-state delay and improve collision precision at the cost of more CPU and bandwidth.

*Example:* A 60 Hz server updates positions, hitboxes, and cooldowns 60 times every second, or once every 16.67 ms.

### Determinism
The property that identical starting state and identical inputs always produce the exact same state sequence across runs and machines. Determinism makes replays, lockstep sync, and rollback netcode possible.

*Example:* Replaying a recorded match input log with the same seeded random generator reproduces every bounce and score down to the exact tick.

### Idempotency
The property that applying the same message or operation more than once produces the same result as applying it once. It lets systems safely retry unreliable messages without duplicating effects.

*Example:* Sending a "Set Player Ready" command with sequence ID 42 twice over a flaky network marks the player ready once instead of toggling them back to unready.

### Backpressure
A flow-control mechanism where a slow consumer signals an upstream producer to slow down, batch, or drop stale work instead of letting queues grow without bound. In real-time games, dropping old snapshots is often better than buffering stale ones.

*Example:* When a client's send buffer fills up, the server skips sending older state snapshots and sends only the newest one instead of queuing a multi-second backlog.

### Liveness
A system guarantee that good or expected progress eventually happens rather than stalling forever. Even if packets drop or a player disconnects, the match does not freeze indefinitely.

*Example:* A lobby countdown still finishes and starts the match—or returns cleanly to the menu—even if one disconnected player never sends an acknowledgment.

### Deadlock Freedom
A guarantee that two or more tasks or participants never wait on each other in a cycle where none can proceed. In multiplayer systems, clear ownership and timeouts prevent circular waits.

*Example:* A round-end handshake never leaves the host waiting for a client confirmation while the client waits for the host to unlock input, because the host advances on a bounded timeout.

### Linearizability
A consistency guarantee where every operation appears to take effect atomically at a single point in time between its start and completion, matching a single global order. Players and observers never see contradictory ordering of events.

*Example:* If Player A scores before Player B crosses the finish line, every screen and scoreboard sees A's score recorded before B's finish, never the reverse.

### Vacuously True
A logical statement over a collection that evaluates to true simply because the collection is empty, leaving no counterexamples. In game code, vacuous checks can hide bugs if an empty list passes a rule like "all players ready."

*Example:* A check like `players.every(p => p.isAlive)` returns `true` when `players` is empty, which could accidentally trigger a win condition unless the code also checks `players.length > 0`.
