import { randomBytes } from 'node:crypto';
import { STRIKER_MAX_X, STRIKER_MIN_X } from '../src/engine/constants';
import { getRuleEngine } from '../src/engine/rules/resolver';
import type { CoinColor, GameMode, PlayerIndex } from '../src/engine/types';
import {
  TURN_TIME_LIMIT_MS,
  type RoomStatePayload,
  type ShotCommitPayload,
  type TurnChecksumPayload,
  type TurnTimeoutPayload,
} from '../src/net/protocol';

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const CODE_LENGTH = 6;
export const RECONNECT_GRACE_MS = 30_000;
const SHOT_LATE_GRACE_MS = 500;
const EMPTY_ROOM_TTL_MS = 10 * 60_000;

export interface SeatRecord {
  seat: PlayerIndex;
  token: string;
  socketId: string | null;
  connected: boolean;
  disconnectedAt: number | null;
  rematchReady: boolean;
  graceTimer: ReturnType<typeof setTimeout> | null;
}

export interface TurnChecksumEntry {
  p0?: TurnChecksumPayload;
  p1?: TurnChecksumPayload;
}

export interface RoomRecord {
  code: string;
  mode: GameMode;
  player0Color: CoinColor;
  status: 'waiting' | 'playing' | 'ended';
  turnId: number;
  activePlayer: PlayerIndex;
  turnEndsAt: number | null;
  turnTimer: ReturnType<typeof setTimeout> | null;
  seats: [SeatRecord, SeatRecord | null];
  checksums: Map<number, TurnChecksumEntry>;
  createdAt: number;
  lastActivityAt: number;
}

function generateRoomCode(existing: Map<string, RoomRecord>): string {
  for (let attempt = 0; attempt < 20; attempt++) {
    let code = '';
    const bytes = randomBytes(CODE_LENGTH);
    for (let i = 0; i < CODE_LENGTH; i++) {
      code += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
    }
    if (!existing.has(code)) {
      return code;
    }
  }
  return randomBytes(3).toString('hex').toUpperCase();
}

function createSeat(seat: PlayerIndex, socketId: string): SeatRecord {
  return {
    seat,
    token: randomBytes(16).toString('hex'),
    socketId,
    connected: true,
    disconnectedAt: null,
    rematchReady: false,
    graceTimer: null,
  };
}

export class RoomManager {
  private readonly rooms = new Map<string, RoomRecord>();

  public get roomCount(): number {
    return this.rooms.size;
  }

  public getRoom(code: string): RoomRecord | undefined {
    return this.rooms.get(code.trim().toUpperCase());
  }

  public createRoom(
    mode: GameMode,
    socketId: string,
    preferredColor: CoinColor = 'white',
  ): { room: RoomRecord; seat: SeatRecord } {
    this.cleanupStaleRooms();
    const safeMode: GameMode =
      mode === 'freestyle' ? 'freestyle' : mode === 'disc-pool' ? 'disc-pool' : 'carrom';
    const safeColor: CoinColor = preferredColor === 'black' ? 'black' : 'white';
    const code = generateRoomCode(this.rooms);
    const ruleEngine = getRuleEngine(safeMode);
    const initialRules = ruleEngine.createInitialState(safeColor);

    const host = createSeat(0, socketId);
    const room: RoomRecord = {
      code,
      mode: safeMode,
      player0Color: safeColor,
      status: 'waiting',
      turnId: 0,
      activePlayer: initialRules.activePlayer,
      turnEndsAt: null,
      turnTimer: null,
      seats: [host, null],
      checksums: new Map(),
      createdAt: Date.now(),
      lastActivityAt: Date.now(),
    };
    this.rooms.set(code, room);
    return { room, seat: host };
  }

