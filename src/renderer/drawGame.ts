import {
  COIN_RADIUS,
  FRAME_THICKNESS,
  MAX_DRAG_DISTANCE,
  STRIKER_RADIUS,
} from '../engine/constants';
import type { Piece, PieceKind, WorldState } from '../engine/types';
import type { BoardCache } from './boardCache';
import type { ParticleSystem } from './particles';

export interface AimOverlayState {
  isAiming: boolean;
  isDraggingBaseline: boolean;
  placementValid: boolean;
  pullX: number;
  pullY: number;
  dragRatio: number;
  /** Smoothly interpolated striker X used only for rendering during baseline coin hops. */
  visualStrikerX?: number;
  /** Subtle elevation progress (0..1) while gliding over a blocking coin. */
  toggleLift?: number;
}

export interface BoardViewport {
  /** Top-left offset of the full board+frame in CSS pixels. */
  offsetX: number;
  offsetY: number;
  /** Scale factor from logical board units (TOTAL_RENDER_SIZE) to CSS pixels. */
  scale: number;
}

interface AtlasRect {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
  halfLogical: number;
}

type AtlasKey =
  | PieceKind
  | 'shadow'
  | 'coinSpec'
  | 'strikerSpec'
  | 'queenBounce'
  | 'strikerBounce'
  | 'whiteBounce'
  | 'blackSpec'
  | 'queenSpec';

interface SpriteAtlas {
  canvas: HTMLCanvasElement;
  dpr: number;
  isMobile: boolean;
  rects: Record<AtlasKey, AtlasRect>;
}

const INK = '#1C1917';
const CRIMSON = '#C91E20';

/** Overhead directional light vector offsets for instanced drop shadows. */
const LIGHT_SHADOW_DX = 2.0;
const LIGHT_SHADOW_DY = 2.8;

/** Overhead normalized key light vector L = normalize(-0.42, -0.52, 0.74). */
const KEY_LX = -0.42 / Math.hypot(-0.42, -0.52, 0.74);
const KEY_LY = -0.52 / Math.hypot(-0.42, -0.52, 0.74);

let cachedAtlas: SpriteAtlas | null = null;
let cachedMobileAtlas: SpriteAtlas | null = null;

