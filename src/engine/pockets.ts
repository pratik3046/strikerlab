import { BOARD_SIZE, POCKET_RADIUS } from './constants';
import type { Piece, PocketDef } from './types';

/**
 * The four corner pockets positioned flush inside the 740x740 playing surface.
 * Order: top-left (0), top-right (1), bottom-right (2), bottom-left (3).
 */
export const POCKETS: readonly PocketDef[] = [
  { index: 0, x: POCKET_RADIUS, y: POCKET_RADIUS, radius: POCKET_RADIUS },
  { index: 1, x: BOARD_SIZE - POCKET_RADIUS, y: POCKET_RADIUS, radius: POCKET_RADIUS },
  { index: 2, x: BOARD_SIZE - POCKET_RADIUS, y: BOARD_SIZE - POCKET_RADIUS, radius: POCKET_RADIUS },
  { index: 3, x: POCKET_RADIUS, y: BOARD_SIZE - POCKET_RADIUS, radius: POCKET_RADIUS },
];

/**
 * Checks if a piece has fallen into any of the four corner pockets.
 * Uses a speed-sensitive capture radius so blazing-fast shots can lip out realistically.
 * Returns the pocket definition when captured, or null otherwise.
 */
export function detectPocketCapture(
  piece: Piece,
  captureFactor: number,
  rimMaxSpeed: number,
): PocketDef | null {
  const speed = Math.sqrt(piece.vx * piece.vx + piece.vy * piece.vy);
  // Very fast shots effectively shrink the capture window slightly so they can bounce off the far lip.
  const speedRatio = rimMaxSpeed > 0 ? Math.min(1, speed / rimMaxSpeed) : 0;
  const effectiveCapture = captureFactor - speedRatio * 0.14;
  const effectiveRadius = POCKET_RADIUS * Math.max(0.45, effectiveCapture);
  const captureRadiusSq = effectiveRadius * effectiveRadius;

  for (let i = 0; i < POCKETS.length; i++) {
    const pocket = POCKETS[i];
    const dx = piece.x - pocket.x;
    const dy = piece.y - pocket.y;
    if (dx * dx + dy * dy <= captureRadiusSq) {
      return pocket;
    }
  }
  return null;
}

/**
 * Returns true if the piece is overlapping the open cutout of a corner pocket
 * (used to soften rail clamping directly inside the pocket mouth).
 */
export function isInsidePocketMouth(x: number, y: number, extraMargin = 0): boolean {
  const limit = POCKET_RADIUS + extraMargin;
  const limitSq = limit * limit;
  for (let i = 0; i < POCKETS.length; i++) {
    const p = POCKETS[i];
    const dx = x - p.x;
    const dy = y - p.y;
    if (dx * dx + dy * dy <= limitSq) {
      return true;
    }
  }
  return false;
}
