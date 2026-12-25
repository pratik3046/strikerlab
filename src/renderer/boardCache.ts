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
  logicalSize: number;
  dpr: number;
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

function drawFrameWood(ctx: CanvasRenderingContext2D): void {
  const s = TOTAL_RENDER_SIZE;

  // Outer frame base gradient (tournament rosewood)
  const frameGrad = ctx.createLinearGradient(0, 0, s, s);
  frameGrad.addColorStop(0, '#3a2318');
  frameGrad.addColorStop(0.5, '#2b1810');
  frameGrad.addColorStop(1, '#1e100a');

  drawRoundedRect(ctx, 0, 0, s, s, 26);
  ctx.fillStyle = frameGrad;
  ctx.fill();

  // Subtle wood grain bands along frame
  ctx.save();
  drawRoundedRect(ctx, 0, 0, s, s, 26);
  ctx.clip();
  ctx.strokeStyle = 'rgba(255, 200, 150, 0.035)';
  ctx.lineWidth = 2;
  for (let i = -s; i < s * 2; i += 14) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.bezierCurveTo(i + 28, s * 0.35, i - 18, s * 0.65, i + 12, s);
    ctx.stroke();
  }
  ctx.restore();

  // Outer highlight bevel
  drawRoundedRect(ctx, 2, 2, s - 4, s - 4, 24);
  ctx.strokeStyle = 'rgba(255, 224, 185, 0.14)';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Inner lip recess around playing surface
  ctx.fillStyle = '#140b07';
  ctx.fillRect(FRAME_THICKNESS - 5, FRAME_THICKNESS - 5, BOARD_SIZE + 10, BOARD_SIZE + 10);
}

function drawPlayingSurface(ctx: CanvasRenderingContext2D): void {
  ctx.save();
  ctx.translate(FRAME_THICKNESS, FRAME_THICKNESS);

  // Warm birch/plywood base with subtle radial lighting
  const surfGrad = ctx.createRadialGradient(
    BOARD_HALF,
    BOARD_HALF - 40,
    60,
    BOARD_HALF,
    BOARD_HALF,
    BOARD_SIZE * 0.72,
  );
  surfGrad.addColorStop(0, '#f3dfb8');
  surfGrad.addColorStop(0.55, '#ebd1a0');
  surfGrad.addColorStop(1, '#dcbb82');

  ctx.fillStyle = surfGrad;
  ctx.fillRect(0, 0, BOARD_SIZE, BOARD_SIZE);

  // Subtle vertical wood grain streaks
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, BOARD_SIZE, BOARD_SIZE);
  ctx.clip();
  for (let x = 0; x < BOARD_SIZE; x += 6) {
    const alpha = 0.015 + ((x * 17) % 10) * 0.0022;
    ctx.fillStyle = x % 12 === 0 ? `rgba(120, 76, 32, ${alpha})` : `rgba(255, 248, 226, ${alpha})`;
    ctx.fillRect(x, 0, 2.5, BOARD_SIZE);
  }
  ctx.restore();

  // Inner cushion edge shadow cast by frame
  const shadowWidth = 14;
  const topShadow = ctx.createLinearGradient(0, 0, 0, shadowWidth);
  topShadow.addColorStop(0, 'rgba(38, 20, 8, 0.28)');
  topShadow.addColorStop(1, 'rgba(38, 20, 8, 0)');
  ctx.fillStyle = topShadow;
  ctx.fillRect(0, 0, BOARD_SIZE, shadowWidth);

  const leftShadow = ctx.createLinearGradient(0, 0, shadowWidth, 0);
  leftShadow.addColorStop(0, 'rgba(38, 20, 8, 0.24)');
  leftShadow.addColorStop(1, 'rgba(38, 20, 8, 0)');
  ctx.fillStyle = leftShadow;
  ctx.fillRect(0, 0, shadowWidth, BOARD_SIZE);

  const bottomShadow = ctx.createLinearGradient(0, BOARD_SIZE, 0, BOARD_SIZE - shadowWidth);
  bottomShadow.addColorStop(0, 'rgba(38, 20, 8, 0.20)');
  bottomShadow.addColorStop(1, 'rgba(38, 20, 8, 0)');
  ctx.fillStyle = bottomShadow;
  ctx.fillRect(0, BOARD_SIZE - shadowWidth, BOARD_SIZE, shadowWidth);

  const rightShadow = ctx.createLinearGradient(BOARD_SIZE, 0, BOARD_SIZE - shadowWidth, 0);
  rightShadow.addColorStop(0, 'rgba(38, 20, 8, 0.20)');
  rightShadow.addColorStop(1, 'rgba(38, 20, 8, 0)');
  ctx.fillStyle = rightShadow;
  ctx.fillRect(BOARD_SIZE - shadowWidth, 0, shadowWidth, BOARD_SIZE);

  drawCenterRosette(ctx);
  drawDiagonalArrows(ctx);
  drawBaselines(ctx);
  drawPockets(ctx);

  ctx.restore();
}

