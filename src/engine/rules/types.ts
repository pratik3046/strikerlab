import type { CoinColor, GameMode, PieceKind, PlayerIndex } from '../types';

export type QueenStatus =
  | 'none'
  | 'board'
  | 'pending-p0'
  | 'pending-p1'
  | 'covered-p0'
  | 'covered-p1';

export type RuleEventKind =
  | 'pocket'
  | 'queen-pocket'
  | 'queen-covered'
  | 'queen-returned'
  | 'foul'
  | 'due'
  | 'bonus-turn'
  | 'turn-switch'
  | 'match-end';

export interface RuleEvent {
  kind: RuleEventKind;
  message: string;
  player: PlayerIndex;
}

export interface RuleState {
  mode: GameMode;
  activePlayer: PlayerIndex;
  playerColors: [CoinColor, CoinColor];
  scores: [number, number];
  pocketedByPlayer: [number, number];
  targetScore: number;
  dueCoins: [number, number];
  queenStatus: QueenStatus;
  winner: PlayerIndex | null;
  matchOver: boolean;
  lastMessage: string;
}

export interface TurnSummary {
  pocketedKinds: PieceKind[];
  strikerPocketed: boolean;
}

export interface RespawnRequest {
  kind: 'white' | 'black' | 'queen';
}

export interface RemainingCounts {
  white: number;
  black: number;
  queen: number;
}

export interface TurnOutcome {
  nextPlayer: PlayerIndex;
  bonusTurn: boolean;
  events: RuleEvent[];
  respawns: RespawnRequest[];
  matchOver: boolean;
  winner: PlayerIndex | null;
}

export interface RuleEngine {
  readonly mode: GameMode;
  createInitialState(preferredColor?: CoinColor): RuleState;
  resolveTurn(
    state: RuleState,
    summary: TurnSummary,
    remainingCounts: RemainingCounts,
  ): TurnOutcome;
  getTargetKinds(state: RuleState, player: PlayerIndex): PieceKind[];
}