/** Deterministic seeded PRNG (Mulberry32) — zero Math.random(). */
function createMulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash2D(ix: number, iy: number, seed: number): number {
  let n = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function valueNoise2D(x: number, y: number, seed: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash2D(ix, iy, seed);
  const b = hash2D(ix + 1, iy, seed);
  const c = hash2D(ix, iy + 1, seed);
  const d = hash2D(ix + 1, iy + 1, seed);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

function fbm2D(x: number, y: number, seed: number): number {
  return (
    valueNoise2D(x, y, seed) * 0.56 +
    valueNoise2D(x * 2.07 + 11.3, y * 2.03 + 7.1, seed + 37) * 0.3 +
    valueNoise2D(x * 4.13 + 5.7, y * 4.09 + 19.4, seed + 91) * 0.14
  );
}

function hash1D(i: number, seed: number): number {
  let n = Math.imul(i, 374761393) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function traceDisplacedGroove(
  ctx: CanvasRenderingContext2D,
  radius: number,
  seed: number,
  amp = 0.2,
): void {
  const steps = 40;
  ctx.beginPath();
  for (let i = 0; i <= steps; i++) {
    const a = (i / steps) * Math.PI * 2;
    const harmonic = Math.sin(a * 3 + seed) * 0.55 + (hash1D(i % steps, seed) - 0.5) * 0.85;
    const r = radius + harmonic * amp;
    const px = Math.cos(a) * r;
    const py = Math.sin(a) * r;
    if (i === 0) {
      ctx.moveTo(px, py);
    } else {
      ctx.lineTo(px, py);
    }
  }
  ctx.closePath();
}

/**
 * Draws a 100% solid, opaque turned-wood Carrom coin sprite onto the offscreen atlas.
 */
function drawCoinTemplate(
  ctx: CanvasRenderingContext2D,
  radius: number,
  kind: Exclude<PieceKind, 'striker'>,
): void {
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';

  let baseColor = '#EFE0C4';
  let edgeColor = '#D5B98E';
  let grooveDark = 'rgba(116, 82, 46, 0.5)';
  let grooveLight = 'rgba(255, 250, 238, 0.58)';
  let rimStroke = 'rgba(72, 52, 30, 0.62)';

  if (kind === 'black') {
    baseColor = '#222428';
    edgeColor = '#3A3E44';
    grooveDark = 'rgba(8, 9, 12, 0.74)';
    grooveLight = 'rgba(138, 144, 156, 0.34)';
    rimStroke = 'rgba(12, 13, 18, 0.86)';
  } else if (kind === 'queen') {
    baseColor = '#C21C22';
    edgeColor = '#8E1016';
    grooveDark = 'rgba(84, 8, 12, 0.62)';
    grooveLight = 'rgba(255, 204, 198, 0.44)';
    rimStroke = 'rgba(72, 8, 12, 0.78)';
  }

  // Solid 100% opaque base disc so nothing behind the coin can ever bleed through
  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, Math.PI * 2);
  ctx.fillStyle = kind === 'black' ? '#232325' : baseColor;
  ctx.fill();

  // Subtle turned-wood radial shading
  const bodyGrad = ctx.createRadialGradient(0, 0, radius * 0.1, 0, 0, radius);
  bodyGrad.addColorStop(0, baseColor);
  bodyGrad.addColorStop(0.76, baseColor);
  bodyGrad.addColorStop(1, edgeColor);

  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, Math.PI * 2);
  ctx.fillStyle = bodyGrad;
  ctx.fill();

  // Subsurface scattering (baked 100% opaque — never lowers coin alpha):
  if (kind === 'queen') {
    // Deep ruby-to-warm-scarlet subsurface band hugging the inner bevel lip
    const sssGrad = ctx.createRadialGradient(0, 0, radius * 0.42, 0, 0, radius * 0.96);
    sssGrad.addColorStop(0, 'rgba(227, 59, 52, 0)');
    sssGrad.addColorStop(0.58, 'rgba(227, 59, 52, 0.42)');
    sssGrad.addColorStop(0.84, 'rgba(242, 88, 62, 0.32)');
    sssGrad.addColorStop(1, 'rgba(155, 20, 22, 0.28)');
    ctx.beginPath();
    ctx.arc(0, 0, radius - 0.5, 0, Math.PI * 2);
    ctx.fillStyle = sssGrad;
    ctx.fill();
  } else if (kind === 'white') {
    // Whisper-subtle warm golden-honey subsurface warmth inside pale beechwood
    const honeyGrad = ctx.createRadialGradient(0, 0, radius * 0.18, 0, 0, radius * 0.95);
    honeyGrad.addColorStop(0, 'rgba(232, 186, 108, 0)');
    honeyGrad.addColorStop(0.72, 'rgba(226, 174, 92, 0.14)');
    honeyGrad.addColorStop(1, 'rgba(196, 138, 64, 0.18)');
    ctx.beginPath();
    ctx.arc(0, 0, radius - 0.5, 0, Math.PI * 2);
    ctx.fillStyle = honeyGrad;
    ctx.fill();
  }
  // Black dense charcoal wood intentionally has zero SSS for physical hero contrast.

  // Crisp concentric turned-wood lathe grooves (3 grooves)
  const grainSeed = kind === 'white' ? 101 : kind === 'black' ? 202 : 303;
  const grooveRatios = [0.76, 0.54, 0.31];
  for (let i = 0; i < grooveRatios.length; i++) {
    const gr = radius * grooveRatios[i];

    traceDisplacedGroove(ctx, gr, grainSeed + i * 29, 0.18);
    ctx.strokeStyle = grooveDark;
    ctx.lineWidth = i === 0 ? 1.4 : 1.1;
    ctx.stroke();

    traceDisplacedGroove(ctx, Math.max(1, gr - 0.85), grainSeed + i * 29, 0.14);
    ctx.strokeStyle = grooveLight;
    ctx.lineWidth = 0.65;
    ctx.stroke();
  }

  // Tiny orientation tick so coin spin is subtly readable
  ctx.beginPath();
  ctx.moveTo(0, -radius * 0.32);
  ctx.lineTo(0, -radius * 0.54);
  ctx.strokeStyle = grooveDark;
  ctx.lineWidth = 1.1;
  ctx.stroke();

  // Hemispherical ambient fill reflecting warm pale birch plywood up onto the lower rim
  ctx.beginPath();
  ctx.arc(0, 0, radius - 1.25, Math.PI * 0.14, Math.PI * 0.86);
  ctx.strokeStyle =
    kind === 'black'
      ? 'rgba(232, 206, 162, 0.24)'
      : kind === 'queen'
        ? 'rgba(246, 198, 158, 0.22)'
        : 'rgba(255, 244, 218, 0.24)';
  ctx.lineWidth = 1.15;
  ctx.stroke();

  // Crisp outer perimeter rim
  ctx.beginPath();
  ctx.arc(0, 0, radius - 0.45, 0, Math.PI * 2);
  ctx.strokeStyle = rimStroke;
  ctx.lineWidth = 1.0;
  ctx.stroke();
}

/**
 * Draws the 100% solid, opaque cream/ivory striker with miniature red-and-black compass emblem.
 */
function drawStrikerTemplate(ctx: CanvasRenderingContext2D, radius: number): void {
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';

  // Solid 100% opaque ivory base disc
  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, Math.PI * 2);
  ctx.fillStyle = '#EFE0C4';
  ctx.fill();

  const bodyGrad = ctx.createRadialGradient(0, 0, radius * 0.12, 0, 0, radius);
  bodyGrad.addColorStop(0, '#F7EDDA');
  bodyGrad.addColorStop(0.7, '#EFE0C4');
  bodyGrad.addColorStop(1, '#D3BA92');

  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, Math.PI * 2);
  ctx.fillStyle = bodyGrad;
  ctx.fill();

  // Subtle internal waxy ivory/acrylic subsurface scatter glow (baked 100% opaque)
  const sssGrad = ctx.createRadialGradient(
    radius * 0.16,
    radius * 0.2,
    radius * 0.12,
    0,
    0,
    radius * 0.96,
  );
  sssGrad.addColorStop(0, 'rgba(255, 240, 206, 0.26)');
  sssGrad.addColorStop(0.68, 'rgba(244, 212, 154, 0.22)');
  sssGrad.addColorStop(0.9, 'rgba(218, 174, 108, 0.16)');
  sssGrad.addColorStop(1, 'rgba(202, 156, 94, 0)');
  ctx.beginPath();
  ctx.arc(0, 0, radius - 0.5, 0, Math.PI * 2);
  ctx.fillStyle = sssGrad;
  ctx.fill();

  // Outer black + crimson framing rings matching board center rose
  const ringR = radius * 0.78;
  ctx.beginPath();
  ctx.arc(0, 0, ringR, 0, Math.PI * 2);
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.25;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(0, 0, ringR - 2.1, 0, Math.PI * 2);
  ctx.strokeStyle = CRIMSON;
  ctx.lineWidth = 1.15;
  ctx.stroke();

  // Miniature 8-point red-and-black compass star emblem
  const starOuter = ringR - 3.2;
  const starMid = radius * 0.24;
  for (let i = 0; i < 8; i++) {
    const isCardinal = i % 2 === 0;
    const tip = isCardinal ? starOuter : starOuter * 0.76;
    ctx.save();
    ctx.rotate((i * Math.PI) / 4);

    ctx.beginPath();
    ctx.moveTo(0, -tip);
    ctx.lineTo(-2.7, -starMid * 0.65);
    ctx.lineTo(0, 0);
    ctx.closePath();
    ctx.fillStyle = isCardinal ? INK : '#7F1214';
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(0, -tip);
    ctx.lineTo(2.7, -starMid * 0.65);
    ctx.lineTo(0, 0);
    ctx.closePath();
    ctx.fillStyle = isCardinal ? CRIMSON : '#EFE0C4';
    ctx.fill();

    ctx.strokeStyle = INK;
    ctx.lineWidth = 0.55;
    ctx.beginPath();
    ctx.moveTo(0, -tip);
    ctx.lineTo(-2.7, -starMid * 0.65);
    ctx.lineTo(0, 0);
    ctx.lineTo(2.7, -starMid * 0.65);
    ctx.closePath();
    ctx.stroke();
    ctx.restore();
  }

  // Center crimson dot with pale-wood ring
  ctx.beginPath();
  ctx.arc(0, 0, 2.8, 0, Math.PI * 2);
  ctx.fillStyle = '#F7EDDA';
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 0.8;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(0, 0, 1.55, 0, Math.PI * 2);
  ctx.fillStyle = CRIMSON;
  ctx.fill();

  // Faint warm birch up-bounce hemispherical fill along lower rim
  ctx.beginPath();
  ctx.arc(0, 0, radius - 1.35, Math.PI * 0.14, Math.PI * 0.86);
  ctx.strokeStyle = 'rgba(255, 242, 212, 0.3)';
  ctx.lineWidth = 1.2;
  ctx.stroke();

  // Crisp outer edge
  ctx.beginPath();
  ctx.arc(0, 0, radius - 0.45, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(72, 48, 24, 0.58)';
  ctx.lineWidth = 1.1;
  ctx.stroke();
}

