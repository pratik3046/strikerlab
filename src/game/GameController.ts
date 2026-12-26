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
  STRIKER_RADIUS,
  TOTAL_RENDER_SIZE,
} from '../engine/constants';
import {
  createInitialWorld,
  getStriker,
  launchStriker,
  stepPhysics,
} from '../engine/physics';
import { POCKETS } from '../engine/pockets';
import { getRuleEngine } from '../engine/rules/resolver';
import type { QueenStatus, RemainingCounts, RuleEngine, RuleState } from '../engine/rules/types';
import { isStrikerBlocked, resolveLegalStrikerX } from '../engine/strikerPlacement';
import type {
  CoinColor,
  GameMode,
  MatchConfig,
  PhysicsParams,
  Piece,
  PieceKind,
  PlayerIndex,
  WorldState,
} from '../engine/types';
import { clamp } from '../engine/vector';
import { InputController } from '../input/controls';
import {
  computeWorldChecksum,
  TURN_TIME_LIMIT_MS,
  type AimPreviewPayload,
  type OpponentStatusPayload,
  type RoomStatePayload,
  type ShotExecutePayload,
  type TurnTimeoutPayload,
} from '../net/protocol';

export { TURN_TIME_LIMIT_MS };
import { SocketClient } from '../net/socketClient';
import { createBoardCache, type BoardCache } from '../renderer/boardCache';
import { drawGame, type AimOverlayState, type BoardViewport } from '../renderer/drawGame';
import { ParticleSystem } from '../renderer/particles';

export type MatchPhase = 'menu' | 'playing' | 'ended';

export interface OnlineLobbyState {
  active: boolean;
  connected: boolean;
  roomCode: string | null;
  status: 'idle' | 'creating' | 'joining' | 'waiting' | 'playing' | 'ended';
  yourSeat: PlayerIndex | null;
  turnId: number;
  pingMs: number | null;
  opponentConnected: boolean;
  opponentGraceSeconds: number;
  opponentForfeited: boolean;
  error: string | null;
  rematchSelfReady: boolean;
  rematchOpponentReady: boolean;
}

export interface HudSnapshot {
  phase: MatchPhase;
  config: MatchConfig;
  activePlayer: PlayerIndex;
  playerColors: [CoinColor, CoinColor];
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
  strikerBlocked: boolean;
  muted: boolean;
  turnRemainingSec: number;
  turnTimeLimitSec: number;
  online: OnlineLobbyState;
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
  preferredColor: 'white',
};

