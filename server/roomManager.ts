import { randomBytes } from 'node:crypto';
import {
  BASELINE_CENTER_OFFSET,
  BOARD_HALF,
  DEFAULT_PHYSICS_PARAMS,
  FIXED_DT,
  STRIKER_BASELINE_Y,
  STRIKER_MAX_X,
  STRIKER_MIN_X,
  STRIKER_RADIUS,
} from '../src/engine/constants';
import { createInitialWorld, getStriker, launchStriker, stepPhysics } from '../src/engine/physics';
import { getRuleEngine } from '../src/engine/rules/resolver';
import type { RuleState } from '../src/engine/rules/types';
import { isStrikerBlocked, resolveLegalStrikerX } from '../src/engine/strikerPlacement';
import type { CoinColor, GameMode, Piece, PieceKind, PlayerIndex, WorldState } from '../src/engine/types';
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
  world: WorldState;
  ruleState: RuleState;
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
    const world = createInitialWorld(safeMode);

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
      world,
      ruleState: initialRules,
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
    if (payload.strikerX < STRIKER_MIN_X || payload.strikerX > STRIKER_MAX_X) {
      return { ok: false };
    }

    const baselineY = seat === 0 ? STRIKER_BASELINE_Y : BASELINE_CENTER_OFFSET;
    if (isStrikerBlocked(room.world.pieces, payload.strikerX, baselineY, STRIKER_RADIUS)) {
      return { ok: false };
    }

    const strikerX = payload.strikerX;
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

  public advanceTurnAfterCommit(
    room: RoomRecord,
    committed?: { player: PlayerIndex; strikerX: number; angle: number; power: number },
  ): number {
    this.clearTurnTimer(room);
    const committedTurnId = room.turnId;
    room.turnId += 1;
    room.lastActivityAt = Date.now();
    if (committed) {
      this.simulateShotOnServer(
        room,
        committed.player,
        committed.strikerX,
        committed.angle,
        committed.power,
      );
    }
    return committedTurnId;
  }

  private simulateShotOnServer(
    room: RoomRecord,
    player: PlayerIndex,
    strikerX: number,
    angle: number,
    power: number,
  ): void {
    const world = room.world;
    const striker = getStriker(world);
    const baselineY = player === 0 ? STRIKER_BASELINE_Y : BASELINE_CENTER_OFFSET;
    striker.x = strikerX;
    striker.y = baselineY;
    striker.vx = 0;
    striker.vy = 0;
    striker.omega = 0;
    striker.active = true;
    striker.pocketed = false;
    striker.pocketIndex = -1;

    const speed = Math.pow(power, 1.15) * DEFAULT_PHYSICS_PARAMS.maxLaunchSpeed;
    launchStriker(world, Math.cos(angle) * speed, Math.sin(angle) * speed);

    const pocketedKinds: PieceKind[] = [];
    let strikerPocketed = false;
    const maxTicks = 120 * 15;

    for (let t = 0; t < maxTicks && !world.allSleeping; t++) {
      stepPhysics(world, FIXED_DT, DEFAULT_PHYSICS_PARAMS);
      for (let i = 0; i < world.eventCount; i++) {
        const ev = world.eventBuffer[i];
        if (ev.type === 'pocket') {
          if (ev.pieceId === world.strikerId) {
            strikerPocketed = true;
          } else {
            const p = world.pieces[ev.pieceId];
            if (p) pocketedKinds.push(p.kind);
          }
        }
      }
    }

    let white = 0;
    let black = 0;
    let queen = 0;
    for (let i = 0; i < world.pieces.length; i++) {
      const p = world.pieces[i];
      if (!p.active || p.pocketed || p.id === world.strikerId) continue;
      if (p.kind === 'white') white += 1;
      else if (p.kind === 'black') black += 1;
      else if (p.kind === 'queen') queen += 1;
    }

    const ruleEngine = getRuleEngine(room.mode);
    const outcome = ruleEngine.resolveTurn(
      room.ruleState,
      { pocketedKinds, strikerPocketed },
      { white, black, queen },
    );

    for (const resp of outcome.respawns) {
      this.respawnCoinNearCenter(world, resp.kind);
    }

    const nextBaselineY = outcome.nextPlayer === 0 ? STRIKER_BASELINE_Y : BASELINE_CENTER_OFFSET;
    striker.x = resolveLegalStrikerX(
      world.pieces,
      BOARD_HALF,
      nextBaselineY,
      STRIKER_RADIUS,
      STRIKER_MIN_X,
      STRIKER_MAX_X,
    ).x;
    striker.y = nextBaselineY;
    striker.vx = 0;
    striker.vy = 0;
    striker.omega = 0;
    striker.active = true;
    striker.pocketed = false;
    striker.pocketIndex = -1;
    world.allSleeping = true;
  }

  private respawnCoinNearCenter(world: WorldState, kind: 'white' | 'black' | 'queen'): void {
    let target: Piece | null = null;
    for (let i = 0; i < world.pieces.length; i++) {
      const p = world.pieces[i];
      if (p.kind === kind && p.pocketed) {
        target = p;
        break;
      }
    }
    if (!target) return;

    const isClear = (x: number, y: number): boolean => {
      for (let i = 0; i < world.pieces.length; i++) {
        const p = world.pieces[i];
        if (p.id === target!.id || !p.active || p.pocketed) continue;
        const minDist = target!.radius + p.radius + 1;
        const dx = x - p.x;
        const dy = y - p.y;
        if (dx * dx + dy * dy < minDist * minDist) return false;
      }
      return true;
    };

    let placeX = BOARD_HALF;
    let placeY = BOARD_HALF;
    if (!isClear(placeX, placeY)) {
      let found = false;
      for (let dist = 10; dist <= 240 && !found; dist += 10) {
        const steps = Math.max(8, Math.round((Math.PI * 2 * dist) / 14));
        for (let s = 0; s < steps; s++) {
          const angle = (s * Math.PI * 2) / steps;
          const cx = BOARD_HALF + Math.cos(angle) * dist;
          const cy = BOARD_HALF + Math.sin(angle) * dist;
          if (isClear(cx, cy)) {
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
      room.world = createInitialWorld(room.mode);
      room.ruleState = getRuleEngine(room.mode).createInitialState(room.player0Color);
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