function drawShadowTemplate(ctx: CanvasRenderingContext2D, radius: number): void {
  // Subtle cool-neutral espresso/slate shadow temperature for natural split-tone separation
  const grad = ctx.createRadialGradient(0, 0, radius * 0.55, 0, 0, radius);
  grad.addColorStop(0, 'rgba(18, 18, 24, 0.36)');
  grad.addColorStop(0.76, 'rgba(18, 18, 24, 0.22)');
  grad.addColorStop(1, 'rgba(18, 18, 24, 0)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, Math.PI * 2);
  ctx.fill();
}

/**
 * Unrotated world-space overhead specular rim catchlight + subtle warm scatter sheen.
 */
function drawSpecularOverlayTemplate(
  ctx: CanvasRenderingContext2D,
  radius: number,
  glossy: boolean,
): void {
  if (glossy) {
    // Soft warm overhead scatter glow anchored in world light space
    const glow = ctx.createRadialGradient(
      -radius * 0.24,
      -radius * 0.26,
      0,
      -radius * 0.18,
      -radius * 0.2,
      radius * 0.72,
    );
    glow.addColorStop(0, 'rgba(255, 250, 236, 0.28)');
    glow.addColorStop(0.55, 'rgba(255, 238, 200, 0.1)');
    glow.addColorStop(1, 'rgba(255, 238, 200, 0)');
    ctx.beginPath();
    ctx.arc(0, 0, radius - 0.5, 0, Math.PI * 2);
    ctx.fillStyle = glow;
    ctx.fill();
  }

  ctx.beginPath();
  ctx.arc(0, 0, radius * 0.88, -Math.PI * 0.92, -Math.PI * 0.22);
  ctx.strokeStyle = glossy ? 'rgba(255, 255, 255, 0.8)' : 'rgba(255, 252, 244, 0.5)';
  ctx.lineWidth = glossy ? 1.75 : 1.35;
  ctx.stroke();
}

function drawBounceTemplate(
  ctx: CanvasRenderingContext2D,
  radius: number,
  innerRgba: string,
): void {
  const grad = ctx.createRadialGradient(0, 0, radius * 0.2, 0, 0, radius);
  grad.addColorStop(0, innerRgba);
  grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, Math.PI * 2);
  ctx.fill();
}

// ---------------------------------------------------------------------------
// Dedicated Mobile Supersampled Atlas (All 9 baked techniques, 100% opaque)
// ---------------------------------------------------------------------------

