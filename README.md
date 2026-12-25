# StrikerLab — Carrom Physics Sandbox

- **`src/renderer/drawGame.ts`:** Fixed the `globalAlpha` leak across consecutive coin blits (each render pass and specular overlay is now wrapped in `ctx.save()` / `ctx.restore()` with explicit `globalAlpha = 1` and `globalCompositeOperation = 'source-over'` resets before every coin and striker blit). Restored 100% solid opaque turned-wood coin sprites (`white`, `black`, `queen`) and ivory striker while keeping the unrotated world-space rim catchlight cleanly isolated.

## Material-Distinct Audio & Classic Color Choice

- **`src/audio/soundEngine.ts`:** Replaced generic clacks with pair-specific Web Audio synthesis (`playPairCollision` with `±4%` jitter and `>= 25 ms` per-pair cooldowns): `white–white` (`1850/2900 Hz`), `black–black` (`1250/2100 Hz`), `black–white` (`1500/2550 Hz`), `striker–white` (`1900/2420 Hz`), `striker–black` (`1320/2250 Hz`), `queen` lacquer sheen (`+120 Hz`), and distinct `striker–rail` / `coin–rail` thuds. Added `playPocketThud()`, `playScoreChime()` (`E5→A5`), `playQueenPocketChime()` (`E5→G#5→B5`), `playQueenCoveredChord()`, and `playFoulSound()` (`C4→G3`).
- **Player Coin Color Choice (`White` / `Black`):** Added `CoinColor` & `preferredColor` (`src/engine/types.ts`), wired `playerColors` through `classicCarrom.ts` / `freestyle.ts`, synced `player0Color` across `server/` & `socketClient.ts`, and added the **`YOUR COINS`** selector (Classic Carrom only) in `StartMenu.tsx` with dynamic coin badges and labels in `Scoreboard.tsx` and `MatchEndModal.tsx`.

## Per-Turn Shot Timer (15s) & Physics Tuning Modal

Updated the synchronized shot clock to **15 seconds** and revamped the Physics Tuning panel to match the walnut, brass, ivory, and emerald design system (zero changes to `src/engine/` physics math or rules):
- **`src/net/protocol.ts`:** Set shared `TURN_TIME_LIMIT_MS = 15_000` (single source of truth for both client `GameController.ts` and server `roomManager.ts`/`index.ts`).
- **`src/ui/Scoreboard.tsx`:** Calibrated countdown ring colors for 15s (`15–9s` gold `#F2C15A`, `8–6s` amber `#F59E0B`, `5–1s` crimson `#E11D2A` pulse + Web Audio ticks).
- **`src/ui/PhysicsModal.tsx` (new):** Glass-free centered walnut modal (`#1E1712` / `#261D16`, brass hairline divider, `max-h-[82dvh]` scroll region, `Escape` / `×` cancels draft) with draft state, tactile sliders, safe clamped `localStorage` persistence (`strikerlab_physics_v1`), **Online 1v1 lock**, and pinned **`Default`** / **`Save`** buttons that apply, persist, close the modal, resume the shot timer, and show a confirmation toast.
- **`src/game/GameController.ts` & `src/App.tsx`:** Added `showToast()`, loads persisted physics safely on startup, pauses the shot timer while the Physics modal is open, and wires Save/Default cleanly.

- **`src/ui/PhysicsModal.tsx` & `src/ui/StartMenu.tsx`:** Hoisted both modals (plus `MatchEndModal`) outside the `overflow-hidden` board container in `src/App.tsx` as top-level `fixed inset-0 z-50 bg-[#0D0A08]/80` overlays (zero `backdrop-blur-*`). Styled `PhysicsModal` with pinned header/footer and custom slim walnut/brass `.club-scroll` scrollbar (`src/index.css`). Revamped `StartMenu` with the 8-point compass striker emblem, `STRIKERLAB` wordmark, inline SVG mode/player icons, emerald/brass active cards, and emerald felt `Start Match` button.

