import { SoundEngine } from '../audio/soundEngine';
import {
  BOARD_HALF,
  DEFAULT_PHYSICS_PARAMS,
  FIXED_DT,
  FRAME_THICKNESS,
  MAX_ACCUMULATOR_DT,
  STRIKER_BASELINE_Y,
  STRIKER_MAX_X,
  STRIKER_MIN_X,
  TOTAL_RENDER_SIZE,
} from '../engine/constants';
import {
  createInitialWorld,
  getStriker,
  isStrikerPlacementClear,
  launchStriker,
  resetStrikerToBaseline,
  stepPhysics,
} from '../engine/physics';
import { POCKETS } from '../engine/pockets';
import type { GameMode, PhysicsParams, WorldState } from '../engine/types';
import { clamp } from '../engine/vector';
import { InputController } from '../input/controls';
import { createBoardCache, type BoardCache } from '../renderer/boardCache';
import { drawGame, type AimOverlayState, type BoardViewport } from '../renderer/drawGame';
import { ParticleSystem } from '../renderer/particles';

export interface HudSnapshot {
  mode: GameMode;
  pocketedCount: number;
  remainingCoins: number;
  lastShotSpeed: number;
  allSleeping: boolean;
  shotCount: number;
  strikerX: number;
  muted: boolean;
}

export type HudListener = (snapshot: HudSnapshot) => void;

export class GameController {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private boardCache: BoardCache;
  private world: WorldState;
  private params: PhysicsParams;

  private sound: SoundEngine;
  private particles: ParticleSystem;
  private input: InputController;

  private rafId: number | null = null;
  private lastTimestamp = 0;
  private accumulator = 0;
  private shotCount = 0;
  private awaitingTurnReset = false;

  private cssWidth = 0;
  private cssHeight = 0;
  private dpr = 1;
  private viewport: BoardViewport = { offsetX: 0, offsetY: 0, scale: 1 };

  private aim: AimOverlayState = {
    isAiming: false,
    isDraggingBaseline: false,
    placementValid: true,
    pullX: 0,
    pullY: 0,
    dragRatio: 0,
  };

  private resizeObserver: ResizeObserver;
  private onHudUpdate: HudListener;
  private lastHudEmit = 0;

  constructor(canvas: HTMLCanvasElement, onHudUpdate: HudListener, initialMode: GameMode = 'carrom') {
    this.canvas = canvas;
    const context = canvas.getContext('2d');
    if (!context) {
      throw new Error('Could not initialize Canvas 2D context.');
    }
    this.ctx = context;
    this.onHudUpdate = onHudUpdate;

    this.dpr = Math.max(1, Math.min(2.5, window.devicePixelRatio || 1));
    this.boardCache = createBoardCache(this.dpr);
    this.world = createInitialWorld(initialMode);
    this.params = { ...DEFAULT_PHYSICS_PARAMS };

    this.sound = new SoundEngine();
    this.particles = new ParticleSystem();
    this.input = new InputController(this.canvas, this.aim, {
      canInteract: () => this.world.allSleeping,
      getStriker: () => getStriker(this.world),
      isPlacementClear: (x, y) => isStrikerPlacementClear(this.world, x, y),
      clientToBoard: (clientX, clientY) => this.clientToBoard(clientX, clientY),
      onUnlockAudio: () => this.sound.unlock(),
      onLaunch: (nx, ny, dragRatio) => this.handleLaunch(nx, ny, dragRatio),
      onBaselineChange: () => this.emitHud(false),
      onResetBoard: () => this.resetBoard(),
      onToggleMute: () => {
        this.toggleMute();
      },
    });

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    if (this.canvas.parentElement) {
      this.resizeObserver.observe(this.canvas.parentElement);
    }

    this.handleResize();
    this.emitHud(true);
    this.startLoop();
  }

  public destroy(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.resizeObserver.disconnect();
    this.input.destroy();
    this.sound.destroy();
  }

  public resetBoard(mode?: GameMode): void {
    const nextMode = mode ?? this.world.mode;
    this.world = createInitialWorld(nextMode);
    this.shotCount = 0;
    this.awaitingTurnReset = false;
    this.accumulator = 0;
    this.input.cancelDrag();
    this.particles.reset();
    this.aim.placementValid = true;
    this.emitHud(true);
  }

  public setMode(mode: GameMode): void {
    if (this.world.mode === mode) {
      return;
    }
    this.resetBoard(mode);
  }

  public toggleMute(): boolean {
    this.sound.unlock();
    const muted = this.sound.toggleMute();
    this.emitHud(true);
    return muted;
  }

  public isMuted(): boolean {
    return this.sound.isMuted();
  }

