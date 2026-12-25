# StrikerLab — Browser Carrom Game

StrikerLab is a browser-based 2D Carrom game built with TypeScript, Vite, React, Tailwind CSS v4, HTML5 Canvas 2D, and a Node.js + Express + Socket.IO backend for online 1v1 multiplayer.

The core physics engine, rules engine, and AI live inside `src/engine/` as pure TypeScript with zero DOM, React, or Canvas dependencies so the exact same simulation runs deterministically in both the browser and the multiplayer server.

---

## Modes & Play Types

### Game Modes
- **Classic Carrom (`carrom`):** 19 coins (9 White, 9 Black, 1 red Queen). Each player is assigned a coin color (`White` or `Black`) and must clear their own coins. The Queen requires a cover shot.
- **Disc Pool (`disc-pool`):** 18 coins (9 White, 9 Black, no Queen). Each player shoots their assigned color; first player to pocket all 9 of their own coins wins immediately.
- **Freestyle (`freestyle`):** 19 coins. Any coin scores points (`White = 20`, `Black = 10`, `Queen = 50` with cover). First to `120` points or highest score when the board clears wins.

### Play Types
- **vs AI (`vs-ai`):** Ghost-ball raycast AI across `easy`, `medium`, and `hard` difficulties. In Disc Pool, the AI targets only its assigned coin color with no Queen logic.
- **Local 2-Player (`local-2p`):** Pass-and-play on one device with baseline striker draggers at both the top and bottom ends (inactive side dimmed).
- **Online 1v1 (`online`):** Real-time multiplayer using shot-vector synchronization, 6-character room codes, throttled aim previews (~14 Hz), deterministic FNV-1a post-turn checksums, RTT ping display, 30 s `playerToken` reconnection grace window, and mutual rematch.

### Core Rules & Timer
- **Player Color Selection:** In Classic Carrom and Disc Pool, Player 0 can choose `White` or `Black` (`YOUR COINS` selector in the start menu), synced as `player0Color` across both client and server.
- **0-Score Striker Foul Rule:** Scratching with `0` score/pocketed coins causes zero deduction, zero negative score, and no pending due/debt counter (`"Foul — turn passed"`). Deducts and returns 1 coin (or `-10 pts` clamped at `>= 0` in Freestyle) only when the fouling player has already scored (`> 0`).
- **15-Second Shot Timer:** Shared `TURN_TIME_LIMIT_MS = 15_000` constant in `src/net/protocol.ts`. The avatar countdown ring shifts from gold (`15–9s`, `#F2C15A`) to amber (`8–6s`, `#F59E0B`) to pulsing crimson (`5–1s`, `#E11D2A`) with Web Audio ticks (`5–3s` single tick, `2–1s` urgent double-tick, `0s` timeout buzzer). The timer pauses during coin motion, hidden tabs, match end, and offline modals (stays server-authoritative in Online 1v1).

---

## Controls & Shortcuts

- **Position striker:** Drag horizontally along the active baseline or use the wood-track striker dragger.
- **Aim & shoot:** Pull back directly on the striker and release (pull back into the dead zone to cancel).
- **Mute / unmute audio:** Click the audio button in the navbar or press `M`.
- **Reset board:** Click the reset button in the navbar or press `R`.
- **Physics Tuning:** Open **Physics** in the navbar to adjust board feel with draft state, `Save`, `Default`, and `localStorage` persistence (`strikerlab_physics_v1`). Locked to defaults during Online 1v1 matches for determinism.

---

## How to Run

### Local Development
```bash
npm install
npm run dev
```

### Online Multiplayer (Dev)
```bash
# Terminal 1 — Multiplayer server (port 3001)
npm run server

# Terminal 2 — Vite dev server (proxies /socket.io to localhost:3001)
npm run dev
```

### Local Production Preview
```bash
npm run build
npm run build:server
# Terminal 1
npm run start:server
# Terminal 2
npm run preview
```

### Environment Variables
| Scope | Variable | Description |
| --- | --- | --- |
| Client (`.env.example`) | `VITE_SERVER_URL` | Deployed Socket.IO server URL (blank in dev to use Vite `/socket.io` proxy) |
| Server (`server/.env.example`) | `PORT` | HTTP / WebSocket listen port (default `3001`, injected by Render) |
| Server (`server/.env.example`) | `CLIENT_ORIGIN` | Comma-separated CORS origin allowlist (defaults to localhost dev origins when unset) |

