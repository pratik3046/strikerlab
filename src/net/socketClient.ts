/// <reference types="vite/client" />
import { io, type Socket } from 'socket.io-client';
import type { CoinColor, GameMode } from '../engine/types';
import {
  SOCKET_EVENTS,
  type AimPreviewPayload,
  type OnlineSessionRecord,
  type OpponentStatusPayload,
  type RoomStatePayload,
  type ShotCommitPayload,
  type ShotExecutePayload,
  type TurnChecksumPayload,
  type TurnTimeoutPayload,
} from './protocol';

function resolveServerUrl(): string | undefined {
  const raw = import.meta.env.VITE_SERVER_URL;
  if (typeof raw === 'string' && raw.trim().length > 0) {
    return raw.trim().replace(/\/+$/, '');
  }
  // Undefined uses same-origin (proxied to localhost:3001 in Vite dev)
  return undefined;
}

const SESSION_STORAGE_KEY = 'strikerlab_online_session_v1';

interface RoomAckOk {
  ok: true;
  state: RoomStatePayload;
}

interface RoomAckError {
  ok: false;
  error: string;
}

type RoomAck = RoomAckOk | RoomAckError;

export interface SocketClientCallbacks {
  onConnect: () => void;
  onDisconnect: () => void;
  onRoomState: (state: RoomStatePayload) => void;
  onRoomError: (message: string) => void;
  onOpponentStatus: (status: OpponentStatusPayload) => void;
  onShotPreview: (payload: AimPreviewPayload) => void;
  onShotExecute: (payload: ShotExecutePayload) => void;
  onTurnDesync: (payload: { turnId: number; message: string }) => void;
  onTurnTimeout: (payload: TurnTimeoutPayload) => void;
  onRematchStart: (state: RoomStatePayload) => void;
  onPingUpdate: (rttMs: number) => void;
}

/**
 * Typed Socket.IO client wrapper with real RTT ping probing, throttled aim previews,
 * and sessionStorage-backed reconnection tokens.
 */
export class SocketClient {
  private socket: Socket | null = null;
  private callbacks: SocketClientCallbacks;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private lastPreviewSentMs = 0;

  constructor(callbacks: SocketClientCallbacks) {
    this.callbacks = callbacks;
  }

  public isConnected(): boolean {
    return this.socket !== null && this.socket.connected;
  }

  public connect(): Socket {
    if (this.socket) {
      return this.socket;
    }

    const serverUrl = resolveServerUrl();
    const socket = io(serverUrl, {
      path: '/socket.io',
      transports: ['websocket', 'polling'],
      withCredentials: true,
      reconnection: true,
      reconnectionAttempts: 12,
      reconnectionDelay: 600,
      reconnectionDelayMax: 6000,
      randomizationFactor: 0.4,
      timeout: 10000,
    });

    socket.on('connect', () => {
      this.startPingLoop();
      this.callbacks.onConnect();
    });

    socket.on('disconnect', () => {
      this.stopPingLoop();
      this.callbacks.onDisconnect();
    });

    socket.on(SOCKET_EVENTS.ROOM_STATE, (state: RoomStatePayload) => {
      this.saveSession({
        roomCode: state.roomCode,
        playerToken: state.playerToken,
        mode: state.mode,
      });
      this.callbacks.onRoomState(state);
    });

    socket.on(SOCKET_EVENTS.ROOM_ERROR, (message: string) => {
      this.callbacks.onRoomError(message);
    });

    socket.on(SOCKET_EVENTS.OPPONENT_STATUS, (status: OpponentStatusPayload) => {
      this.callbacks.onOpponentStatus(status);
    });

    socket.on(SOCKET_EVENTS.SHOT_PREVIEW, (payload: AimPreviewPayload) => {
      this.callbacks.onShotPreview(payload);
    });

    socket.on(SOCKET_EVENTS.SHOT_EXECUTE, (payload: ShotExecutePayload) => {
      this.callbacks.onShotExecute(payload);
    });

    socket.on(SOCKET_EVENTS.TURN_DESYNC, (payload: { turnId: number; message: string }) => {
      this.callbacks.onTurnDesync(payload);
    });

    socket.on(SOCKET_EVENTS.TURN_TIMEOUT, (payload: TurnTimeoutPayload) => {
      this.callbacks.onTurnTimeout(payload);
    });

    socket.on(SOCKET_EVENTS.REMATCH_START, (state: RoomStatePayload) => {
      this.saveSession({
        roomCode: state.roomCode,
        playerToken: state.playerToken,
        mode: state.mode,
      });
      this.callbacks.onRematchStart(state);
    });

    this.socket = socket;
    return socket;
  }

