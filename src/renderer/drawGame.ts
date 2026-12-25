import { FRAME_THICKNESS, MAX_DRAG_DISTANCE } from '../engine/constants';
import type { Piece, WorldState } from '../engine/types';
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

function drawCoin(ctx: CanvasRenderingContext2D, piece: Piece): void {
  const r = piece.radius;

  // Soft contact shadow
  ctx.beginPath();
  ctx.arc(piece.x + 2.2, piece.y + 3.2, r * 1.02, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(26, 14, 4, 0.34)';
  ctx.fill();

  ctx.save();
  ctx.translate(piece.x, piece.y);
  ctx.rotate(piece.angle);

  let baseColor = '#f4ead2';
  let rimColor = '#c8b691';
  let grooveColor = 'rgba(130, 102, 62, 0.45)';
  let highlightColor = 'rgba(255, 255, 255, 0.65)';

  if (piece.kind === 'black') {
    baseColor = '#272320';
    rimColor = '#120f0d';
    grooveColor = 'rgba(215, 200, 180, 0.22)';
    highlightColor = 'rgba(255, 240, 220, 0.26)';
  } else if (piece.kind === 'queen') {
    baseColor = '#c82d35';
    rimColor = '#7d161b';
    grooveColor = 'rgba(255, 210, 210, 0.35)';
    highlightColor = 'rgba(255, 225, 220, 0.5)';
  }

  // Main disc body
  const bodyGrad = ctx.createRadialGradient(-r * 0.3, -r * 0.3, r * 0.1, 0, 0, r);
  bodyGrad.addColorStop(0, baseColor);
  bodyGrad.addColorStop(1, rimColor);

  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fillStyle = bodyGrad;
  ctx.fill();

  // Concentric turned wood grooves
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.72, 0, Math.PI * 2);
  ctx.strokeStyle = grooveColor;
  ctx.lineWidth = 1.4;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(0, 0, r * 0.42, 0, Math.PI * 2);
  ctx.strokeStyle = grooveColor;
  ctx.lineWidth = 1.1;
  ctx.stroke();

  // Tiny orientation tick so spin is subtly visible
  ctx.beginPath();
  ctx.moveTo(0, -r * 0.42);
  ctx.lineTo(0, -r * 0.68);
  ctx.strokeStyle = grooveColor;
  ctx.lineWidth = 1.2;
  ctx.stroke();

  // Specular highlight arc
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.85, -Math.PI * 0.9, -Math.PI * 0.28);
  ctx.strokeStyle = highlightColor;
  ctx.lineWidth = 1.6;
  ctx.stroke();

  // Crisp outer rim
  ctx.beginPath();
  ctx.arc(0, 0, r - 0.4, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(15, 8, 4, 0.35)';
  ctx.lineWidth = 0.9;
  ctx.stroke();

  ctx.restore();
}