### Deployment (Render + Static Frontend)
1. **Backend (Render):** Push the repo and create a Blueprint from `render.yaml`. Set `CLIENT_ORIGIN` to the deployed frontend URL (for example, `https://your-app.vercel.app`). Health check uses `/health`.
2. **Frontend (Vercel / Netlify / Cloudflare Pages):** Build command `npm run build`, output directory `dist`. Set `VITE_SERVER_URL` to the Render service URL.

### Online Room Flow
1. Host selects **Online 1v1**, picks a mode (`Carrom`, `Disc Pool`, or `Freestyle`) and preferred color (where applicable), and clicks **Create Room** to receive a 6-character code.
2. Guest selects **Online 1v1**, enters the room code, and clicks **Join**.
3. The active player aims locally at 0 ms latency; on release, one compact `{ roomCode, turnId, strikerX, angle, power }` payload is validated by the server and broadcast with `executeAt` for synchronized local physics playback.
4. Brief disconnects keep the player's seat reserved for `30s` using a `sessionStorage` `playerToken`.

---

## Project Architecture

- `src/engine/` — Pure TypeScript simulation, rules, and AI (no DOM, React, or Canvas imports):
  - `constants.ts` — ICF `740 × 740` mm geometry, `BASELINE_END_MARGIN = 158`, radii, masses, timestep settings, and default physics parameters
  - `types.ts` — `GameMode`, `PlayType`, `AiDifficulty`, `PlayerIndex`, `CoinColor`, `MatchConfig`, `Piece`, `PhysicsParams`, `ShotEvent`, `WorldState`
  - `vector.ts` — allocation-free vector math
  - `pockets.ts` — 4 corner pockets, mouth check, and speed-sensitive lip-out capture detection
  - `physics.ts` — deterministic fixed-timestep solver with sub-stepping, pairwise collisions with tangential friction/spin, rail bounce, Coulomb + viscous deceleration, and initial racks
  - `ai.ts` — mode-aware ghost-ball raycast AI with line-of-sight clearance and difficulty jitter
  - `rules/` — `types.ts`, `classicCarrom.ts`, `discPool.ts`, `freestyle.ts`, and `resolver.ts` (`getRuleEngine(mode)`)
- `src/audio/soundEngine.ts` — Procedural Web Audio API foley synthesizer (no external assets)
- `src/input/controls.ts` — Unified mouse/touch Pointer Events input handler with pointer capture and keyboard shortcuts
- `src/net/` — Shared network `protocol.ts` (`TURN_TIME_LIMIT_MS`, `computeWorldChecksum()`) and typed `socketClient.ts`
- `src/renderer/` — DPR-aware offscreen-cached board (`boardCache.ts`), instanced sprite atlas renderer (`drawGame.ts`), and SoA pooled particle system (`particles.ts`)
- `src/game/GameController.ts` — Owns `requestAnimationFrame`, fixed-timestep accumulator, `ResizeObserver`, turn state machine, shot timer, AI animation, online sync, and throttled HUD snapshots
- `src/ui/` — Thin React HUD and modals: `StartMenu.tsx`, `Scoreboard.tsx`, `StrikerDragger.tsx`, `PhysicsModal.tsx`, `MatchEndModal.tsx`, `ErrorBoundary.tsx`
- `src/App.tsx` — Shell layout, navbar, vertical flex game stage, and top-level modal overlays
- `server/` — Express + Socket.IO server: `index.ts`, `roomManager.ts`, `types.ts`, `tsconfig.json`

---

## Development Phases (Chronological)

### Phase 1 — Core Physics Engine & Canvas Shell
- Built the decoupled `740 × 740` deterministic 2D physics engine inside `src/engine/` (`constants.ts`, `types.ts`, `vector.ts`, `pockets.ts`, `physics.ts`).
- Added offscreen-cached board rendering (`src/renderer/boardCache.ts`), dynamic piece rendering (`src/renderer/drawGame.ts`), `GameController.ts`, and thin React HUD shell (`src/App.tsx`).

### Phase 2 — Audio, Particles & Touch Controls
- Added `src/audio/soundEngine.ts` (zero-latency Web Audio API synthesis, per-category throttling, master compressor).
- Added `src/renderer/particles.ts` (fixed-size pools for boric powder puffs, glide trails, pocket drops, and damped micro screen shake).
- Added `src/input/controls.ts` (unified desktop + mobile Pointer Events, touch hit targets, dead-zone cancel, `R` reset, `M` mute).
- Updated `GameController.ts`, `drawGame.ts`, and `App.tsx` with touch-safe viewport framing (`h-dvh`, `overscroll-none`, safe-area padding).