## Luxury Clubroom Navbar & Shell Revamp

Rebuilt the top navbar and unified shell tokens to match the board's warm birch, walnut, emerald felt, ivory, and brass palette (zero changes to `src/engine/`, `src/renderer/boardCache.ts`, or `src/renderer/drawGame.ts`):
- **`src/App.tsx`:** Single-row `h-12` flex navbar with `shrink-0 whitespace-nowrap` (zero button overlap at `320px` to ultrawide), miniature inline SVG 8-point compass striker emblem, `STRIKER` + gold `LAB` wordmark, emerald/brass `Classic` or amber `Freestyle` pill, fading brass bottom hairline, and unified glass-free walnut icon+label buttons (**Audio `M`**, **Reset `R`**, **Physics**, **Menu / Leave**) with responsive mobile collapse and `aria-label`/`title` tooltips.
- **`src/ui/Scoreboard.tsx` & Physics Drawer:** Aligned surfaces, borders, and accents to the cohesive `#1E1712` / `#261D16` walnut, `#C9A45C` brass, `#F2C15A` gold, `#F6EBDA` ivory, `#A8957E` taupe, `#16653E` emerald, and `#C91E20` crimson tokens with zero live `backdrop-filter: blur()`.

## Scoreboard & Wood-Track Dragger Redesign

Upgraded the in-game HUD and baseline slider to a responsive mobile-first layout without touching `src/engine/`, `src/renderer/boardCache.ts`, or `src/renderer/drawGame.ts`:
- **`src/ui/Scoreboard.tsx`:** Symmetrical `grid-cols-[1fr_auto_1fr]` header (`max-w-[min(94vw,680px)]`) with inline SVG avatar tiles (amber active glow border), large bold `clamp()` white scores paired with miniature turned coin SVG badges, centered Queen status + mode + RTT ping pill, and zero live `backdrop-filter: blur()`.
- **`src/ui/StrikerDragger.tsx` (new):** Tactile recessed satin hardwood capsule track (`#C8924C → #E4B671 → #B67B37` with repeating horizontal grain & inner shadow) and an oversized ivory striker knob with a miniature inline SVG 8-point red-and-black compass star emblem. Uses direct Pointer Events, `touch-action: none`, and a `48px` vertical touch hit-area.
- **`src/App.tsx`:** Converted the game stage to a normal vertical flex flow (`Scoreboard` → optional top `StrikerDragger` → square `main` board → bottom `StrikerDragger`) so the header never overlaps the board. Tracks `--board-size` via `ResizeObserver` (zero React re-renders) so the header sits flush with the wooden frame edges and the dragger scales proportionally (`clamp(220px, calc(var(--board-size) * 0.72), 420px)`). Moved turn/rule messages into the Scoreboard center column.

## Mobile Performance Optimization

Reduced fill-rate, compositing, and particle overhead on phones/tablets (`pointer: coarse` or `min(innerWidth, innerHeight) < 768`) without touching `src/engine/` physics/rules or coin opacity:
- **`src/game/GameController.ts`:** Caps DPR (`1.5` mobile / `2.0` desktop), uses `canvas.getContext('2d', { alpha: false })` to bypass DOM alpha-blending, and ignores tiny mobile address-bar resize jitter (`<4 px` width / `<6 px` height) so caches don't rebuild mid-game.
- **`src/renderer/boardCache.ts` & `src/renderer/drawGame.ts`:** Flattens the volumetric light overlay directly into the static board canvas on mobile (eliminating the per-frame full-board `'screen'` blend pass) and paints an opaque `#1E1918` backdrop fill for `{ alpha: false }`.
- **`src/renderer/particles.ts`:** Scales mobile budgets down (`40` dust particles vs `128`, `20` tendrils vs `64`, `0` ambient floating motes vs `16`).
- **`src/App.tsx`:** Removes live `backdrop-blur` over the animating canvas on mobile (retaining it on `sm:+` desktop), adds `will-change-transform`, and sets explicit `touch-action: none` / `-webkit-user-select: none`.

