import { BOARD_HALF, BOARD_SIZE } from '../engine/constants';
import type { PieceKind } from '../engine/types';

interface PocketFallAnim {
  active: boolean;
  x: number;
  y: number;
  targetX: number;
  targetY: number;
  radius: number;
  kind: PieceKind;
  life: number;
  maxLife: number;
}

const MAX_PARTICLES = 128;
const MAX_TRAILS = 160;
const MAX_POCKET_ANIMS = 24;
const MAX_TENDRILS = 64;
const AMBIENT_MOTES = 16;

// Central volumetric light cone focus in logical 740x740 playing surface coordinates
const LIGHT_CENTER_X = BOARD_HALF - 40;
const LIGHT_CENTER_Y = BOARD_HALF - 55;
const LIGHT_RADIUS_SQ = 310 * 310;

function createSoftDiscSprite(size: number, innerRgba: string, midRgba: string): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return canvas;
  }
  const half = size * 0.5;
  const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
  grad.addColorStop(0, innerRgba);
  grad.addColorStop(0.55, midRgba);
  grad.addColorStop(1, 'rgba(255, 250, 236, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  return canvas;
}

/**
 * Instanced particle, trail, pocket fall, and branching plume system.
 * Uses flat Float32Array Structure-of-Arrays (SoA) buffers + shared master offscreen sprites
 * for zero object allocations inside spawn(), update(), and draw().
 */
export class ParticleSystem {
  // Master instanced sprites
  private readonly powderSprite: HTMLCanvasElement;
  private readonly trailSprite: HTMLCanvasElement;

  // Flat SoA buffer for boric powder dust instances
  private readonly pActive = new Uint8Array(MAX_PARTICLES);
  private readonly pX = new Float32Array(MAX_PARTICLES);
  private readonly pY = new Float32Array(MAX_PARTICLES);
  private readonly pVx = new Float32Array(MAX_PARTICLES);
  private readonly pVy = new Float32Array(MAX_PARTICLES);
  private readonly pRadius = new Float32Array(MAX_PARTICLES);
  private readonly pLife = new Float32Array(MAX_PARTICLES);
  private readonly pMaxLife = new Float32Array(MAX_PARTICLES);
  private readonly pAlpha = new Float32Array(MAX_PARTICLES);
  private readonly pPhase = new Float32Array(MAX_PARTICLES);

  // Flat SoA buffer for glide trail instances
  private readonly tActive = new Uint8Array(MAX_TRAILS);
  private readonly tX = new Float32Array(MAX_TRAILS);
  private readonly tY = new Float32Array(MAX_TRAILS);
  private readonly tRadius = new Float32Array(MAX_TRAILS);
  private readonly tLife = new Float32Array(MAX_TRAILS);
  private readonly tMaxLife = new Float32Array(MAX_TRAILS);
  private readonly tIsStriker = new Uint8Array(MAX_TRAILS);

  // Flat SoA buffer for branching powder plume tendrils
  private readonly bActive = new Uint8Array(MAX_TENDRILS);
  private readonly bX = new Float32Array(MAX_TENDRILS);
  private readonly bY = new Float32Array(MAX_TENDRILS);
  private readonly bAngle = new Float32Array(MAX_TENDRILS);
  private readonly bLength = new Float32Array(MAX_TENDRILS);
  private readonly bWidth = new Float32Array(MAX_TENDRILS);
  private readonly bVx = new Float32Array(MAX_TENDRILS);
  private readonly bVy = new Float32Array(MAX_TENDRILS);
  private readonly bLife = new Float32Array(MAX_TENDRILS);
  private readonly bMaxLife = new Float32Array(MAX_TENDRILS);
  private readonly bAlpha = new Float32Array(MAX_TENDRILS);

  private readonly pocketAnims: PocketFallAnim[];

  // Flat SoA buffer for lazy ambient floating dust motes crossing the light shafts
  private readonly mX = new Float32Array(AMBIENT_MOTES);
  private readonly mY = new Float32Array(AMBIENT_MOTES);
  private readonly mVx = new Float32Array(AMBIENT_MOTES);
  private readonly mVy = new Float32Array(AMBIENT_MOTES);
  private readonly mRadius = new Float32Array(AMBIENT_MOTES);
  private readonly mPhase = new Float32Array(AMBIENT_MOTES);

