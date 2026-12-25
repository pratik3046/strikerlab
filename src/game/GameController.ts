import {
  BOARD_HALF,
  DEFAULT_PHYSICS_PARAMS,
  FIXED_DT,
  FRAME_THICKNESS,
  MAX_ACCUMULATOR_DT,
  MAX_DRAG_DISTANCE,
  STRIKER_BASELINE_Y,
  STRIKER_MAX_X,
  STRIKER_MIN_X,
  STRIKER_RADIUS,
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
import type { GameMode, PhysicsParams, WorldState } from '../engine/types';
import { clamp } from '../engine/vector';
import { createBoardCache, type BoardCache } from '../renderer/boardCache';
import { drawGame, type AimOverlayState, type BoardViewport } from '../renderer/drawGame';

export interface HudSnapshot {
  mode: GameMode;
  pocketedCount: number;
  remainingCoins: number;
  lastShotSpeed: number;
  allSleeping: boolean;
  shotCount: number;
  strikerX: number;
}

export type HudListener = (snapshot: HudSnapshot) => void;

type DragMode = 'none' | 'aim' | 'baseline';

export class GameController {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private boardCache: BoardCache;
  private world: WorldState;
  private params: PhysicsParams;

  private rafId: number | null = null;
  private lastTimestamp = 0;
  private accumulator = 0;
  private shotCount = 0;
  private awaitingTurnReset = false;

  private cssWidth = 0;
  private cssHeight = 0;
  private dpr = 1;
  private viewport: BoardViewport = { offsetX: 0, offsetY: 0, scale: 1 };

  private dragMode: DragMode = 'none';
  private activePointerId: number | null = null;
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

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    if (this.canvas.parentElement) {
      this.resizeObserver.observe(this.canvas.parentElement);
    }

    this.bindEvents();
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
    this.canvas.removeEventListener('pointerdown', this.handlePointerDown);
    window.removeEventListener('pointermove', this.handlePointerMove);
    window.removeEventListener('pointerup', this.handlePointerUp);
    window.removeEventListener('pointercancel', this.handlePointerUp);
    window.removeEventListener('keydown', this.handleKeyDown);
  }

  public resetBoard(mode?: GameMode): void {
    const nextMode = mode ?? this.world.mode;
    this.world = createInitialWorld(nextMode);
    this.shotCount = 0;
    this.awaitingTurnReset = false;
    this.accumulator = 0;
    this.cancelDrag();
    this.aim.placementValid = true;
    this.emitHud(true);
  }

  public setMode(mode: GameMode): void {
    if (this.world.mode === mode) {
      return;
    }
    this.resetBoard(mode);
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

  private bindEvents(): void {
    this.canvas.addEventListener('pointerdown', this.handlePointerDown);
    window.addEventListener('pointermove', this.handlePointerMove);
    window.addEventListener('pointerup', this.handlePointerUp);
    window.addEventListener('pointercancel', this.handlePointerUp);
    window.addEventListener('keydown', this.handleKeyDown);
  }

  private handleKeyDown = (event: KeyboardEvent): void => {
    if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) {
      return;
    }
    if (event.key === 'r' || event.key === 'R') {
      this.resetBoard();
    }
  };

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

    const pad = 16;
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

  private handlePointerDown = (event: PointerEvent): void => {
    if (event.button !== 0 || !this.world.allSleeping) {
      return;
    }

    const pt = this.clientToBoard(event.clientX, event.clientY);
    const striker = getStriker(this.world);
    if (!striker.active || striker.pocketed) {
      return;
    }

    const dx = pt.x - striker.x;
    const dy = pt.y - striker.y;
    const dist = Math.sqrt(dx * dx + dy * dy);

    // Grabbing directly on the striker starts slingshot aiming
    if (dist <= STRIKER_RADIUS * 1.45) {
      this.activePointerId = event.pointerId;
      this.dragMode = 'aim';
      this.aim.isAiming = true;
      this.aim.isDraggingBaseline = false;
      this.aim.placementValid = isStrikerPlacementClear(this.world, striker.x, striker.y);
      this.updateAimVector(pt.x, pt.y);
      this.canvas.setPointerCapture(event.pointerId);
      event.preventDefault();
      return;
    }

    // Grabbing anywhere else along the bottom baseline slides the striker horizontally
    const onBaselineBand =
      pt.x >= STRIKER_MIN_X - 24 &&
      pt.x <= STRIKER_MAX_X + 24 &&
      Math.abs(pt.y - STRIKER_BASELINE_Y) <= 34;

    if (onBaselineBand) {
      this.activePointerId = event.pointerId;
      this.dragMode = 'baseline';
      this.aim.isAiming = false;
      this.aim.isDraggingBaseline = true;
      striker.x = clamp(pt.x, STRIKER_MIN_X, STRIKER_MAX_X);
      striker.y = STRIKER_BASELINE_Y;
      this.aim.placementValid = isStrikerPlacementClear(this.world, striker.x, striker.y);
      this.canvas.setPointerCapture(event.pointerId);
      this.emitHud(true);
      event.preventDefault();
    }
  };

  private handlePointerMove = (event: PointerEvent): void => {
    if (this.dragMode === 'none' || event.pointerId !== this.activePointerId) {
      return;
    }

    const pt = this.clientToBoard(event.clientX, event.clientY);
    const striker = getStriker(this.world);

    if (this.dragMode === 'aim') {
      this.updateAimVector(pt.x, pt.y);
    } else if (this.dragMode === 'baseline') {
      striker.x = clamp(pt.x, STRIKER_MIN_X, STRIKER_MAX_X);
      striker.y = STRIKER_BASELINE_Y;
      this.aim.placementValid = isStrikerPlacementClear(this.world, striker.x, striker.y);
      this.emitHud(false);
    }
  };

  private handlePointerUp = (event: PointerEvent): void => {
    if (this.dragMode === 'none' || event.pointerId !== this.activePointerId) {
      return;
    }

    if (this.dragMode === 'aim' && this.aim.placementValid && this.aim.dragRatio > 0.06) {
      const pullLen = Math.sqrt(this.aim.pullX * this.aim.pullX + this.aim.pullY * this.aim.pullY);
      if (pullLen > 1e-4) {
        const nx = this.aim.pullX / pullLen;
        const ny = this.aim.pullY / pullLen;
        // Ease power curve slightly so gentle touch shots feel precise and full pulls rip.
        const power = Math.pow(this.aim.dragRatio, 1.15);
        const speed = power * this.params.maxLaunchSpeed;
        launchStriker(this.world, nx * speed, ny * speed);
        this.shotCount += 1;
        this.awaitingTurnReset = true;
        this.emitHud(true);
      }
    }

    if (this.canvas.hasPointerCapture(event.pointerId)) {
      this.canvas.releasePointerCapture(event.pointerId);
    }
    this.cancelDrag();
  };

  private updateAimVector(pointerX: number, pointerY: number): void {
    const striker = getStriker(this.world);
    // Pull back to shoot forward (slingshot vector = striker - pointer)
    const pullX = striker.x - pointerX;
    const pullY = striker.y - pointerY;
    const len = Math.sqrt(pullX * pullX + pullY * pullY);

    this.aim.pullX = pullX;
    this.aim.pullY = pullY;
    this.aim.dragRatio = clamp(len / MAX_DRAG_DISTANCE, 0, 1);
  }

  private cancelDrag(): void {
    this.dragMode = 'none';
    this.activePointerId = null;
    this.aim.isAiming = false;
    this.aim.isDraggingBaseline = false;
    this.aim.pullX = 0;
    this.aim.pullY = 0;
    this.aim.dragRatio = 0;
  }

  private findSafeBaselineX(preferredX: number): number {
    const clampedPreferred = clamp(preferredX, STRIKER_MIN_X, STRIKER_MAX_X);
    if (isStrikerPlacementClear(this.world, clampedPreferred, STRIKER_BASELINE_Y)) {
      return clampedPreferred;
    }
    // Search outward in small increments along the baseline for the closest clear slot.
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
          this.accumulator -= FIXED_DT;
          if (this.world.allSleeping) {
            this.accumulator = 0;
            break;
          }
        }
      }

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
    });
  }
}