## Color Grading Upgrade

Unified the palette with warm-key / cool-shadow split-toning baked directly into offscreen caches (zero per-frame `ctx.filter`, 100% solid opaque pieces, zero changes to `src/engine/`):
- **`src/renderer/boardCache.ts`:** Shifted inner rail crease shadows and the outer frame vignette to cool-neutral espresso/slate (`rgba(18, 18, 24, ...)` / `rgba(24, 22, 26, ...)`) and subtly calmed plywood saturation so emerald felt pockets, crimson Queen, red moons, and center rose carry focal chroma.
- **`src/renderer/drawGame.ts`:** Graded piece tones for crisp midtone separation (`white` `#EFE0C4`/`#D5B98E`, `black` charcoal-slate `#222428`/`#3A3E44`, `queen` deepened ruby `#C21C22`/`#8E1016`, cool-neutral drop shadows), restrained volumetric overlay opacity to `0.36`, and preserved strict `globalAlpha = 1` / `source-over` isolation.
- **`src/App.tsx`:** Harmonized the outer studio backdrop to a deep warm-desaturated walnut-charcoal radial gradient (`#332720 → #1E1918 → #101014`).

## Global Illumination Upgrade

Baked subtle indirect bounce-light / color-bleeding approximations across the board cache and sprite atlas while keeping every piece **100% solid and opaque** (zero changes to `src/engine/`):
- **`src/renderer/boardCache.ts`:** Added warm golden-amber hardwood bounce washes (`#E8C48B`, `alpha 0.08–0.11`) fading `36 px` inward from all 4 rails, birch up-bounce cream highlights along the lower inner rail lips, desaturated cool-green indirect felt tint around pocket rims, and a faint warm-blush lift surrounding the crimson compass rose.
- **`src/renderer/drawGame.ts`:** Expanded the master **Sprite Atlas** to `5 × 2` (adding `whiteBounce` alongside `queenBounce` and `strikerBounce` for Pass 1 piece-to-board color bleed strictly beneath pieces) and baked a warm birch hemispherical up-bounce rim fill onto the lower edge of all 4 piece sprites (keeping matte charcoal black coins crisply readable).

## Volumetric Light Upgrade

Added warm club-room atmospheric lighting strictly isolated from piece opacity (zero per-frame gradient allocations, zero changes to `src/engine/`):
- **`src/renderer/boardCache.ts`:** Pre-baked `lightOverlay` (`createVolumetricLightOverlay`) with a soft overhead lamp falloff pool and 3 subtle diagonal light shafts (`#FFF6E0`, `alpha 0.04–0.068`), balanced by a whisper-thin outer frame vignette.
- **`src/renderer/drawGame.ts`:** Composites `boardCache.lightOverlay` as a final isolated `'screen'` pass (`globalAlpha = 0.42`) inside `ctx.save()` / `ctx.restore()`, immediately resetting `globalAlpha = 1` and `globalCompositeOperation = 'source-over'`.
- **`src/renderer/particles.ts`:** Boosts boric powder mote brightness inside the central volumetric light cone via distance-squared falloff and adds `16` pre-allocated lazy ambient floating dust motes drifting across the light shafts.

## Subsurface Scattering Upgrade

Baked subtle Canvas 2D **subsurface scattering (SSS)** warmth into the offscreen sprite atlas and board edges while keeping every coin and striker **100% solid and opaque** (zero alpha bleed-through):
- **`src/renderer/drawGame.ts`:** Expanded the master **Sprite Atlas** to `3 × 3` (adding `queenBounce` and `strikerBounce` contact bounce sprites). Added waxy amber-cream internal scatter to the ivory striker (`#EFE0C4`), a deep ruby-to-scarlet subsurface band (`#E33B34` → `#9B1416`) to the glossy Queen, whisper-subtle golden-honey warmth to white beechwood coins, and zero SSS on matte charcoal black coins for hero contrast. Contact bounce glows render strictly in Pass 1 beneath the pieces, with explicit `globalAlpha = 1` / `source-over` resets before every body blit.
- **`src/renderer/boardCache.ts`:** Added faint warm sunlit edge scatter along the inner rail lips and chamfered corner gussets facing the overhead key light while keeping emerald felt pockets matte with zero SSS.

