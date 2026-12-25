# StrikerLab — Carrom Physics Sandbox

## Phase 5 Completed

Hardened the client and multiplayer server for smooth production play and deployment (**static frontend + Render Socket.IO server**), without changing physics math or rules.

### Environment Variables
| Scope | Variable | Description |
| --- | --- | --- |
| Client (`.env.example`) | `VITE_SERVER_URL` | Deployed Socket.IO server URL (blank in dev to use Vite `/socket.io` proxy) |
| Server (`server/.env.example`) | `PORT` | HTTP / WebSocket listen port (default `3001`, injected by Render) |
| Server (`server/.env.example`) | `CLIENT_ORIGIN` | Comma-separated CORS origin allowlist (defaults to localhost dev origins when unset) |

### Local Production Preview
```bash
npm run build
npm run build:server
# Terminal 1
npm run start:server
# Terminal 2
npm run preview
```

### Deployment (Render + Static Frontend)
1. **Backend (Render):** Push repo and create a Blueprint from `render.yaml`. Set `CLIENT_ORIGIN` to your deployed frontend URL (e.g., `https://your-app.vercel.app`). Health check uses `/health`.
2. **Frontend (Vercel / Netlify / Cloudflare Pages):** Build command `npm run build`, output directory `dist`. Set `VITE_SERVER_URL` to your Render service URL.

### Phase 5 Files Added / Updated
- `.env.example` (new) — documents `VITE_SERVER_URL`
- `server/.env.example` (new) — documents `PORT` and `CLIENT_ORIGIN`
- `render.yaml` (new) — Render Blueprint for the Socket.IO server with `/health` check
- `index.html` (updated) — title, mobile `viewport-fit=cover`, `theme-color`, meta description, inline SVG favicon
- `package.json` (updated) — added `build:server` and `start:server` scripts
- `server/tsconfig.json` (updated) — enabled production emit to `server/dist`
- `server/index.ts` (updated) — strict `CLIENT_ORIGIN` CORS allowlist, enriched `/health` JSON, graceful `SIGINT`/`SIGTERM` shutdown
- `src/net/socketClient.ts` (updated) — `VITE_SERVER_URL` production URL handling, `vite/client` type reference, exponential reconnect backoff
- `src/game/GameController.ts` (updated) — `visibilitychange` pause safety, destroyed guard for `ResizeObserver` & RAF loop
- `src/ui/ErrorBoundary.tsx` (new) — lightweight React error boundary with reload recovery (ready to wrap `<App />`)

## Phase 4 Completed

Added real-time **online 1v1 multiplayer** (for both `carrom` and `freestyle`) using **shot-vector synchronization**, throttled aim previews (~14 Hz), deterministic post-turn FNV-1a checksum checks, real RTT ping badges, 30 s reconnection tokens, and mutual rematch.

### How to Run Online Multiplayer
```bash
# Terminal 1 — Multiplayer server (port 3001)
npm run server

# Terminal 2 — Vite dev server (proxies /socket.io to localhost:3001)
npm run dev
```

### Online Room Flow
1. Host opens **Online 1v1**, picks `Carrom` or `Freestyle`, and clicks **Create Room** to get a 6-character code.
2. Guest opens **Online 1v1**, enters the room code, and clicks **Join**.
3. Active player aims locally at 0 ms latency; on release, one compact `{ roomCode, turnId, strikerX, angle, power }` payload is validated by the server and broadcast with `executeAt` for synchronized local physics playback.
4. Brief disconnects keep the player's seat reserved for `30s` using a `sessionStorage` `playerToken`.