### Phase 3 — Rules Engine, Local 2P & Smart AI
- Added `src/engine/rules/` (`types.ts`, `classicCarrom.ts`, `freestyle.ts`, `resolver.ts`) and `src/engine/ai.ts`.
- Added turn state machine, baseline switching, center spiral coin respawning, and 3-stage AI slide/aim/fire animation in `GameController.ts`.
- Added floating UI overlays: `src/ui/StartMenu.tsx`, `src/ui/Scoreboard.tsx`, and `src/ui/MatchEndModal.tsx`.

### Phase 4 — Online 1v1 Multiplayer
- Added `socket.io-client` on the client and `express`, `socket.io`, `cors`, `tsx` on the server with `/socket.io` Vite dev proxy (`vite.config.ts`).
- Added `src/net/protocol.ts`, `src/net/socketClient.ts`, `server/index.ts`, `server/roomManager.ts`, `server/types.ts`, and `server/tsconfig.json`.
- Implemented shot-vector synchronization, ~14 Hz aim previews, FNV-1a checksum verification, RTT ping badges, 30 s reconnect tokens, and mutual rematch.

### Phase 5 — Production Readiness & Deployment
- Added `.env.example`, `server/.env.example`, `render.yaml`, and `src/ui/ErrorBoundary.tsx`.
- Added `build:server` and `start:server` scripts in `package.json`, production emit config in `server/tsconfig.json`, strict `CLIENT_ORIGIN` CORS allowlist, enriched `/health` JSON, and graceful `SIGINT`/`SIGTERM` shutdown in `server/index.ts`.
- Updated `index.html`, `src/net/socketClient.ts` (`VITE_SERVER_URL` and exponential backoff), and `GameController.ts` (`visibilitychange` pause safety and destroyed guards).

---

## Visual & Rendering Pipeline Upgrades

All rendering improvements preserve 1:1 physics silhouettes and keep zero changes to `src/engine/` collision math.

1. **Visual Theme & Baseline Geometry:**
   - Increased `BASELINE_END_MARGIN` to `158` (`STRIKER_MIN_X = 158`, `STRIKER_MAX_X = 582`) so horizontal and vertical end-circles sit `57.28 mm` center-to-center (`25.48 mm` clear wood gap) with zero overlap at all four corners.
   - Blonde hardwood frame (`#DEC49E`–`#C8A87B`) with 45° mitered corners, chamfered gussets, horizontal-grain birch surface (`#EAD4AE`–`#DFC394`), deep forest green felt corner pockets (`#0D5E32`–`#073A1E`), double-line baselines with pale-wood gap red moons (`#C91E20`), pocket-facing diagonal arrows with open circles at `(137.75, 137.75)` and ~270° dual-arrowhead arcs, and an 8-point center compass rose.
   - Added `setStrikerPositionForPlayer(player, t)` and play-type-aware draggers (top & bottom in Local 2P, bottom only in vs AI, local seat only in Online 1v1).
2. **Procedural Modelling:**
   - Implemented seeded Mulberry32 PRNG and 2D value noise / fBM (`fbm2D`) with zero external textures and zero `Math.random()` inside caches.
   - Synthesizes plank bands, rail-aligned wood grain, corner gussets, felt speckle texture, parametric markings, and lathe-turned coin/striker sprites.
3. **Noise Displacement:**
   - Domain-warped wood fiber height maps with central finite-difference micro-bump lighting, resting boric powder veil, sub-pixel displaced ink lines/circles, noise-displaced felt cavities, organic coin lathe grooves, and turbulent powder puff drift.
4. **Fractal Branching:**
   - Deterministic depth-bounded recursive branching (`drawFractalBranch`, max depth `3`) and `drawWoodMicroVeins()` for center rose filigree, corner gusset scrollwork, faint medullary wood checks (`alpha 0.03–0.07`), and miniature striker emblem ray forks.
   - Added pooled 2-generation branching powder plume tendrils (`MAX_TENDRILS = 64`) on high-impulse hits (`speed > 340`).
5. **Instancing Pipeline:**
   - Single offscreen **Sprite Atlas** rebuilt only on significant DPR change; draws all pieces via two-pass instanced `drawImage` blits (Pass 1: shadows & contact bounce; Pass 2: opaque bodies & rotating striker).
   - Converted particle/trail/tendril pools to flat Structure-of-Arrays (`Float32Array` / `Uint8Array`) buffers with shared `powderSprite` and `trailSprite` templates.
   - Instanced one master rail texture across all 4 mitered rails and one master emerald felt texture across all 4 corner pockets.