function drawCenterRosette(ctx: CanvasRenderingContext2D): void {
  const cx = BOARD_HALF;
  const cy = BOARD_HALF;
  const ink = '#241b16';
  const crimson = '#a62626';

  ctx.save();
  ctx.translate(cx, cy);

  // Outer double circle
  ctx.beginPath();
  ctx.arc(0, 0, CENTER_CIRCLE_RADIUS, 0, Math.PI * 2);
  ctx.strokeStyle = ink;
  ctx.lineWidth = 2.4;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(0, 0, CENTER_CIRCLE_RADIUS - 7, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(36, 27, 22, 0.55)';
  ctx.lineWidth = 1.2;
  ctx.stroke();

  // 8-point compass star rosette
  const petals = 8;
  for (let i = 0; i < petals; i++) {
    const angle = (i * Math.PI * 2) / petals;
    ctx.save();
    ctx.rotate(angle);

    ctx.beginPath();
    ctx.moveTo(0, -CENTER_INNER_RADIUS - 2);
    ctx.lineTo(11, -CENTER_CIRCLE_RADIUS + 18);
    ctx.lineTo(0, -CENTER_CIRCLE_RADIUS + 3);
    ctx.lineTo(-11, -CENTER_CIRCLE_RADIUS + 18);
    ctx.closePath();

    ctx.fillStyle = i % 2 === 0 ? crimson : ink;
    ctx.globalAlpha = 0.85;
    ctx.fill();
    ctx.restore();
  }

  // Center inner red moon
  ctx.beginPath();
  ctx.arc(0, 0, CENTER_INNER_RADIUS, 0, Math.PI * 2);
  ctx.fillStyle = crimson;
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = ink;
  ctx.stroke();

  ctx.restore();
}

function drawDiagonalArrows(ctx: CanvasRenderingContext2D): void {
  const ink = '#241b16';
  const crimson = '#a62626';

  for (let i = 0; i < 4; i++) {
    ctx.save();
    ctx.translate(BOARD_HALF, BOARD_HALF);
    ctx.rotate((i * Math.PI) / 2);

    // Corner is at (-BOARD_HALF, -BOARD_HALF), pointing inward toward center
    const startX = -BOARD_HALF + 64;
    const startY = -BOARD_HALF + 64;
    const endX = -BOARD_HALF + 250;
    const endY = -BOARD_HALF + 250;

    // Main diagonal shaft
    ctx.beginPath();
    ctx.moveTo(startX, startY);
    ctx.lineTo(endX, endY);
    ctx.strokeStyle = ink;
    ctx.lineWidth = 2.2;
    ctx.stroke();

    // Small arrowhead at inner end
    ctx.save();
    ctx.translate(endX, endY);
    ctx.rotate(Math.PI / 4);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(-12, -5.5);
    ctx.lineTo(-8, 0);
    ctx.lineTo(-12, 5.5);
    ctx.closePath();
    ctx.fillStyle = ink;
    ctx.fill();
    ctx.restore();

    // Decorative crescent arc near pocket
    ctx.save();
    const arcCenter = -BOARD_HALF + 190;
    ctx.translate(arcCenter, arcCenter);
    ctx.rotate(Math.PI / 4);
    ctx.beginPath();
    ctx.arc(0, 0, 26, Math.PI * 0.65, Math.PI * 1.35);
    ctx.strokeStyle = crimson;
    ctx.lineWidth = 2.4;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, 26, -Math.PI * 0.35, Math.PI * 0.35);
    ctx.strokeStyle = ink;
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ctx.restore();

    ctx.restore();
  }
}

