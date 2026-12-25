export function clamp(value, min, max) {
    return value < min ? min : value > max ? max : value;
}
export function lengthSq(x, y) {
    return x * x + y * y;
}
export function length(x, y) {
    return Math.sqrt(x * x + y * y);
}
export function dot(ax, ay, bx, by) {
    return ax * bx + ay * by;
}
export function distanceSq(ax, ay, bx, by) {
    const dx = bx - ax;
    const dy = by - ay;
    return dx * dx + dy * dy;
}
export function normalizeInto(x, y, out) {
    const lenSq = x * x + y * y;
    if (lenSq <= 1e-12) {
        out.x = 0;
        out.y = 0;
        return false;
    }
    const invLen = 1 / Math.sqrt(lenSq);
    out.x = x * invLen;
    out.y = y * invLen;
    return true;
}
//# sourceMappingURL=vector.js.map