  private readonly activeParticleCap: number;
  private readonly activeTendrilCap: number;
  private readonly activeAmbientCount: number;

  private particleCursor = 0;
  private trailCursor = 0;
  private tendrilCursor = 0;
  private pocketAnimCursor = 0;

  private shakeMagnitude = 0;
  public shakeX = 0;
  public shakeY = 0;

  constructor(isMobile = false) {
    this.activeParticleCap = isMobile ? 40 : MAX_PARTICLES;
    this.activeTendrilCap = isMobile ? 20 : MAX_TENDRILS;
    this.activeAmbientCount = isMobile ? 0 : AMBIENT_MOTES;

    // Pure high-roughness matte dielectric boric powder (roughness: 1.0, specular: 0.0)
    this.powderSprite = createSoftDiscSprite(32, 'rgba(250, 242, 224, 0.92)', 'rgba(244, 232, 208, 0.42)');
    this.trailSprite = createSoftDiscSprite(48, 'rgba(250, 244, 228, 0.76)', 'rgba(240, 228, 202, 0.28)');

    this.pocketAnims = new Array(MAX_POCKET_ANIMS);
    for (let i = 0; i < MAX_POCKET_ANIMS; i++) {
      this.pocketAnims[i] = {
        active: false,
        x: 0,
        y: 0,
        targetX: 0,
        targetY: 0,
        radius: 15.9,
        kind: 'white',
        life: 0,
        maxLife: 0.28,
      };
    }

    // Seed lazy ambient floating dust motes across the sunlit room cone
    for (let i = 0; i < AMBIENT_MOTES; i++) {
      this.mX[i] = 90 + ((i * 97.3) % (BOARD_SIZE - 180));
      this.mY[i] = 80 + ((i * 131.7) % (BOARD_SIZE - 160));
      this.mVx[i] = 5.5 + (i % 4) * 2.1;
      this.mVy[i] = 3.2 + (i % 3) * 1.4;
      this.mRadius[i] = 2.0 + (i % 3) * 1.1;
      this.mPhase[i] = i * 1.37;
    }
  }

  public reset(): void {
    this.pActive.fill(0);
    this.tActive.fill(0);
    this.bActive.fill(0);
    for (let i = 0; i < MAX_POCKET_ANIMS; i++) {
      this.pocketAnims[i].active = false;
    }
    this.shakeMagnitude = 0;
    this.shakeX = 0;
    this.shakeY = 0;
  }

  public addShake(intensity: number): void {
    if (intensity > this.shakeMagnitude) {
      this.shakeMagnitude = Math.min(6.5, intensity);
    }
  }

  public spawnPowderBurst(x: number, y: number, count: number, speed: number): void {
    const norm = Math.min(1, Math.max(0.15, speed / 950));
    const spawnCount = Math.min(this.activeParticleCap === 40 ? 6 : 14, count);
    for (let i = 0; i < spawnCount; i++) {
      const idx = this.particleCursor;
      this.particleCursor = (idx + 1) % this.activeParticleCap;

      const baseAngle = Math.random() * Math.PI * 2;
      const noiseAngle = Math.sin(i * 2.399 + x * 0.13 + y * 0.17) * 0.42;
      const angle = baseAngle + noiseAngle;
      const spd = (26 + Math.random() * 115) * (0.52 + norm * 0.9);

      this.pActive[idx] = 1;
      this.pX[idx] = x + Math.cos(angle) * (1.5 + Math.random() * 2.5);
      this.pY[idx] = y + Math.sin(angle) * (1.5 + Math.random() * 2.5);
      this.pVx[idx] = Math.cos(angle) * spd;
      this.pVy[idx] = Math.sin(angle) * spd;
      this.pRadius[idx] = 2.4 + Math.random() * 3.8;
      this.pMaxLife[idx] = 0.22 + Math.random() * 0.3;
      this.pLife[idx] = this.pMaxLife[idx];
      this.pAlpha[idx] = 0.28 + norm * 0.28;
      this.pPhase[idx] = Math.random() * Math.PI * 2;
    }

    if (speed > 340) {
      const branchCount = speed > 720 ? 3 : 2;
      for (let b = 0; b < branchCount; b++) {
        const angle = (b / branchCount) * Math.PI * 2 + Math.random() * 1.1;
        this.spawnBranchPlume(x, y, angle, 7.5 + norm * 9.5, 1.55, 2, norm * 0.32);
      }
    }
  }