  public setStrikerPositionNormalized(t: number): void {
    if (!this.world.allSleeping) {
      return;
    }
    const clampedT = clamp(t, 0, 1);
    const x = STRIKER_MIN_X + clampedT * (STRIKER_MAX_X - STRIKER_MIN_X);
    const striker = getStriker(this.world);
    striker.x = x;
    striker.y = STRIKER_BASELINE_Y;
    this.aim.placementValid = isStrikerPlacementClear(this.world, striker.x, striker.y);
    this.emitHud(true);
  }

  public updateParams(patch: Partial<PhysicsParams>): void {
    this.params = { ...this.params, ...patch };
  }

  public resetParams(): void {
    this.params = { ...DEFAULT_PHYSICS_PARAMS };
  }

  public getParams(): Readonly<PhysicsParams> {
    return this.params;
  }

  private handleLaunch(nx: number, ny: number, dragRatio: number): void {
    const striker = getStriker(this.world);
    // Ease power curve slightly so gentle touch shots feel precise and full pulls rip.
    const power = Math.pow(dragRatio, 1.15);
    const speed = power * this.params.maxLaunchSpeed;
    launchStriker(this.world, nx * speed, ny * speed);
    this.shotCount += 1;
    this.awaitingTurnReset = true;

    this.sound.playFlick(dragRatio);
    this.particles.spawnFlickPuff(
      striker.x - nx * striker.radius * 0.65,
      striker.y - ny * striker.radius * 0.65,
      nx,
      ny,
      dragRatio,
    );
    this.emitHud(true);
  }

  private processWorldEvents(): void {
    const count = this.world.eventCount;
    if (count === 0) {
      return;
    }
    const events = this.world.eventBuffer;
    const pieces = this.world.pieces;
    const strikerId = this.world.strikerId;

    for (let i = 0; i < count; i++) {
      const ev = events[i];
      const piece = pieces[ev.pieceId];
      if (!piece) {
        continue;
      }

      if (ev.type === 'piece-hit') {
        const other = pieces[ev.otherId];
        const isStrikerImpact = ev.pieceId === strikerId || ev.otherId === strikerId;
        this.sound.playCoinHit(ev.speed, isStrikerImpact);

        if (other && ev.speed > 95) {
          const midX = (piece.x + other.x) * 0.5;
          const midY = (piece.y + other.y) * 0.5;
          const puffCount = Math.round(2 + Math.min(7, ev.speed / 160));
          this.particles.spawnPowderBurst(midX, midY, puffCount, ev.speed);
        }

        if (ev.speed > 420) {
          const shake = ((ev.speed - 420) / 900) * (isStrikerImpact ? 3.8 : 2.1);
          this.particles.addShake(shake);
        }
      } else if (ev.type === 'rail-hit') {
        this.sound.playRailHit(ev.speed);
        if (ev.speed > 130) {
          this.particles.spawnPowderBurst(piece.x, piece.y, 4, ev.speed);
        }
        if (ev.speed > 480) {
          this.particles.addShake(((ev.speed - 480) / 900) * 2.4);
        }
      } else if (ev.type === 'pocket') {
        this.sound.playPocketDrop(ev.speed);
        const pocket = ev.pocketIndex >= 0 ? POCKETS[ev.pocketIndex] : null;
        if (pocket) {
          this.particles.spawnPocketFall(
            piece.x,
            piece.y,
            pocket.x,
            pocket.y,
            piece.radius,
            piece.kind,
          );
          this.particles.spawnPowderBurst(pocket.x, pocket.y, 6, Math.max(200, ev.speed * 0.6));
          this.particles.addShake(1.6);
        }
      }
    }
  }

  private emitGlideTrails(): void {
    // Sample every 2nd physics tick to keep trails silky without flooding the pool
    if ((this.world.tick & 1) !== 0) {
      return;
    }
    const pieces = this.world.pieces;
    const strikerId = this.world.strikerId;
    for (let i = 0; i < pieces.length; i++) {
      const p = pieces[i];
      if (!p.active || p.pocketed) {
        continue;
      }
      const speedSq = p.vx * p.vx + p.vy * p.vy;
      const isStriker = p.id === strikerId;
      const thresholdSq = isStriker ? 240 * 240 : 340 * 340;
      if (speedSq >= thresholdSq) {
        this.particles.spawnTrail(p.x, p.y, p.radius, isStriker);
      }
    }
  }