function traceMobileGroove(
  ctx: CanvasRenderingContext2D,
  radius: number,
  seed: number,
  amp: number,
): void {
  const steps = 64;
  ctx.beginPath();
  for (let i = 0; i <= steps; i++) {
    const a = (i / steps) * Math.PI * 2;
    const n = fbm2D(Math.cos(a) * 2.4 + 4.1, Math.sin(a) * 2.4 + 4.1, seed) - 0.5;
    const r = radius + n * 2 * amp;
    const px = Math.cos(a) * r;
    const py = Math.sin(a) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

function drawMobileWoodGrain(
  ctx: CanvasRenderingContext2D,
  radius: number,
  seed: number,
  kind: Exclude<PieceKind, 'striker'>,
): void {
  if (kind === 'queen') return;
  const rng = createMulberry32(seed);
  ctx.save();
  ctx.beginPath();
  ctx.arc(0, 0, radius - 0.8, 0, Math.PI * 2);
  ctx.clip();

  const lineCount = kind === 'white' ? 22 : 26;
  const strokeDark =
    kind === 'white' ? 'rgba(138, 96, 48, 0.14)' : 'rgba(12, 13, 18, 0.28)';
  const strokeLight =
    kind === 'white' ? 'rgba(255, 248, 232, 0.16)' : 'rgba(98, 106, 122, 0.1)';

  for (let i = 0; i < lineCount; i++) {
    const yBase = ((i + 0.5) / lineCount) * radius * 2 - radius;
    const phase = rng() * Math.PI * 2;
    const freq = 0.08 + rng() * 0.06;
    const amp = kind === 'white' ? 1.15 : 0.65;
    ctx.beginPath();
    for (let x = -radius; x <= radius; x += 2.2) {
      const warp = (fbm2D(x * 0.09 + 3, yBase * 0.12 + 5, seed + i * 7) - 0.5) * amp * 2;
      const y = yBase + Math.sin(x * freq + phase) * amp * 0.45 + warp;
      if (x === -radius) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = i % 2 === 0 ? strokeDark : strokeLight;
    ctx.lineWidth = kind === 'white' ? 0.65 : 0.45;
    ctx.stroke();
  }
  ctx.restore();
}

function drawMobileCoinTemplate(
  ctx: CanvasRenderingContext2D,
  radius: number,
  kind: Exclude<PieceKind, 'striker'>,
): void {
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';

  // Color-graded warm-key / cool-shadow split-tone palettes
  let baseFill = '#D4B483';
  let domeLight = '#F2E3C6';
  let midTone = '#E3CAA0';
  let bevelEdge = '#B8925C';
  let grooveValley = 'rgba(72, 46, 20, 0.68)';
  let grooveLip = 'rgba(255, 250, 236, 0.64)';
  let rimStroke = 'rgba(54, 34, 16, 0.78)';
  let seed = 411;

  if (kind === 'black') {
    baseFill = '#25272C';
    domeLight = '#343840';
    midTone = '#25272C';
    bevelEdge = '#191B20';
    grooveValley = 'rgba(8, 9, 13, 0.88)';
    grooveLip = 'rgba(130, 140, 158, 0.44)';
    rimStroke = 'rgba(10, 12, 16, 0.92)';
    seed = 733;
  } else if (kind === 'queen') {
    baseFill = '#C81D24';
    domeLight = '#E43336';
    midTone = '#C81D24';
    bevelEdge = '#7E0D12';
    grooveValley = 'rgba(70, 6, 10, 0.74)';
    grooveLip = 'rgba(255, 198, 190, 0.52)';
    rimStroke = 'rgba(56, 6, 10, 0.86)';
    seed = 919;
  }

  // 1. 100% solid opaque outer disc base (silhouette strictly 1:1 with COIN_RADIUS)
  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, Math.PI * 2);
  ctx.fillStyle = baseFill;
  ctx.fill();

  // 2. Crowned lathe cross-section + chamfered outer bevel
  const bodyGrad = ctx.createRadialGradient(
    radius * -0.14,
    radius * -0.16,
    radius * 0.05,
    0,
    0,
    radius,
  );
  bodyGrad.addColorStop(0, domeLight);
  bodyGrad.addColorStop(0.62, midTone);
  bodyGrad.addColorStop(0.84, baseFill);
  bodyGrad.addColorStop(1, bevelEdge);
  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, Math.PI * 2);
  ctx.fillStyle = bodyGrad;
  ctx.fill();

  // 3. Flat shoulder rim shading step
  ctx.beginPath();
  ctx.arc(0, 0, radius * 0.89, 0, Math.PI * 2);
  ctx.strokeStyle =
    kind === 'black'
      ? 'rgba(67, 72, 82, 0.45)'
      : kind === 'queen'
        ? 'rgba(126, 13, 18, 0.36)'
        : 'rgba(130, 94, 48, 0.28)';
  ctx.lineWidth = 1.4;
  ctx.stroke();

  // 4. Noise-displaced organic wood grain (white & black only)
  drawMobileWoodGrain(ctx, radius, seed, kind);

  // 5. Subsurface scattering (baked 100% opaque — never lowers coin alpha)
  if (kind === 'queen') {
    const sss = ctx.createRadialGradient(0, 0, radius * 0.38, 0, 0, radius * 0.96);
    sss.addColorStop(0, 'rgba(227, 59, 52, 0)');
    sss.addColorStop(0.56, 'rgba(227, 59, 52, 0.48)');
    sss.addColorStop(0.82, 'rgba(255, 92, 82, 0.3)');
    sss.addColorStop(1, 'rgba(142, 16, 22, 0.32)');
    ctx.beginPath();
    ctx.arc(0, 0, radius - 0.4, 0, Math.PI * 2);
    ctx.fillStyle = sss;
    ctx.fill();
  } else if (kind === 'white') {
    const honey = ctx.createRadialGradient(
      radius * 0.14,
      radius * 0.16,
      radius * 0.15,
      0,
      0,
      radius * 0.95,
    );
    honey.addColorStop(0, 'rgba(232, 178, 86, 0)');
    honey.addColorStop(0.7, 'rgba(218, 158, 72, 0.18)');
    honey.addColorStop(1, 'rgba(176, 118, 48, 0.22)');
    ctx.beginPath();
    ctx.arc(0, 0, radius - 0.4, 0, Math.PI * 2);
    ctx.fillStyle = honey;
    ctx.fill();
  }

  // 6. 3 concentric noise-displaced turned lathe grooves with deep self-occlusion valleys
  const grooveRatios = [0.77, 0.55, 0.32];
  for (let i = 0; i < grooveRatios.length; i++) {
    const gr = radius * grooveRatios[i];

    // Recessed valley AO
    traceMobileGroove(ctx, gr, seed + i * 31, 0.2);
    ctx.strokeStyle = grooveValley;
    ctx.lineWidth = i === 0 ? 1.6 : 1.25;
    ctx.stroke();

    // Inner lit ridge
    traceMobileGroove(ctx, Math.max(1, gr - 0.85), seed + i * 31, 0.15);
    ctx.strokeStyle = grooveLip;
    ctx.lineWidth = 0.72;
    ctx.stroke();
  }

  // Subtle orientation notch so coin spin reads clearly
  ctx.beginPath();
  ctx.moveTo(0, -radius * 0.33);
  ctx.lineTo(0, -radius * 0.54);
  ctx.strokeStyle = grooveValley;
  ctx.lineWidth = 1.15;
  ctx.stroke();

  // Subtle cool-neutral outer rim & lower warm birch up-bounce
  ctx.beginPath();
  ctx.arc(0, 0, radius - 1.2, Math.PI * 0.14, Math.PI * 0.86);
  ctx.strokeStyle =
    kind === 'black'
      ? 'rgba(182, 194, 212, 0.24)'
      : kind === 'queen'
        ? 'rgba(255, 206, 178, 0.24)'
        : 'rgba(255, 244, 218, 0.28)';
  ctx.lineWidth = 1.15;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(0, 0, radius - 0.45, 0, Math.PI * 2);
  ctx.strokeStyle = rimStroke;
  ctx.lineWidth = 1.05;
  ctx.stroke();
}

function drawMobileStrikerTemplate(ctx: CanvasRenderingContext2D, radius: number): void {
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';

  // 1. 100% solid opaque cream-ivory base disc (#F6EBDA)
  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, Math.PI * 2);
  ctx.fillStyle = '#F6EBDA';
  ctx.fill();

  // Crowned acrylic/ivory lathe profile
  const bodyGrad = ctx.createRadialGradient(
    radius * -0.14,
    radius * -0.16,
    radius * 0.06,
    0,
    0,
    radius,
  );
  bodyGrad.addColorStop(0, '#FCF6EC');
  bodyGrad.addColorStop(0.64, '#F6EBDA');
  bodyGrad.addColorStop(0.88, '#E6D2B2');
  bodyGrad.addColorStop(1, '#C9AF82');
  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, Math.PI * 2);
  ctx.fillStyle = bodyGrad;
  ctx.fill();

  // 2. Ultra-fine micro-polish / hairline swirl variation (Mulberry32)
  const rng = createMulberry32(1337);
  ctx.save();
  ctx.beginPath();
  ctx.arc(0, 0, radius - 0.9, 0, Math.PI * 2);
  ctx.clip();
  for (let i = 0; i < 18; i++) {
    const r = radius * (0.18 + rng() * 0.72);
    const a0 = rng() * Math.PI * 2;
    const span = 0.55 + rng() * 1.1;
    ctx.beginPath();
    ctx.arc(0, 0, r, a0, a0 + span);
    ctx.strokeStyle =
      i % 2 === 0 ? 'rgba(182, 148, 98, 0.08)' : 'rgba(255, 255, 255, 0.16)';
    ctx.lineWidth = 0.45;
    ctx.stroke();
  }
  ctx.restore();

  // 3. Waxy warm amber-cream internal subsurface scatter glow (100% opaque)
  const sss = ctx.createRadialGradient(
    radius * 0.16,
    radius * 0.2,
    radius * 0.1,
    0,
    0,
    radius * 0.96,
  );
  sss.addColorStop(0, 'rgba(255, 240, 206, 0.28)');
  sss.addColorStop(0.66, 'rgba(242, 208, 146, 0.26)');
  sss.addColorStop(0.9, 'rgba(218, 170, 98, 0.18)');
  sss.addColorStop(1, 'rgba(196, 148, 86, 0)');
  ctx.beginPath();
  ctx.arc(0, 0, radius - 0.5, 0, Math.PI * 2);
  ctx.fillStyle = sss;
  ctx.fill();

  // 4. Stepped inner bezel ring with deep self-occlusion valley
  const ringR = radius * 0.8;
  traceMobileGroove(ctx, ringR + 0.5, 1601, 0.1);
  ctx.strokeStyle = 'rgba(42, 28, 16, 0.52)';
  ctx.lineWidth = 1.65;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(0, 0, ringR, 0, Math.PI * 2);
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.25;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(0, 0, ringR - 2.1, 0, Math.PI * 2);
  ctx.strokeStyle = '#B8191E';
  ctx.lineWidth = 1.15;
  ctx.stroke();

  // 5. Razor-sharp parametric 8-point compass star emblem (high contrast)
  const starOuter = ringR - 3.2;
  const starMid = radius * 0.24;
  for (let i = 0; i < 8; i++) {
    const isCardinal = i % 2 === 0;
    const tip = isCardinal ? starOuter : starOuter * 0.77;
    ctx.save();
    ctx.rotate((i * Math.PI) / 4);

    ctx.beginPath();
    ctx.moveTo(0, -tip);
    ctx.lineTo(-2.75, -starMid * 0.64);
    ctx.lineTo(0, 0);
    ctx.closePath();
    ctx.fillStyle = isCardinal ? '#1A1816' : '#7A1014';
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(0, -tip);
    ctx.lineTo(2.75, -starMid * 0.64);
    ctx.lineTo(0, 0);
    ctx.closePath();
    ctx.fillStyle = isCardinal ? '#C81D24' : '#F6EBDA';
    ctx.fill();

    ctx.strokeStyle = '#1A1816';
    ctx.lineWidth = 0.55;
    ctx.beginPath();
    ctx.moveTo(0, -tip);
    ctx.lineTo(-2.75, -starMid * 0.64);
    ctx.lineTo(0, 0);
    ctx.lineTo(2.75, -starMid * 0.64);
    ctx.closePath();
    ctx.stroke();
    ctx.restore();
  }

  // Center dot
  ctx.beginPath();
  ctx.arc(0, 0, 2.9, 0, Math.PI * 2);
  ctx.fillStyle = '#FCF6EC';
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 0.85;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(0, 0, 1.6, 0, Math.PI * 2);
  ctx.fillStyle = '#C81D24';
  ctx.fill();

  // Crisp outer edge silhouette (strictly 1:1 with STRIKER_RADIUS)
  ctx.beginPath();
  ctx.arc(0, 0, radius - 0.45, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(64, 42, 22, 0.72)';
  ctx.lineWidth = 1.1;
  ctx.stroke();
}

