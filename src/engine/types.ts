export type GameMode = 'carrom' | 'freestyle' | 'disc-pool';

export type PlayType = 'vs-ai' | 'local-2p';

export type AiDifficulty = 'easy' | 'medium' | 'hard';

export type PlayerIndex = 0 | 1;

export type CoinColor = 'white' | 'black';

export interface MatchConfig {
  mode: GameMode;
  playType: PlayType;
  aiDifficulty: AiDifficulty;
  preferredColor: CoinColor;
}

export type PieceKind = 'white' | 'black' | 'queen' | 'striker';

export type PocketIndex = 0 | 1 | 2 | 3;

export interface Vec2 {
  x: number;
  y: number;
}

export interface PocketDef {
  readonly index: PocketIndex;
  readonly x: number;
  readonly y: number;
  readonly radius: number;
}

export interface Piece {
  readonly id: number;
  readonly kind: PieceKind;
  readonly radius: number;
  readonly mass: number;
  readonly invMass: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  omega: number;
  active: boolean;
  pocketed: boolean;
  pocketIndex: PocketIndex | -1;
}

export interface PhysicsParams {
  friction: number;
  linearDamping: number;
  pieceRestitution: number;
  railRestitution: number;
  pieceTangentFriction: number;
  railTangentFriction: number;
  pocketCaptureFactor: number;
  maxLaunchSpeed: number;
  sleepSpeed: number;
  pocketRimMaxSpeed: number;
}

export interface ShotEvent {
  type: 'piece-hit' | 'rail-hit' | 'pocket';
  pieceId: number;
  otherId: number;
  speed: number;
  pocketIndex: PocketIndex | -1;
}

export interface WorldState {
  mode: GameMode;
  pieces: Piece[];
  strikerId: number;
  tick: number;
  allSleeping: boolean;
  pocketedCount: number;
  lastShotSpeed: number;
  eventBuffer: ShotEvent[];
  eventCount: number;
}
