import {
  MAX_DRAG_DISTANCE,
  STRIKER_MAX_X,
  STRIKER_MIN_X,
  STRIKER_RADIUS,
} from '../engine/constants';
import type { Piece } from '../engine/types';
import { clamp } from '../engine/vector';
import type { AimOverlayState } from '../renderer/drawGame';

export interface InputCallbacks {
  canInteract: () => boolean;
  getStriker: () => Piece;
  isPlacementClear: (x: number, y: number) => boolean;
  resolveBaselineX?: (desiredX: number, y: number) => number;
  clientToBoard: (clientX: number, clientY: number) => { x: number; y: number };
  onUnlockAudio: () => void;
  onLaunch: (nx: number, ny: number, dragRatio: number) => void;
  onBaselineChange: () => void;
  onBlockedShotAttempt?: () => void;
  onResetBoard: () => void;
  onToggleMute: () => void;
}

type DragMode = 'none' | 'aim' | 'baseline';

/**
 * Unified desktop mouse + mobile touch Pointer Events controller for Carrom aiming & placement.
 */
export class InputController {
  private canvas: HTMLCanvasElement;
  private callbacks: InputCallbacks;
  private aim: AimOverlayState;

  private dragMode: DragMode = 'none';
  private activePointerId: number | null = null;

  constructor(canvas: HTMLCanvasElement, aim: AimOverlayState, callbacks: InputCallbacks) {
    this.canvas = canvas;
    this.aim = aim;
    this.callbacks = callbacks;

    this.canvas.addEventListener('pointerdown', this.handlePointerDown);
    window.addEventListener('pointermove', this.handlePointerMove);
    window.addEventListener('pointerup', this.handlePointerUp);
    window.addEventListener('pointercancel', this.handlePointerUp);
    window.addEventListener('keydown', this.handleKeyDown);
  }

  public destroy(): void {
    this.cancelDrag();
    this.canvas.removeEventListener('pointerdown', this.handlePointerDown);
    window.removeEventListener('pointermove', this.handlePointerMove);
    window.removeEventListener('pointerup', this.handlePointerUp);
    window.removeEventListener('pointercancel', this.handlePointerUp);
    window.removeEventListener('keydown', this.handleKeyDown);
  }

  public cancelDrag(): void {
    if (this.activePointerId !== null && this.canvas.hasPointerCapture(this.activePointerId)) {
      this.canvas.releasePointerCapture(this.activePointerId);
    }
    this.dragMode = 'none';
    this.activePointerId = null;
    this.aim.isAiming = false;
    this.aim.isDraggingBaseline = false;
    this.aim.pullX = 0;
    this.aim.pullY = 0;
    this.aim.dragRatio = 0;
  }