/** Two-layer grounded contact AO + cool-neutral directional penumbra. */
function drawMobileShadowTemplate(ctx: CanvasRenderingContext2D, radius: number): void {
  // Soft cool-neutral penumbra
  const penumbra = ctx.createRadialGradient(0, 0, radius * 0.42, 0, 0, radius);
  penumbra.addColorStop(0, 'rgba(18, 18, 26, 0.42)');
  penumbra.addColorStop(0.66, 'rgba(18, 18, 26, 0.24)');
  penumbra.addColorStop(1, 'rgba(18, 18, 26, 0)');
  ctx.fillStyle = penumbra;
  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, Math.PI * 2);
  ctx.fill();

  // Tight dark centered contact AO ring
  const contact = ctx.createRadialGradient(0, 0, radius * 0.52, 0, 0, radius * 0.82);
  contact.addColorStop(0, 'rgba(14, 14, 22, 0.34)');
  contact.addColorStop(0.65, 'rgba(14, 14, 22, 0.22)');
  contact.addColorStop(1, 'rgba(14, 14, 22, 0)');
  ctx.fillStyle = contact;
  ctx.beginPath();
  ctx.arc(0, 0, radius * 0.82, 0, Math.PI * 2);
  ctx.fill();
}

/** World-space PBR clearcoat + dielectric Fresnel + volumetric lamp catchlight (+ caustic rim for striker). */
function drawMobileSpecTemplate(
  ctx: CanvasRenderingContext2D,
  radius: number,
  mode: 'white' | 'black' | 'queen' | 'striker',
): void {
  const lx = KEY_LX * radius * 0.48;
  const ly = KEY_LY * radius * 0.48;

  if (mode === 'striker') {
    // Volumetric overhead lamp sheen (roughness 0.16, clearcoat 0.68)
    const sheen = ctx.createRadialGradient(lx, ly, 0, lx * 0.7, ly * 0.7, radius * 0.78);
    sheen.addColorStop(0, 'rgba(255, 246, 224, 0.42)');
    sheen.addColorStop(0.45, 'rgba(255, 246, 224, 0.14)');
    sheen.addColorStop(1, 'rgba(255, 246, 224, 0)');
    ctx.beginPath();
    ctx.arc(0, 0, radius - 0.5, 0, Math.PI * 2);
    ctx.fillStyle = sheen;
    ctx.fill();

    // Sharp acrylic clearcoat arc
    ctx.beginPath();
    ctx.arc(0, 0, radius * 0.89, -Math.PI * 0.9, -Math.PI * 0.24);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
    ctx.lineWidth = 1.9;
    ctx.stroke();

    // Subtle far-bevel caustic refraction arc
    ctx.beginPath();
    ctx.arc(0, 0, radius * 0.86, Math.PI * 0.12, Math.PI * 0.46);
    ctx.strokeStyle = 'rgba(255, 240, 200, 0.52)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
  } else if (mode === 'queen') {
    // Glossy lacquer clearcoat (roughness 0.26, clearcoat 0.52)
    const sheen = ctx.createRadialGradient(lx, ly, 0, lx * 0.65, ly * 0.65, radius * 0.72);
    sheen.addColorStop(0, 'rgba(255, 92, 82, 0.45)');
    sheen.addColorStop(0.42, 'rgba(255, 246, 224, 0.16)');
    sheen.addColorStop(1, 'rgba(255, 92, 82, 0)');
    ctx.beginPath();
    ctx.arc(0, 0, radius - 0.5, 0, Math.PI * 2);
    ctx.fillStyle = sheen;
    ctx.fill();

    ctx.beginPath();
    ctx.arc(0, 0, radius * 0.87, -Math.PI * 0.9, -Math.PI * 0.24);
    ctx.strokeStyle = 'rgba(255, 232, 220, 0.86)';
    ctx.lineWidth = 1.65;
    ctx.stroke();
  } else if (mode === 'black') {
    // Matte charcoal-ebony (roughness 0.56) with crisp cool-silver Fresnel edge rim
    ctx.beginPath();
    ctx.arc(0, 0, radius * 0.9, -Math.PI * 0.92, -Math.PI * 0.18);
    ctx.strokeStyle = 'rgba(176, 188, 208, 0.58)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
  } else {
    // Turned beechwood satin clearcoat (roughness 0.44, clearcoat 0.22)
    const sheen = ctx.createRadialGradient(lx, ly, 0, lx * 0.7, ly * 0.7, radius * 0.68);
    sheen.addColorStop(0, 'rgba(255, 246, 224, 0.24)');
    sheen.addColorStop(1, 'rgba(255, 246, 224, 0)');
    ctx.beginPath();
    ctx.arc(0, 0, radius - 0.5, 0, Math.PI * 2);
    ctx.fillStyle = sheen;
    ctx.fill();

    ctx.beginPath();
    ctx.arc(0, 0, radius * 0.88, -Math.PI * 0.9, -Math.PI * 0.24);
    ctx.strokeStyle = 'rgba(255, 252, 240, 0.58)';
    ctx.lineWidth = 1.3;
    ctx.stroke();
  }
}