  public joinRoom(
    rawCode: string,
    socketId: string,
  ): { ok: true; room: RoomRecord; seat: SeatRecord } | { ok: false; error: string } {
    const room = this.getRoom(rawCode);
    if (!room) {
      return { ok: false, error: 'Room not found. Check the 6-character code.' };
    }
    if (room.seats[1] !== null) {
      return { ok: false, error: 'Room is already full.' };
    }

    const guest = createSeat(1, socketId);
    room.seats[1] = guest;
    room.status = 'playing';
    room.lastActivityAt = Date.now();
    return { ok: true, room, seat: guest };
  }

  public reconnectSeat(
    rawCode: string,
    token: string,
    socketId: string,
  ): { ok: true; room: RoomRecord; seat: SeatRecord } | { ok: false; error: string } {
    const room = this.getRoom(rawCode);
    if (!room) {
      return { ok: false, error: 'Room expired or no longer exists.' };
    }

    const match = room.seats.find((s) => s !== null && s.token === token) ?? null;
    if (!match) {
      return { ok: false, error: 'Invalid reconnection token.' };
    }

    if (match.graceTimer) {
      clearTimeout(match.graceTimer);
      match.graceTimer = null;
    }

    match.socketId = socketId;
    match.connected = true;
    match.disconnectedAt = null;
    room.lastActivityAt = Date.now();
    return { ok: true, room, seat: match };
  }

  public validateShot(
    room: RoomRecord,
    seat: PlayerIndex,
    payload: ShotCommitPayload,
  ): { ok: true; normalized: { strikerX: number; angle: number; power: number } } | { ok: false } {
    if (room.status !== 'playing') {
      return { ok: false };
    }
    if (room.activePlayer !== seat) {
      return { ok: false };
    }
    if (payload.turnId !== room.turnId) {
      return { ok: false };
    }
    if (
      !Number.isFinite(payload.strikerX) ||
      !Number.isFinite(payload.angle) ||
      !Number.isFinite(payload.power)
    ) {
      return { ok: false };
    }
    if (
      room.turnEndsAt !== null &&
      Date.now() > room.turnEndsAt + SHOT_LATE_GRACE_MS
    ) {
      return { ok: false };
    }
    if (payload.power < 0.05 || payload.power > 1.01) {
      return { ok: false };
    }

    const strikerX = Math.max(STRIKER_MIN_X, Math.min(STRIKER_MAX_X, payload.strikerX));
    const power = Math.max(0.06, Math.min(1, payload.power));
    room.lastActivityAt = Date.now();

    return { ok: true, normalized: { strikerX, angle: payload.angle, power } };
  }

  public clearTurnTimer(room: RoomRecord): void {
    if (room.turnTimer) {
      clearTimeout(room.turnTimer);
      room.turnTimer = null;
    }
    room.turnEndsAt = null;
  }

  public startTurnTimer(
    room: RoomRecord,
    onTimeout: (payload: TurnTimeoutPayload) => void,
  ): void {
    this.clearTurnTimer(room);
    if (room.status !== 'playing') {
      return;
    }
    const deadline = Date.now() + TURN_TIME_LIMIT_MS;
    room.turnEndsAt = deadline;
    const expectedTurnId = room.turnId;

    room.turnTimer = setTimeout(() => {
      room.turnTimer = null;
      if (room.status !== 'playing' || room.turnId !== expectedTurnId) {
        return;
      }
      const timedOutPlayer = room.activePlayer;
      const nextPlayer: PlayerIndex = timedOutPlayer === 0 ? 1 : 0;
      room.activePlayer = nextPlayer;
      room.turnId += 1;
      const nextDeadline = Date.now() + TURN_TIME_LIMIT_MS;
      room.turnEndsAt = nextDeadline;
      room.lastActivityAt = Date.now();

      onTimeout({
        turnId: room.turnId,
        timedOutPlayer,
        nextPlayer,
        turnEndsAt: nextDeadline,
      });

      this.startTurnTimer(room, onTimeout);
    }, TURN_TIME_LIMIT_MS + SHOT_LATE_GRACE_MS);
  }

  public advanceTurnAfterCommit(room: RoomRecord): number {
    this.clearTurnTimer(room);
    const committedTurnId = room.turnId;
    room.turnId += 1;
    room.lastActivityAt = Date.now();
    return committedTurnId;
  }

