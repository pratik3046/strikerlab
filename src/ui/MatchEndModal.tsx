import type { QueenStatus } from '../engine/rules/types';
import type { CoinColor, GameMode, PlayerIndex, PlayType } from '../engine/types';
import type { OnlineLobbyState } from '../game/GameController';

interface MatchEndModalProps {
  mode: GameMode;
  playType: PlayType;
  playerColors: [CoinColor, CoinColor];
  winner: PlayerIndex | null;
  scores: [number, number];
  queenStatus: QueenStatus;
  online: OnlineLobbyState;
  onRematch: () => void;
  onMainMenu: () => void;
}

export default function MatchEndModal({
  mode,
  playType,
  playerColors,
  winner,
  scores,
  queenStatus,
  online,
  onRematch,
  onMainMenu,
}: MatchEndModalProps) {
  const isOnline = online.active;
  const p1ColorLabel = playerColors[0] === 'white' ? 'White' : 'Black';
  const p2ColorLabel = playerColors[1] === 'white' ? 'White' : 'Black';
  const isColorMode = mode === 'carrom' || mode === 'disc-pool';
  const p1Label = isColorMode ? `${p1ColorLabel} (P1)` : 'Player 1';
  const p2Label = isOnline
    ? isColorMode
      ? `${p2ColorLabel} (P2)`
      : 'Player 2'
    : playType === 'vs-ai'
      ? 'AI'
      : isColorMode
        ? `${p2ColorLabel} (P2)`
        : 'Player 2';

  const winnerLabel =
    isOnline && winner !== null
      ? winner === online.yourSeat
        ? 'You Win!'
        : `${winner === 0 ? p1Label : p2Label} Wins`
      : `${winner === 0 ? p1Label : winner === 1 ? p2Label : 'Draw'} Wins!`;

  const queenLabel =
    queenStatus === 'covered-p0'
      ? p1Label
      : queenStatus === 'covered-p1'
        ? p2Label
        : 'Uncovered';

  const waitingForOpponentRematch = isOnline && online.rematchSelfReady && !online.opponentForfeited;
  const opponentWantsRematch = isOnline && online.rematchOpponentReady && !online.rematchSelfReady;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0D0A08]/80 p-4">
      <div className="w-full max-w-xs rounded-2xl border border-[#C9A45C]/35 bg-[#1E1712] p-6 text-center shadow-2xl">
        <div className="mb-1 text-[10px] font-semibold tracking-[0.16em] uppercase text-[#E2B86B]">
          Match Complete
        </div>
        <h2 className="text-2xl font-bold text-[#F6EBDA]">{winnerLabel}</h2>
        <p className="mt-1 text-xs text-[#A8957E]">
          {mode === 'carrom'
            ? 'Classic Carrom'
            : mode === 'disc-pool'
              ? 'Disc Pool · No Queen'
              : 'Freestyle Points'}
        </p>

        <div className="my-5 grid grid-cols-2 gap-2.5 rounded-xl border border-[#C9A45C]/20 bg-[#261D16] p-3">
          <div>
            <div className="text-[10px] font-medium text-[#A8957E]">{p1Label}</div>
            <div className="font-mono text-2xl font-bold tabular-nums text-[#F2C15A]">
              {scores[0]}
            </div>
          </div>
          <div>
            <div className="text-[10px] font-medium text-[#A8957E]">{p2Label}</div>
            <div className="font-mono text-2xl font-bold tabular-nums text-[#F6EBDA]">
              {scores[1]}
            </div>
          </div>
        </div>

        {mode !== 'disc-pool' && (
          <div className="mb-4 text-[11px] text-[#A8957E]">
            Queen bonus:{' '}
            <span className="font-semibold text-[#F0DFC0]">{queenLabel}</span>
          </div>
        )}

        {opponentWantsRematch && (
          <div className="mb-3 rounded-lg border border-[#16653E]/70 bg-[#134E32]/55 px-3 py-1.5 text-[11px] font-medium text-[#D8F3E5]">
            Opponent requested a rematch!
          </div>
        )}

        <div className="flex flex-col gap-2">
          <button
            type="button"
            disabled={waitingForOpponentRematch || (isOnline && online.opponentForfeited)}
            onClick={onRematch}
            className="h-11 w-full rounded-xl border border-[#C9A45C]/55 bg-[#16653E] text-sm font-semibold tracking-wide text-[#F6EBDA] shadow-lg transition hover:bg-[#1B7A4B] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {waitingForOpponentRematch
              ? 'Waiting for opponent…'
              : opponentWantsRematch
                ? 'Accept Rematch'
                : 'Rematch'}
          </button>
          <button
            type="button"
            onClick={onMainMenu}
            className="h-10 w-full rounded-xl border border-[#C9A45C]/30 bg-[#261D16] text-xs font-semibold text-[#F0DFC0] transition hover:border-[#E2B86B] hover:bg-[#2E241C]"
          >
            Main Menu
          </button>
        </div>
      </div>
    </div>
  );
}
