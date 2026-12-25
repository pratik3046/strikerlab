import cors from 'cors';
import express from 'express';
import { createServer } from 'node:http';
import { Server } from 'socket.io';
import { SOCKET_EVENTS } from '../src/net/protocol';
import { RECONNECT_GRACE_MS, RoomManager } from './roomManager';
const PORT = Number(process.env.PORT) || 3001;
const NODE_ENV = process.env.NODE_ENV || 'development';
const SHOT_EXECUTE_LEAD_MS = 90;
const DEFAULT_DEV_ORIGINS = [
    'http://localhost:5173',
    'http://127.0.0.1:5173',
    'http://localhost:4173',
    'http://127.0.0.1:4173',
];
function parseAllowedOrigins() {
    const raw = process.env.CLIENT_ORIGIN;
    if (!raw || raw.trim().length === 0) {
        return DEFAULT_DEV_ORIGINS;
    }
    return raw
        .split(',')
        .map((origin) => origin.trim().replace(/\/+$/, ''))
        .filter((origin) => origin.length > 0);
}
const allowedOrigins = parseAllowedOrigins();
function isOriginAllowed(origin) {
    // Allow same-origin / non-browser requests (e.g. Render health checks, curl)
    if (!origin) {
        return true;
    }
    const normalized = origin.replace(/\/+$/, '');
    return allowedOrigins.includes(normalized);
}
const corsOptions = {
    origin(origin, callback) {
        if (isOriginAllowed(origin)) {
            callback(null, true);
            return;
        }
        callback(new Error(`CORS origin denied: ${origin ?? 'unknown'}`));
    },
    methods: ['GET', 'POST'],
    credentials: true,
};
const app = express();
app.disable('x-powered-by');
app.use(cors(corsOptions));
const httpServer = createServer(app);
const io = new Server(httpServer, {
    cors: {
        origin(origin, callback) {
            if (isOriginAllowed(origin)) {
                callback(null, true);
                return;
            }
            callback(new Error(`Socket.IO CORS origin denied: ${origin ?? 'unknown'}`));
        },
        methods: ['GET', 'POST'],
        credentials: true,
    },
    pingInterval: 10000,
    pingTimeout: 8000,
});
const rooms = new RoomManager();
app.get('/health', (_req, res) => {
    res.status(200).json({
        ok: true,
        env: NODE_ENV,
        rooms: rooms.roomCount,
        uptimeSec: Math.round(process.uptime()),
        timestamp: new Date().toISOString(),
    });
});
function broadcastTurnTimeout(roomCode) {
    const room = rooms.getRoom(roomCode);
    if (!room) {
        return;
    }
    rooms.startTurnTimer(room, (payload) => {
        io.to(roomCode).emit(SOCKET_EVENTS.TURN_TIMEOUT, payload);
        emitRoomStateToAll(roomCode);
    });
}
function emitRoomStateToAll(roomCode) {
    const room = rooms.getRoom(roomCode);
    if (!room) {
        return;
    }
    for (const seatRecord of room.seats) {
        if (!seatRecord || !seatRecord.socketId) {
            continue;
        }
        const target = io.sockets.sockets.get(seatRecord.socketId);
        if (target) {
            target.emit(SOCKET_EVENTS.ROOM_STATE, rooms.serializeForSeat(room, seatRecord.seat));
        }
    }
}
io.on('connection', (socket) => {
    socket.data.roomCode = null;
    socket.data.seat = null;
    socket.data.playerToken = null;
    socket.on(SOCKET_EVENTS.PING_PROBE, (sentAt, ack) => {
        if (typeof ack === 'function') {
            ack(sentAt);
        }
    });
    socket.on(SOCKET_EVENTS.ROOM_CREATE, (payload, ack) => {
        const { room, seat } = rooms.createRoom(payload.mode, socket.id, payload.preferredColor);
        socket.data.roomCode = room.code;
        socket.data.seat = seat.seat;
        socket.data.playerToken = seat.token;
        void socket.join(room.code);
        ack({ ok: true, state: rooms.serializeForSeat(room, seat.seat) });
    });
    socket.on(SOCKET_EVENTS.ROOM_JOIN, (payload, ack) => {
        const res = rooms.joinRoom(payload.roomCode, socket.id);
        if (!res.ok) {
            ack({ ok: false, error: res.error });
            return;
        }
        const { room, seat } = res;
        socket.data.roomCode = room.code;
        socket.data.seat = seat.seat;
        socket.data.playerToken = seat.token;
        void socket.join(room.code);
        ack({ ok: true, state: rooms.serializeForSeat(room, seat.seat) });
        broadcastTurnTimeout(room.code);
        emitRoomStateToAll(room.code);
    });
    socket.on(SOCKET_EVENTS.ROOM_RECONNECT, (payload, ack) => {
        const res = rooms.reconnectSeat(payload.roomCode, payload.playerToken, socket.id);
        if (!res.ok) {
            ack({ ok: false, error: res.error });
            return;
        }
        const { room, seat } = res;
        socket.data.roomCode = room.code;
        socket.data.seat = seat.seat;
        socket.data.playerToken = seat.token;
        void socket.join(room.code);
        ack({ ok: true, state: rooms.serializeForSeat(room, seat.seat) });
        socket.to(room.code).emit(SOCKET_EVENTS.OPPONENT_STATUS, {
            connected: true,
            graceSeconds: 0,
            forfeited: false,
        });
        emitRoomStateToAll(room.code);
    });
    socket.on(SOCKET_EVENTS.ROOM_LEAVE, (payload) => {
        const room = rooms.getRoom(payload.roomCode);
        if (!room) {
            return;
        }
        socket.to(room.code).emit(SOCKET_EVENTS.OPPONENT_STATUS, {
            connected: false,
            graceSeconds: 0,
            forfeited: true,
        });
        void socket.leave(room.code);
        rooms.deleteRoom(room.code);
        socket.data.roomCode = null;
        socket.data.seat = null;
        socket.data.playerToken = null;
    });
    socket.on(SOCKET_EVENTS.SHOT_PREVIEW, (payload) => {
        const room = rooms.getRoom(payload.roomCode);
        const seat = socket.data.seat;
        if (!room || seat === null || room.status !== 'playing' || room.activePlayer !== seat) {
            return;
        }
        socket.to(room.code).emit(SOCKET_EVENTS.SHOT_PREVIEW, payload);
    });
    socket.on(SOCKET_EVENTS.SHOT_COMMIT, (payload) => {
        const room = rooms.getRoom(payload.roomCode);
        const seat = socket.data.seat;
        if (!room || seat === null) {
            return;
        }
        const validated = rooms.validateShot(room, seat, payload);
        if (!validated.ok) {
            socket.emit(SOCKET_EVENTS.ROOM_ERROR, 'Shot rejected: not your turn or invalid vector.');
            return;
        }
        const committedTurnId = rooms.advanceTurnAfterCommit(room, {
            player: seat,
            strikerX: validated.normalized.strikerX,
            angle: validated.normalized.angle,
            power: validated.normalized.power,
        });
        io.to(room.code).emit(SOCKET_EVENTS.SHOT_EXECUTE, {
            turnId: committedTurnId,
            player: seat,
            strikerX: validated.normalized.strikerX,
            angle: validated.normalized.angle,
            power: validated.normalized.power,
            executeAt: Date.now() + SHOT_EXECUTE_LEAD_MS,
        });
    });
    socket.on(SOCKET_EVENTS.TURN_CHECKSUM, (payload) => {
        const room = rooms.getRoom(payload.roomCode);
        const seat = socket.data.seat;
        if (!room || seat === null) {
            return;
        }
        const { desync, bothReported } = rooms.recordChecksum(room, seat, payload);
        if (bothReported) {
            if (desync) {
                io.to(room.code).emit(SOCKET_EVENTS.TURN_DESYNC, {
                    turnId: payload.turnId,
                    message: 'Board checksum mismatch detected between peers.',
                });
            }
            if (room.status === 'playing') {
                broadcastTurnTimeout(room.code);
            }
            else {
                rooms.clearTurnTimer(room);
            }
            emitRoomStateToAll(room.code);
        }
    });
    socket.on(SOCKET_EVENTS.REMATCH_REQUEST, (payload) => {
        const room = rooms.getRoom(payload.roomCode);
        const seat = socket.data.seat;
        if (!room || seat === null) {
            return;
        }
        const startNow = rooms.requestRematch(room, seat);
        if (startNow) {
            broadcastTurnTimeout(room.code);
            for (const seatRecord of room.seats) {
                if (!seatRecord || !seatRecord.socketId) {
                    continue;
                }
                const target = io.sockets.sockets.get(seatRecord.socketId);
                if (target) {
                    target.emit(SOCKET_EVENTS.REMATCH_START, rooms.serializeForSeat(room, seatRecord.seat));
                }
            }
        }
        else {
            emitRoomStateToAll(room.code);
        }
    });
    socket.on('disconnect', () => {
        const roomCode = socket.data.roomCode;
        const seat = socket.data.seat;
        if (!roomCode || seat === null) {
            return;
        }
        const room = rooms.getRoom(roomCode);
        if (!room) {
            return;
        }
        const currentSeat = room.seats[seat];
        if (!currentSeat || currentSeat.socketId !== socket.id) {
            return;
        }
        socket.to(room.code).emit(SOCKET_EVENTS.OPPONENT_STATUS, {
            connected: false,
            graceSeconds: Math.round(RECONNECT_GRACE_MS / 1000),
            forfeited: false,
        });
        rooms.markDisconnected(room, seat, () => {
            const stillThere = rooms.getRoom(roomCode);
            if (!stillThere) {
                return;
            }
            io.to(roomCode).emit(SOCKET_EVENTS.OPPONENT_STATUS, {
                connected: false,
                graceSeconds: 0,
                forfeited: true,
            });
            rooms.deleteRoom(roomCode);
        });
    });
});
let shuttingDown = false;
function gracefulShutdown(signal) {
    if (shuttingDown) {
        return;
    }
    shuttingDown = true;
    console.log(`[strikerlab] Received ${signal} — shutting down gracefully…`);
    const forceTimer = setTimeout(() => {
        console.error('[strikerlab] Shutdown timed out — forcing exit.');
        process.exit(1);
    }, 10_000);
    forceTimer.unref();
    io.close(() => {
        httpServer.close((err) => {
            clearTimeout(forceTimer);
            if (err) {
                console.error('[strikerlab] HTTP server close error:', err);
                process.exit(1);
            }
            console.log('[strikerlab] Shutdown complete.');
            process.exit(0);
        });
    });
}
process.on('SIGINT', () => gracefulShutdown('SIGINT'));
process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
httpServer.listen(PORT, () => {
    console.log(`[strikerlab] Server (${NODE_ENV}) listening on port ${PORT} · CORS allowlist: ${allowedOrigins.join(', ')}`);
});
//# sourceMappingURL=index.js.map