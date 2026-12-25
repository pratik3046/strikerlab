# StrikerLab — Carrom Physics Sandbox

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
