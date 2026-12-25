import {
  BASELINE_CENTER_OFFSET,
  BASELINE_END_MARGIN,
  BASELINE_MOON_RADIUS,
  BASELINE_WIDTH,
  BOARD_HALF,
  BOARD_SIZE,
  CENTER_CIRCLE_RADIUS,
  CENTER_INNER_RADIUS,
  FRAME_THICKNESS,
  POCKET_RADIUS,
  TOTAL_RENDER_SIZE,
} from '../engine/constants';
import { POCKETS } from '../engine/pockets';

export interface BoardCache {
  canvas: HTMLCanvasElement;
  lightOverlay: HTMLCanvasElement;
  logicalSize: number;
  dpr: number;
  isMobile: boolean;
}

const INK = '#1C1917';
const CRIMSON = '#C91E20';
const CREAM = '#F2E4C8';

/** Overhead directional key light unit vector for PBR diffuse/specular/bump shading. */
const RAW_LX = -0.42;
const RAW_LY = -0.52;
const RAW_LZ = 0.74;
const L_LEN = Math.sqrt(RAW_LX * RAW_LX + RAW_LY * RAW_LY + RAW_LZ * RAW_LZ);
const LIGHT_X = RAW_LX / L_LEN;
const LIGHT_Y = RAW_LY / L_LEN;
const LIGHT_Z = RAW_LZ / L_LEN;

// Blinn-Phong half-vector H = normalize(L + V), where V = (0, 0, 1)
const RAW_HX = LIGHT_X;
const RAW_HY = LIGHT_Y;
const RAW_HZ = LIGHT_Z + 1;
const H_LEN = Math.sqrt(RAW_HX * RAW_HX + RAW_HY * RAW_HY + RAW_HZ * RAW_HZ);
const HALF_X = RAW_HX / H_LEN;
const HALF_Y = RAW_HY / H_LEN;
const HALF_Z = RAW_HZ / H_LEN;

/** Dielectric Fresnel-Schlick approximation (F0 ≈ 0.04 for wood/lacquer/acrylic). */
function fresnelSchlick(cosTheta: number, f0 = 0.04): number {
  const oneMinus = Math.max(0, 1 - cosTheta);
  const p2 = oneMinus * oneMinus;
  return f0 + (1 - f0) * p2 * p2 * oneMinus;
}

function hash2D(ix: number, iy: number, seed: number): number {
  let n = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function smoothstep(t: number): number {
  return t * t * (3 - 2 * t);
}

/** Deterministic 2D value noise in [0, 1]. */
function valueNoise2D(x: number, y: number, seed: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = smoothstep(x - ix);
  const fy = smoothstep(y - iy);

  const a = hash2D(ix, iy, seed);
  const b = hash2D(ix + 1, iy, seed);
  const c = hash2D(ix, iy + 1, seed);
  const d = hash2D(ix + 1, iy + 1, seed);

  const top = a + (b - a) * fx;
  const bot = c + (d - c) * fx;
  return top + (bot - top) * fy;
}

/** Multi-octave fractional Brownian motion in [0, 1]. */
function fbm2D(x: number, y: number, seed: number, octaves = 3): number {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += valueNoise2D(x * freq, y * freq, seed + i * 31) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2.02;
  }
  return sum / norm;
}

/**
 * Traces a line with tiny sub-pixel deterministic noise displacement (±0.35 px)
 * so ink strokes feel naturally screen-printed onto wood rather than sterile vectors.
 */
function traceDisplacedLine(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  seed: number,
  amp = 0.32,
): void {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.sqrt(dx * dx + dy * dy);
  const steps = Math.max(4, Math.min(48, Math.round(len / 12)));
  const nx = len > 1e-4 ? -dy / len : 0;
  const ny = len > 1e-4 ? dx / len : 0;

  ctx.beginPath();
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const n = (fbm2D(t * 9.5 + seed * 0.17, seed * 0.31, seed, 2) - 0.5) * 2;
    const px = x1 + dx * t + nx * n * amp;
    const py = y1 + dy * t + ny * n * amp;
    if (i === 0) {
      ctx.moveTo(px, py);
    } else {
      ctx.lineTo(px, py);
    }
  }
}

/**
 * Traces a circle with subtle radial sub-pixel noise displacement (±0.35 px).
 */
function traceDisplacedCircle(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  seed: number,
  amp = 0.3,
): void {
  const segments = Math.max(28, Math.min(96, Math.round(radius * 0.9)));
  ctx.beginPath();
  for (let i = 0; i <= segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    // Sample periodic circle coordinates so seam at 0/2π closes smoothly
    const n = (valueNoise2D(Math.cos(a) * 3.2 + 5, Math.sin(a) * 3.2 + 5, seed) - 0.5) * 2;
    const r = radius + n * amp;
    const px = cx + Math.cos(a) * r;
    const py = cy + Math.sin(a) * r;
    if (i === 0) {
      ctx.moveTo(px, py);
    } else {
      ctx.lineTo(px, py);
    }
  }
  ctx.closePath();
}

/**
 * Deterministic depth-bounded recursive branching primitive (max depth 4).
 * Decays length, stroke width, and opacity progressively per generation.
 */
function drawFractalBranch(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  angle: number,
  length: number,
  width: number,
  alpha: number,
  depth: number,
  maxDepth: number,
  spread: number,
  lengthDecay: number,
  seed: number,
  colorRgb: string,
): void {
  if (depth <= 0 || length < 1.2 || alpha < 0.015) {
    return;
  }

  const endX = x + Math.cos(angle) * length;
  const endY = y + Math.sin(angle) * length;

  ctx.strokeStyle = `rgba(${colorRgb}, ${alpha.toFixed(3)})`;
  ctx.lineWidth = Math.max(0.45, width);
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(endX, endY);
  ctx.stroke();

  const genIndex = maxDepth - depth;
  const jitterL = (hash2D(genIndex, seed, 419) - 0.5) * 0.14;
  const jitterR = (hash2D(genIndex + 7, seed, 607) - 0.5) * 0.14;

  drawFractalBranch(
    ctx,
    endX,
    endY,
    angle - spread + jitterL,
    length * lengthDecay,
    width * 0.68,
    alpha * 0.72,
    depth - 1,
    maxDepth,
    spread * 0.92,
    lengthDecay,
    seed + 13,
    colorRgb,
  );
  drawFractalBranch(
    ctx,
    endX,
    endY,
    angle + spread + jitterR,
    length * lengthDecay,
    width * 0.68,
    alpha * 0.72,
    depth - 1,
    maxDepth,
    spread * 0.92,
    lengthDecay,
    seed + 29,
    colorRgb,
  );
}