function drawBaselines(ctx: CanvasRenderingContext2D): void {
  const ink = '#241b16';
  const crimson = '#a62626';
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

    // Subtle baseline band fill
    ctx.fillStyle = 'rgba(255, 250, 236, 0.25)';
    ctx.fillRect(lineStart, yTop, lineEnd - lineStart, BASELINE_WIDTH);

    // Outer (thicker) and inner baseline rules
    ctx.strokeStyle = ink;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(lineStart, yBottom);
    ctx.lineTo(lineEnd, yBottom);
    ctx.stroke();

    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(lineStart, yTop);
    ctx.lineTo(lineEnd, yTop);
    ctx.stroke();

    // Red end moons with black outer ring
    for (const mx of [lineStart, lineEnd]) {
      ctx.beginPath();
      ctx.arc(mx, yCenter, BASELINE_MOON_RADIUS, 0, Math.PI * 2);
      ctx.fillStyle = crimson;
      ctx.fill();
      ctx.lineWidth = 2.2;
      ctx.strokeStyle = ink;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(mx, yCenter, BASELINE_MOON_RADIUS * 0.48, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(255, 240, 210, 0.4)';
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    ctx.restore();
  }
}

function drawPockets(ctx: CanvasRenderingContext2D): void {
  for (let i = 0; i < POCKETS.length; i++) {
    const p = POCKETS[i];

    // Subtle beveled outer ring
    ctx.beginPath();
    ctx.arc(p.x, p.y, POCKET_RADIUS + 2.5, 0, Math.PI * 2);
    ctx.fillStyle = '#4a321f';
    ctx.fill();

    // Deep recessed pocket pit
    const pitGrad = ctx.createRadialGradient(p.x - 4, p.y - 4, 3, p.x, p.y, POCKET_RADIUS);
    pitGrad.addColorStop(0, '#070403');
    pitGrad.addColorStop(0.7, '#110a07');
    pitGrad.addColorStop(1, '#261810');

    ctx.beginPath();
    ctx.arc(p.x, p.y, POCKET_RADIUS, 0, Math.PI * 2);
    ctx.fillStyle = pitGrad;
    ctx.fill();

    // Subtle inner rim highlight
    ctx.beginPath();
    ctx.arc(p.x, p.y, POCKET_RADIUS - 0.5, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255, 215, 170, 0.12)';
    ctx.lineWidth = 1.2;
    ctx.stroke();
  }
}

/**
 * Renders the static wooden Carrom board once onto an offscreen canvas at the target DPR.
 */
export function createBoardCache(dpr: number): BoardCache {
  const safeDpr = Math.max(1, Math.min(2.5, dpr));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(TOTAL_RENDER_SIZE * safeDpr);
  canvas.height = Math.round(TOTAL_RENDER_SIZE * safeDpr);

  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.scale(safeDpr, safeDpr);
    drawFrameWood(ctx);
    drawPlayingSurface(ctx);
  }

  return {
    canvas,
    logicalSize: TOTAL_RENDER_SIZE,
    dpr: safeDpr,
  };
}
