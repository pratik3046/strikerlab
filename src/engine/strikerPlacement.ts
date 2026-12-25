import type { Piece } from './types';

const CONTACT_MARGIN = 0.5;
const SCAN_STEP = 2;

/**
 * Returns true if the striker placed at (strikerX, strikerY) touches or overlaps
 * any active, non-pocketed coin on the board.
 * Pure TypeScript — zero DOM/React/Canvas dependencies.
 */
export function isStrikerBlocked(
  pieces: readonly Piece[],
  strikerX: number,
  strikerY: number,
  strikerRadius: number,
): boolean {
  for (let i = 0; i < pieces.length; i++) {
    const p = pieces[i];
    if (!p.active || p.pocketed || p.kind === 'striker') {
      continue;
    }
    const minDist = strikerRadius + p.radius + CONTACT_MARGIN;
    const dx = strikerX - p.x;
    const dy = strikerY - p.y;
    if (dx * dx + dy * dy < minDist * minDist) {
      return true;
    }
  }
  return false;
}

/**
 * Returns preferredX clamped to [minX, maxX] if clear, otherwise scans outward
 * symmetrically (left and right) within [minX, maxX] to find the nearest legal
 * non-overlapping baseline X coordinate.
 */
export function findNearestClearStrikerX(
  pieces: readonly Piece[],
  preferredX: number,
  strikerY: number,
  strikerRadius: number,
  minX: number,
  maxX: number,
): number {
  const clamped = Math.max(minX, Math.min(maxX, preferredX));
  if (!isStrikerBlocked(pieces, clamped, strikerY, strikerRadius)) {
    return clamped;
  }

  const maxOffset = Math.max(clamped - minX, maxX - clamped);
  for (let offset = SCAN_STEP; offset <= maxOffset; offset += SCAN_STEP) {
    const right = clamped + offset;
    if (right <= maxX && !isStrikerBlocked(pieces, right, strikerY, strikerRadius)) {
      return right;
    }
    const left = clamped - offset;
    if (left >= minX && !isStrikerBlocked(pieces, left, strikerY, strikerRadius)) {
      return left;
    }
  }

  return clamped;
}