/**
 * Adds faint organic medullary wood-fiber micro-vein splits across a rectangular region.
 */
function drawWoodMicroVeins(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  count: number,
  seed: number,
): void {
  ctx.save();
  ctx.lineCap = 'round';
  for (let i = 0; i < count; i++) {
    const sx = hash2D(i, 1, seed) * width;
    const sy = hash2D(i, 2, seed) * height;
    const dir = hash2D(i, 3, seed) > 0.5 ? 0 : Math.PI;
    const angle = dir + (hash2D(i, 4, seed) - 0.5) * 0.18;
    const len = 8 + hash2D(i, 5, seed) * 16;
    const alpha = 0.032 + hash2D(i, 6, seed) * 0.034;

    drawFractalBranch(
      ctx,
      sx,
      sy,
      angle,
      len,
      0.85,
      alpha,
      2,
      2,
      0.28,
      0.66,
      seed + i * 19,
      '102, 66, 30',
    );
  }
  ctx.restore();
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

/**
 * Evaluates domain-warped wood fiber height at (x, y) for natural sweeps and subtle knots.
 */
function sampleWarpedWoodHeight(
  x: number,
  y: number,
  seed: number,
  warpAmp: number,
  grainFreqY: number,
): number {
  const lowWarp = (fbm2D(x * 0.008, y * 0.032, seed, 2) - 0.5) * warpAmp;
  const highWarp = (valueNoise2D(x * 0.045, y * 0.09, seed + 59) - 0.5) * (warpAmp * 0.24);
  const warpedY = y + lowWarp + highWarp;
  const warpedX = x + (valueNoise2D(x * 0.015, y * 0.02, seed + 127) - 0.5) * 6.0;

  const fiber = fbm2D(warpedX * 0.016, warpedY * grainFreqY, seed + 17, 3);
  const rings = Math.sin(warpedY * 0.44 + fiber * 5.6) * 0.5 + 0.5;
  return fiber * 0.62 + rings * 0.38;
}

/**
 * Synthesizes domain-warped horizontal birch plywood surface with micro-bump directional lighting.
 */
function createProceduralBirchSurface(seed: number): HTMLCanvasElement {
  const texSize = 370;
  const canvas = document.createElement('canvas');
  canvas.width = texSize;
  canvas.height = texSize;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return canvas;
  }

  const heightMap = new Float32Array(texSize * texSize);
  const plankCount = 5;
  const plankHeight = texSize / plankCount;

  // Pass 1: Build continuous domain-warped height field
  for (let y = 0; y < texSize; y++) {
    const plankIdx = Math.floor(y / plankHeight);
    for (let x = 0; x < texSize; x++) {
      heightMap[y * texSize + x] = sampleWarpedWoodHeight(
        x,
        y,
        seed + plankIdx * 89,
        9.2,
        0.26,
      );
    }
  }

  // Pass 2: Shade color + micro-bump gradient (central finite differences)
  const img = ctx.createImageData(texSize, texSize);
  const data = img.data;

  for (let y = 0; y < texSize; y++) {
    const plankIdx = Math.floor(y / plankHeight);
    const plankTone = (hash2D(plankIdx, 7, seed) - 0.5) * 8.5;
    const baseYNorm = y / texSize;

    const baseR = 234 - baseYNorm * 11;
    const baseG = 212 - baseYNorm * 17;
    const baseB = 174 - baseYNorm * 26;

    const yPrev = y > 0 ? y - 1 : 0;
    const yNext = y < texSize - 1 ? y + 1 : texSize - 1;

    for (let x = 0; x < texSize; x++) {
      const xPrev = x > 0 ? x - 1 : 0;
      const xNext = x < texSize - 1 ? x + 1 : texSize - 1;

      const h = heightMap[y * texSize + x];
      const dx = (heightMap[y * texSize + xNext] - heightMap[y * texSize + xPrev]) * 0.42;
      const dy = (heightMap[yNext * texSize + x] - heightMap[yPrev * texSize + x]) * 0.42;

      // Normalized surface normal N = normalize(-dx, -dy, 1)
      const invN = 1 / Math.sqrt(dx * dx + dy * dy + 1);
      const nx = -dx * invN;
      const ny = -dy * invN;
      const nz = invN;

      // Diffuse Lambertian shading + ambient fill
      const nDotL = Math.max(0, nx * LIGHT_X + ny * LIGHT_Y + nz * LIGHT_Z);
      const diffuse = 0.86 + nDotL * 0.18;

      // Spatial roughness: slightly smoother/polished in central active lane (0.42 -> 0.58)
      const cx = (x / texSize) * 2 - 1;
      const cy = (y / texSize) * 2 - 1;
      const rDist = Math.min(1, Math.sqrt(cx * cx + cy * cy));
      const roughness = 0.42 + rDist * 0.16;

      // Energy-conserving specular + subtle clearcoat (0.15) with dielectric Fresnel
      const nDotH = Math.max(0, nx * HALF_X + ny * HALF_Y + nz * HALF_Z);
      const nDotV = Math.max(0, nz);
      const fresnel = fresnelSchlick(nDotV, 0.04);
      const specPower = Math.max(4, 2 / (roughness * roughness) - 2);
      const spec = Math.pow(nDotH, specPower) * (0.15 + fresnel * 0.35) * (1 - roughness * 0.55);

      const microFleck = (hash2D(x, y, seed + 503) - 0.5) * 4.5;
      const delta = (h - 0.5) * 16.5 + plankTone + microFleck;
      const specBoost = spec * 28.0;

      const idx = (y * texSize + x) * 4;
      data[idx] = Math.min(255, Math.max(0, Math.round((baseR + delta * 0.96) * diffuse + specBoost)));
      data[idx + 1] = Math.min(255, Math.max(0, Math.round((baseG + delta * 0.85) * diffuse + specBoost * 0.96)));
      data[idx + 2] = Math.min(255, Math.max(0, Math.round((baseB + delta * 0.64) * diffuse + specBoost * 0.88)));
      data[idx + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);

  // Faint seam darkening between adjacent birch veneer planks
  for (let p = 1; p < plankCount; p++) {
    const sy = Math.round(p * plankHeight);
    ctx.fillStyle = 'rgba(128, 90, 44, 0.055)';
    ctx.fillRect(0, sy, texSize, 1);
  }

  return canvas;
}

/**
 * Synthesizes domain-warped boric powder veil concentrated subtly around active lanes & center rack.
 */
function createRestingPowderVeil(seed: number): HTMLCanvasElement {
  const texSize = 240;
  const canvas = document.createElement('canvas');
  canvas.width = texSize;
  canvas.height = texSize;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return canvas;
  }

  const img = ctx.createImageData(texSize, texSize);
  const data = img.data;
  const half = texSize * 0.5;

  for (let y = 0; y < texSize; y++) {
    for (let x = 0; x < texSize; x++) {
      const dx = (x - half) / half;
      const dy = (y - half) / half;
      const dist = Math.sqrt(dx * dx + dy * dy);

      // Concentrate softly in center & mid lanes, keep corners & edges clean
      const mask = Math.max(0, 1 - Math.pow(dist * 0.95, 2.2));
      const warpX = x * 0.035 + fbm2D(x * 0.02, y * 0.02, seed, 2) * 1.8;
      const warpY = y * 0.035 + fbm2D(x * 0.02, y * 0.02, seed + 41, 2) * 1.8;
      const dust = fbm2D(warpX, warpY, seed + 83, 3);
      const speck = hash2D(x, y, seed + 991);

      const alphaVal =
        dust > 0.54
          ? (dust - 0.54) * mask * (0.24 + speck * 0.14) * 255
          : speck > 0.992
            ? mask * 28
            : 0;

      const idx = (y * texSize + x) * 4;
      data[idx] = 255;
      data[idx + 1] = 251;
      data[idx + 2] = 240;
      data[idx + 3] = Math.min(26, Math.round(alphaVal));
    }
  }

  ctx.putImageData(img, 0, 0);
  return canvas;
}

/**
 * Synthesizes domain-warped hardwood grain with micro-bump shading aligned along a rail segment.
 */
function createProceduralRailTexture(length: number, thickness: number, seed: number): HTMLCanvasElement {
  const texW = Math.max(64, Math.round(length / 2));
  const texH = Math.max(24, Math.round(thickness / 2));
  const canvas = document.createElement('canvas');
  canvas.width = texW;
  canvas.height = texH;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return canvas;
  }

  const heightMap = new Float32Array(texW * texH);
  for (let y = 0; y < texH; y++) {
    for (let x = 0; x < texW; x++) {
      heightMap[y * texW + x] = sampleWarpedWoodHeight(x, y, seed, 6.8, 0.34);
    }
  }

  const img = ctx.createImageData(texW, texH);
  const data = img.data;

  for (let y = 0; y < texH; y++) {
    const vNorm = y / texH;
    const baseR = 222 - vNorm * 22;
    const baseG = 196 - vNorm * 28;
    const baseB = 158 - vNorm * 35;
    const yPrev = y > 0 ? y - 1 : 0;
    const yNext = y < texH - 1 ? y + 1 : texH - 1;

    for (let x = 0; x < texW; x++) {
      const xPrev = x > 0 ? x - 1 : 0;
      const xNext = x < texW - 1 ? x + 1 : texW - 1;
      const h = heightMap[y * texW + x];
      const dx = (heightMap[y * texW + xNext] - heightMap[y * texW + xPrev]) * 0.5;
      const dy = (heightMap[yNext * texW + x] - heightMap[yPrev * texW + x]) * 0.5;
      const invN = 1 / Math.sqrt(dx * dx + dy * dy + 1);
      const nx = -dx * invN;
      const ny = -dy * invN;
      const nz = invN;

      // Satin-varnished hardwood rail PBR response (roughness 0.30-0.42, clearcoat 0.35)
      const nDotL = Math.max(0, nx * LIGHT_X + ny * LIGHT_Y + nz * LIGHT_Z);
      const nDotH = Math.max(0, nx * HALF_X + ny * HALF_Y + nz * HALF_Z);
      const roughness = 0.30 + vNorm * 0.12;
      const specPower = Math.max(6, 2 / (roughness * roughness) - 2);
      const clearcoat = Math.pow(nDotH, specPower) * 0.35 * (1 - roughness * 0.4);

      const diffuse = 0.84 + nDotL * 0.22;
      const fleck = (hash2D(x, y, seed + 211) - 0.5) * 5.2;
      const delta = (h - 0.5) * 22.0 + fleck;
      const specBoost = clearcoat * 36.0;

      const idx = (y * texW + x) * 4;
      data[idx] = Math.min(255, Math.max(0, Math.round((baseR + delta * 0.95) * diffuse + specBoost)));
      data[idx + 1] = Math.min(255, Math.max(0, Math.round((baseG + delta * 0.85) * diffuse + specBoost * 0.96)));
      data[idx + 2] = Math.min(255, Math.max(0, Math.round((baseB + delta * 0.65) * diffuse + specBoost * 0.86)));
      data[idx + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);
  return canvas;
}

/**
 * Generates a noise-displaced emerald-green felt pocket cavity texture.
 */
function createProceduralFeltPocket(radius: number, seed: number): HTMLCanvasElement {
  const size = Math.ceil(radius * 2) + 2;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return canvas;
  }

  const img = ctx.createImageData(size, size);
  const data = img.data;
  const half = size * 0.5;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = x - half + 0.5;
      const dy = y - half + 0.5;
      const dist = Math.sqrt(dx * dx + dy * dy);
      if (dist > radius + 0.5) {
        continue;
      }

      const rn = Math.min(1, dist / radius);
      // Domain-warped woven felt noise
      const wx = x + (valueNoise2D(x * 0.25, y * 0.25, seed) - 0.5) * 2.4;
      const wy = y + (valueNoise2D(x * 0.25, y * 0.25, seed + 19) - 0.5) * 2.4;
      const felt = fbm2D(wx * 0.65, wy * 0.65, seed + 47, 3);
      const speck = (hash2D(x, y, seed + 131) - 0.5) * 14;

      // High-roughness diffuse felt (roughness: 0.95, specular: 0.02) + strong radial AO
      const ao = 1 - Math.pow(rn, 1.85) * 0.64;
      const diffuseFloor = 0.94 + (felt - 0.5) * 0.14;
      const baseR = (13 - rn * 7) * ao * diffuseFloor + speck * 0.25;
      const baseG = (94 - rn * 38) * ao * diffuseFloor + speck * 0.65;
      const baseB = (50 - rn * 22) * ao * diffuseFloor + speck * 0.4;

      const idx = (y * size + x) * 4;
      data[idx] = Math.min(255, Math.max(0, Math.round(baseR)));
      data[idx + 1] = Math.min(255, Math.max(0, Math.round(baseG)));
      data[idx + 2] = Math.min(255, Math.max(0, Math.round(baseB)));
      data[idx + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);
  return canvas;
}

function drawFrameWood(ctx: CanvasRenderingContext2D): void {
  const s = TOTAL_RENDER_SIZE;
  const f = FRAME_THICKNESS;

  ctx.save();
  drawRoundedRect(ctx, 0, 0, s, s, 22);
  ctx.clip();

  ctx.fillStyle = '#D5B78E';
  ctx.fillRect(0, 0, s, s);

  // Generate ONE master hardwood rail texture and instance it across all 4 mitered rails
  const masterRailTex = createProceduralRailTexture(s, f, 401);

  for (let side = 0; side < 4; side++) {
    ctx.save();
    ctx.translate(s / 2, s / 2);
    ctx.rotate((side * Math.PI) / 2);
    ctx.translate(-s / 2, -s / 2);

    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(s, 0);
    ctx.lineTo(s - f, f);
    ctx.lineTo(f, f);
    ctx.closePath();

    ctx.save();
    ctx.clip();
    // Flip alternate instances horizontally for natural visual variety from a single master texture
    if (side % 2 === 1) {
      ctx.save();
      ctx.translate(s, 0);
      ctx.scale(-1, 1);
      ctx.drawImage(masterRailTex, 0, 0, s, f);
      ctx.restore();
    } else {
      ctx.drawImage(masterRailTex, 0, 0, s, f);
    }
    ctx.restore();

    ctx.save();
    ctx.clip();
    const bevelGrad = ctx.createLinearGradient(0, 0, 0, f);
    if (side === 0 || side === 3) {
      bevelGrad.addColorStop(0, 'rgba(255, 248, 228, 0.18)');
      bevelGrad.addColorStop(0.55, 'rgba(255, 248, 228, 0)');
      bevelGrad.addColorStop(1, 'rgba(64, 40, 16, 0.2)');
    } else {
      bevelGrad.addColorStop(0, 'rgba(54, 34, 14, 0.24)');
      bevelGrad.addColorStop(0.45, 'rgba(54, 34, 14, 0)');
      bevelGrad.addColorStop(1, 'rgba(255, 242, 214, 0.12)');
    }
    ctx.fillStyle = bevelGrad;
    ctx.fillRect(0, 0, s, f);
    // Faint medullary wood-fiber branching checks aligned along this rail
    drawWoodMicroVeins(ctx, s, f, 10, 811 + side * 43);
    ctx.restore();

    ctx.restore();
  }

  ctx.strokeStyle = 'rgba(72, 46, 20, 0.36)';
  ctx.lineWidth = 1.25;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(f, f);
  ctx.moveTo(s, 0);
  ctx.lineTo(s - f, f);
  ctx.moveTo(s, s);
  ctx.lineTo(s - f, s - f);
  ctx.moveTo(0, s);
  ctx.lineTo(f, s - f);
  ctx.stroke();

  ctx.restore();

  // Subtle cool-neutral outer frame vignette for natural warm-key / cool-shadow depth separation
  ctx.save();
  drawRoundedRect(ctx, 0, 0, s, s, 22);
  ctx.clip();
  const vig = ctx.createRadialGradient(
    s * 0.46,
    s * 0.44,
    s * 0.34,
    s * 0.5,
    s * 0.5,
    s * 0.72,
  );
  vig.addColorStop(0, 'rgba(0, 0, 0, 0)');
  vig.addColorStop(0.75, 'rgba(18, 18, 24, 0.09)');
  vig.addColorStop(1, 'rgba(12, 13, 18, 0.3)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, s, s);
  ctx.restore();

  drawRoundedRect(ctx, 1.5, 1.5, s - 3, s - 3, 21);
  ctx.strokeStyle = 'rgba(255, 246, 226, 0.5)';
  ctx.lineWidth = 2;
  ctx.stroke();

  drawRoundedRect(ctx, 0.5, 0.5, s - 1, s - 1, 22);
  ctx.strokeStyle = 'rgba(62, 38, 16, 0.45)';
  ctx.lineWidth = 1.4;
  ctx.stroke();

  // Subtle sunlit warm edge scatter along inner rail lips facing the overhead key light
  ctx.strokeStyle = 'rgba(255, 224, 158, 0.34)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(f + 2, f + BOARD_SIZE - 2);
  ctx.lineTo(f + 2, f + 2);
  ctx.lineTo(f + BOARD_SIZE - 2, f + 2);
  ctx.stroke();

  // Birch up-bounce onto lower inner face of hardwood rebound walls
  ctx.strokeStyle = 'rgba(246, 228, 192, 0.32)';
  ctx.lineWidth = 2.0;
  ctx.strokeRect(f - 1.5, f - 1.5, BOARD_SIZE + 3, BOARD_SIZE + 3);

  ctx.fillStyle = '#3B2816';
  ctx.fillRect(f - 3, f - 3, BOARD_SIZE + 6, BOARD_SIZE + 6);
  ctx.strokeStyle = 'rgba(20, 12, 6, 0.78)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(f - 0.75, f - 0.75, BOARD_SIZE + 1.5, BOARD_SIZE + 1.5);
}

function drawPlayingSurface(ctx: CanvasRenderingContext2D): void {
  ctx.save();
  ctx.translate(FRAME_THICKNESS, FRAME_THICKNESS);

  // 1. Domain-warped birch surface with micro-bump directional shading
  const birchTex = createProceduralBirchSurface(1337);
  ctx.drawImage(birchTex, 0, 0, BOARD_SIZE, BOARD_SIZE);

  // Subtle plywood calm-down grade so pockets, red moons, and hero pieces hold focal saturation
  ctx.fillStyle = 'rgba(232, 218, 194, 0.08)';
  ctx.fillRect(0, 0, BOARD_SIZE, BOARD_SIZE);

  // Faint fractal wood-fiber micro-veins across the birch plywood
  drawWoodMicroVeins(ctx, BOARD_SIZE, BOARD_SIZE, 28, 1553);

  // Soft overhead radial satin polish sheen
  const sheen = ctx.createRadialGradient(
    BOARD_HALF - 30,
    BOARD_HALF - 35,
    40,
    BOARD_HALF,
    BOARD_HALF,
    BOARD_SIZE * 0.68,
  );
  sheen.addColorStop(0, 'rgba(255, 250, 236, 0.16)');
  sheen.addColorStop(0.65, 'rgba(255, 244, 218, 0)');
  sheen.addColorStop(1, 'rgba(96, 66, 30, 0.13)');
  ctx.fillStyle = sheen;
  ctx.fillRect(0, 0, BOARD_SIZE, BOARD_SIZE);

  // Inner edge shadow cast by raised frame + warm hardwood indirect bounce wash (28-40 px inward)
  const bounceW = 36;
  const topBounce = ctx.createLinearGradient(0, 0, 0, bounceW);
  topBounce.addColorStop(0, 'rgba(232, 196, 139, 0.11)');
  topBounce.addColorStop(1, 'rgba(232, 196, 139, 0)');
  ctx.fillStyle = topBounce;
  ctx.fillRect(0, 0, BOARD_SIZE, bounceW);

  const leftBounce = ctx.createLinearGradient(0, 0, bounceW, 0);
  leftBounce.addColorStop(0, 'rgba(232, 196, 139, 0.095)');
  leftBounce.addColorStop(1, 'rgba(232, 196, 139, 0)');
  ctx.fillStyle = leftBounce;
  ctx.fillRect(0, 0, bounceW, BOARD_SIZE);

  const botBounce = ctx.createLinearGradient(0, BOARD_SIZE, 0, BOARD_SIZE - bounceW);
  botBounce.addColorStop(0, 'rgba(232, 196, 139, 0.08)');
  botBounce.addColorStop(1, 'rgba(232, 196, 139, 0)');
  ctx.fillStyle = botBounce;
  ctx.fillRect(0, BOARD_SIZE - bounceW, BOARD_SIZE, bounceW);

  const rightBounce = ctx.createLinearGradient(BOARD_SIZE, 0, BOARD_SIZE - bounceW, 0);
  rightBounce.addColorStop(0, 'rgba(232, 196, 139, 0.08)');
  rightBounce.addColorStop(1, 'rgba(232, 196, 139, 0)');
  ctx.fillStyle = rightBounce;
  ctx.fillRect(BOARD_SIZE - bounceW, 0, bounceW, BOARD_SIZE);

  const shadowW = 11;
  const topS = ctx.createLinearGradient(0, 0, 0, shadowW);
  topS.addColorStop(0, 'rgba(24, 22, 26, 0.26)');
  topS.addColorStop(1, 'rgba(24, 22, 26, 0)');
  ctx.fillStyle = topS;
  ctx.fillRect(0, 0, BOARD_SIZE, shadowW);

  const leftS = ctx.createLinearGradient(0, 0, shadowW, 0);
  leftS.addColorStop(0, 'rgba(24, 22, 26, 0.22)');
  leftS.addColorStop(1, 'rgba(24, 22, 26, 0)');
  ctx.fillStyle = leftS;
  ctx.fillRect(0, 0, shadowW, BOARD_SIZE);

  const botS = ctx.createLinearGradient(0, BOARD_SIZE, 0, BOARD_SIZE - shadowW);
  botS.addColorStop(0, 'rgba(24, 22, 26, 0.14)');
  botS.addColorStop(1, 'rgba(24, 22, 26, 0)');
  ctx.fillStyle = botS;
  ctx.fillRect(0, BOARD_SIZE - shadowW, BOARD_SIZE, shadowW);

  const rightS = ctx.createLinearGradient(BOARD_SIZE, 0, BOARD_SIZE - shadowW, 0);
  rightS.addColorStop(0, 'rgba(24, 22, 26, 0.14)');
  rightS.addColorStop(1, 'rgba(24, 22, 26, 0)');
  ctx.fillStyle = rightS;
  ctx.fillRect(BOARD_SIZE - shadowW, 0, shadowW, BOARD_SIZE);

  // 2. Parametric artwork with sub-pixel noise-displaced ink edges
  drawCenterCompassRose(ctx);
  drawDiagonalArrows(ctx);
  drawBaselines(ctx);

  // 3. Subtle resting boric powder veil over active lanes & center rack
  const powderVeil = createRestingPowderVeil(7717);
  ctx.drawImage(powderVeil, 0, 0, BOARD_SIZE, BOARD_SIZE);

  // 4. Corner gussets & noise-displaced felt pockets
  drawCornerGussetsAndPockets(ctx);

  ctx.restore();
}

function drawCenterCompassRose(ctx: CanvasRenderingContext2D): void {
  const rOuter = CENTER_CIRCLE_RADIUS;
  const rInnerRing = rOuter * 0.36;
  const rMiniOuter = rInnerRing * 0.82;
  const rCenterDot = CENTER_INNER_RADIUS * 0.56;

  ctx.save();
  ctx.translate(BOARD_HALF, BOARD_HALF);

  // Subtle warm-blush indirect bounce lift around crimson compass rose rays
  const roseBounce = ctx.createRadialGradient(0, 0, rInnerRing * 0.6, 0, 0, rOuter + 24);
  roseBounce.addColorStop(0, 'rgba(201, 30, 32, 0.048)');
  roseBounce.addColorStop(0.65, 'rgba(201, 30, 32, 0.025)');
  roseBounce.addColorStop(1, 'rgba(201, 30, 32, 0)');
  ctx.fillStyle = roseBounce;
  ctx.beginPath();
  ctx.arc(0, 0, rOuter + 24, 0, Math.PI * 2);
  ctx.fill();

  // Outer framing rings with subtle sub-pixel ink edge imperfection
  traceDisplacedCircle(ctx, 0, 0, rOuter + 5, 201, 0.34);
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.6;
  ctx.stroke();

  traceDisplacedCircle(ctx, 0, 0, rOuter + 1.5, 207, 0.3);
  ctx.strokeStyle = CRIMSON;
  ctx.lineWidth = 1.8;
  ctx.stroke();

  traceDisplacedCircle(ctx, 0, 0, rOuter - 2.5, 213, 0.28);
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.2;
  ctx.stroke();

  for (let i = 0; i < 8; i++) {
    const isCardinal = i % 2 === 0;
    const baseAngle = (i * Math.PI) / 4;

    // 1. Alternating bold crimson triangular spike + black diamond accent (offset by π/8)
    ctx.save();
    ctx.rotate(baseAngle + Math.PI / 8);

    // Delicate botanical-geometric fractal filigree radiating behind spike (depth 3)
    drawFractalBranch(
      ctx,
      0,
      -(rInnerRing + 4),
      -Math.PI / 2,
      16.5,
      0.95,
      0.26,
      3,
      3,
      0.46,
      0.64,
      900 + i * 17,
      i % 2 === 0 ? '155, 22, 24' : '38, 30, 26',
    );

    ctx.beginPath();
    ctx.moveTo(0, -(rOuter - 4));
    ctx.lineTo(10.5, -(rInnerRing + 10));
    ctx.lineTo(0, -(rInnerRing + 2));
    ctx.lineTo(-10.5, -(rInnerRing + 10));
    ctx.closePath();
    ctx.fillStyle = CRIMSON;
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 0.9;
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(0, -(rInnerRing + 18));
    ctx.lineTo(4.2, -(rInnerRing + 10));
    ctx.lineTo(0, -(rInnerRing + 3));
    ctx.lineTo(-4.2, -(rInnerRing + 10));
    ctx.closePath();
    ctx.fillStyle = INK;
    ctx.fill();
    ctx.restore();

    const tipR = isCardinal ? rOuter - 3 : rOuter - 8;
    const wingW = isCardinal ? 11.5 : 9.2;
    const shoulderR = rInnerRing + 2;

    ctx.save();
    ctx.rotate(baseAngle);
    ctx.beginPath();
    ctx.moveTo(0, -tipR);
    ctx.lineTo(-wingW, -shoulderR);
    ctx.lineTo(0, -rInnerRing + 2);
    ctx.closePath();
    ctx.fillStyle = CREAM;
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.25;
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(0, -tipR);
    ctx.lineTo(wingW, -shoulderR);
    ctx.lineTo(0, -rInnerRing + 2);
    ctx.closePath();
    ctx.fillStyle = isCardinal ? '#261F1B' : CRIMSON;
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.25;
    ctx.stroke();
    ctx.restore();
  }

  traceDisplacedCircle(ctx, 0, 0, rInnerRing + 1.5, 229, 0.25);
  ctx.fillStyle = CREAM;
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.6;
  ctx.stroke();

  traceDisplacedCircle(ctx, 0, 0, rInnerRing - 3.5, 233, 0.22);
  ctx.strokeStyle = CRIMSON;
  ctx.lineWidth = 1.2;
  ctx.stroke();

  for (let i = 0; i < 8; i++) {
    const tip = i % 2 === 0 ? rMiniOuter : rMiniOuter * 0.78;
    ctx.save();
    ctx.rotate((i * Math.PI) / 4);
    ctx.beginPath();
    ctx.moveTo(0, -tip);
    ctx.lineTo(4.2, -rCenterDot - 3);
    ctx.lineTo(0, -rCenterDot);
    ctx.lineTo(-4.2, -rCenterDot - 3);
    ctx.closePath();
    ctx.fillStyle = CRIMSON;
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 0.7;
    ctx.stroke();
    ctx.restore();
  }

  traceDisplacedCircle(ctx, 0, 0, rCenterDot + 3.2, 241, 0.18);
  ctx.fillStyle = CREAM;
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.1;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(0, 0, rCenterDot, 0, Math.PI * 2);
  ctx.fillStyle = CRIMSON;
  ctx.fill();

  ctx.restore();
}

function drawArrowhead(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  angle: number,
  size: number,
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(-size, -size * 0.48);
  ctx.lineTo(-size * 0.78, 0);
  ctx.lineTo(-size, size * 0.48);
  ctx.closePath();
  ctx.fillStyle = INK;
  ctx.fill();
  ctx.restore();
}

function drawDiagonalArrows(ctx: CanvasRenderingContext2D): void {
  const pocketTipOffset = POCKET_RADIUS + 29.75;
  const shaftInnerOffset = BASELINE_END_MARGIN + 94;
  const gapMidpoint = (BASELINE_CENTER_OFFSET + BASELINE_END_MARGIN) / 2;
  const arcOffset = BASELINE_END_MARGIN + 54;
  const arcR = 25;

  for (let i = 0; i < 4; i++) {
    ctx.save();
    ctx.translate(BOARD_HALF, BOARD_HALF);
    ctx.rotate((i * Math.PI) / 2);

    const tipCoord = -BOARD_HALF + pocketTipOffset;
    const innerCoord = -BOARD_HALF + shaftInnerOffset;

    traceDisplacedLine(ctx, innerCoord, innerCoord, tipCoord, tipCoord, 310 + i * 17, 0.3);
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.9;
    ctx.stroke();

    drawArrowhead(ctx, tipCoord, tipCoord, (-Math.PI * 3) / 4, 13);

    const openCircleCoord = -BOARD_HALF + gapMidpoint;
    traceDisplacedCircle(ctx, openCircleCoord, openCircleCoord, 5.2, 390 + i * 11, 0.18);
    ctx.fillStyle = '#EAD4AE';
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.6;
    ctx.stroke();

    const arcCoord = -BOARD_HALF + arcOffset;
    const centerDir = Math.PI / 4;
    const startAngle = centerDir - Math.PI * 0.75;
    const endAngle = centerDir + Math.PI * 0.75;

    ctx.beginPath();
    ctx.arc(arcCoord, arcCoord, arcR, startAngle, endAngle);
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.8;
    ctx.stroke();

    drawArrowhead(
      ctx,
      arcCoord + Math.cos(startAngle) * arcR,
      arcCoord + Math.sin(startAngle) * arcR,
      startAngle - Math.PI / 2,
      8.2,
    );
    drawArrowhead(
      ctx,
      arcCoord + Math.cos(endAngle) * arcR,
      arcCoord + Math.sin(endAngle) * arcR,
      endAngle + Math.PI / 2,
      8.2,
    );

    ctx.restore();
  }
}

function drawBaselines(ctx: CanvasRenderingContext2D): void {
  const halfWidth = BASELINE_WIDTH / 2;
  const lineStart = BASELINE_END_MARGIN;
  const lineEnd = BOARD_SIZE - BASELINE_END_MARGIN;

  for (let i = 0; i < 4; i++) {
    ctx.save();
    ctx.translate(BOARD_HALF, BOARD_HALF);
    ctx.rotate((i * Math.PI) / 2);
    ctx.translate(-BOARD_HALF, -BOARD_HALF);

    const yCenter = BOARD_SIZE - BASELINE_CENTER_OFFSET;
    const yTop = yCenter - halfWidth;
    const yBottom = yCenter + halfWidth;

    ctx.fillStyle = 'rgba(255, 249, 234, 0.16)';
    ctx.fillRect(lineStart, yTop, lineEnd - lineStart, BASELINE_WIDTH);

    traceDisplacedLine(ctx, lineStart, yBottom, lineEnd, yBottom, 600 + i * 29, 0.34);
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.6;
    ctx.stroke();

    traceDisplacedLine(ctx, lineStart, yTop, lineEnd, yTop, 615 + i * 29, 0.28);
    ctx.lineWidth = 1.7;
    ctx.stroke();

    for (let m = 0; m < 2; m++) {
      const mx = m === 0 ? lineStart : lineEnd;
      traceDisplacedCircle(ctx, mx, yCenter, BASELINE_MOON_RADIUS, 700 + i * 19 + m * 7, 0.25);
      ctx.fillStyle = '#E8D0A6';
      ctx.fill();
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.2;
      ctx.stroke();

      traceDisplacedCircle(ctx, mx, yCenter, BASELINE_MOON_RADIUS - 3.6, 750 + i * 19 + m * 7, 0.2);
      ctx.fillStyle = CRIMSON;
      ctx.fill();
    }

    ctx.restore();
  }
}

function drawCornerGussetsAndPockets(ctx: CanvasRenderingContext2D): void {
  const gussetSpan = POCKET_RADIUS * 2.08;
  // Generate ONE master emerald-green felt pocket texture and instance it across all 4 corners
  const masterFeltTex = createProceduralFeltPocket(POCKET_RADIUS, 9001);

  for (let i = 0; i < POCKETS.length; i++) {
    const p = POCKETS[i];

    ctx.save();
    ctx.translate(BOARD_HALF, BOARD_HALF);
    ctx.rotate((i * Math.PI) / 2);
    ctx.translate(-BOARD_HALF, -BOARD_HALF);

    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(gussetSpan, 0);
    ctx.quadraticCurveTo(gussetSpan * 0.62, gussetSpan * 0.62, 0, gussetSpan);
    ctx.closePath();

    const gussetGrad = ctx.createLinearGradient(0, 0, gussetSpan, gussetSpan);
    gussetGrad.addColorStop(0, '#C7A678');
    gussetGrad.addColorStop(0.55, '#DFC092');
    gussetGrad.addColorStop(1, '#F0D5A8');
    ctx.fillStyle = gussetGrad;
    ctx.fill();

    // Faint warm sunlit edge scatter along the chamfered gusset lip facing the overhead key light
    ctx.strokeStyle = 'rgba(255, 234, 184, 0.38)';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(gussetSpan * 0.96, 1.2);
    ctx.quadraticCurveTo(gussetSpan * 0.62, gussetSpan * 0.62, 1.2, gussetSpan * 0.96);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(72, 46, 20, 0.35)';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    drawFractalBranch(
      ctx,
      POCKET_RADIUS * 1.38,
      POCKET_RADIUS * 1.38,
      Math.PI / 4,
      9.5,
      0.7,
      0.16,
      3,
      3,
      0.52,
      0.62,
      1200 + i * 37,
      '72, 46, 20',
    );
    ctx.restore();

    ctx.beginPath();
    ctx.arc(p.x, p.y, POCKET_RADIUS + 2.4, 0, Math.PI * 2);
    ctx.fillStyle = '#2B1D10';
    ctx.fill();

    // Subtle cool-green indirect felt bounce feathering into the overhanging wood rim
    const greenBounce = ctx.createRadialGradient(
      p.x,
      p.y,
      POCKET_RADIUS - 2,
      p.x,
      p.y,
      POCKET_RADIUS + 7.5,
    );
    greenBounce.addColorStop(0, 'rgba(20, 118, 66, 0.08)');
    greenBounce.addColorStop(1, 'rgba(20, 118, 66, 0)');
    ctx.fillStyle = greenBounce;
    ctx.beginPath();
    ctx.arc(p.x, p.y, POCKET_RADIUS + 7.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.save();
    ctx.beginPath();
    ctx.arc(p.x, p.y, POCKET_RADIUS, 0, Math.PI * 2);
    ctx.clip();
    ctx.translate(p.x, p.y);
    ctx.rotate((i * Math.PI) / 2);
    ctx.drawImage(
      masterFeltTex,
      -POCKET_RADIUS - 1,
      -POCKET_RADIUS - 1,
      POCKET_RADIUS * 2 + 2,
      POCKET_RADIUS * 2 + 2,
    );
    ctx.beginPath();
    ctx.arc(0, 0, POCKET_RADIUS - 0.5, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(2, 14, 7, 0.7)';
    ctx.lineWidth = 2.4;
    ctx.stroke();
    ctx.restore();
  }
}

/**
 * Pre-renders ONE soft offscreen volumetric light overlay aligned to the overhead key light:
 * a gentle warm lamp falloff pool + 3 subtle diagonal light shafts (#FFF6E0, alpha 0.03-0.065).
 */
function createVolumetricLightOverlay(safeDpr: number): HTMLCanvasElement {
  // Half-res smooth overlay (scaled smoothly via bilinear drawImage = ultra-soft & tiny VRAM)
  const scale = Math.max(0.5, Math.min(1, safeDpr * 0.5));
  const size = Math.round(TOTAL_RENDER_SIZE * scale);
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return canvas;
  }

  ctx.scale(scale, scale);
  const s = TOTAL_RENDER_SIZE;

  // 1. Broad overhead lamp falloff pool brightening center subtly
  const pool = ctx.createRadialGradient(
    s * 0.44,
    s * 0.41,
    s * 0.04,
    s * 0.48,
    s * 0.46,
    s * 0.52,
  );
  pool.addColorStop(0, 'rgba(255, 246, 224, 0.16)');
  pool.addColorStop(0.52, 'rgba(255, 242, 212, 0.065)');
  pool.addColorStop(1, 'rgba(255, 238, 200, 0)');
  ctx.fillStyle = pool;
  ctx.fillRect(0, 0, s, s);

  // 2. Three delicate diagonal volumetric light shafts sweeping from top-left key light
  const shafts = [
    { offset: -s * 0.24, width: s * 0.18, alpha: 0.055 },
    { offset: s * 0.02, width: s * 0.24, alpha: 0.068 },
    { offset: s * 0.26, width: s * 0.15, alpha: 0.04 },
  ];

  ctx.save();
  ctx.translate(s * 0.5, s * 0.5);
  ctx.rotate(-Math.PI * 0.22);

  for (let i = 0; i < shafts.length; i++) {
    const sh = shafts[i];
    const grad = ctx.createLinearGradient(sh.offset - sh.width / 2, -s, sh.offset + sh.width / 2, s * 0.8);
    grad.addColorStop(0, `rgba(255, 246, 224, ${sh.alpha})`);
    grad.addColorStop(0.42, `rgba(255, 244, 216, ${(sh.alpha * 0.65).toFixed(4)})`);
    grad.addColorStop(1, 'rgba(255, 240, 206, 0)');

    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(sh.offset - sh.width * 0.34, -s * 0.85);
    ctx.lineTo(sh.offset + sh.width * 0.34, -s * 0.85);
    ctx.lineTo(sh.offset + sh.width * 0.82, s * 0.85);
    ctx.lineTo(sh.offset - sh.width * 0.82, s * 0.85);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  return canvas;
}

/**
 * Renders the procedural Carrom board + volumetric light overlay once.
 * On mobile tiers, flattens the light overlay directly into the static canvas to save a full-screen blend pass per frame.
 */
export function createBoardCache(dpr: number, isMobile = false): BoardCache {
  const maxDpr = isMobile ? 1.75 : 2.0;
  const safeDpr = Math.max(1, Math.min(maxDpr, dpr));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(TOTAL_RENDER_SIZE * safeDpr);
  canvas.height = Math.round(TOTAL_RENDER_SIZE * safeDpr);

  const lightOverlay = createVolumetricLightOverlay(safeDpr);

  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.scale(safeDpr, safeDpr);
    drawFrameWood(ctx);
    drawPlayingSurface(ctx);

    if (isMobile) {
      // Pre-composite volumetric lighting directly into the cached bitmap for mobile fill-rate savings
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      ctx.globalAlpha = 0.34;
      ctx.drawImage(lightOverlay, 0, 0, TOTAL_RENDER_SIZE, TOTAL_RENDER_SIZE);
      ctx.restore();
    }
  }

  return {
    canvas,
    lightOverlay,
    logicalSize: TOTAL_RENDER_SIZE,
    dpr: safeDpr,
    isMobile,
  };
}