### Phase 4 Files Added / Updated
- `package.json` (updated) — added `socket.io-client`, `express`, `socket.io`, `cors`, `@types/express`, `@types/cors`, `@types/node`, `tsx`, and `server` / `server:typecheck` scripts
- `vite.config.ts` (updated) — added `/socket.io` WebSocket dev proxy to `http://localhost:3001`
- `src/net/protocol.ts` (new) — shared event constants, payload types, and `computeWorldChecksum()`
- `src/net/socketClient.ts` (new) — typed Socket.IO client wrapper, RTT ping loop, throttled aim previews, and `sessionStorage` reconnect tokens
- `server/tsconfig.json` (new) — strict TypeScript config covering `server/`, `../src/engine/`, and `../src/net/protocol.ts`
- `server/types.ts` (new) — typed Socket.IO event contracts
- `server/roomManager.ts` (new) — 6-char room codes, seat management, shot validation, checksum comparison, mutual rematch, and 30 s disconnect grace timers
- `server/index.ts` (new) — Express + HTTP + Socket.IO server with `/health` endpoint
- `src/game/GameController.ts` (updated) — online match lifecycle, throttled aim preview sync, remote shot playback, turn checksum verification, reconnect & forfeit handling
- `src/ui/StartMenu.tsx` (updated) — added **Online 1v1** tab with **Create Room**, **Copy** code, and **Join** flow
- `src/ui/Scoreboard.tsx` (updated) — added live RTT ping badge and opponent disconnect countdown banner
- `src/ui/MatchEndModal.tsx` (updated) — added mutual rematch confirmation state for online matches
- `src/App.tsx` (updated) — wired online lobby, room code badge, and turn lock indicators

## Phase 3 Completed

Added the pure TypeScript rules engine for strictly two modes (`carrom` Classic and `freestyle` Points), Local 2-Player pass-and-play, a mode-aware ghost-ball raycast AI (`easy` / `medium` / `hard`), animated AI turns, center coin respawning, and frosted-glass HUD overlays.

### Supported Modes & AI Difficulties
- **`carrom` (Classic):** Player 1 (White, 9 coins) vs Player 2 / AI (Black, 9 coins), Queen + cover bonus, striker foul & due coin return.
- **`freestyle` (Points):** Any coin scores (`White = 20`, `Black = 10`, `Queen = 50` with cover), `-10` pt striker foul, first to `120` pts or highest score on clear.
- **Play Types:** `vs-ai` (`easy`, `medium`, `hard`) and `local-2p`.

### Phase 3 Files Added / Updated
- `src/engine/types.ts` (updated) — added `PlayType`, `AiDifficulty`, `PlayerIndex`, `MatchConfig`
- `src/engine/rules/types.ts` (new) — `RuleEngine`, `RuleState`, `TurnOutcome`, `RuleEvent`, `QueenStatus`, `RespawnRequest`
- `src/engine/rules/classicCarrom.ts` (new) — Classic White/Black rules with Queen + cover and due/foul handling
- `src/engine/rules/freestyle.ts` (new) — Freestyle points rules with Queen + cover and target score (`120`)
- `src/engine/rules/resolver.ts` (new) — `getRuleEngine(mode)` factory
- `src/engine/ai.ts` (new) — pure mode-aware ghost-ball raycast AI with line-of-sight clearance & difficulty jitter
- `src/game/GameController.ts` (updated) — turn state machine (`menu` / `playing` / `ended`), top/bottom baseline switching, center spiral coin respawning, and 3-stage AI slide/aim/fire animation
- `src/ui/StartMenu.tsx` (new) — mode toggle (`Carrom` | `Freestyle`), `vs AI` | `Local 2P`, and difficulty selector
- `src/ui/Scoreboard.tsx` (new) — floating HUD with turn highlight, pips/score, Queen status badge, due badges, and rule event toasts
- `src/ui/MatchEndModal.tsx` (new) — winner summary with **Rematch** and **Main Menu** actions
- `src/App.tsx` (updated) — wires `StartMenu`, `Scoreboard`, and `MatchEndModal` cleanly over the canvas

## Phase 2 Completed

Added zero-latency procedural Web Audio foley, pooled boric powder & glide trail effects, damped micro screen shake, darkening pocket drop animations, and unified desktop + mobile touch Pointer Events controls — without modifying `src/engine/`.

### Phase 2 Files Added / Updated
- `src/audio/soundEngine.ts` (new) — Web Audio API synthesizer with velocity-scaled coin clacks, hollow rosewood rail thuds, two-stage pocket drops, flick release, per-category throttling, and master compressor
- `src/renderer/particles.ts` (new) — fixed-size object pools for boric powder puffs (`128`), glide trails (`160`), pocket drop animations (`24`), and damped micro screen shake
- `src/input/controls.ts` (new) — unified mouse/touch Pointer Events controller with larger touch hit targets, pointer capture, dead-zone cancel, `R` reset, and `M` mute toggle
- `src/renderer/drawGame.ts` (updated) — renders glide trails, pocket darkening falls, boric powder bursts, and board shake transform
- `src/game/GameController.ts` (updated) — consumes `world.eventBuffer` to trigger audio/particles/shake and exposes `toggleMute()` / `isMuted()`
- `src/App.tsx` (updated) — adds **Sound (M)** / **Muted (M)** toggle, `Phase 2` badge, and touch-safe viewport framing (`h-dvh`, `overscroll-none`, safe-area padding)