function drawStriker(
  ctx: CanvasRenderingContext2D,
  piece: Piece,
  allSleeping: boolean,
  placementValid: boolean,
  isDraggingBaseline: boolean,
): void {
  const r = piece.radius;

  // Ready-to-shoot halo glow
  if (allSleeping && !piece.pocketed) {
    ctx.beginPath();
    ctx.arc(piece.x, piece.y, r + 5.5, 0, Math.PI * 2);
    if (!placementValid) {
      ctx.strokeStyle = 'rgba(239, 68, 68, 0.85)';
      ctx.lineWidth = 2.6;
    } else if (isDraggingBaseline) {
      ctx.strokeStyle = 'rgba(251, 191, 36, 0.9)';
      ctx.lineWidth = 2.6;
    } else {
      ctx.strokeStyle = 'rgba(245, 158, 11, 0.52)';
      ctx.lineWidth = 2;
    }
    ctx.stroke();
  }

  // Contact shadow
  ctx.beginPath();
  ctx.arc(piece.x + 2.8, piece.y + 4, r * 1.03, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(24, 12, 4, 0.38)';
  ctx.fill();

  ctx.save();
  ctx.translate(piece.x, piece.y);
  ctx.rotate(piece.angle);

  // Acrylic ivory pearl body
  const bodyGrad = ctx.createRadialGradient(-r * 0.28, -r * 0.32, r * 0.12, 0, 0, r);
  bodyGrad.addColorStop(0, '#fffdf7');
  bodyGrad.addColorStop(0.55, '#ede4cf');
  bodyGrad.addColorStop(1, '#baa885');

  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fillStyle = bodyGrad;
  ctx.fill();

  // Inlaid ring motif
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.72, 0, Math.PI * 2);
  ctx.strokeStyle = '#992c2c';
  ctx.lineWidth = 2.1;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(0, 0, r * 0.42, 0, Math.PI * 2);
  ctx.strokeStyle = '#2c221b';
  ctx.lineWidth = 1.6;
  ctx.stroke();

  // 4-point subtle striker compass ticks
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * r * 0.46, Math.sin(a) * r * 0.46);
    ctx.lineTo(Math.cos(a) * r * 0.68, Math.sin(a) * r * 0.68);
    ctx.strokeStyle = '#2c221b';
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }

  // Glossy specular highlight
  ctx.beginPath();
  ctx.arc(-r * 0.15, -r * 0.18, r * 0.56, -Math.PI * 0.92, -Math.PI * 0.3);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.78)';
  ctx.lineWidth = 2.4;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(0, 0, r - 0.5, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(30, 18, 10, 0.42)';
  ctx.lineWidth = 1.1;
  ctx.stroke();

  ctx.restore();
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

  // Pull-back line behind the striker
  const backX = striker.x - nx * clampedLen;
  const backY = striker.y - ny * clampedLen;

  // Color shifts from amber -> orange -> crimson as power climbs
  const r = Math.round(245);
  const g = Math.round(200 - aim.dragRatio * 125);
  const b = Math.round(55 - aim.dragRatio * 20);
  const accent = `rgba(${r}, ${g}, ${b}, 0.92)`;

  // Slingshot band
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(striker.x, striker.y);
  ctx.lineTo(backX, backY);
  ctx.strokeStyle = accent;
  ctx.lineWidth = 2.6;
  ctx.setLineDash([6, 5]);
  ctx.stroke();

  // Pull handle knob
  ctx.setLineDash([]);
  ctx.beginPath();
  ctx.arc(backX, backY, 6, 0, Math.PI * 2);
  ctx.fillStyle = accent;
  ctx.fill();
  ctx.strokeStyle = '#1c110a';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Forward aim ray
  const rayLen = 110 + aim.dragRatio * 260;
  const endX = striker.x + nx * rayLen;
  const endY = striker.y + ny * rayLen;

  ctx.beginPath();
  ctx.moveTo(striker.x + nx * (striker.radius + 4), striker.y + ny * (striker.radius + 4));
  ctx.lineTo(endX, endY);
  ctx.strokeStyle = `rgba(255, 250, 232, ${0.42 + aim.dragRatio * 0.4})`;
  ctx.lineWidth = 2.2;
  ctx.setLineDash([8, 7]);
  ctx.stroke();

  // Power ring around striker
  ctx.setLineDash([]);
  ctx.beginPath();
  ctx.arc(
    striker.x,
    striker.y,
    striker.radius + 10,
    -Math.PI / 2,
    -Math.PI / 2 + Math.PI * 2 * aim.dragRatio,
  );
  ctx.strokeStyle = accent;
  ctx.lineWidth = 3;
  ctx.stroke();

  ctx.restore();
}

/**
 * Renders one full frame: cached board + active pieces + aim overlay.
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
  ctx.clearRect(0, 0, cssWidth, cssHeight);

  const shakeX = particles ? particles.shakeX : 0;
  const shakeY = particles ? particles.shakeY : 0;

  ctx.save();
  ctx.translate(viewport.offsetX + shakeX * viewport.scale, viewport.offsetY + shakeY * viewport.scale);
  ctx.scale(viewport.scale, viewport.scale);

  // 1. Cached static wooden board + markings
  ctx.drawImage(
    boardCache.canvas,
    0,
    0,
    boardCache.logicalSize,
    boardCache.logicalSize,
  );

  // 2. Transform into logical 740x740 playing surface coordinate space
  ctx.translate(FRAME_THICKNESS, FRAME_THICKNESS);

  // 3. Soft chalk glide trails and darkening pocket-fall silhouettes
  if (particles) {
    particles.drawTrails(ctx);
    particles.drawPocketAnims(ctx);
  }

  // 4. Draw aim overlay underneath the striker for crisp readability
  const striker = world.pieces[world.strikerId];
  if (striker && striker.active && !striker.pocketed) {
    drawAimGuide(ctx, striker, aim);
  }

  // 5. Draw coins
  const pieces = world.pieces;
  for (let i = 0; i < pieces.length; i++) {
    const p = pieces[i];
    if (!p.active || p.pocketed || p.id === world.strikerId) {
      continue;
    }
    drawCoin(ctx, p);
  }

  // 6. Draw striker on top
  if (striker && striker.active && !striker.pocketed) {
    drawStriker(ctx, striker, world.allSleeping, aim.placementValid, aim.isDraggingBaseline);
  }

  // 7. Boric powder puff motes above moving pieces
  if (particles) {
    particles.drawParticles(ctx);
  }

  ctx.restore();
}
