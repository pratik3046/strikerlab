import { SoundEngine } from '../audio/soundEngine';
import { computeAiShot, type AiShotPlan } from '../engine/ai';
import {
  BASELINE_CENTER_OFFSET,
  BOARD_HALF,
  DEFAULT_PHYSICS_PARAMS,
  FIXED_DT,
  FRAME_THICKNESS,
  MAX_ACCUMULATOR_DT,
  MAX_DRAG_DISTANCE,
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
  stepPhysics,
} from '../engine/physics';
import { POCKETS } from '../engine/pockets';
import { getRuleEngine } from '../engine/rules/resolver';
import type { QueenStatus, RemainingCounts, RuleEngine, RuleState } from '../engine/rules/types';
import type {
  MatchConfig,
  PhysicsParams,
  Piece,
  PieceKind,
  PlayerIndex,
  WorldState,
} from '../engine/types';
import { clamp } from '../engine/vector';
import { InputController } from '../input/controls';
import { createBoardCache, type BoardCache } from '../renderer/boardCache';
import { drawGame, type AimOverlayState, type BoardViewport } from '../renderer/drawGame';
import { ParticleSystem } from '../renderer/particles';

export type MatchPhase = 'menu' | 'playing' | 'ended';

export interface HudSnapshot {
  phase: MatchPhase;
  config: MatchConfig;
  activePlayer: PlayerIndex;
  scores: [number, number];
  pocketedByPlayer: [number, number];
  targetScore: number;
  queenStatus: QueenStatus;
  dueCoins: [number, number];
  winner: PlayerIndex | null;
  toastMessage: string;
  toastKey: number;
  allSleeping: boolean;
  aiThinking: boolean;
  strikerX: number;
  muted: boolean;
}

export type HudListener = (snapshot: HudSnapshot) => void;

interface AiTurnAnim {
  plan: AiShotPlan;
  startX: number;
  elapsed: number;
  slideDuration: number;
  aimDuration: number;
}

const DEFAULT_CONFIG: MatchConfig = {
  mode: 'carrom',
  playType: 'vs-ai',
  aiDifficulty: 'medium',
};

export class GameController {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private boardCache: BoardCache;
  private world: WorldState;
  private params: PhysicsParams;

  private config: MatchConfig;
  private phase: MatchPhase = 'menu';
  private ruleEngine: RuleEngine;
  private ruleState: RuleState;

  private turnPocketedKinds: PieceKind[] = [];
  private strikerPocketedThisTurn = false;
  private awaitingTurnResolve = false;
  private aiAnim: AiTurnAnim | null = null;
  private aiPendingDelay = 0;

  private toastMessage = '';
  private toastKey = 0;

  private sound: SoundEngine;
  private particles: ParticleSystem;
  private input: InputController;

  private rafId: number | null = null;
  private lastTimestamp = 0;
  private accumulator = 0;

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