  private spawnBranchPlume(
    x: number,
    y: number,
    angle: number,
    length: number,
    width: number,
    depth: number,
    alpha: number,
  ): void {
    if (depth <= 0 || length < 3.0) {
      return;
    }
    const idx = this.tendrilCursor;
    this.tendrilCursor = (idx + 1) % this.activeTendrilCap;

    const drift = 24 + (3 - depth) * 14;
    this.bActive[idx] = 1;
    this.bX[idx] = x;
    this.bY[idx] = y;
    this.bAngle[idx] = angle;
    this.bLength[idx] = length;
    this.bWidth[idx] = width;
    this.bVx[idx] = Math.cos(angle) * drift;
    this.bVy[idx] = Math.sin(angle) * drift;
    this.bMaxLife[idx] = 0.2 + depth * 0.04;
    this.bLife[idx] = this.bMaxLife[idx];
    this.bAlpha[idx] = alpha;

    if (depth > 1) {
      const endX = x + Math.cos(angle) * length;
      const endY = y + Math.sin(angle) * length;
      this.spawnBranchPlume(
        endX,
        endY,
        angle - 0.42 + (Math.random() - 0.5) * 0.22,
        length * 0.68,
        width * 0.68,
        depth - 1,
        alpha * 0.72,
      );
      this.spawnBranchPlume(
        endX,
        endY,
        angle + 0.42 + (Math.random() - 0.5) * 0.22,
        length * 0.68,
        width * 0.68,
        depth - 1,
        alpha * 0.72,
      );
    }
  }

  public spawnFlickPuff(x: number, y: number, dirX: number, dirY: number, powerRatio: number): void {
    const count = 4 + Math.round(powerRatio * 6);
    const baseAngle = Math.atan2(-dirY, -dirX);
    for (let i = 0; i < count; i++) {
      const idx = this.particleCursor;
      this.particleCursor = (idx + 1) % this.activeParticleCap;

      const angle = baseAngle + (Math.random() - 0.5) * 1.1;
      const spd = (40 + Math.random() * 130) * (0.45 + powerRatio * 0.75);
      this.pActive[idx] = 1;
      this.pX[idx] = x;
      this.pY[idx] = y;
      this.pVx[idx] = Math.cos(angle) * spd;
      this.pVy[idx] = Math.sin(angle) * spd;
      this.pRadius[idx] = 2.6 + Math.random() * 3.4;
      this.pMaxLife[idx] = 0.25 + Math.random() * 0.25;
      this.pLife[idx] = this.pMaxLife[idx];
      this.pAlpha[idx] = 0.28 + powerRatio * 0.22;
      this.pPhase[idx] = Math.random() * Math.PI * 2;
    }
  }

  public spawnTrail(x: number, y: number, radius: number, isStriker: boolean): void {
    const idx = this.trailCursor;
    this.trailCursor = (idx + 1) % MAX_TRAILS;

    this.tActive[idx] = 1;
    this.tX[idx] = x;
    this.tY[idx] = y;
    this.tRadius[idx] = radius;
    this.tMaxLife[idx] = isStriker ? 0.22 : 0.16;
    this.tLife[idx] = this.tMaxLife[idx];
    this.tIsStriker[idx] = isStriker ? 1 : 0;
  }