6. **PBR Materials:**
   - Baked `albedo`, `roughness`, `normal`, `ao`, `clearcoat`, and dielectric Fresnel (`F0 = 0.04`) against overhead key light `L = normalize(-0.42, -0.52, 0.74)`.
   - Birch plywood (`roughness 0.42–0.58`, `clearcoat 0.15`), satin hardwood rails (`roughness 0.30–0.42`, `clearcoat 0.35`), matte pocket felt (`roughness 0.95`, `specular 0.02`), and unrotated world-space `coinSpec`/`strikerSpec` catchlight overlays.
7. **Opaque Piece State Isolation Fix:**
   - Wrapped every render pass and specular overlay in `ctx.save()` / `ctx.restore()` with explicit `globalAlpha = 1` and `globalCompositeOperation = 'source-over'` resets before every coin and striker blit to prevent `globalAlpha` leaks.
   - Kept 100% solid opaque turned-wood coins (`white`, `black`, `queen`) and ivory striker with zero board markings bleeding through.
8. **Subsurface Scattering (SSS):**
   - Baked warm internal scatter gradients directly into the opaque sprite atlas: waxy amber-cream glow on the ivory striker, deep ruby-to-scarlet rim band (`#E33B34` → `#9B1416`) on the Queen, subtle golden-honey warmth on white beechwood coins, and zero SSS on charcoal black coins for contrast.
   - Added subtle sunlit edge scatter on inner rail lips and chamfered gussets.
9. **Volumetric Light:**
   - Pre-baked `lightOverlay` (`createVolumetricLightOverlay`) with an overhead lamp pool, 3 subtle diagonal light shafts (`#FFF6E0`, `alpha 0.04–0.068`), and an outer frame vignette, composited as an isolated `'screen'` pass (`globalAlpha = 0.36`).
   - Added brightness boost for powder motes inside the central light cone and `16` pre-allocated ambient floating dust motes (desktop only).
10. **Global Illumination:**
    - Baked golden-amber rail bounce washes (`#E8C48B`, `alpha 0.08–0.11`), birch up-bounce cream highlights along lower inner rail lips, cool-green indirect felt tint around pocket rims, and a faint warm blush around the center rose.
    - Expanded the master Sprite Atlas to `5 × 2` (`whiteBounce`, `queenBounce`, `strikerBounce`) for Pass 1 piece-to-board color bleed strictly beneath pieces.
11. **Color Grading:**
    - Applied warm-key / cool-shadow split-toning baked into caches: cool-neutral espresso/slate crevices and shadows, calm plywood saturation, crisp piece separation (`white` `#EFE0C4`/`#D5B98E`, `black` `#222428`/`#3A3E44`, `queen` `#C21C22`/`#8E1016`), and a harmonized outer studio radial gradient (`#332720 → #1E1918 → #101014`).
12. **Mobile Performance Optimization:**
    - Detected coarse-pointer / narrow screens to cap DPR (`1.75` mobile / `2.0` desktop), use `{ alpha: false }` on the main canvas context with an opaque `#1E1918` fill, and ignore tiny address-bar resize jitter (`<4 px` width / `<6 px` height).
    - Decoupled the mobile **Sprite Atlas** (`6 × 2` cells, `>= 181 px` square, clamped `<= 4.0×`) from desktop rendering and enabled `imageSmoothingEnabled = true` with `imageSmoothingQuality = 'high'` for opaque coin and striker blits. Baked Mulberry32 lathe geometry, fBM noise grain/groove displacement, two-layer grounded contact AO, PBR clearcoat/Fresnel overlays, striker/Queen micro-caustics, opaque SSS warmth, overhead lamp catchlights, and warm-key/cool-shadow color grading strictly on mobile (`src/renderer/drawGame.ts`).
    - Flattened the volumetric light overlay directly into the static board cache on mobile, scaled particle budgets (`40` dust / `20` tendrils / `0` ambient motes vs `128` / `64` / `16`), removed live `backdrop-blur` filters, and added `touch-action: none` / `-webkit-user-select: none`.

---

## Gameplay, Audio & UI Updates