  public recordChecksum(
    room: RoomRecord,
    seat: PlayerIndex,
    payload: TurnChecksumPayload,
  ): { desync: boolean; bothReported: boolean } {
    let entry = room.checksums.get(payload.turnId);
    if (!entry) {
      entry = {};
      room.checksums.set(payload.turnId, entry);
    }

    if (seat === 0) {
      entry.p0 = payload;
    } else {
      entry.p1 = payload;
    }

    room.lastActivityAt = Date.now();

    if (entry.p0 && entry.p1) {
      const desync =
        entry.p0.checksum !== entry.p1.checksum ||
        entry.p0.activePlayer !== entry.p1.activePlayer ||
        entry.p0.scores[0] !== entry.p1.scores[0] ||
        entry.p0.scores[1] !== entry.p1.scores[1];

      // Authoritatively advance activePlayer when both clients agree
      room.activePlayer = entry.p0.activePlayer;
      if (entry.p0.matchOver || entry.p1.matchOver) {
        room.status = 'ended';
      }
      room.checksums.delete(payload.turnId);
      return { desync, bothReported: true };
    }

    return { desync: false, bothReported: false };
  }

  public requestRematch(room: RoomRecord, seat: PlayerIndex): boolean {
    const target = room.seats[seat];
    const other = room.seats[seat === 0 ? 1 : 0];
    if (!target) {
      return false;
    }
    target.rematchReady = true;
    room.lastActivityAt = Date.now();

    if (other && other.connected && other.rematchReady) {
      // Mutual rematch accepted — reset room state cleanly
      target.rematchReady = false;
      other.rematchReady = false;
      room.status = 'playing';
      room.turnId = 0;
      room.activePlayer = 0;
      room.checksums.clear();
      return true;
    }
    return false;
  }

  public markDisconnected(
    room: RoomRecord,
    seat: PlayerIndex,
    onGraceExpired: () => void,
  ): void {
    const target = room.seats[seat];
    if (!target) {
      return;
    }
    target.connected = false;
    target.socketId = null;
    target.disconnectedAt = Date.now();
    target.rematchReady = false;

    if (target.graceTimer) {
      clearTimeout(target.graceTimer);
    }
    target.graceTimer = setTimeout(() => {
      target.graceTimer = null;
      onGraceExpired();
    }, RECONNECT_GRACE_MS);
  }

  public deleteRoom(code: string): void {
    const room = this.rooms.get(code);
    if (!room) {
      return;
    }
    this.clearTurnTimer(room);
    for (const s of room.seats) {
      if (s?.graceTimer) {
        clearTimeout(s.graceTimer);
        s.graceTimer = null;
      }
    }
    this.rooms.delete(code);
  }

  public serializeForSeat(room: RoomRecord, seat: PlayerIndex): RoomStatePayload {
    const me = room.seats[seat];
    return {
      roomCode: room.code,
      mode: room.mode,
      status: room.status,
      yourSeat: seat,
      player0Color: room.player0Color,
      playerToken: me ? me.token : '',
      turnId: room.turnId,
      activePlayer: room.activePlayer,
      turnEndsAt: room.turnEndsAt,
      seats: [
        {
          seat: 0,
          connected: room.seats[0]?.connected ?? false,
          rematchReady: room.seats[0]?.rematchReady ?? false,
        },
        {
          seat: 1,
          connected: room.seats[1]?.connected ?? false,
          rematchReady: room.seats[1]?.rematchReady ?? false,
        },
      ],
    };
  }

  private cleanupStaleRooms(): void {
    const now = Date.now();
    for (const [code, room] of this.rooms) {
      const noneConnected =
        (!room.seats[0] || !room.seats[0].connected) &&
        (!room.seats[1] || !room.seats[1].connected);
      if (noneConnected && now - room.lastActivityAt > EMPTY_ROOM_TTL_MS) {
        this.deleteRoom(code);
      }
    }
  }
}