/** Ground bounce glow + optional far-side caustic crescent (striker & queen only). */
function drawMobileBounceTemplate(
  ctx: CanvasRenderingContext2D,
  radius: number,
  innerRgba: string,
  causticRgba?: string,
): void {
  const grad = ctx.createRadialGradient(0, 0, radius * 0.18, 0, 0, radius);
  grad.addColorStop(0, innerRgba);
  grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, Math.PI * 2);
  ctx.fill();

  if (causticRgba) {
    ctx.beginPath();
    ctx.arc(radius * 0.16, radius * 0.2, radius * 0.66, Math.PI * 0.08, Math.PI * 0.52);
    ctx.strokeStyle = causticRgba;
    ctx.lineWidth = 2.6;
    ctx.lineCap = 'round';
    ctx.stroke();
  }
}

function getMobileSpriteAtlas(targetDpr: number): SpriteAtlas {
  // Supersampled cell resolution: >= 160-192px square on phones, clamped safely <= 4.0x
  const safeDpr = Math.min(4.0, Math.max(3.15, targetDpr * 1.8));
  if (cachedMobileAtlas && Math.abs(cachedMobileAtlas.dpr - safeDpr) < 0.05) {
    return cachedMobileAtlas;
  }

  const halfCellLogical = STRIKER_RADIUS + 9;
  const cellPx = Math.ceil(halfCellLogical * 2 * safeDpr);
  const cols = 6;
  const rows = 2;

  const canvas = document.createElement('canvas');
  canvas.width = cellPx * cols;
  canvas.height = cellPx * rows;
  const ctx = canvas.getContext('2d');

  const keys: readonly AtlasKey[] = [
    'white',
    'black',
    'queen',
    'striker',
    'shadow',
    'coinSpec',
    'strikerSpec',
    'queenBounce',
    'strikerBounce',
    'whiteBounce',
    'blackSpec',
    'queenSpec',
  ];

  const rects = {} as Record<AtlasKey, AtlasRect>;

  for (let i = 0; i < keys.length; i++) {
    const key = keys[i];
    const col = i % cols;
    const row = Math.floor(i / cols);
    const sx = col * cellPx;
    const sy = row * cellPx;
    rects[key] = { sx, sy, sw: cellPx, sh: cellPx, halfLogical: halfCellLogical };

    if (!ctx) continue;

    ctx.save();
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.beginPath();
    ctx.rect(sx, sy, cellPx, cellPx);
    ctx.clip();
    ctx.translate(sx + cellPx / 2, sy + cellPx / 2);
    ctx.scale(safeDpr, safeDpr);

    if (key === 'white' || key === 'black' || key === 'queen') {
      drawMobileCoinTemplate(ctx, COIN_RADIUS, key);
    } else if (key === 'striker') {
      drawMobileStrikerTemplate(ctx, STRIKER_RADIUS);
    } else if (key === 'shadow') {
      drawMobileShadowTemplate(ctx, STRIKER_RADIUS + 5.5);
    } else if (key === 'coinSpec') {
      drawMobileSpecTemplate(ctx, COIN_RADIUS, 'white');
    } else if (key === 'blackSpec') {
      drawMobileSpecTemplate(ctx, COIN_RADIUS, 'black');
    } else if (key === 'queenSpec') {
      drawMobileSpecTemplate(ctx, COIN_RADIUS, 'queen');
    } else if (key === 'strikerSpec') {
      drawMobileSpecTemplate(ctx, STRIKER_RADIUS, 'striker');
    } else if (key === 'queenBounce') {
      drawMobileBounceTemplate(
        ctx,
        COIN_RADIUS + 6,
        'rgba(200, 29, 36, 0.16)',
        'rgba(255, 84, 72, 0.24)',
      );
    } else if (key === 'strikerBounce') {
      drawMobileBounceTemplate(
        ctx,
        STRIKER_RADIUS + 6,
        'rgba(255, 240, 206, 0.16)',
        'rgba(255, 244, 212, 0.3)',
      );
    } else {
      drawMobileBounceTemplate(ctx, COIN_RADIUS + 4, 'rgba(240, 216, 174, 0.09)');
    }

    ctx.restore();
  }

  cachedMobileAtlas = { canvas, dpr: safeDpr, isMobile: true, rects };
  return cachedMobileAtlas;
}