  private handleKeyDown = (event: KeyboardEvent): void => {
    if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) {
      return;
    }
    if (event.key === 'r' || event.key === 'R') {
      this.callbacks.onResetBoard();
    } else if (event.key === 'm' || event.key === 'M') {
      this.callbacks.onUnlockAudio();
      this.callbacks.onToggleMute();
    }
  };

  private handlePointerDown = (event: PointerEvent): void => {
    // Always unlock Web Audio on the very first user gesture
    this.callbacks.onUnlockAudio();

    if (event.pointerType === 'mouse' && event.button !== 0) {
      return;
    }
    if (this.activePointerId !== null || !this.callbacks.canInteract()) {
      return;
    }

    const striker = this.callbacks.getStriker();
    if (!striker.active || striker.pocketed) {
      return;
    }

    const pt = this.callbacks.clientToBoard(event.clientX, event.clientY);
    const dx = pt.x - striker.x;
    const dy = pt.y - striker.y;
    const dist = Math.sqrt(dx * dx + dy * dy);

    // Slightly larger hit target for finger touch ergonomics
    const isTouch = event.pointerType === 'touch';
    const strikerHitRadius = STRIKER_RADIUS * (isTouch ? 2.15 : 1.5);

    if (dist <= strikerHitRadius) {
      const clear = this.callbacks.isPlacementClear(striker.x, striker.y);
      this.aim.placementValid = clear;
      this.activePointerId = event.pointerId;
      this.canvas.setPointerCapture(event.pointerId);

      if (!clear) {
        // Striker is blocked by a coin: disable pullback aiming and allow sliding it clear
        this.dragMode = 'baseline';
        this.aim.isAiming = false;
        this.aim.isDraggingBaseline = true;
        this.aim.pullX = 0;
        this.aim.pullY = 0;
        this.aim.dragRatio = 0;
        this.callbacks.onBlockedShotAttempt?.();
        event.preventDefault();
        return;
      }

      this.dragMode = 'aim';
      this.aim.isAiming = true;
      this.aim.isDraggingBaseline = false;
      this.updateAimVector(striker, pt.x, pt.y);
      event.preventDefault();
      return;
    }

    // Touch-friendly baseline drag band
    const bandHalfHeight = isTouch ? 48 : 34;
    const baselineY = striker.y;
    const onBaselineBand =
      pt.x >= STRIKER_MIN_X - 28 &&
      pt.x <= STRIKER_MAX_X + 28 &&
      Math.abs(pt.y - baselineY) <= bandHalfHeight;

    if (onBaselineBand) {
      this.activePointerId = event.pointerId;
      this.dragMode = 'baseline';
      this.aim.isAiming = false;
      this.aim.isDraggingBaseline = true;
      striker.x = this.callbacks.resolveBaselineX
        ? this.callbacks.resolveBaselineX(pt.x, baselineY)
        : clamp(pt.x, STRIKER_MIN_X, STRIKER_MAX_X);
      striker.y = baselineY;
      this.aim.placementValid = this.callbacks.isPlacementClear(striker.x, striker.y);
      this.canvas.setPointerCapture(event.pointerId);
      this.callbacks.onBaselineChange();
      event.preventDefault();
    }
  };

  private handlePointerMove = (event: PointerEvent): void => {
    if (this.dragMode === 'none' || event.pointerId !== this.activePointerId) {
      return;
    }

    const pt = this.callbacks.clientToBoard(event.clientX, event.clientY);
    const striker = this.callbacks.getStriker();

    if (this.dragMode === 'aim') {
      this.updateAimVector(striker, pt.x, pt.y);
    } else if (this.dragMode === 'baseline') {
      const baselineY = striker.y;
      const nextX = this.callbacks.resolveBaselineX
        ? this.callbacks.resolveBaselineX(pt.x, baselineY)
        : clamp(pt.x, STRIKER_MIN_X, STRIKER_MAX_X);
      if (Math.abs(nextX - striker.x) > 0.05) {
        striker.x = nextX;
        striker.y = baselineY;
        this.aim.placementValid = this.callbacks.isPlacementClear(striker.x, striker.y);
        this.callbacks.onBaselineChange();
      } else {
        this.aim.placementValid = this.callbacks.isPlacementClear(striker.x, striker.y);
      }
    }
  };

  private handlePointerUp = (event: PointerEvent): void => {
    if (this.dragMode === 'none' || event.pointerId !== this.activePointerId) {
      return;
    }

    if (this.dragMode === 'aim') {
      const striker = this.callbacks.getStriker();
      const clear = this.callbacks.isPlacementClear(striker.x, striker.y);
      this.aim.placementValid = clear;
      if (!clear) {
        this.callbacks.onBlockedShotAttempt?.();
      } else if (this.aim.dragRatio > 0.06) {
        const pullLen = Math.sqrt(this.aim.pullX * this.aim.pullX + this.aim.pullY * this.aim.pullY);
        if (pullLen > 1e-4) {
          const nx = this.aim.pullX / pullLen;
          const ny = this.aim.pullY / pullLen;
          this.callbacks.onLaunch(nx, ny, this.aim.dragRatio);
        }
      }
    }

    this.cancelDrag();
  };

  private updateAimVector(striker: Piece, pointerX: number, pointerY: number): void {
    const pullX = striker.x - pointerX;
    const pullY = striker.y - pointerY;
    const len = Math.sqrt(pullX * pullX + pullY * pullY);

    this.aim.pullX = pullX;
    this.aim.pullY = pullY;
    this.aim.dragRatio = clamp(len / MAX_DRAG_DISTANCE, 0, 1);
  }
}