function createIdleOnlineState(): OnlineLobbyState {
  return {
    active: false,
    connected: false,
    roomCode: null,
    status: 'idle',
    yourSeat: null,
    turnId: 0,
    pingMs: null,
    opponentConnected: false,
    opponentGraceSeconds: 0,
    opponentForfeited: false,
    error: null,
    rematchSelfReady: false,
    rematchOpponentReady: false,
  };
}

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
  private lastCommittedTurnId = 0;
  private aiAnim: AiTurnAnim | null = null;
  private aiPendingDelay = 0;

  private toastMessage = '';
  private toastKey = 0;

  private online: OnlineLobbyState = createIdleOnlineState();
  private playerToken: string | null = null;
  private pendingRemoteShotTimer: ReturnType<typeof setTimeout> | null = null;
  private disconnectCountdownTimer: ReturnType<typeof setInterval> | null = null;

  private sound: SoundEngine;
  private particles: ParticleSystem;
  private input: InputController;
  private socketClient: SocketClient;

  private rafId: number | null = null;
  private lastTimestamp = 0;
  private accumulator = 0;

  private cssWidth = 0;
  private cssHeight = 0;
  private dpr = 1;
  private isMobileTier = false;
  private viewport: BoardViewport = { offsetX: 0, offsetY: 0, scale: 1 };

  private aim: AimOverlayState = {
    isAiming: false,
    isDraggingBaseline: false,
    placementValid: true,
    pullX: 0,
    pullY: 0,
    dragRatio: 0,
    visualStrikerX: BOARD_HALF,
    toggleLift: 0,
  };

  private visualStrikerX = BOARD_HALF;
  private isToggling = false;
  private toggleStartDist = 1;
  private toggleLift = 0;
  private shotElapsedSec = 0;

  private resizeObserver: ResizeObserver;
  private onHudUpdate: HudListener;
  private lastHudEmit = 0;
  private pageHidden = false;
  private destroyed = false;
  private timerPaused = false;
  private turnRemainingMs = TURN_TIME_LIMIT_MS;
  private lastTickSecond = Math.ceil(TURN_TIME_LIMIT_MS / 1000);
  private lastStrikerBlocked = false;

  constructor(canvas: HTMLCanvasElement, onHudUpdate: HudListener) {
    this.canvas = canvas;
    const context = canvas.getContext('2d', { alpha: false });
    if (!context) {
      throw new Error('Could not initialize Canvas 2D context.');
    }
    this.ctx = context;
    this.onHudUpdate = onHudUpdate;

    this.config = { ...DEFAULT_CONFIG };
    this.ruleEngine = getRuleEngine(this.config.mode);
    this.ruleState = this.ruleEngine.createInitialState();

    this.isMobileTier =
      Math.min(window.innerWidth, window.innerHeight) < 768 ||
      (typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches);
    const maxDpr = this.isMobileTier ? 1.75 : 2.0;
    this.dpr = Math.max(1, Math.min(maxDpr, window.devicePixelRatio || 1));
    this.boardCache = createBoardCache(this.dpr, this.isMobileTier);
    this.world = createInitialWorld(this.config.mode);
    this.params = { ...DEFAULT_PHYSICS_PARAMS };

    this.sound = new SoundEngine();
    this.particles = new ParticleSystem(this.isMobileTier);
    this.socketClient = new SocketClient({
      onConnect: () => this.handleSocketConnect(),
      onDisconnect: () => this.handleSocketDisconnect(),
      onRoomState: (state) => this.handleRoomState(state),
      onRoomError: (message) => {
        this.online.error = message;
        this.pushToast(message);
        this.emitHud(true);
      },
      onOpponentStatus: (status) => this.handleOpponentStatus(status),
      onShotPreview: (payload) => this.handleRemoteAimPreview(payload),
      onShotExecute: (payload) => this.handleRemoteShotExecute(payload),
      onTurnDesync: (payload) => {
        this.pushToast(payload.message);
        this.emitHud(true);
      },
      onTurnTimeout: (payload) => this.handleRemoteTurnTimeout(payload),
      onRematchStart: (state) => this.handleRematchStart(state),
      onPingUpdate: (rttMs) => {
        this.online.pingMs = rttMs;
        if (this.online.active) {
          this.emitHud(true);
        }
      },
    });

    this.input = new InputController(this.canvas, this.aim, {
      canInteract: () => this.canLocalPlayerInteract(),
      getStriker: () => getStriker(this.world),
      isPlacementClear: (x, y) => !isStrikerBlocked(this.world.pieces, x, y, STRIKER_RADIUS),
      resolveBaselineX: (desiredX, y) =>
        resolveLegalStrikerX(
          this.world.pieces,
          desiredX,
          y,
          STRIKER_RADIUS,
          STRIKER_MIN_X,
          STRIKER_MAX_X,
        ).x,
      clientToBoard: (clientX, clientY) => this.clientToBoard(clientX, clientY),
      onUnlockAudio: () => this.sound.unlock(),
      onLaunch: (nx, ny, dragRatio) => this.handleLocalRelease(nx, ny, dragRatio),
      onBaselineChange: () => {
        this.syncStrikerBlocked(false);
        this.sendOnlinePreview(false);
        this.emitHud(false);
      },
      onBlockedShotAttempt: () => {
        this.pushToast('Move striker clear of coin');
        this.emitHud(true);
      },
      onResetBoard: () => {
        if (this.phase !== 'menu' && !this.online.active) {
          this.rematch();
        }
      },
      onToggleMute: () => {
        this.toggleMute();
      },
    });

    this.resizeObserver = new ResizeObserver(() => {
      if (!this.destroyed) {
        this.handleResize();
      }
    });
    if (this.canvas.parentElement) {
      this.resizeObserver.observe(this.canvas.parentElement);
    }

    document.addEventListener('visibilitychange', this.handleVisibilityChange);

    this.handleResize();
    this.emitHud(true);
    this.startLoop();
  }

  public destroy(): void {
    this.destroyed = true;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    this.clearTimers();
    this.resizeObserver.disconnect();
    this.input.destroy();
    this.socketClient.disconnect();
    this.sound.destroy();
  }

  private handleVisibilityChange = (): void => {
    this.pageHidden = document.hidden;
    if (this.pageHidden) {
      this.input.cancelDrag();
      this.accumulator = 0;
    } else {
      // Reset timestamp so returning to the tab never produces a delta spike
      this.lastTimestamp = performance.now();
      this.accumulator = 0;
    }
  };

  public showToast(message: string): void {
    this.pushToast(message);
    this.emitHud(true);
  }

  public setPaused(paused: boolean): void {
    this.timerPaused = paused;
  }

  public startMatch(config: MatchConfig): void {
    this.leaveOnlineRoomIfActive();
    this.sound.unlock();
    this.config = { ...config };
    this.resetSimulationState(config.mode);
    this.resetTurnTimer();
    this.phase = 'playing';
    this.pushToast(this.ruleState.lastMessage);
    this.emitHud(true);
  }

  public async createOnlineRoom(mode: GameMode, preferredColor: CoinColor = 'white'): Promise<void> {
    this.sound.unlock();
    this.clearTimers();
    this.config = { ...this.config, mode, preferredColor };
    this.online = {
      ...createIdleOnlineState(),
      active: true,
      connected: this.socketClient.isConnected(),
      status: 'creating',
    };
    this.emitHud(true);

    const res = await this.socketClient.createRoom(mode, preferredColor);
    if (!res.ok) {
      this.online.status = 'idle';
      this.online.active = false;
      this.online.error = res.error;
      this.emitHud(true);
      return;
    }
    this.playerToken = res.state.playerToken;
    this.applyRoomState(res.state);
  }

  public async joinOnlineRoom(roomCode: string): Promise<void> {
    this.sound.unlock();
    this.clearTimers();
    const cleaned = roomCode.trim().toUpperCase();
    if (cleaned.length !== 6) {
      this.online = {
        ...this.online,
        error: 'Enter a valid 6-character room code.',
      };
      this.emitHud(true);
      return;
    }

    this.online = {
      ...createIdleOnlineState(),
      active: true,
      connected: this.socketClient.isConnected(),
      status: 'joining',
    };
    this.emitHud(true);

    const res = await this.socketClient.joinRoom(cleaned);
    if (!res.ok) {
      this.online.status = 'idle';
      this.online.active = false;
      this.online.error = res.error;
      this.emitHud(true);
      return;
    }
    this.playerToken = res.state.playerToken;
    this.applyRoomState(res.state);
  }

  public clearOnlineError(): void {
    if (this.online.error !== null) {
      this.online.error = null;
      this.emitHud(true);
    }
  }

  public rematch(): void {
    if (this.online.active && this.online.roomCode) {
      this.online.rematchSelfReady = true;
      this.socketClient.requestRematch(this.online.roomCode);
      this.pushToast('Rematch requested — waiting for opponent');
      this.emitHud(true);
      return;
    }
    this.startMatch(this.config);
  }

  public returnToMenu(): void {
    this.leaveOnlineRoomIfActive();
    this.clearTimers();
    this.phase = 'menu';
    this.aiAnim = null;
    this.aiPendingDelay = 0;
    this.awaitingTurnResolve = false;
    this.input.cancelDrag();
    this.particles.reset();
    this.resetSimulationState(this.config.mode);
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
    if (!this.canLocalPlayerInteract()) {
      return;
    }
    this.setStrikerPositionForPlayer(this.ruleState.activePlayer, t);
  }

  public setStrikerPositionForPlayer(player: PlayerIndex, t: number): void {
    if (!this.canLocalPlayerInteract() || this.ruleState.activePlayer !== player) {
      return;
    }
    const clampedT = clamp(t, 0, 1);
    const desiredX = STRIKER_MIN_X + clampedT * (STRIKER_MAX_X - STRIKER_MIN_X);
    const baselineY = this.getBaselineYForPlayer(player);
    const resolved = resolveLegalStrikerX(
      this.world.pieces,
      desiredX,
      baselineY,
      STRIKER_RADIUS,
      STRIKER_MIN_X,
      STRIKER_MAX_X,
    );
    const striker = getStriker(this.world);
    const moved = Math.abs(resolved.x - striker.x) > 0.05;
    striker.x = resolved.x;
    striker.y = baselineY;
    const prevBlocked = this.lastStrikerBlocked;
    this.syncStrikerBlocked(true);
    if (moved || prevBlocked !== this.lastStrikerBlocked) {
      this.sendOnlinePreview(false);
      this.emitHud(true);
    }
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

  private clearTimers(): void {
    if (this.pendingRemoteShotTimer !== null) {
      clearTimeout(this.pendingRemoteShotTimer);
      this.pendingRemoteShotTimer = null;
    }
    if (this.disconnectCountdownTimer !== null) {
      clearInterval(this.disconnectCountdownTimer);
      this.disconnectCountdownTimer = null;
    }
  }

  private leaveOnlineRoomIfActive(): void {
    if (this.online.active && this.online.roomCode) {
      this.socketClient.leaveRoom(this.online.roomCode);
    }
    this.online = createIdleOnlineState();
    this.playerToken = null;
  }

  private resetSimulationState(mode: GameMode): void {
    this.ruleEngine = getRuleEngine(mode);
    this.ruleState = this.ruleEngine.createInitialState(this.config.preferredColor);
    this.world = createInitialWorld(mode);
    this.turnPocketedKinds = [];
    this.strikerPocketedThisTurn = false;
    this.awaitingTurnResolve = false;
    this.aiAnim = null;
    this.aiPendingDelay = 0;
    this.accumulator = 0;
    this.shotElapsedSec = 0;
    this.input.cancelDrag();
    this.particles.reset();
    this.placeStrikerOnBaseline(this.ruleState.activePlayer, BOARD_HALF);
  }

  private canLocalPlayerInteract(): boolean {
    if (this.phase !== 'playing' || !this.world.allSleeping || this.awaitingTurnResolve) {
      return false;
    }
    if (this.online.active) {
      return (
        this.online.status === 'playing' &&
        this.online.opponentConnected &&
        this.online.yourSeat === this.ruleState.activePlayer &&
        this.pendingRemoteShotTimer === null
      );
    }
    return !this.isAiTurn();
  }

  private handleSocketConnect(): void {
    this.online.connected = true;
    // Automatically reclaim seat after a brief Wi-Fi drop or transport reconnect
    if (this.online.active && this.online.roomCode && this.playerToken) {
      void this.socketClient.reconnectRoom(this.online.roomCode, this.playerToken).then((res) => {
        if (res.ok) {
          this.applyRoomState(res.state);
          this.pushToast('Reconnected to match');
        } else {
          this.online.error = res.error;
        }
        this.emitHud(true);
      });
    } else {
      this.emitHud(true);
    }
  }

  private handleSocketDisconnect(): void {
    this.online.connected = false;
    if (this.online.active) {
      this.pushToast('Connection lost — reconnecting…');
      this.emitHud(true);
    }
  }

  private handleRoomState(state: RoomStatePayload): void {
    this.applyRoomState(state);
  }

  private applyRoomState(state: RoomStatePayload): void {
    const prevStatus = this.online.status;
    const yourSeat = state.yourSeat;
    const oppSeat = state.seats[yourSeat === 0 ? 1 : 0];
    const mySeat = state.seats[yourSeat];

    this.online = {
      ...this.online,
      active: true,
      connected: this.socketClient.isConnected(),
      roomCode: state.roomCode,
      status: state.status,
      yourSeat,
      turnId: state.turnId,
      opponentConnected: oppSeat.connected,
      opponentGraceSeconds: oppSeat.connected ? 0 : this.online.opponentGraceSeconds,
      error: null,
      rematchSelfReady: mySeat.rematchReady,
      rematchOpponentReady: oppSeat.rematchReady,
    };

    if (state.status === 'playing' && prevStatus !== 'playing' && this.phase === 'menu') {
      this.config = { ...this.config, mode: state.mode, preferredColor: state.player0Color };
      this.resetSimulationState(state.mode);
      this.phase = 'playing';
      const myColor = yourSeat === 0 ? state.player0Color : state.player0Color === 'white' ? 'black' : 'white';
      const roleLabel =
        state.mode !== 'freestyle'
          ? `You are ${myColor === 'white' ? 'White' : 'Black'}`
          : `You are Player ${yourSeat + 1}`;
      this.pushToast(`Match started · ${roleLabel}`);
    }

    if (state.turnEndsAt !== null) {
      this.resetTurnTimer(state.turnEndsAt);
    }

    this.emitHud(true);
  }

  private handleRematchStart(state: RoomStatePayload): void {
    this.clearTimers();
    this.config = { ...this.config, mode: state.mode };
    this.online.status = 'playing';
    this.online.turnId = state.turnId;
    this.online.rematchSelfReady = false;
    this.online.rematchOpponentReady = false;
    this.online.opponentForfeited = false;
    this.config = { ...this.config, mode: state.mode, preferredColor: state.player0Color };
    this.resetSimulationState(state.mode);
    this.resetTurnTimer(state.turnEndsAt);
    this.phase = 'playing';
    this.pushToast('Rematch started!');
    this.emitHud(true);
  }

  private handleOpponentStatus(status: OpponentStatusPayload): void {
    this.online.opponentConnected = status.connected;
    this.online.opponentGraceSeconds = status.graceSeconds;
    this.online.opponentForfeited = status.forfeited;

    if (this.disconnectCountdownTimer !== null) {
      clearInterval(this.disconnectCountdownTimer);
      this.disconnectCountdownTimer = null;
    }

    if (status.forfeited) {
      this.pushToast('Opponent left the match');
      if (this.phase === 'playing' && this.online.yourSeat !== null) {
        this.ruleState.matchOver = true;
        this.ruleState.winner = this.online.yourSeat;
        this.phase = 'ended';
      }
      this.emitHud(true);
      return;
    }

    if (!status.connected && status.graceSeconds > 0) {
      this.pushToast(`Opponent disconnected (${status.graceSeconds}s to reconnect)`);
      this.disconnectCountdownTimer = setInterval(() => {
        if (this.online.opponentGraceSeconds > 1) {
          this.online.opponentGraceSeconds -= 1;
          this.emitHud(true);
        } else if (this.disconnectCountdownTimer !== null) {
          clearInterval(this.disconnectCountdownTimer);
          this.disconnectCountdownTimer = null;
        }
      }, 1000);
    } else if (status.connected) {
      this.pushToast('Opponent reconnected!');
    }

    this.emitHud(true);
  }

  private sendOnlinePreview(force: boolean): void {
    if (!this.online.active || !this.online.roomCode || !this.canLocalPlayerInteract()) {
      return;
    }
    const striker = getStriker(this.world);
    const angle = this.aim.isAiming ? Math.atan2(this.aim.pullY, this.aim.pullX) : -Math.PI / 2;
    this.socketClient.sendAimPreview(
      {
        roomCode: this.online.roomCode,
        strikerX: striker.x,
        angle,
        power: this.aim.isAiming ? this.aim.dragRatio : 0,
        isAiming: this.aim.isAiming,
      },
      force,
    );
  }

  private handleRemoteAimPreview(payload: AimPreviewPayload): void {
    if (!this.online.active || this.online.yourSeat === this.ruleState.activePlayer) {
      return;
    }
    const striker = getStriker(this.world);
    const baselineY = this.getBaselineYForPlayer(this.ruleState.activePlayer);
    striker.x = clamp(payload.strikerX, STRIKER_MIN_X, STRIKER_MAX_X);
    striker.y = baselineY;

    this.aim.isAiming = payload.isAiming;
    this.aim.isDraggingBaseline = !payload.isAiming;
    this.aim.placementValid = true;
    this.aim.dragRatio = clamp(payload.power, 0, 1);
    this.aim.pullX = Math.cos(payload.angle) * this.aim.dragRatio * MAX_DRAG_DISTANCE;
    this.aim.pullY = Math.sin(payload.angle) * this.aim.dragRatio * MAX_DRAG_DISTANCE;
  }

  private handleRemoteShotExecute(payload: ShotExecutePayload): void {
    if (!this.online.active) {
      return;
    }
    if (this.pendingRemoteShotTimer !== null) {
      clearTimeout(this.pendingRemoteShotTimer);
      this.pendingRemoteShotTimer = null;
    }

    const execute = () => {
      this.pendingRemoteShotTimer = null;
      this.lastCommittedTurnId = payload.turnId;
      this.online.turnId = payload.turnId + 1;

      const baselineY = this.getBaselineYForPlayer(payload.player);
      const striker = getStriker(this.world);
      striker.x = clamp(payload.strikerX, STRIKER_MIN_X, STRIKER_MAX_X);
      striker.y = baselineY;

      this.aim.isAiming = false;
      this.aim.isDraggingBaseline = false;
      this.aim.pullX = 0;
      this.aim.pullY = 0;
      this.aim.dragRatio = 0;

      const nx = Math.cos(payload.angle);
      const ny = Math.sin(payload.angle);
      this.executeShot(nx, ny, payload.power);
    };

    const delayMs = payload.executeAt - Date.now();
    if (delayMs > 4 && delayMs < 250) {
      this.pendingRemoteShotTimer = setTimeout(execute, delayMs);
    } else {
      execute();
    }
  }

  private getBaselineYForPlayer(player: PlayerIndex): number {
    return player === 0 ? STRIKER_BASELINE_Y : BASELINE_CENTER_OFFSET;
  }

  private isAiTurn(): boolean {
    return !this.online.active && this.config.playType === 'vs-ai' && this.ruleState.activePlayer === 1;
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
    this.snapVisualStriker(safeX);
    this.syncStrikerBlocked(true);
  }

  private snapVisualStriker(x: number): void {
    const clampedX = clamp(x, STRIKER_MIN_X, STRIKER_MAX_X);
    this.visualStrikerX = clampedX;
    this.isToggling = false;
    this.toggleStartDist = 1;
    this.toggleLift = 0;
    this.aim.visualStrikerX = clampedX;
    this.aim.toggleLift = 0;
  }

  private updateVisualStriker(dt: number): void {
    if (this.phase !== 'playing' || !this.world.allSleeping || this.awaitingTurnResolve) {
      return;
    }
    const striker = getStriker(this.world);
    const targetX = clamp(striker.x, STRIKER_MIN_X, STRIKER_MAX_X);
    const diff = targetX - this.visualStrikerX;
    const absDiff = Math.abs(diff);

    // Trigger a brisk ease-out hop only when jumping past a blocking coin
    if (absDiff > 6 && !this.isToggling) {
      this.isToggling = true;
      this.toggleStartDist = absDiff;
    }

    if (this.isToggling) {
      const factor = 1 - Math.exp(-18 * dt);
      this.visualStrikerX = clamp(this.visualStrikerX + diff * factor, STRIKER_MIN_X, STRIKER_MAX_X);
      const remaining = Math.abs(targetX - this.visualStrikerX);
      if (remaining < 0.35) {
        this.snapVisualStriker(targetX);
        return;
      }
      const progress = clamp(1 - remaining / Math.max(6, this.toggleStartDist), 0, 1);
      this.toggleLift = Math.sin(progress * Math.PI);
    } else {
      this.visualStrikerX = targetX;
      this.toggleLift = 0;
    }

    this.aim.visualStrikerX = this.visualStrikerX;
    this.aim.toggleLift = this.toggleLift;
  }

  private syncStrikerBlocked(skipEmit: boolean): boolean {
    const striker = getStriker(this.world);
    const blocked =
      this.phase === 'playing' && this.world.allSleeping
        ? isStrikerBlocked(this.world.pieces, striker.x, striker.y, striker.radius)
        : false;
    this.aim.placementValid = !blocked;
    const changed = blocked !== this.lastStrikerBlocked;
    this.lastStrikerBlocked = blocked;
    if (changed && !skipEmit) {
      this.emitHud(true);
    }
    return blocked;
  }

  private getEffectiveParams(): PhysicsParams {
    // Always enforce factory defaults in Online 1v1 so both peers simulate identically
    return this.online.active ? (DEFAULT_PHYSICS_PARAMS as PhysicsParams) : this.params;
  }

  private handleLocalRelease(nx: number, ny: number, dragRatio: number): void {
    const striker = getStriker(this.world);
    if (isStrikerBlocked(this.world.pieces, striker.x, striker.y, striker.radius)) {
      this.syncStrikerBlocked(false);
      this.pushToast('Move striker clear of coin');
      this.emitHud(true);
      return;
    }

    if (this.online.active && this.online.roomCode) {
      const angle = Math.atan2(ny, nx);
      this.socketClient.sendShotCommit({
        roomCode: this.online.roomCode,
        turnId: this.online.turnId,
        strikerX: striker.x,
        angle,
        power: clamp(dragRatio, 0.06, 1),
      });
      return;
    }

    this.executeShot(nx, ny, dragRatio);
  }

  private executeShot(nx: number, ny: number, dragRatio: number): void {
    const striker = getStriker(this.world);
    const power = Math.pow(dragRatio, 1.15);
    const speed = power * this.getEffectiveParams().maxLaunchSpeed;
    this.turnPocketedKinds = [];
    this.strikerPocketedThisTurn = false;
    this.awaitingTurnResolve = true;
    this.aiAnim = null;
    this.shotElapsedSec = 0;
    this.snapVisualStriker(striker.x);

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

    for (let i = 0; i < outcome.respawns.length; i++) {
      this.respawnCoinAtCenter(outcome.respawns[i].kind);
    }

    // Play distinct scoring / rule confirmation audio
    let hasFoul = false;
    let hasQueenCovered = false;
    let hasQueenPocket = false;
    let hasBonusScore = false;
    for (let i = 0; i < outcome.events.length; i++) {
      const k = outcome.events[i].kind;
      if (k === 'foul') hasFoul = true;
      else if (k === 'queen-covered' || k === 'match-end') hasQueenCovered = true;
      else if (k === 'queen-pocket') hasQueenPocket = true;
      else if (k === 'bonus-turn') hasBonusScore = true;
    }

    if (hasFoul) {
      this.sound.playFoulSound();
    } else if (hasQueenCovered) {
      this.sound.playQueenCoveredChord();
    } else if (hasQueenPocket) {
      this.sound.playQueenPocketChime();
    } else if (hasBonusScore) {
      this.sound.playScoreChime();
    }

    this.pushToast(this.ruleState.lastMessage);

    // Send deterministic checksum to verify zero drift in online matches
    if (this.online.active && this.online.roomCode) {
      this.socketClient.sendTurnChecksum({
        roomCode: this.online.roomCode,
        turnId: this.lastCommittedTurnId,
        checksum: computeWorldChecksum(this.world),
        activePlayer: outcome.nextPlayer,
        scores: [this.ruleState.scores[0], this.ruleState.scores[1]],
        matchOver: outcome.matchOver,
      });
    }

    if (outcome.matchOver) {
      this.phase = 'ended';
      this.aiAnim = null;
      this.aiPendingDelay = 0;
      this.emitHud(true);
      return;
    }

    this.placeStrikerOnBaseline(outcome.nextPlayer, BOARD_HALF);
    this.resetTurnTimer();
    if (this.isAiTurn()) {
      this.aiPendingDelay = 0.48;
    }
    this.emitHud(true);
  }

  private resetTurnTimer(deadlineMs?: number | null): void {
    if (typeof deadlineMs === 'number' && Number.isFinite(deadlineMs)) {
      this.turnRemainingMs = clamp(deadlineMs - Date.now(), 0, TURN_TIME_LIMIT_MS);
    } else {
      this.turnRemainingMs = TURN_TIME_LIMIT_MS;
    }
    this.lastTickSecond = Math.ceil(this.turnRemainingMs / 1000);
  }

  private handleLocalTurnTimeout(): void {
    this.input.cancelDrag();
    this.sound.playTimeoutBuzzer();
    const nextPlayer: PlayerIndex = this.ruleState.activePlayer === 0 ? 1 : 0;
    this.ruleState.activePlayer = nextPlayer;
    this.pushToast("Time's up — turn passed");
    this.placeStrikerOnBaseline(nextPlayer, BOARD_HALF);
    this.resetTurnTimer();
    if (this.isAiTurn()) {
      this.aiPendingDelay = 0.48;
    }
    this.emitHud(true);
  }

  private handleRemoteTurnTimeout(payload: TurnTimeoutPayload): void {
    if (!this.online.active || this.phase !== 'playing') {
      return;
    }
    this.input.cancelDrag();
    this.sound.playTimeoutBuzzer();
    this.online.turnId = payload.turnId;
    this.ruleState.activePlayer = payload.nextPlayer;
    this.pushToast("Time's up — turn passed");
    this.placeStrikerOnBaseline(payload.nextPlayer, BOARD_HALF);
    this.resetTurnTimer(payload.turnEndsAt);
    this.emitHud(true);
  }

  private updateTurnTimer(dt: number): void {
    if (
      this.phase !== 'playing' ||
      !this.world.allSleeping ||
      this.awaitingTurnResolve ||
      (this.timerPaused && !this.online.active)
    ) {
      return;
    }
    // Online timeouts are authoritative on the server, but local countdown & ticks stay synchronized
    const nextMs = Math.max(0, this.turnRemainingMs - dt * 1000);
    this.turnRemainingMs = nextMs;
    const sec = Math.ceil(nextMs / 1000);

    if (sec !== this.lastTickSecond) {
      this.lastTickSecond = sec;
      // Play crisp clock tick strictly on whole-second crossings inside final 5 seconds
      if (sec >= 1 && sec <= 5 && !this.isAiTurn()) {
        this.sound.playClockTick(sec);
      }
      this.emitHud(true);
    }

    if (nextMs <= 0 && !this.online.active && !this.isAiTurn()) {
      this.handleLocalTurnTimeout();
    }
  }

  private updateAi(dt: number): void {
    if (
      this.phase !== 'playing' ||
      !this.isAiTurn() ||
      !this.world.allSleeping ||
      this.awaitingTurnResolve
    ) {
      return;
    }

    if (!this.aiAnim) {
      this.aiPendingDelay -= dt;
      if (this.aiPendingDelay <= 0) {
        const baselineY = this.getBaselineYForPlayer(1);
        // Always ensure striker is cleanly seated on the AI baseline before planning
        this.placeStrikerOnBaseline(1, BOARD_HALF);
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

    this.aim.isAiming = false;
    this.aim.isDraggingBaseline = false;
    this.aim.pullX = 0;
    this.aim.pullY = 0;
    this.aim.dragRatio = 0;
    this.executeShot(plan.dirX, plan.dirY, plan.powerRatio);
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
        this.sound.playPairCollision(piece.kind, other ? other.kind : 'white', ev.speed);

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
        this.sound.playPairCollision(piece.kind, 'rail', ev.speed);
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

        this.sound.playPocketThud(ev.speed);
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

    // Ignore tiny mobile browser address-bar vertical jitter so caches aren't rebuilt mid-game
    if (
      this.cssWidth > 0 &&
      Math.abs(width - this.cssWidth) < 4 &&
      Math.abs(height - this.cssHeight) < 6
    ) {
      return;
    }

    const nextMobile =
      Math.min(window.innerWidth, window.innerHeight) < 768 ||
      (typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches);
    const maxDpr = nextMobile ? 1.75 : 2.0;
    const nextDpr = Math.max(1, Math.min(maxDpr, window.devicePixelRatio || 1));

    this.cssWidth = width;
    this.cssHeight = height;

    if (Math.abs(nextDpr - this.dpr) > 0.05 || nextMobile !== this.isMobileTier) {
      this.dpr = nextDpr;
      this.isMobileTier = nextMobile;
      this.boardCache = createBoardCache(this.dpr, this.isMobileTier);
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
    return resolveLegalStrikerX(
      this.world.pieces,
      preferredX,
      baselineY,
      STRIKER_RADIUS,
      STRIKER_MIN_X,
      STRIKER_MAX_X,
    ).x;
  }

  private startLoop(): void {
    this.lastTimestamp = performance.now();
    const tick = (now: number): void => {
      if (this.destroyed) {
        return;
      }

      if (this.pageHidden) {
        this.lastTimestamp = now;
        this.rafId = requestAnimationFrame(tick);
        return;
      }

      const rawDt = Math.min(MAX_ACCUMULATOR_DT, Math.max(0, (now - this.lastTimestamp) / 1000));
      this.lastTimestamp = now;

      if (!this.world.allSleeping) {
        this.shotElapsedSec += rawDt;
        this.accumulator += rawDt;
        const activeParams = this.getEffectiveParams();
        while (this.accumulator >= FIXED_DT) {
          stepPhysics(this.world, FIXED_DT, activeParams);
          this.processWorldEvents();
          this.emitGlideTrails();
          this.accumulator -= FIXED_DT;
          if (this.world.allSleeping) {
            this.accumulator = 0;
            this.shotElapsedSec = 0;
            break;
          }
        }

        // Anti-infinite-settling failsafe: never let a borderline rim coin stall a turn forever
        if (!this.world.allSleeping && this.shotElapsedSec > 6.5) {
          let maxSpeedSq = 0;
          const pieces = this.world.pieces;
          for (let i = 0; i < pieces.length; i++) {
            const p = pieces[i];
            if (!p.active || p.pocketed) continue;
            const sSq = p.vx * p.vx + p.vy * p.vy;
            if (sSq > maxSpeedSq) maxSpeedSq = sSq;
          }
          if (maxSpeedSq < 12 * 12 || this.shotElapsedSec > 10.0) {
            for (let i = 0; i < pieces.length; i++) {
              const p = pieces[i];
              if (!p.active || p.pocketed) continue;
              // Force-pocket any piece still overhanging a corner pocket mouth
              for (let pi = 0; pi < POCKETS.length; pi++) {
                const pocket = POCKETS[pi];
                const dx = p.x - pocket.x;
                const dy = p.y - pocket.y;
                if (dx * dx + dy * dy < pocket.radius * pocket.radius) {
                  p.active = false;
                  p.pocketed = true;
                  p.pocketIndex = pocket.index;
                  p.x = pocket.x;
                  p.y = pocket.y;
                  this.world.pocketedCount += 1;
                  if (p.id === this.world.strikerId) {
                    this.strikerPocketedThisTurn = true;
                  } else {
                    this.turnPocketedKinds.push(p.kind);
                  }
                  break;
                }
              }
              p.vx = 0;
              p.vy = 0;
              p.omega = 0;
            }
            this.world.allSleeping = true;
            this.accumulator = 0;
            this.shotElapsedSec = 0;
          }
        }
      }

      if (this.aim.isAiming && this.online.active && this.canLocalPlayerInteract()) {
        this.sendOnlinePreview(false);
      }

      this.particles.update(rawDt);

      if (this.awaitingTurnResolve && this.world.allSleeping) {
        this.resolveFinishedTurn();
      } else {
        this.updateTurnTimer(rawDt);
        this.updateAi(rawDt);
      }

      this.updateVisualStriker(rawDt);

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
      playerColors: [this.ruleState.playerColors[0], this.ruleState.playerColors[1]],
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
      strikerBlocked: this.lastStrikerBlocked,
      muted: this.sound.isMuted(),
      turnRemainingSec: Math.ceil(this.turnRemainingMs / 1000),
      turnTimeLimitSec: Math.round(TURN_TIME_LIMIT_MS / 1000),
      online: { ...this.online },
    });
  }
}
