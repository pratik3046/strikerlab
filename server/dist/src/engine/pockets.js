import { BOARD_SIZE, POCKET_RADIUS } from './constants';
/**
 * The four corner pockets positioned flush inside the 740x740 playing surface.
 * Order: top-left (0), top-right (1), bottom-right (2), bottom-left (3).
 */
export const POCKETS = [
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
export function detectPocketCapture(piece, captureFactor, rimMaxSpeed) {
    const speed = Math.sqrt(piece.vx * piece.vx + piece.vy * piece.vy);
    // Slow or resting coins hanging over the mouth always drop in cleanly instead of hovering on the rim.
    const effectiveCapture = speed < 260
        ? Math.max(captureFactor, 0.92)
        : Math.max(0.45, captureFactor - (rimMaxSpeed > 0 ? Math.min(1, speed / rimMaxSpeed) : 0) * 0.14);
    const effectiveRadius = POCKET_RADIUS * effectiveCapture;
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
 * Applies a subtle inward rim-slope pull when a piece overlaps the chamfered pocket lip
 * below lip-out speed so borderline rim shots roll realistically into the hole.
 * Returns true if the piece is inside the active rim slope zone.
 */
export function applyPocketRimSlope(piece, dt, rimMaxSpeed) {
    const inner = POCKET_RADIUS * 0.85;
    const outer = POCKET_RADIUS + piece.radius * 0.35;
    const outerSq = outer * outer;
    const speedSq = piece.vx * piece.vx + piece.vy * piece.vy;
    if (rimMaxSpeed > 0 && speedSq > rimMaxSpeed * rimMaxSpeed) {
        return false;
    }
    for (let i = 0; i < POCKETS.length; i++) {
        const pocket = POCKETS[i];
        const dx = pocket.x - piece.x;
        const dy = pocket.y - piece.y;
        const distSq = dx * dx + dy * dy;
        if (distSq >= inner * inner && distSq < outerSq && distSq > 1e-6) {
            const dist = Math.sqrt(distSq);
            const t = 1 - (dist - inner) / (outer - inner);
            const accel = 280 * Math.max(0.15, t);
            piece.vx += (dx / dist) * accel * dt;
            piece.vy += (dy / dist) * accel * dt;
            return true;
        }
    }
    return false;
}
/**
 * Returns true if the piece is overlapping the open cutout of a corner pocket
 * (used to soften rail clamping directly inside the pocket mouth).
 */
export function isInsidePocketMouth(x, y, extraMargin = 0) {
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
//# sourceMappingURL=pockets.js.map