  private handleResize(): void {
    const parent = this.canvas.parentElement;
    if (!parent) {
      return;
    }
    const rect = parent.getBoundingClientRect();
    const width = Math.max(1, Math.floor(rect.width));
    const height = Math.max(1, Math.floor(rect.height));
    const nextDpr = Math.max(1, Math.min(2.5, window.devicePixelRatio || 1));

    this.cssWidth = width;
    this.cssHeight = height;

    if (Math.abs(nextDpr - this.dpr) > 0.01) {
      this.dpr = nextDpr;
      this.boardCache = createBoardCache(this.dpr);
    }

    this.canvas.width = Math.round(width * this.dpr);
    this.canvas.height = Math.round(height * this.dpr);
    this.canvas.style.width = `${width}px`;
    this.canvas.style.height = `${height}px`;
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    const pad = width < 480 ? 8 : 16;
    const availW = Math.max(100, width - pad * 2);
    const availH = Math.max(100, height - pad * 2);
    const boardPixelSize = Math.min(availW, availH);
    const scale = boardPixelSize / TOTAL_RENDER_SIZE;

    this.viewport = {
      offsetX: (width - boardPixelSize) / 2,
      offsetY: (height - boardPixelSize) / 2,
      scale,
    };
  }

  private clientToBoard(clientX: number, clientY: number): { x: number; y: number } {
    const rect = this.canvas.getBoundingClientRect();
    const localX = clientX - rect.left;
    const localY = clientY - rect.top;
    return {
      x: (localX - this.viewport.offsetX) / this.viewport.scale - FRAME_THICKNESS,
      y: (localY - this.viewport.offsetY) / this.viewport.scale - FRAME_THICKNESS,
    };
  }

  private findSafeBaselineX(preferredX: number): number {
    const clampedPreferred = clamp(preferredX, STRIKER_MIN_X, STRIKER_MAX_X);
    if (isStrikerPlacementClear(this.world, clampedPreferred, STRIKER_BASELINE_Y)) {
      return clampedPreferred;
    }
    for (let offset = 10; offset <= STRIKER_MAX_X - STRIKER_MIN_X; offset += 10) {
      const right = clampedPreferred + offset;
      if (right <= STRIKER_MAX_X && isStrikerPlacementClear(this.world, right, STRIKER_BASELINE_Y)) {
        return right;
      }
      const left = clampedPreferred - offset;
      if (left >= STRIKER_MIN_X && isStrikerPlacementClear(this.world, left, STRIKER_BASELINE_Y)) {
        return left;
      }
    }
    return BOARD_HALF;
  }

  private startLoop(): void {
    this.lastTimestamp = performance.now();
    const tick = (now: number): void => {
      const rawDt = Math.min(MAX_ACCUMULATOR_DT, Math.max(0, (now - this.lastTimestamp) / 1000));
      this.lastTimestamp = now;

      if (!this.world.allSleeping) {
        this.accumulator += rawDt;
        while (this.accumulator >= FIXED_DT) {
          stepPhysics(this.world, FIXED_DT, this.params);
          this.processWorldEvents();
          this.emitGlideTrails();
          this.accumulator -= FIXED_DT;
          if (this.world.allSleeping) {
            this.accumulator = 0;
            break;
          }
        }
      }

      this.particles.update(rawDt);

      if (this.awaitingTurnReset && this.world.allSleeping) {
        this.awaitingTurnReset = false;
        const safeX = this.findSafeBaselineX(BOARD_HALF);
        resetStrikerToBaseline(this.world, safeX);
        this.aim.placementValid = isStrikerPlacementClear(this.world, safeX, STRIKER_BASELINE_Y);
        this.emitHud(true);
      }

      drawGame(
        this.ctx,
        this.cssWidth,
        this.cssHeight,
        this.viewport,
        this.boardCache,
        this.world,
        this.aim,
        this.particles,
      );

      if (now - this.lastHudEmit > 120) {
        this.emitHud(false);
        this.lastHudEmit = now;
      }

      this.rafId = requestAnimationFrame(tick);
    };

    this.rafId = requestAnimationFrame(tick);
  }

  private emitHud(force: boolean): void {
    const now = performance.now();
    if (!force && now - this.lastHudEmit < 100) {
      return;
    }
    this.lastHudEmit = now;

    const striker = getStriker(this.world);
    let remainingCoins = 0;
    for (let i = 0; i < this.world.pieces.length; i++) {
      const p = this.world.pieces[i];
      if (p.id !== this.world.strikerId && !p.pocketed) {
        remainingCoins += 1;
      }
    }

    this.onHudUpdate({
      mode: this.world.mode,
      pocketedCount: this.world.pocketedCount,
      remainingCoins,
      lastShotSpeed: Math.round(this.world.lastShotSpeed),
      allSleeping: this.world.allSleeping,
      shotCount: this.shotCount,
      strikerX: (striker.x - STRIKER_MIN_X) / (STRIKER_MAX_X - STRIKER_MIN_X),
      muted: this.sound.isMuted(),
    });
  }
}