## Phase 1 Completed

Built the decoupled, deterministic 2D Carrom physics engine, offscreen-cached board renderer, `GameController`, and thin React HUD shell with a live Physics Tuner panel. Mode types (`carrom` | `freestyle`) are wired from day one with zero React/DOM/Canvas dependencies inside `src/engine/`.

### Files Added
- Project scaffold: `package.json`, `index.html`, `tsconfig.json`, `vite.config.ts` (`@tailwindcss/vite`), `src/main.tsx`, `src/index.css` (`@import "tailwindcss";`)
- Engine (`src/engine/` — pure TypeScript only):
  - `src/engine/constants.ts` — ICF `740 × 740` mm board geometry, piece radii/masses, fixed timestep settings, and default physics parameters
  - `src/engine/types.ts` — `GameMode`, `PieceKind`, `Piece`, `PhysicsParams`, `ShotEvent`, `WorldState`
  - `src/engine/vector.ts` — allocation-free vector helpers
  - `src/engine/pockets.ts` — 4 corner pockets, pocket mouth check, and speed-sensitive lip-out capture detection
  - `src/engine/physics.ts` — deterministic fixed-timestep solver with sub-stepping, pairwise circle collisions with tangential friction/spin, rail bounce, Coulomb + viscous deceleration, and initial 19-coin hexagonal rack
- Renderer (`src/renderer/`):
  - `src/renderer/boardCache.ts` — DPR-aware offscreen canvas cache of the wooden rosewood frame, birch playing surface, rosette, diagonal arrows, baselines, and recessed pockets
  - `src/renderer/drawGame.ts` — dynamic rendering of turned coins, pearl striker, ready halo, and slingshot aim guide
- Controller (`src/game/`):
  - `src/game/GameController.ts` — owns `requestAnimationFrame`, fixed-timestep accumulator, `ResizeObserver`, pointer aiming/baseline dragging, automatic striker re-seating, and throttled HUD updates
- UI:
  - `src/App.tsx` — thin HUD shell (mode selector, live counters, reset button, baseline slider, toggleable Physics Tuner panel)

### How to Run
```bash
npm install
npm run dev
```

### Verification
- `npx tsc --noEmit` — passed (exit code 0)
- `npx tsc -p server/tsconfig.json` — passed (exit code 0, emitted `server/dist`)
- `npm run build` — passed (exit code 0)

### Controls
- **Position striker:** Drag horizontally along the bottom baseline (touch-friendly band), or use the bottom **Striker** slider
- **Aim & shoot:** Pull back directly on the striker and release (pull back into the dead zone to cancel)
- **Mute / unmute audio:** Click **Sound (M)** / **Muted (M)** or press `M`
- **Reset board:** Click **Reset (R)** or press `R`
- **Tune physics:** Toggle **Physics Tuner** in the top bar

### Default Physics Parameters
| Parameter | Default |
| --- | --- |
| Logical board size | `740 × 740` (`1 unit = 1 mm`) |
| Coin / Striker / Pocket radius | `15.9` / `20.65` / `22.25` |
| Coin / Queen / Striker mass | `1.0` / `1.0` / `2.88` |
| Fixed timestep / substeps | `1/120 s` / `8` |
| `friction` | `390` u/s² |
| `linearDamping` | `0.42` |
| `pieceRestitution` | `0.91` |
| `railRestitution` | `0.78` |
| `pieceTangentFriction` | `0.08` |
| `railTangentFriction` | `0.06` |
| `pocketCaptureFactor` | `0.74` |
| `maxLaunchSpeed` | `1550` u/s |
| `sleepSpeed` | `3.5` u/s |
| `pocketRimMaxSpeed` | `1200` u/s |
