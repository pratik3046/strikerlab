import type { QueenStatus } from '../engine/rules/types';
import type { GameMode, PlayerIndex, PlayType } from '../engine/types';
import type { OnlineLobbyState } from '../game/GameController';

export interface ScoreboardProps {
  mode: GameMode;
  playType: PlayType;
  activePlayer: PlayerIndex;
  scores: [number, number];
  pocketedByPlayer: [number, number];
  targetScore: number;
  queenStatus: QueenStatus;
  dueCoins: [number, number];
  toastMessage: string;
  toastKey: number;
  aiThinking: boolean;
  online: OnlineLobbyState;
}

function queenBadgeText(status: QueenStatus, p2Label: string): string {
  switch (status) {
    case 'board':
      return 'Queen: Board';
    case 'pending-p0':
      return 'Queen: Cover (P1)';
    case 'pending-p1':
      return `Queen: Cover (${p2Label})`;
    case 'covered-p0':
      return 'Queen: P1 ✓';
    case 'covered-p1':
      return `Queen: ${p2Label} ✓`;
  }
}

export default function Scoreboard({
  mode,
  playType,
  activePlayer,
  scores,
  pocketedByPlayer,
  targetScore,
  queenStatus,
  dueCoins,
  toastMessage,
  toastKey,
  aiThinking,
  online,
}: ScoreboardProps) {
  const isOnline = online.active;
  const p1Base = mode === 'carrom' ? 'White' : 'P1';
  const p2Base = mode === 'carrom' ? 'Black' : 'P2';
  const p1Name = isOnline && online.yourSeat === 0 ? `${p1Base} (You)` : p1Base;
  const p2Name = isOnline
    ? online.yourSeat === 1
      ? `${p2Base} (You)`
      : p2Base
    : playType === 'vs-ai'
      ? `AI (${p2Base})`
      : p2Base;

  const isQueenPending = queenStatus === 'pending-p0' || queenStatus === 'pending-p1';
  const isQueenCovered = queenStatus === 'covered-p0' || queenStatus === 'covered-p1';

  return (
    <div className="pointer-events-none absolute inset-x-0 top-2 z-10 flex flex-col items-center gap-2 px-3">
      <div className="flex items-center gap-2 rounded-xl border border-white/10 bg-neutral-950/80 px-3 py-1.5 shadow-xl backdrop-blur-md">
        {/* Player 0 Card */}
        <div
          className={`flex items-center gap-2 rounded-lg px-2.5 py-1 transition ${
            activePlayer === 0
              ? 'bg-amber-500/20 ring-1 ring-amber-400/60'
              : 'opacity-70'
          }`}
        >
          <span className="h-2.5 w-2.5 rounded-full border border-neutral-500/60 bg-amber-50" />
          <div className="flex flex-col leading-tight">
            <span className="text-[11px] font-semibold text-neutral-100">{p1Name}</span>
            {mode === 'carrom' ? (
              <div className="mt-0.5 flex items-center gap-1">
                <span className="font-mono text-[10px] text-amber-200">
                  {pocketedByPlayer[0]}/{targetScore}
                </span>
                {dueCoins[0] > 0 && (
                  <span className="rounded bg-rose-500/25 px-1 text-[9px] font-semibold text-rose-300">
                    -{dueCoins[0]} due
                  </span>
                )}
              </div>
            ) : (
              <span className="font-mono text-[10px] text-amber-200">
                {scores[0]} / {targetScore}
              </span>
            )}
          </div>
        </div>

        {/* Center Queen Badge */}
        <div
          className={`flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[10px] font-semibold ${
            isQueenPending
              ? 'animate-pulse border-rose-400/70 bg-rose-500/25 text-rose-100'
              : isQueenCovered
                ? 'border-emerald-400/50 bg-emerald-500/15 text-emerald-200'
                : 'border-white/10 bg-neutral-900/80 text-neutral-300'
          }`}
        >
          <span className="h-2 w-2 rounded-full bg-rose-500" />
          <span>{queenBadgeText(queenStatus, isOnline ? 'P2' : playType === 'vs-ai' ? 'AI' : 'P2')}</span>
        </div>

        {/* Player 1 Card */}
        <div
          className={`flex items-center gap-2 rounded-lg px-2.5 py-1 transition ${
            activePlayer === 1
              ? 'bg-amber-500/20 ring-1 ring-amber-400/60'
              : 'opacity-70'
          }`}
        >
          <div className="flex flex-col items-end leading-tight">
            <span className="flex items-center gap-1 text-[11px] font-semibold text-neutral-100">
              {aiThinking && (
                <span className="h-1.5 w-1.5 animate-ping rounded-full bg-amber-400" />
              )}
              {p2Name}
            </span>
            {mode === 'carrom' ? (
              <div className="mt-0.5 flex items-center gap-1">
                {dueCoins[1] > 0 && (
                  <span className="rounded bg-rose-500/25 px-1 text-[9px] font-semibold text-rose-300">
                    -{dueCoins[1]} due
                  </span>
                )}
                <span className="font-mono text-[10px] text-amber-200">
                  {pocketedByPlayer[1]}/{targetScore}
                </span>
              </div>
            ) : (
              <span className="font-mono text-[10px] text-amber-200">
                {scores[1]} / {targetScore}
              </span>
            )}
          </div>
          <span className="h-2.5 w-2.5 rounded-full border border-white/25 bg-neutral-900" />
        </div>

        {/* Subtle Ping Badge for Online Matches */}
        {isOnline && online.pingMs !== null && (
          <div
            className={`ml-1 rounded-full px-2 py-0.5 font-mono text-[10px] font-medium ${
              online.pingMs < 75
                ? 'bg-emerald-500/15 text-emerald-300'
                : online.pingMs < 150
                  ? 'bg-amber-500/15 text-amber-300'
                  : 'bg-rose-500/15 text-rose-300'
            }`}
          >
            {online.pingMs}ms
          </div>
        )}
      </div>

      {/* Opponent disconnect grace banner */}
      {isOnline && !online.opponentConnected && !online.opponentForfeited && (
        <div className="rounded-full border border-rose-400/50 bg-rose-950/90 px-3 py-1 text-[11px] font-medium text-rose-200 shadow-lg backdrop-blur-md">
          Opponent disconnected — waiting {online.opponentGraceSeconds}s to reconnect…
        </div>
      )}

      {/* Transient rule toast */}
      {toastMessage && (
        <div
          key={toastKey}
          className="rounded-full border border-white/12 bg-neutral-950/85 px-3 py-1 text-[11px] font-medium text-amber-100 shadow-lg backdrop-blur-md"
        >
          {toastMessage}
        </div>
      )}
    </div>
  );
}