  constructor(canvas: HTMLCanvasElement, onHudUpdate: HudListener) {
    this.canvas = canvas;
    const context = canvas.getContext('2d');
    if (!context) {
      throw new Error('Could not initialize Canvas 2D context.');
    }
    this.ctx = context;
    this.onHudUpdate = onHudUpdate;

    this.config = { ...DEFAULT_CONFIG };
    this.ruleEngine = getRuleEngine(this.config.mode);
    this.ruleState = this.ruleEngine.createInitialState();

    this.dpr = Math.max(1, Math.min(2.5, window.devicePixelRatio || 1));
    this.boardCache = createBoardCache(this.dpr);
    this.world = createInitialWorld(this.config.mode);
    this.params = { ...DEFAULT_PHYSICS_PARAMS };

    this.sound = new SoundEngine();
    this.particles = new ParticleSystem();
    this.input = new InputController(this.canvas, this.aim, {
      canInteract: () =>
        this.phase === 'playing' &&
        this.world.allSleeping &&
        !this.isAiTurn() &&
        !this.awaitingTurnResolve,
      getStriker: () => getStriker(this.world),
      isPlacementClear: (x, y) => isStrikerPlacementClear(this.world, x, y),
      clientToBoard: (clientX, clientY) => this.clientToBoard(clientX, clientY),
      onUnlockAudio: () => this.sound.unlock(),
      onLaunch: (nx, ny, dragRatio) => this.handleLaunch(nx, ny, dragRatio),
      onBaselineChange: () => this.emitHud(false),
      onResetBoard: () => {
        if (this.phase !== 'menu') {
          this.rematch();
        }
      },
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

  public startMatch(config: MatchConfig): void {
    this.sound.unlock();
    this.config = { ...config };
    this.ruleEngine = getRuleEngine(this.config.mode);
    this.ruleState = this.ruleEngine.createInitialState();
    this.world = createInitialWorld(this.config.mode);
    this.phase = 'playing';
    this.turnPocketedKinds = [];
    this.strikerPocketedThisTurn = false;
    this.awaitingTurnResolve = false;
    this.aiAnim = null;
    this.aiPendingDelay = 0;
    this.accumulator = 0;
    this.input.cancelDrag();
    this.particles.reset();
    this.placeStrikerOnBaseline(this.ruleState.activePlayer, BOARD_HALF);
    this.pushToast(this.ruleState.lastMessage);
    this.emitHud(true);
  }

  public rematch(): void {
    this.startMatch(this.config);
  }

  public returnToMenu(): void {
    this.phase = 'menu';
    this.aiAnim = null;
    this.aiPendingDelay = 0;
    this.awaitingTurnResolve = false;
    this.input.cancelDrag();
    this.particles.reset();
    this.world = createInitialWorld(this.config.mode);
    this.ruleEngine = getRuleEngine(this.config.mode);
    this.ruleState = this.ruleEngine.createInitialState();
    this.toastMessage = '';
    this.emitHud(true);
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
    if (this.phase !== 'playing' || !this.world.allSleeping || this.isAiTurn()) {
      return;
    }
    const clampedT = clamp(t, 0, 1);
    const x = STRIKER_MIN_X + clampedT * (STRIKER_MAX_X - STRIKER_MIN_X);
    const baselineY = this.getBaselineYForPlayer(this.ruleState.activePlayer);
    const striker = getStriker(this.world);
    striker.x = x;
    striker.y = baselineY;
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

  private getBaselineYForPlayer(player: PlayerIndex): number {
    return player === 0 ? STRIKER_BASELINE_Y : BASELINE_CENTER_OFFSET;
  }

  private isAiTurn(): boolean {
    return this.config.playType === 'vs-ai' && this.ruleState.activePlayer === 1;
  }

  private pushToast(message: string): void {
    if (!message) {
      return;
    }
    this.toastMessage = message;
    this.toastKey += 1;
  }

  private placeStrikerOnBaseline(player: PlayerIndex, preferredX: number): void {
    const baselineY = this.getBaselineYForPlayer(player);
    const safeX = this.findSafeBaselineX(preferredX, baselineY);
    const striker = getStriker(this.world);
    striker.x = safeX;
    striker.y = baselineY;
    striker.vx = 0;
    striker.vy = 0;
    striker.omega = 0;
    striker.active = true;
    striker.pocketed = false;
    striker.pocketIndex = -1;
    this.aim.placementValid = isStrikerPlacementClear(this.world, safeX, baselineY);
  }

  private handleLaunch(nx: number, ny: number, dragRatio: number): void {
    const striker = getStriker(this.world);
    const power = Math.pow(dragRatio, 1.15);
    const speed = power * this.params.maxLaunchSpeed;
    this.turnPocketedKinds = [];
    this.strikerPocketedThisTurn = false;
    this.awaitingTurnResolve = true;
    this.aiAnim = null;

    launchStriker(this.world, nx * speed, ny * speed);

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

  private countRemainingCoins(): RemainingCounts {
    let white = 0;
    let black = 0;
    let queen = 0;
    const pieces = this.world.pieces;
    for (let i = 0; i < pieces.length; i++) {
      const p = pieces[i];
      if (!p.active || p.pocketed || p.id === this.world.strikerId) {
        continue;
      }
      if (p.kind === 'white') white += 1;
      else if (p.kind === 'black') black += 1;
      else if (p.kind === 'queen') queen += 1;
    }
    return { white, black, queen };
  }

  private respawnCoinAtCenter(kind: 'white' | 'black' | 'queen'): void {
    // Find a pocketed piece of matching kind to return cleanly to the board
    let target: Piece | null = null;
    for (let i = 0; i < this.world.pieces.length; i++) {
      const p = this.world.pieces[i];
      if (p.kind === kind && p.pocketed) {
        target = p;
        break;
      }
    }
    if (!target) {
      return;
    }

    // Spiral search from board center to find the closest non-overlapping spot
    let placeX = BOARD_HALF;
    let placeY = BOARD_HALF;
    if (!this.isSpotClear(target.id, target.radius, placeX, placeY)) {
      const maxRadius = 240;
      let found = false;
      for (let dist = 10; dist <= maxRadius && !found; dist += 10) {
        const steps = Math.max(8, Math.round((Math.PI * 2 * dist) / 14));
        for (let s = 0; s < steps; s++) {
          const angle = (s * Math.PI * 2) / steps;
          const cx = BOARD_HALF + Math.cos(angle) * dist;
          const cy = BOARD_HALF + Math.sin(angle) * dist;
          if (this.isSpotClear(target.id, target.radius, cx, cy)) {
            placeX = cx;
            placeY = cy;
            found = true;
            break;
          }
        }
      }
    }

    target.x = placeX;
    target.y = placeY;
    target.vx = 0;
    target.vy = 0;
    target.omega = 0;
    target.active = true;
    target.pocketed = false;
    target.pocketIndex = -1;
    this.particles.spawnPowderBurst(placeX, placeY, 8, 220);
  }

  private isSpotClear(ignoreId: number, radius: number, x: number, y: number): boolean {
    const pieces = this.world.pieces;
    for (let i = 0; i < pieces.length; i++) {
      const p = pieces[i];
      if (p.id === ignoreId || !p.active || p.pocketed) {
        continue;
      }
      const minDist = radius + p.radius + 1;
      const dx = x - p.x;
      const dy = y - p.y;
      if (dx * dx + dy * dy < minDist * minDist) {
        return false;
      }
    }
    return true;
  }

  private resolveFinishedTurn(): void {
    this.awaitingTurnResolve = false;
    const remaining = this.countRemainingCoins();
    const outcome = this.ruleEngine.resolveTurn(
      this.ruleState,
      {
        pocketedKinds: this.turnPocketedKinds,
        strikerPocketed: this.strikerPocketedThisTurn,
      },
      remaining,
    );

    // Respawn returned Queen or penalty/due coins
    for (let i = 0; i < outcome.respawns.length; i++) {
      this.respawnCoinAtCenter(outcome.respawns[i].kind);
    }

    this.pushToast(this.ruleState.lastMessage);

    if (outcome.matchOver) {
      this.phase = 'ended';
      this.aiAnim = null;
      this.aiPendingDelay = 0;
      this.emitHud(true);
      return;
    }

    this.placeStrikerOnBaseline(outcome.nextPlayer, BOARD_HALF);
    if (this.isAiTurn()) {
      this.aiPendingDelay = 0.48;
    }
    this.emitHud(true);
  }

  private updateAi(dt: number): void {
    if (this.phase !== 'playing' || !this.isAiTurn() || !this.world.allSleeping || this.awaitingTurnResolve) {
      return;
    }

    if (!this.aiAnim) {
      this.aiPendingDelay -= dt;
      if (this.aiPendingDelay <= 0) {
        const baselineY = this.getBaselineYForPlayer(1);
        const plan = computeAiShot(
          this.world,
          this.ruleEngine,
          this.ruleState,
          1,
          baselineY,
          this.config.aiDifficulty,
        );
        const striker = getStriker(this.world);
        this.aiAnim = {
          plan,
          startX: striker.x,
          elapsed: 0,
          slideDuration: 0.42,
          aimDuration: 0.5,
        };
      }
      return;
    }

    this.aiAnim.elapsed += dt;
    const striker = getStriker(this.world);
    const { plan, startX, slideDuration, aimDuration } = this.aiAnim;

    if (this.aiAnim.elapsed <= slideDuration) {
      const t = clamp(this.aiAnim.elapsed / slideDuration, 0, 1);
      const eased = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
      striker.x = startX + (plan.strikerX - startX) * eased;
      striker.y = this.getBaselineYForPlayer(1);
      this.aim.isAiming = false;
      this.aim.isDraggingBaseline = true;
      this.aim.placementValid = true;
      return;
    }

    striker.x = plan.strikerX;
    striker.y = this.getBaselineYForPlayer(1);
    const aimElapsed = this.aiAnim.elapsed - slideDuration;
    if (aimElapsed < aimDuration) {
      const t = clamp(aimElapsed / aimDuration, 0, 1);
      const currentRatio = plan.powerRatio * (0.25 + 0.75 * t);
      this.aim.isDraggingBaseline = false;
      this.aim.isAiming = true;
      this.aim.placementValid = true;
      this.aim.dragRatio = currentRatio;
      this.aim.pullX = plan.dirX * currentRatio * MAX_DRAG_DISTANCE;
      this.aim.pullY = plan.dirY * currentRatio * MAX_DRAG_DISTANCE;
      return;
    }

    // Fire the AI shot
    this.aim.isAiming = false;
    this.aim.isDraggingBaseline = false;
    this.aim.pullX = 0;
    this.aim.pullY = 0;
    this.aim.dragRatio = 0;
    this.handleLaunch(plan.dirX, plan.dirY, plan.powerRatio);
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
        if (ev.pieceId === strikerId) {
          this.strikerPocketedThisTurn = true;
        } else {
          this.turnPocketedKinds.push(piece.kind);
        }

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

  private findSafeBaselineX(preferredX: number, baselineY: number): number {
    const clampedPreferred = clamp(preferredX, STRIKER_MIN_X, STRIKER_MAX_X);
    if (isStrikerPlacementClear(this.world, clampedPreferred, baselineY)) {
      return clampedPreferred;
    }
    for (let offset = 10; offset <= STRIKER_MAX_X - STRIKER_MIN_X; offset += 10) {
      const right = clampedPreferred + offset;
      if (right <= STRIKER_MAX_X && isStrikerPlacementClear(this.world, right, baselineY)) {
        return right;
      }
      const left = clampedPreferred - offset;
      if (left >= STRIKER_MIN_X && isStrikerPlacementClear(this.world, left, baselineY)) {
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

      if (this.awaitingTurnResolve && this.world.allSleeping) {
        this.resolveFinishedTurn();
      } else {
        this.updateAi(rawDt);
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

      this.rafId = requestAnimationFrame(tick);
    };

    this.rafId = requestAnimationFrame(tick);
  }

  private emitHud(force: boolean): void {
    const now = performance.now();
    if (!force && now - this.lastHudEmit < 90) {
      return;
    }
    this.lastHudEmit = now;

    const striker = getStriker(this.world);
    this.onHudUpdate({
      phase: this.phase,
      config: { ...this.config },
      activePlayer: this.ruleState.activePlayer,
      scores: [this.ruleState.scores[0], this.ruleState.scores[1]],
      pocketedByPlayer: [this.ruleState.pocketedByPlayer[0], this.ruleState.pocketedByPlayer[1]],
      targetScore: this.ruleState.targetScore,
      queenStatus: this.ruleState.queenStatus,
      dueCoins: [this.ruleState.dueCoins[0], this.ruleState.dueCoins[1]],
      winner: this.ruleState.winner,
      toastMessage: this.toastMessage,
      toastKey: this.toastKey,
      allSleeping: this.world.allSleeping,
      aiThinking: this.phase === 'playing' && this.isAiTurn() && this.world.allSleeping,
      strikerX: (striker.x - STRIKER_MIN_X) / (STRIKER_MAX_X - STRIKER_MIN_X),
      muted: this.sound.isMuted(),
    });
  }
}