## PBR Materials Upgrade

Added baked Canvas 2D Physically Based Rendering material shading (`albedo`, `roughness`, `normal`, `ao`, `clearcoat`, dielectric Fresnel `F0 = 0.04`) with zero external textures and zero per-frame pixel-shader loops:
- **`src/renderer/boardCache.ts`:** Computes normalized surface normals `(nx, ny, nz)` from heightfields against an overhead key light `L = normalize(-0.42, -0.52, 0.74)` and half-vector `H`. Models birch plywood (`roughness 0.42–0.58`, `clearcoat 0.15`, smoother in the center lane), satin hardwood rails (`roughness 0.30–0.42`, `clearcoat 0.35`), and high-roughness diffuse emerald pocket felt (`roughness 0.95`, `specular 0.02`, strong radial AO).
- **`src/renderer/drawGame.ts`:** Expanded the shared master **Sprite Atlas** to `4 × 2`, separating rotating piece albedo/grain/emblem layers from unrotated world-space `coinSpec` and `strikerSpec` clearcoat/Fresnel catchlight overlays so overhead specular highlights never flip upside-down with `piece.angle`.
- **`src/renderer/particles.ts`:** Tuned `powderSprite` and `trailSprite` as high-roughness matte dielectrics (`roughness 1.0`, `specular 0.0`) with soft warm-white diffuse falloff.

## Instancing Pipeline Upgrade

Upgraded the 2D renderer to stamp all repeated visual elements from shared pre-rendered master templates using flat typed-array instance buffers (zero per-frame gradients, `shadowBlur`, or multi-ring path redraws):
- **`src/renderer/drawGame.ts`:** Packed 6 high-DPI templates (`white`, `black`, `queen`, `striker`, soft `shadow`, pocket `darken`) into a single `3 × 2` offscreen **Sprite Atlas** rebuilt only on significant DPR change. Draws all active pieces via two-pass instanced `drawImage` blits (Pass 1: shadows, Pass 2: bodies + rotating striker).
- **`src/renderer/particles.ts`:** Replaced object-array particle/trail/tendril pools with flat **Structure-of-Arrays (SoA)** `Float32Array` / `Uint8Array` buffers and 2 shared offscreen soft-disc sprites (`powderSprite`, `trailSprite`) drawn in tight `globalAlpha` + `drawImage` loops with zero GC allocations.
- **`src/renderer/boardCache.ts`:** Instanced a single master rail wood texture across all 4 mitered rails (alternately flipped for variety) and a single master emerald-green felt pocket texture rotated across all 4 chamfered corner gussets.

## Fractal Branching Upgrade

Added deterministic, depth-bounded recursive branching detail baked into offscreen caches and zero-allocation particle pools (zero external assets, zero `Math.random()` inside board/sprite caches):
- **`src/renderer/boardCache.ts`:** Implemented `drawFractalBranch()` (max depth `3`, progressive length/width/opacity decay with seeded jitter) and `drawWoodMicroVeins()` for delicate center compass rose botanical-geometric filigree, hairline diagonal flourishes inside all 4 pocket gussets, and faint medullary wood-fiber checks (`alpha 0.03–0.07`) across the birch surface and hardwood rails.
- **`src/renderer/particles.ts`:** Added a fixed-size `PlumeTendril[]` pool (`MAX_TENDRILS = 64`) that spawns short-lived 2-generation branching boric powder wisps on high-impulse impacts (`speed > 340`) with zero GC allocations per frame.
- **`src/renderer/drawGame.ts`:** Added miniature recursive ray forks inside the striker's pre-rendered offscreen compass emblem, rotating naturally with `piece.angle` while preserving a crisp 1:1 outer silhouette.

