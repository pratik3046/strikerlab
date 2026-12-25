/** Shared per-turn shot clock duration (15 seconds). */
export const TURN_TIME_LIMIT_MS = 15_000;
export const SOCKET_EVENTS = {
    ROOM_CREATE: 'room:create',
    ROOM_JOIN: 'room:join',
    ROOM_RECONNECT: 'room:reconnect',
    ROOM_LEAVE: 'room:leave',
    ROOM_STATE: 'room:state',
    ROOM_ERROR: 'room:error',
    OPPONENT_STATUS: 'room:opponent-status',
    SHOT_PREVIEW: 'shot:preview',
    SHOT_COMMIT: 'shot:commit',
    SHOT_EXECUTE: 'shot:execute',
    TURN_CHECKSUM: 'turn:checksum',
    TURN_DESYNC: 'turn:desync',
    TURN_TIMEOUT: 'turn:timeout',
    REMATCH_REQUEST: 'rematch:request',
    REMATCH_START: 'rematch:start',
    PING_PROBE: 'ping:probe',
};
/**
 * Computes a deterministic compact FNV-1a checksum from settled board coordinates.
 * Used after each turn to verify zero divergence between online peers.
 */
export function computeWorldChecksum(world) {
    let hash = 0x811c9dc5;
    const pieces = world.pieces;
    for (let i = 0; i < pieces.length; i++) {
        const p = pieces[i];
        // Round to 0.1 mm logical units to ignore harmless float rounding noise
        const qx = Math.round(p.x * 10) | 0;
        const qy = Math.round(p.y * 10) | 0;
        const flags = (p.active ? 1 : 0) | (p.pocketed ? 2 : 0) | ((p.pocketIndex + 1) << 2);
        hash ^= p.id & 0xff;
        hash = Math.imul(hash, 0x01000193);
        hash ^= qx & 0xffff;
        hash = Math.imul(hash, 0x01000193);
        hash ^= qy & 0xffff;
        hash = Math.imul(hash, 0x01000193);
        hash ^= flags & 0xff;
        hash = Math.imul(hash, 0x01000193);
    }
    return (hash >>> 0).toString(16).padStart(8, '0');
}
//# sourceMappingURL=protocol.js.map