function getSpriteAtlas(targetDpr: number, isMobile: boolean): SpriteAtlas {
  if (isMobile) {
    return getMobileSpriteAtlas(targetDpr);
  }
  const safeDpr = Math.min(4.0, Math.max(2.5, targetDpr * 1.5));
  if (cachedAtlas && Math.abs(cachedAtlas.dpr - safeDpr) < 0.05) {
    return cachedAtlas;
  }

  const halfCellLogical = STRIKER_RADIUS + 7;
  const cellPx = Math.ceil(halfCellLogical * 2 * safeDpr);
  const cols = 5;
  const rows = 2;

  const canvas = document.createElement('canvas');
  canvas.width = cellPx * cols;
  canvas.height = cellPx * rows;
  const ctx = canvas.getContext('2d');

  const keys: readonly AtlasKey[] = [
    'white',
    'black',
    'queen',
    'striker',
    'shadow',
    'coinSpec',
    'strikerSpec',
    'queenBounce',
    'strikerBounce',
    'whiteBounce',
  ];

  const rects = {} as Record<AtlasKey, AtlasRect>;

  for (let i = 0; i < keys.length; i++) {
    const key = keys[i];
    const col = i % cols;
    const row = Math.floor(i / cols);
    const sx = col * cellPx;
    const sy = row * cellPx;

    rects[key] = {
      sx,
      sy,
      sw: cellPx,
      sh: cellPx,
      halfLogical: halfCellLogical,
    };

    if (!ctx) {
      continue;
    }

    ctx.save();
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.beginPath();
    ctx.rect(sx, sy, cellPx, cellPx);
    ctx.clip();
    ctx.translate(sx + cellPx / 2, sy + cellPx / 2);
    ctx.scale(safeDpr, safeDpr);

    if (key === 'white' || key === 'black' || key === 'queen') {
      drawCoinTemplate(ctx, COIN_RADIUS, key);
    } else if (key === 'striker') {
      drawStrikerTemplate(ctx, STRIKER_RADIUS);
    } else if (key === 'shadow') {
      drawShadowTemplate(ctx, STRIKER_RADIUS + 4);
    } else if (key === 'coinSpec') {
      drawSpecularOverlayTemplate(ctx, COIN_RADIUS, false);
    } else if (key === 'strikerSpec') {
      drawSpecularOverlayTemplate(ctx, STRIKER_RADIUS, true);
    } else if (key === 'queenBounce') {
      drawBounceTemplate(ctx, COIN_RADIUS + 5, 'rgba(201, 30, 32, 0.14)');
    } else if (key === 'strikerBounce') {
      drawBounceTemplate(ctx, STRIKER_RADIUS + 5, 'rgba(255, 241, 212, 0.14)');
    } else {
      drawBounceTemplate(ctx, COIN_RADIUS + 4, 'rgba(240, 216, 174, 0.09)');
    }

    ctx.restore();
  }

  cachedAtlas = { canvas, dpr: safeDpr, isMobile: false, rects };
  return cachedAtlas;
}

function drawAimGuide(
  ctx: CanvasRenderingContext2D,
  striker: Piece,
  aim: AimOverlayState,
): void {
  if (!aim.isAiming || !aim.placementValid) {
    return;
  }

  const len = Math.sqrt(aim.pullX * aim.pullX + aim.pullY * aim.pullY);
  if (len < 6) {
    return;
  }

  const nx = aim.pullX / len;
  const ny = aim.pullY / len;
  const clampedLen = Math.min(len, MAX_DRAG_DISTANCE);

  const backX = striker.x - nx * clampedLen;
  const backY = striker.y - ny * clampedLen;

  const r = Math.round(218);
  const g = Math.round(146 - aim.dragRatio * 116);
  const b = Math.round(32);
  const accent = `rgba(${r}, ${g}, ${b}, 0.94)`;

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(striker.x, striker.y);
  ctx.lineTo(backX, backY);
  ctx.strokeStyle = accent;
  ctx.lineWidth = 2.6;
  ctx.setLineDash([6, 5]);
  ctx.stroke();

  ctx.setLineDash([]);
  ctx.beginPath();
  ctx.arc(backX, backY, 6, 0, Math.PI * 2);
  ctx.fillStyle = accent;
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.5;
  ctx.stroke();

  const rayLen = 110 + aim.dragRatio * 260;
  const endX = striker.x + nx * rayLen;
  const endY = striker.y + ny * rayLen;

  ctx.beginPath();
  ctx.moveTo(striker.x + nx * (striker.radius + 4), striker.y + ny * (striker.radius + 4));
  ctx.lineTo(endX, endY);
  ctx.strokeStyle = `rgba(28, 25, 23, ${0.42 + aim.dragRatio * 0.34})`;
  ctx.lineWidth = 2.1;
  ctx.setLineDash([8, 7]);
  ctx.stroke();

  ctx.setLineDash([]);
  ctx.beginPath();
  ctx.arc(
    striker.x,
    striker.y,
    striker.radius + 9.5,
    -Math.PI / 2,
    -Math.PI / 2 + Math.PI * 2 * aim.dragRatio,
  );
  ctx.strokeStyle = accent;
  ctx.lineWidth = 3;
  ctx.stroke();

  ctx.restore();
}

/**
 * Renders one full frame with strict globalAlpha / composite state isolation
 * so coin and striker sprites are always 100% solid and opaque.
 */
