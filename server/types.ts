import type { CoinColor, GameMode, PlayerIndex } from '../src/engine/types';
import type {
  AimPreviewPayload,
  OpponentStatusPayload,
  RoomStatePayload,
  ShotCommitPayload,
  ShotExecutePayload,
  TurnChecksumPayload,
  TurnTimeoutPayload,
} from '../src/net/protocol';

export interface CreateRoomPayload {
  mode: GameMode;
  preferredColor?: CoinColor;
}

export interface JoinRoomPayload {
  roomCode: string;
}

export interface ReconnectRoomPayload {
  roomCode: string;
  playerToken: string;
}

export interface RoomCodePayload {
  roomCode: string;
}

export interface RoomAckError {
  ok: false;
  error: string;
}

export interface RoomAckOk {
  ok: true;
  state: RoomStatePayload;
}

export type RoomAck = RoomAckOk | RoomAckError;

export interface ClientToServerEvents {
  'room:create': (payload: CreateRoomPayload, ack: (res: RoomAck) => void) => void;
  'room:join': (payload: JoinRoomPayload, ack: (res: RoomAck) => void) => void;
  'room:reconnect': (payload: ReconnectRoomPayload, ack: (res: RoomAck) => void) => void;
  'room:leave': (payload: RoomCodePayload) => void;
  'shot:preview': (payload: AimPreviewPayload) => void;
  'shot:commit': (payload: ShotCommitPayload) => void;
  'turn:checksum': (payload: TurnChecksumPayload) => void;
  'rematch:request': (payload: RoomCodePayload) => void;
  'ping:probe': (sentAt: number, ack: (echoedAt: number) => void) => void;
}

export interface ServerToClientEvents {
  'room:state': (payload: RoomStatePayload) => void;
  'room:error': (message: string) => void;
  'room:opponent-status': (payload: OpponentStatusPayload) => void;
  'shot:preview': (payload: AimPreviewPayload) => void;
  'shot:execute': (payload: ShotExecutePayload) => void;
  'turn:desync': (payload: { turnId: number; message: string }) => void;
  'turn:timeout': (payload: TurnTimeoutPayload) => void;
  'rematch:start': (payload: RoomStatePayload) => void;
}

export interface InterServerEvents {
  ping: () => void;
}

export interface SocketData {
  roomCode: string | null;
  seat: PlayerIndex | null;
  playerToken: string | null;
}