  public spawnPocketFall(
    x: number,
    y: number,
    targetX: number,
    targetY: number,
    radius: number,
    kind: PieceKind,
  ): void {
    const anim = this.pocketAnims[this.pocketAnimCursor];
    this.pocketAnimCursor = (this.pocketAnimCursor + 1) % MAX_POCKET_ANIMS;

    anim.active = true;
    anim.x = x;
    anim.y = y;
    anim.targetX = targetX;
    anim.targetY = targetY;
    anim.radius = radius;
    anim.kind = kind;
    anim.maxLife = 0.28;
    anim.life = anim.maxLife;
  }

  public update(dt: number): void {
    const drag = Math.exp(-6.2 * dt);
    for (let i = 0; i < this.activeParticleCap; i++) {
      if (this.pActive[i] === 0) {
        continue;
      }
      const nextLife = this.pLife[i] - dt;
      if (nextLife <= 0) {
        this.pActive[i] = 0;
        continue;
      }
      this.pLife[i] = nextLife;
      const phase = this.pPhase[i];
      const swirl = Math.sin(phase + nextLife * 14.0) * 52.0;
      this.pX[i] += (this.pVx[i] + swirl * 0.35) * dt;
      this.pY[i] += (this.pVy[i] + Math.cos(phase + nextLife * 11.0) * 22.0) * dt;
      this.pVx[i] *= drag;
      this.pVy[i] *= drag;
      this.pRadius[i] += dt * 4.8;
    }

    for (let i = 0; i < MAX_TRAILS; i++) {
      if (this.tActive[i] === 0) {
        continue;
      }
      const nextLife = this.tLife[i] - dt;
      if (nextLife <= 0) {
        this.tActive[i] = 0;
      } else {
        this.tLife[i] = nextLife;
      }
    }

    for (let i = 0; i < MAX_POCKET_ANIMS; i++) {
      const a = this.pocketAnims[i];
      if (!a.active) {
        continue;
      }
      a.life -= dt;
      if (a.life <= 0) {
        a.active = false;
      }
    }

    const tendrilDrag = Math.exp(-5.0 * dt);
    for (let i = 0; i < this.activeTendrilCap; i++) {
      if (this.bActive[i] === 0) {
        continue;
      }
      const nextLife = this.bLife[i] - dt;
      if (nextLife <= 0) {
        this.bActive[i] = 0;
        continue;
      }
      this.bLife[i] = nextLife;
      this.bX[i] += this.bVx[i] * dt;
      this.bY[i] += this.bVy[i] * dt;
      this.bVx[i] *= tendrilDrag;
      this.bVy[i] *= tendrilDrag;
      this.bLength[i] += dt * 11.0;
    }

    // Lazy ambient dust motes drifting across the diagonal volumetric light shafts (disabled on mobile)
    for (let i = 0; i < this.activeAmbientCount; i++) {
      const ph = this.mPhase[i] + dt * 0.85;
      this.mPhase[i] = ph;
      let nx = this.mX[i] + (this.mVx[i] + Math.sin(ph) * 4.5) * dt;
      let ny = this.mY[i] + (this.mVy[i] + Math.cos(ph * 0.7) * 3.0) * dt;
      if (nx > BOARD_SIZE - 30) nx = 30;
      if (ny > BOARD_SIZE - 30) ny = 30;
      this.mX[i] = nx;
      this.mY[i] = ny;
    }

    if (this.shakeMagnitude > 0.05) {
      const angle = Math.random() * Math.PI * 2;
      this.shakeX = Math.cos(angle) * this.shakeMagnitude;
      this.shakeY = Math.sin(angle) * this.shakeMagnitude;
      this.shakeMagnitude *= Math.exp(-18 * dt);
    } else {
      this.shakeMagnitude = 0;
      this.shakeX = 0;
      this.shakeY = 0;
    }
  }

  /**
   * Instanced draw loop for glide trails using a single shared offscreen sprite.
   */
  public drawTrails(ctx: CanvasRenderingContext2D): void {
    const sprite = this.trailSprite;
    for (let i = 0; i < MAX_TRAILS; i++) {
      if (this.tActive[i] === 0) {
        continue;
      }
      const ratio = this.tLife[i] / this.tMaxLife[i];
      const r = this.tRadius[i] * (0.55 + ratio * 0.36);
      ctx.globalAlpha = ratio * (this.tIsStriker[i] === 1 ? 0.28 : 0.16);
      ctx.drawImage(sprite, this.tX[i] - r, this.tY[i] - r, r * 2, r * 2);
    }
    ctx.globalAlpha = 1;
  }

