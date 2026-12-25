import type { Piece } from './types';

const CONTACT_MARGIN = 0.5;

export interface ResolvedStrikerX {
  x: number;
  blocked: boolean;
}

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
 * Computes exact merged coin-clearance intervals along the baseline at strikerY
 * and snaps/toggles desiredX to the nearest legal clear position inside [minX, maxX].
 *
 * - Inside a legal segment: returns desiredX (smooth 1:1 sliding).
 * - Inside a blocked coin interval: snaps to the nearest legal edge inside [minX, maxX]
 *   so dragging past the coin midpoint hops cleanly to the opposite clear side.
 * - If a coin sits near a baseline end circle, forces the striker to the opposite clear edge.
 * - If zero legal X positions exist (jammed baseline), returns { x: clamped, blocked: true }.
 */
export function resolveLegalStrikerX(
  pieces: readonly Piece[],
  desiredX: number,
  strikerY: number,
  strikerRadius: number,
  minX: number,
  maxX: number,
): ResolvedStrikerX {
  const clamped = Math.max(minX, Math.min(maxX, desiredX));

  const intervals: Array<[number, number]> = [];
  for (let i = 0; i < pieces.length; i++) {
    const p = pieces[i];
    if (!p.active || p.pocketed || p.kind === 'striker') {
      continue;
    }
    const rSum = strikerRadius + p.radius + CONTACT_MARGIN;
    const dy = Math.abs(p.y - strikerY);
    if (dy >= rSum) {
      continue;
    }
    const dxClear = Math.sqrt(rSum * rSum - dy * dy);
    intervals.push([p.x - dxClear, p.x + dxClear]);
  }

  if (intervals.length === 0) {
    return { x: clamped, blocked: false };
  }

  // Sort by interval start and merge overlapping blocked spans
  intervals.sort((a, b) => a[0] - b[0]);
  const merged: Array<[number, number]> = [intervals[0]];
  for (let i = 1; i < intervals.length; i++) {
    const curr = intervals[i];
    const last = merged[merged.length - 1];
    if (curr[0] <= last[1]) {
      if (curr[1] > last[1]) {
        last[1] = curr[1];
      }
    } else {
      merged.push(curr);
    }
  }

  // Build valid legal X segments inside [minX, maxX]
  const legal: Array<[number, number]> = [];
  let cursor = minX;
  for (let i = 0; i < merged.length; i++) {
    const [bStart, bEnd] = merged[i];
    if (bEnd <= cursor) {
      continue;
    }
    if (bStart > cursor) {
      legal.push([cursor, Math.min(bStart, maxX)]);
    }
    if (bEnd >= maxX) {
      cursor = maxX;
      break;
    }
    cursor = bEnd;
  }
  if (cursor < maxX) {
    legal.push([cursor, maxX]);
  }

  if (legal.length === 0) {
    return { x: clamped, blocked: true };
  }

  let bestX = clamped;
  let bestDist = Infinity;
  for (let i = 0; i < legal.length; i++) {
    const [segStart, segEnd] = legal[i];
    const candidate = clamped < segStart ? segStart : clamped > segEnd ? segEnd : clamped;
    const dist = Math.abs(candidate - clamped);
    if (dist < bestDist) {
      bestDist = dist;
      bestX = candidate;
      if (bestDist === 0) {
        break;
      }
    }
  }

  return { x: bestX, blocked: isStrikerBlocked(pieces, bestX, strikerY, strikerRadius) };
}

/**
 * Returns preferredX clamped to [minX, maxX] if clear, otherwise snaps to the
 * nearest legal non-overlapping baseline X coordinate inside [minX, maxX].
 */
export function findNearestClearStrikerX(
  pieces: readonly Piece[],
  preferredX: number,
  strikerY: number,
  strikerRadius: number,
  minX: number,
  maxX: number,
): number {
  return resolveLegalStrikerX(pieces, preferredX, strikerY, strikerRadius, minX, maxX).x;
}