- **Scoreboard & Wood-Track Striker Dragger (`src/ui/Scoreboard.tsx`, `src/ui/StrikerDragger.tsx`, `src/App.tsx`):**
  - Symmetrical `grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]` header with `overflow-hidden`, `min-w-0` columns, fixed square avatar tiles (`w-9 h-9 sm:w-11 sm:h-11 md:w-12 md:h-12`), pinned inner countdown rings, and wrapping center status text (`max-w-[38vw] sm:max-w-[220px]`), locked to `--board-size` via `ResizeObserver` in a normal vertical flex flow so avatars and badges never overflow on narrow screens.
  - Replaced plain range inputs with a tactile recessed satin hardwood capsule track and oversized ivory striker knob driven directly by Pointer Events (`48px` vertical touch target), with exact clear-side interval snapping (`resolveLegalStrikerX`) and a brisk ease-out glide/lift animation (`visualStrikerX` / `toggleLift`) when hopping across baseline coins.
- **Luxury Clubroom Navbar & Shell (`src/App.tsx`):**
  - Single-row `h-12` walnut/brass/ivory/emerald navbar with `shrink-0 whitespace-nowrap` (zero overlap from `320px` to ultrawide), miniature 8-point compass striker emblem, `STRIKERLAB` wordmark, mode pill, and responsive icon+label controls (`Audio`, `Reset`, `Physics`, `Menu / Leave`).
- **15-Second Shot Timer & Physics Tuning Modal (`src/net/protocol.ts`, `src/ui/PhysicsModal.tsx`):**
  - Unified `TURN_TIME_LIMIT_MS = 15_000` across client and server with calibrated countdown ring colors (`15–9s` gold, `8–6s` amber, `5–1s` crimson pulse + Web Audio ticks).
  - Centered glass-free walnut `PhysicsModal` with draft state, tactile sliders, clamped `localStorage` persistence (`strikerlab_physics_v1`), Online 1v1 lock, pinned `Default` / `Save` buttons, and custom slim `.club-scroll` scrollbar.
- **Top-Level Modal Overlays (`src/ui/StartMenu.tsx`, `src/ui/PhysicsModal.tsx`, `src/ui/MatchEndModal.tsx`):**
  - Hoisted all modals outside the `overflow-hidden` board container as top-level `fixed inset-0 z-50 bg-[#0D0A08]/80` overlays with zero `backdrop-blur-*`.
  - Revamped `StartMenu` with the 8-point compass emblem, `STRIKERLAB` wordmark, emerald/brass active cards, and emerald felt `Start Match` button.
- **Material-Distinct Web Audio & Color Choice (`src/audio/soundEngine.ts`, `src/engine/types.ts`, `server/`):**
  - Pair-specific collision synthesis (`>= 25 ms` per-pair cooldowns, `±4%` pitch jitter): `white–white` (`1850/2900 Hz`), `black–black` (`1250/2100 Hz`), `black–white` (`1500/2550 Hz`), `striker–white` (`1900/2420 Hz`), `striker–black` (`1320/2250 Hz`), `queen` lacquer sheen (`+120 Hz`), and distinct `striker–rail` / `coin–rail` thuds.
  - Added `playPocketThud()`, `playScoreChime()`, `playQueenPocketChime()`, `playQueenCoveredChord()`, `playFoulSound()`, `playClockTick()`, and `playTimeoutBuzzer()`.
  - Added `CoinColor` / `preferredColor` (`player0Color`) synced across client, server, AI, and UI.
- **Disc Pool Mode (`src/engine/rules/discPool.ts`, `resolver.ts`, `ai.ts`, `server/roomManager.ts`, `src/ui/`):**
  - Added `'disc-pool'` as a third mode with 18 coins (9 White + 9 Black, no Queen, `queenStatus: 'none'`), color-specific AI targeting, online 1v1 validation, and 3 balanced mode cards in `StartMenu.tsx`.
- **0-Score Foul Rule & Scoreboard Header Cleanup (`src/engine/rules/`, `src/ui/Scoreboard.tsx`):**
  - Removed due/debt queueing on 0-score scratches across all 3 modes (score stays `0`, emits `"Foul — turn passed"`).
  - Removed the center `Board` Queen pill and due/debt badges; center slot prominently displays `CLASSIC`, `DISC POOL`, or `FREESTYLE` plus turn/rule notice, and the crimson Queen badge appears strictly beside the player who claimed/covered it.

---

## Default Physics Parameters

| Parameter | Default |
| --- | --- |
| Logical board size | `740 × 740` (`1 unit = 1 mm`) |
| `BASELINE_END_MARGIN` | `158` (`STRIKER_MIN_X = 158`, `STRIKER_MAX_X = 582`) |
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

---

## Verification

- `npx tsc --noEmit` — passed (exit code `0`)
- `npx tsc -p server/tsconfig.json` — passed (exit code `0`, emitted `server/dist`)
- `npm run build` — passed (exit code `0`)