  public disconnect(): void {
    this.stopPingLoop();
    if (this.socket) {
      this.socket.removeAllListeners();
      this.socket.disconnect();
      this.socket = null;
    }
  }

  public createRoom(mode: GameMode, preferredColor: CoinColor = 'white'): Promise<RoomAck> {
    const socket = this.connect();
    return new Promise((resolve) => {
      socket.emit(SOCKET_EVENTS.ROOM_CREATE, { mode, preferredColor }, (res: RoomAck) => {
        if (res.ok) {
          this.saveSession({
            roomCode: res.state.roomCode,
            playerToken: res.state.playerToken,
            mode: res.state.mode,
          });
        }
        resolve(res);
      });
    });
  }

  public joinRoom(roomCode: string): Promise<RoomAck> {
    const socket = this.connect();
    return new Promise((resolve) => {
      socket.emit(
        SOCKET_EVENTS.ROOM_JOIN,
        { roomCode: roomCode.trim().toUpperCase() },
        (res: RoomAck) => {
          if (res.ok) {
            this.saveSession({
              roomCode: res.state.roomCode,
              playerToken: res.state.playerToken,
              mode: res.state.mode,
            });
          }
          resolve(res);
        },
      );
    });
  }

  public reconnectRoom(roomCode: string, playerToken: string): Promise<RoomAck> {
    const socket = this.connect();
    return new Promise((resolve) => {
      socket.emit(
        SOCKET_EVENTS.ROOM_RECONNECT,
        { roomCode: roomCode.trim().toUpperCase(), playerToken },
        (res: RoomAck) => {
          if (res.ok) {
            this.saveSession({
              roomCode: res.state.roomCode,
              playerToken: res.state.playerToken,
              mode: res.state.mode,
            });
          } else {
            this.clearSession();
          }
          resolve(res);
        },
      );
    });
  }

  public leaveRoom(roomCode: string): void {
    this.clearSession();
    if (this.socket && this.socket.connected) {
      this.socket.emit(SOCKET_EVENTS.ROOM_LEAVE, { roomCode });
    }
  }

  public sendAimPreview(payload: AimPreviewPayload, force = false): void {
    if (!this.socket || !this.socket.connected) {
      return;
    }
    const now = performance.now();
    // Throttle preview packets to ~14 Hz (70 ms) to keep bandwidth ultra-low
    if (!force && now - this.lastPreviewSentMs < 70) {
      return;
    }
    this.lastPreviewSentMs = now;
    this.socket.emit(SOCKET_EVENTS.SHOT_PREVIEW, payload);
  }

  public sendShotCommit(payload: ShotCommitPayload): void {
    if (!this.socket || !this.socket.connected) {
      return;
    }
    this.socket.emit(SOCKET_EVENTS.SHOT_COMMIT, payload);
  }

  public sendTurnChecksum(payload: TurnChecksumPayload): void {
    if (!this.socket || !this.socket.connected) {
      return;
    }
    this.socket.emit(SOCKET_EVENTS.TURN_CHECKSUM, payload);
  }

  public requestRematch(roomCode: string): void {
    if (!this.socket || !this.socket.connected) {
      return;
    }
    this.socket.emit(SOCKET_EVENTS.REMATCH_REQUEST, { roomCode });
  }

  public getSavedSession(): OnlineSessionRecord | null {
    try {
      const raw = sessionStorage.getItem(SESSION_STORAGE_KEY);
      if (!raw) {
        return null;
      }
      const parsed = JSON.parse(raw) as Partial<OnlineSessionRecord>;
      if (
        typeof parsed.roomCode === 'string' &&
        typeof parsed.playerToken === 'string' &&
        (parsed.mode === 'carrom' || parsed.mode === 'freestyle' || parsed.mode === 'disc-pool')
      ) {
        return {
          roomCode: parsed.roomCode,
          playerToken: parsed.playerToken,
          mode: parsed.mode,
        };
      }
      return null;
    } catch {
      return null;
    }
  }

  public saveSession(record: OnlineSessionRecord): void {
    try {
      sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(record));
    } catch {
      // Ignore storage quota errors
    }
  }

  public clearSession(): void {
    try {
      sessionStorage.removeItem(SESSION_STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
  }

  private startPingLoop(): void {
    this.stopPingLoop();
    const probe = () => {
      if (!this.socket || !this.socket.connected) {
        return;
      }
      const sentAt = performance.now();
      this.socket.emit(SOCKET_EVENTS.PING_PROBE, sentAt, (echoedAt: number) => {
        const rtt = Math.max(0, Math.round(performance.now() - echoedAt));
        this.callbacks.onPingUpdate(rtt);
      });
    };
    probe();
    this.pingTimer = setInterval(probe, 3000);
  }

  private stopPingLoop(): void {
    if (this.pingTimer !== null) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }
}
