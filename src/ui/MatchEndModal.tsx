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
  const p1Label = mode === 'carrom' ? `${p1ColorLabel} (P1)` : 'Player 1';
  const p2Label = isOnline
    ? mode === 'carrom'
      ? `${p2ColorLabel} (P2)`
      : 'Player 2'
    : playType === 'vs-ai'
      ? 'AI'
      : mode === 'carrom'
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
    <div className="absolute inset-0 z-30 flex items-center justify-center bg-neutral-950/65 p-4 backdrop-blur-sm">
      <div className="w-full max-w-xs rounded-2xl border border-amber-300/25 bg-neutral-950/92 p-6 text-center shadow-2xl shadow-black/70 backdrop-blur-xl">
        <div className="mb-1 text-[10px] font-semibold tracking-widest uppercase text-amber-400">
          Match Complete
        </div>
        <h2 className="text-2xl font-bold text-amber-50">{winnerLabel}</h2>
        <p className="mt-1 text-xs capitalize text-neutral-400">
          {mode === 'carrom' ? 'Classic Carrom' : 'Freestyle Points'}
        </p>

        <div className="my-5 grid grid-cols-2 gap-2 rounded-xl border border-white/10 bg-neutral-900/70 p-3">
          <div>
            <div className="text-[10px] text-neutral-400">{p1Label}</div>
            <div className="font-mono text-xl font-bold text-amber-200">{scores[0]}</div>
          </div>
          <div>
            <div className="text-[10px] text-neutral-400">{p2Label}</div>
            <div className="font-mono text-xl font-bold text-neutral-100">{scores[1]}</div>
          </div>
        </div>

        <div className="mb-4 text-[11px] text-neutral-400">
          Queen bonus: <span className="font-semibold text-rose-300">{queenLabel}</span>
        </div>

        {opponentWantsRematch && (
          <div className="mb-3 rounded-lg border border-emerald-400/40 bg-emerald-500/15 px-3 py-1.5 text-[11px] font-medium text-emerald-200">
            Opponent requested a rematch!
          </div>
        )}

        <div className="flex flex-col gap-2">
          <button
            type="button"
            disabled={waitingForOpponentRematch || (isOnline && online.opponentForfeited)}
            onClick={onRematch}
            className="w-full rounded-xl bg-gradient-to-b from-amber-400 to-amber-500 py-2.5 text-sm font-bold text-neutral-950 shadow-lg shadow-amber-500/20 transition hover:from-amber-300 hover:to-amber-400 disabled:cursor-not-allowed disabled:opacity-50"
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
            className="w-full rounded-xl border border-white/15 bg-neutral-900 py-2 text-xs font-semibold text-neutral-200 transition hover:border-white/30 hover:text-amber-100"
          >
            Main Menu
          </button>
        </div>
      </div>
    </div>
  );
}