  public drawPocketAnims(ctx: CanvasRenderingContext2D): void {
    for (let i = 0; i < MAX_POCKET_ANIMS; i++) {
      const anim = this.pocketAnims[i];
      if (!anim.active) {
        continue;
      }
      const progress = 1 - anim.life / anim.maxLife;
      const eased = progress * progress;
      const x = anim.x + (anim.targetX - anim.x) * eased;
      const y = anim.y + (anim.targetY - anim.y) * eased;
      const r = anim.radius * (1 - eased * 0.48);

      let color = '#e6d8b8';
      if (anim.kind === 'black') {
        color = '#241f1c';
      } else if (anim.kind === 'queen') {
        color = '#b8242b';
      } else if (anim.kind === 'striker') {
        color = '#f5eedc';
      }

      ctx.globalAlpha = Math.max(0, 1 - eased * 0.92);
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();

      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(6, 3, 2, ${0.25 + eased * 0.72})`;
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  /**
   * Instanced draw loop for boric powder puffs (shared sprite) and branching tendrils.
   */
  public drawParticles(ctx: CanvasRenderingContext2D): void {
    ctx.save();
    ctx.lineCap = 'round';
    for (let i = 0; i < this.activeTendrilCap; i++) {
      if (this.bActive[i] === 0) {
        continue;
      }
      const ratio = this.bLife[i] / this.bMaxLife[i];
      ctx.strokeStyle = `rgba(255, 250, 236, ${(this.bAlpha[i] * ratio * ratio).toFixed(3)})`;
      ctx.lineWidth = Math.max(0.5, this.bWidth[i] * ratio);
      ctx.beginPath();
      const x = this.bX[i];
      const y = this.bY[i];
      const len = this.bLength[i];
      const a = this.bAngle[i];
      ctx.moveTo(x, y);
      ctx.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len);
      ctx.stroke();
    }
    ctx.restore();

    const sprite = this.powderSprite;
    for (let i = 0; i < this.activeParticleCap; i++) {
      if (this.pActive[i] === 0) {
        continue;
      }
      const px = this.pX[i];
      const py = this.pY[i];
      const ratio = this.pLife[i] / this.pMaxLife[i];
      const r = this.pRadius[i] * 1.4;

      // Boost perceived warmth/brightness for motes inside the central volumetric light cone
      const ldx = px - LIGHT_CENTER_X;
      const ldy = py - LIGHT_CENTER_Y;
      const lightBoost = 0.76 + 0.56 * Math.max(0, 1 - (ldx * ldx + ldy * ldy) / LIGHT_RADIUS_SQ);

      ctx.globalAlpha = Math.min(1, this.pAlpha[i] * ratio * ratio * lightBoost);
      ctx.drawImage(sprite, px - r, py - r, r * 2, r * 2);
    }

    // Subtle ambient floating dust motes glowing softly inside the overhead light shafts (desktop only)
    for (let i = 0; i < this.activeAmbientCount; i++) {
      const mx = this.mX[i];
      const my = this.mY[i];
      const ldx = mx - LIGHT_CENTER_X;
      const ldy = my - LIGHT_CENTER_Y;
      const inBeam = Math.max(0, 1 - (ldx * ldx + ldy * ldy) / LIGHT_RADIUS_SQ);
      if (inBeam <= 0.05) {
        continue;
      }
      const r = this.mRadius[i];
      const shimmer = 0.65 + Math.sin(this.mPhase[i] * 1.8) * 0.35;
      ctx.globalAlpha = inBeam * shimmer * 0.2;
      ctx.drawImage(sprite, mx - r, my - r, r * 2, r * 2);
    }
    ctx.globalAlpha = 1;
  }
}
