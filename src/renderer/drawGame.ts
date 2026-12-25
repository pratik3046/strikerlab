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
  | 'whiteBounce';

interface SpriteAtlas {
  canvas: HTMLCanvasElement;
  dpr: number;
  rects: Record<AtlasKey, AtlasRect>;
}

const INK = '#1C1917';
const CRIMSON = '#C91E20';

/** Overhead directional light vector offsets for instanced drop shadows. */
const LIGHT_SHADOW_DX = 2.0;
const LIGHT_SHADOW_DY = 2.8;

let cachedAtlas: SpriteAtlas | null = null;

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

function getSpriteAtlas(targetDpr: number, isMobile: boolean): SpriteAtlas {
  // Decouple atlas supersampling from the mobile canvas DPR cap so coins & striker stay razor-sharp
  const safeDpr = Math.min(4.0, Math.max(isMobile ? 2.75 : 2.5, targetDpr * 1.5));
  if (cachedAtlas && Math.abs(cachedAtlas.dpr - safeDpr) < 0.05) {
    return cachedAtlas;
  }

  const halfCellLogical = STRIKER_RADIUS + 6;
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

  cachedAtlas = { canvas, dpr: safeDpr, rects };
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
      ctx.arc(striker.x, striker.y, striker.radius + 5.2, 0, Math.PI * 2);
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
    const scaleFactor = (p.radius / STRIKER_RADIUS) * (isStriker ? 1.12 : 1.1);
    const half = shadowRect.halfLogical * scaleFactor;
    const offsetMult = isStriker ? 1.2 : 0.9;
    ctx.drawImage(
      atlasCanvas,
      shadowRect.sx,
      shadowRect.sy,
      shadowRect.sw,
      shadowRect.sh,
      p.x + LIGHT_SHADOW_DX * offsetMult - half,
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
        p.x + LIGHT_SHADOW_DX * 0.4 - bh,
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
    ctx.save();
    ctx.globalAlpha = p.kind === 'queen' ? 0.95 : p.kind === 'black' ? 0.55 : 0.45;
    ctx.drawImage(
      atlasCanvas,
      coinSpecRect.sx,
      coinSpecRect.sy,
      coinSpecRect.sw,
      coinSpecRect.sh,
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
    const half = rect.halfLogical;

    ctx.save();
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    if (striker.angle !== 0) {
      ctx.save();
      ctx.translate(striker.x, striker.y);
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
        striker.x - half,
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
      striker.x - half,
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