## Noise Displacement Upgrade

Enhanced surface realism, wood grain, ink edges, felt pockets, coins, and boric powder puffs using deterministic domain-warped fBM noise baked into offscreen caches (zero external images, zero per-frame full-board noise):
- **`src/renderer/boardCache.ts`:** Domain-warped wood fiber height maps (`sampleWarpedWoodHeight`) with central finite-difference micro-bump directional lighting, resting domain-warped boric powder veil over active lanes, sub-pixel displaced ink lines/circles (`traceDisplacedLine` / `traceDisplacedCircle`), and noise-displaced emerald-green woven felt pocket cavities.
- **`src/renderer/drawGame.ts`:** Noise-displaced wood-grain streaks and concentric lathe grooves (`traceDisplacedGroove`) inside cached coin sprites (`white`, `black`, `queen`) while keeping collision silhouettes 1:1.
- **`src/renderer/particles.ts`:** Lightweight turbulence/curl phase displacement on pooled boric powder dust particles for organic billowing bursts.

## Procedural Modelling Upgrade

Replaced flat gradients with 100% deterministic, runtime-synthesized procedural textures and parametric geometry baked once onto offscreen canvases (zero external image assets, zero `Math.random()`):
- **`src/renderer/boardCache.ts`:** Implemented seeded Mulberry32 PRNG + 2D value noise / FBM (`fbm2D`). Synthesizes horizontal birch plywood plank bands with sine-wave fiber distortion and micro-flecks, 4 mitered 45° blonde hardwood rail textures aligned to each rail's direction, parametric corner gussets, emerald-green felt pockets with radial ambient occlusion and procedural fiber speckle texture, parametric baselines/arrows/gap circles, and a single 8-step rotational symmetry loop for the center compass rose.
- **`src/renderer/drawGame.ts`:** Pre-renders high-DPI lathe-turned coin sprites (`white`, `black`, `queen`) using concentric radial-gradient groove profiles, top-left directional specular highlights, and bottom-right ambient occlusion rims, plus the ivory striker with a miniature 8-point compass star rotating with `piece.angle` and directional drop shadows offset from the overhead light vector.

## Visual Theme Update

Redesigned the static board artwork and piece sprites with zero changes to `src/engine/` physics/rules:
- **`src/engine/constants.ts`:** Increased `BASELINE_END_MARGIN` to `158` (`STRIKER_MIN_X` / `STRIKER_MAX_X` derived cleanly) so horizontal and vertical end-circles sit `57.28 mm` center-to-center (`25.48 mm` clear wood gap) with zero overlap at all four corners.
- **`src/renderer/boardCache.ts`:** Blonde hardwood frame (`#DEC49E`–`#C8A87B`) with 45° mitered corners and rail-aligned grain, chamfered light-wood corner gussets, horizontal-grain birch playing surface (`#EAD4AE`–`#DFC394`), deep forest green felt corner pockets (`#0D5E32`–`#073A1E`), double-line baselines with pale-wood gap red moons (`#C91E20`), pocket-facing diagonal arrows with open baseline circles centered at the `(137.75, 137.75)` corner wood gap and ~270° dual-arrowhead arcs, and layered 8-point crimson/cream/black center compass rose.
- **`src/renderer/drawGame.ts`:** Pre-rendered offscreen piece sprites at high DPR for turned beech white coins (`#EAD6B6`), matte charcoal black coins (`#232325`), glossy crimson queen (`#C91E20`), and ivory striker (`#EFE0C4`) with a rotating red-and-black compass star emblem.
- **`src/game/GameController.ts` & `src/App.tsx`:** Added `setStrikerPositionForPlayer(player, t)` and play-type-aware striker draggers — both top & bottom sliders in **Local 2P** (inactive dimmed), bottom only in **vs AI**, and local seat's baseline only in **Online 1v1**.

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
