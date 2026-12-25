import type { PieceKind } from '../engine/types';

interface DustParticle {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  life: number;
  maxLife: number;
  alpha: number;
}

interface TrailNode {
  active: boolean;
  x: number;
  y: number;
  radius: number;
  life: number;
  maxLife: number;
  isStriker: boolean;
}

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

/**
 * Fixed-size pooled particle, glide trail, pocket drop animation, and micro screen shake system.
 * Zero object allocations inside update() and draw() hot loops.
 */
export class ParticleSystem {
  private readonly particles: DustParticle[];
  private readonly trails: TrailNode[];
  private readonly pocketAnims: PocketFallAnim[];

  private particleCursor = 0;
  private trailCursor = 0;
  private pocketAnimCursor = 0;

  private shakeMagnitude = 0;
  public shakeX = 0;
  public shakeY = 0;

  constructor() {
    this.particles = new Array(MAX_PARTICLES);
    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.particles[i] = {
        active: false,
        x: 0,
        y: 0,
        vx: 0,
        vy: 0,
        radius: 2,
        life: 0,
        maxLife: 0.4,
        alpha: 0.5,
      };
    }

    this.trails = new Array(MAX_TRAILS);
    for (let i = 0; i < MAX_TRAILS; i++) {
      this.trails[i] = {
        active: false,
        x: 0,
        y: 0,
        radius: 8,
        life: 0,
        maxLife: 0.25,
        isStriker: false,
      };
    }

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
  }

  public reset(): void {
    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.particles[i].active = false;
    }
    for (let i = 0; i < MAX_TRAILS; i++) {
      this.trails[i].active = false;
    }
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

  /**
   * Emits a subtle puff of boric powder particles around a collision point.
   */
  public spawnPowderBurst(x: number, y: number, count: number, speed: number): void {
    const norm = Math.min(1, Math.max(0.15, speed / 950));
    const spawnCount = Math.min(14, count);
    for (let i = 0; i < spawnCount; i++) {
      const p = this.particles[this.particleCursor];
      this.particleCursor = (this.particleCursor + 1) % MAX_PARTICLES;

      const angle = Math.random() * Math.PI * 2;
      const spd = (26 + Math.random() * 115) * (0.55 + norm * 0.85);
      p.active = true;
      p.x = x + Math.cos(angle) * 2;
      p.y = y + Math.sin(angle) * 2;
      p.vx = Math.cos(angle) * spd;
      p.vy = Math.sin(angle) * spd;
      p.radius = 2.1 + Math.random() * 3.4;
      p.maxLife = 0.22 + Math.random() * 0.28;
      p.life = p.maxLife;
      p.alpha = 0.26 + norm * 0.28;
    }
  }

  /**
   * Directional puff behind the striker on launch.
   */
  public spawnFlickPuff(x: number, y: number, dirX: number, dirY: number, powerRatio: number): void {
    const count = 4 + Math.round(powerRatio * 6);
    const baseAngle = Math.atan2(-dirY, -dirX);
    for (let i = 0; i < count; i++) {
      const p = this.particles[this.particleCursor];
      this.particleCursor = (this.particleCursor + 1) % MAX_PARTICLES;

      const spread = (Math.random() - 0.5) * 1.1;
      const angle = baseAngle + spread;
      const spd = (40 + Math.random() * 130) * (0.45 + powerRatio * 0.75);
      p.active = true;
      p.x = x;
      p.y = y;
      p.vx = Math.cos(angle) * spd;
      p.vy = Math.sin(angle) * spd;
      p.radius = 2.4 + Math.random() * 3.2;
      p.maxLife = 0.25 + Math.random() * 0.25;
      p.life = p.maxLife;
      p.alpha = 0.28 + powerRatio * 0.22;
    }
  }

  /**
   * Adds a soft chalk glide trail marker beneath fast-moving pieces.
   */
  public spawnTrail(x: number, y: number, radius: number, isStriker: boolean): void {
    const node = this.trails[this.trailCursor];
    this.trailCursor = (this.trailCursor + 1) % MAX_TRAILS;

    node.active = true;
    node.x = x;
    node.y = y;
    node.radius = radius;
    node.maxLife = isStriker ? 0.22 : 0.16;
    node.life = node.maxLife;
    node.isStriker = isStriker;
  }

  /**
   * Starts a smooth darkening drop animation when a piece enters a corner pocket.
   */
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
    // Update boric powder puffs
    const drag = Math.exp(-6.2 * dt);
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const p = this.particles[i];
      if (!p.active) {
        continue;
      }
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= drag;
      p.vy *= drag;
      p.radius += dt * 4.5;
    }

    // Update glide trails
    for (let i = 0; i < MAX_TRAILS; i++) {
      const t = this.trails[i];
      if (!t.active) {
        continue;
      }
      t.life -= dt;
      if (t.life <= 0) {
        t.active = false;
      }
    }

    // Update pocket fall animations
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

    // Damped micro screen shake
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
   * Renders soft glide wakes directly onto the playing surface beneath active pieces.
   */
  public drawTrails(ctx: CanvasRenderingContext2D): void {
    for (let i = 0; i < MAX_TRAILS; i++) {
      const node = this.trails[i];
      if (!node.active) {
        continue;
      }
      const ratio = node.life / node.maxLife;
      const alpha = ratio * (node.isStriker ? 0.24 : 0.14);
      ctx.beginPath();
      ctx.arc(node.x, node.y, node.radius * (0.48 + ratio * 0.36), 0, Math.PI * 2);
      ctx.fillStyle = node.isStriker
        ? `rgba(255, 250, 232, ${alpha})`
        : `rgba(245, 234, 206, ${alpha})`;
      ctx.fill();
    }
  }

  /**
   * Renders pieces shrinking and darkening into the recessed corner pocket pit.
   */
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

      ctx.save();
      ctx.globalAlpha = Math.max(0, 1 - eased * 0.92);
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();

      // Darkening pit shadow overlay
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(6, 3, 2, ${0.25 + eased * 0.72})`;
      ctx.fill();
      ctx.restore();
    }
  }

  /**
   * Renders boric powder puff motes above moving pieces.
   */
  public drawParticles(ctx: CanvasRenderingContext2D): void {
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const p = this.particles[i];
      if (!p.active) {
        continue;
      }
      const ratio = p.life / p.maxLife;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(255, 249, 234, ${p.alpha * ratio * ratio})`;
      ctx.fill();
    }
  }
}
