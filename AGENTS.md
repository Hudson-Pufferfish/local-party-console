# AGENTS.md

Local party game console: TypeScript + Vite, SolidJS 2, Tailwind, Phaser 4, Fastify + raw `ws`, WebRTC DataChannel.

## Commands

- Typecheck: `pnpm -r typecheck`
- Tests: `pnpm -r test`
- Build web shells: `pnpm --filter @screen exec vite build && pnpm --filter @controller exec vite build`

## Core Rules

- Keep `/server` relay-only (no physics/simulation). Keep `games/<id>/src/simulation.ts` headless and deterministic.
- Do not hardcode game-specific rules or IDs into `/server`, `/screen`, or `/controller`.
- Reuse `@shared/*` exports (`shared/package.json`). Use `@shared/*` aliases in `screen`, `controller`, and `games/*`.
- Bump `CONTROLLER_REV` in `shared/src/engine/net/sdp/qr-target.ts` only when phone controller behavior changes.
- Write concise, high-signal tests for real caller-visible behavior. Do not commit secrets or `.env` files.