export function drawGame(
  ctx: CanvasRenderingContext2D,
  cssWidth: number,
  cssHeight: number,
  viewport: BoardViewport,
  boardCache: BoardCache,
  world: WorldState,
  aim: AimOverlayState,
  particles?: ParticleSystem,
): void {
  ctx.save();
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  // Opaque studio backdrop fill required for { alpha: false } main canvas contexts
  ctx.fillStyle = '#1E1918';
  ctx.fillRect(0, 0, cssWidth, cssHeight);

  const shakeX = particles ? particles.shakeX : 0;
  const shakeY = particles ? particles.shakeY : 0;
  const atlas = getSpriteAtlas(boardCache.dpr, boardCache.isMobile);
  const atlasCanvas = atlas.canvas;
  const shadowRect = atlas.rects.shadow;
  const pieces = world.pieces;
  const strikerId = world.strikerId;
  const striker = pieces[strikerId];

  ctx.translate(
    viewport.offsetX + shakeX * viewport.scale,
    viewport.offsetY + shakeY * viewport.scale,
  );
  ctx.scale(viewport.scale, viewport.scale);

  // 1. Pre-baked static board
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  ctx.drawImage(boardCache.canvas, 0, 0, boardCache.logicalSize, boardCache.logicalSize);

  ctx.translate(FRAME_THICKNESS, FRAME_THICKNESS);

  // 2. Glide trails & pocket-fall animations (isolated state)
  if (particles) {
    ctx.save();
    particles.drawTrails(ctx);
    particles.drawPocketAnims(ctx);
    ctx.restore();
  }

  // 3. Aim guide overlay & ready halo (isolated state)
  const useVisualStriker =
    world.allSleeping && striker && striker.active && !striker.pocketed && aim.visualStrikerX !== undefined;
  const strikerDrawX = useVisualStriker ? aim.visualStrikerX! : striker ? striker.x : 0;
  const strikerLift = useVisualStriker ? Math.max(0, Math.min(1, aim.toggleLift ?? 0)) : 0;

  ctx.save();
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  if (striker && striker.active && !striker.pocketed) {
    drawAimGuide(ctx, striker, aim);

    if (world.allSleeping) {
      ctx.save();
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
      ctx.beginPath();
      ctx.arc(strikerDrawX, striker.y, striker.radius * (1 + strikerLift * 0.035) + 5.2, 0, Math.PI * 2);
      if (!aim.placementValid) {
        ctx.strokeStyle = '#E11D2A';
        ctx.lineWidth = 2.8;
      } else if (aim.isDraggingBaseline) {
        ctx.strokeStyle = 'rgba(245, 158, 11, 0.92)';
        ctx.lineWidth = 2.6;
      } else {
        ctx.strokeStyle = 'rgba(28, 25, 23, 0.34)';
        ctx.lineWidth = 1.9;
      }
      ctx.stroke();
      ctx.restore();
    }
  }
  ctx.restore();

  // 4. Pass 1 — Instanced soft drop shadows strictly UNDER coins
  ctx.save();
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  for (let i = 0; i < pieces.length; i++) {
    const p = pieces[i];
    if (!p.active || p.pocketed) {
      continue;
    }
    const isStriker = p.id === strikerId;
    const px = isStriker && useVisualStriker ? strikerDrawX : p.x;
    const liftBoost = isStriker ? strikerLift : 0;
    const scaleFactor =
      (p.radius / STRIKER_RADIUS) * (isStriker ? 1.12 + liftBoost * 0.08 : 1.1);
    const half = shadowRect.halfLogical * scaleFactor;
    const offsetMult = isStriker ? 1.2 + liftBoost * 0.55 : 0.9;
    ctx.drawImage(
      atlasCanvas,
      shadowRect.sx,
      shadowRect.sy,
      shadowRect.sw,
      shadowRect.sh,
      px + LIGHT_SHADOW_DX * offsetMult - half,
      p.y + LIGHT_SHADOW_DY * offsetMult - half,
      half * 2,
      half * 2,
    );

    // Subtle indirect piece-to-board color bleed strictly UNDER pieces (zero bleed on black coins)
    if (p.kind === 'queen' || p.kind === 'white' || isStriker) {
      const bounceRect = isStriker
        ? atlas.rects.strikerBounce
        : p.kind === 'queen'
          ? atlas.rects.queenBounce
          : atlas.rects.whiteBounce;
      const bh = bounceRect.halfLogical;
      ctx.drawImage(
        atlasCanvas,
        bounceRect.sx,
        bounceRect.sy,
        bounceRect.sw,
        bounceRect.sh,
        px + LIGHT_SHADOW_DX * 0.4 - bh,
        p.y + LIGHT_SHADOW_DY * 0.4 - bh,
        bh * 2,
        bh * 2,
      );
    }
  }
  ctx.restore();

  // 5. Pass 2 — 100% SOLID, OPAQUE Coin Bodies (explicitly reset alpha before every blit)
  const coinSpecRect = atlas.rects.coinSpec;
  ctx.save();
  ctx.globalCompositeOperation = 'source-over';
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  for (let i = 0; i < pieces.length; i++) {
    const p = pieces[i];
    if (!p.active || p.pocketed || p.id === strikerId) {
      continue;
    }
    const rect = atlas.rects[p.kind];
    const half = rect.halfLogical;

    ctx.globalAlpha = 1;
    if (p.angle !== 0) {
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.angle);
      ctx.drawImage(atlasCanvas, rect.sx, rect.sy, rect.sw, rect.sh, -half, -half, half * 2, half * 2);
      ctx.restore();
    } else {
      ctx.drawImage(
        atlasCanvas,
        rect.sx,
        rect.sy,
        rect.sw,
        rect.sh,
        p.x - half,
        p.y - half,
        half * 2,
        half * 2,
      );
    }

    // World-space subtle bevel highlight wrapped cleanly so alpha never leaks to the next coin
    const specRect = atlas.isMobile
      ? p.kind === 'queen'
        ? atlas.rects.queenSpec
        : p.kind === 'black'
          ? atlas.rects.blackSpec
          : coinSpecRect
      : coinSpecRect;
    ctx.save();
    ctx.globalAlpha = atlas.isMobile
      ? p.kind === 'queen'
        ? 0.96
        : p.kind === 'black'
          ? 0.85
          : 0.78
      : p.kind === 'queen'
        ? 0.95
        : p.kind === 'black'
          ? 0.55
          : 0.45;
    ctx.drawImage(
      atlasCanvas,
      specRect.sx,
      specRect.sy,
      specRect.sw,
      specRect.sh,
      p.x - half,
      p.y - half,
      half * 2,
      half * 2,
    );
    ctx.restore();
  }
  ctx.restore();

  // 6. Striker Body — 100% SOLID, OPAQUE (compass emblem rotates, specular rim stays world-aligned)
  if (striker && striker.active && !striker.pocketed) {
    const rect = atlas.rects.striker;
    const specRect = atlas.rects.strikerSpec;
    const liftScale = 1 + strikerLift * 0.035;
    const half = rect.halfLogical * liftScale;

    ctx.save();
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    if (striker.angle !== 0) {
      ctx.save();
      ctx.translate(strikerDrawX, striker.y);
      ctx.rotate(striker.angle);
      ctx.drawImage(atlasCanvas, rect.sx, rect.sy, rect.sw, rect.sh, -half, -half, half * 2, half * 2);
      ctx.restore();
    } else {
      ctx.drawImage(
        atlasCanvas,
        rect.sx,
        rect.sy,
        rect.sw,
        rect.sh,
        strikerDrawX - half,
        striker.y - half,
        half * 2,
        half * 2,
      );
    }

    ctx.globalAlpha = 0.8;
    ctx.drawImage(
      atlasCanvas,
      specRect.sx,
      specRect.sy,
      specRect.sw,
      specRect.sh,
      strikerDrawX - half,
      striker.y - half,
      half * 2,
      half * 2,
    );
    ctx.restore();
  }

  // 7. Instanced boric powder puffs & branching tendrils (isolated state)
  if (particles) {
    ctx.save();
    particles.drawParticles(ctx);
    ctx.restore();
  }

  // 8. Soft atmospheric volumetric light overlay (desktop only; pre-flattened into boardCache on mobile)
  if (!boardCache.isMobile) {
    ctx.save();
    ctx.translate(-FRAME_THICKNESS, -FRAME_THICKNESS);
    ctx.globalCompositeOperation = 'screen';
    ctx.globalAlpha = 0.36;
    ctx.drawImage(boardCache.lightOverlay, 0, 0, boardCache.logicalSize, boardCache.logicalSize);
    ctx.restore();
  }

  ctx.restore();
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
}
