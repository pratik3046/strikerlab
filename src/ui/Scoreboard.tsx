import type { QueenStatus } from '../engine/rules/types';
import type { CoinColor, GameMode, PlayerIndex, PlayType } from '../engine/types';
import type { OnlineLobbyState } from '../game/GameController';

export interface ScoreboardProps {
  mode: GameMode;
  playType: PlayType;
  activePlayer: PlayerIndex;
  playerColors: [CoinColor, CoinColor];
  scores: [number, number];
  pocketedByPlayer: [number, number];
  targetScore: number;
  queenStatus: QueenStatus;
  dueCoins: [number, number];
  toastMessage: string;
  toastKey: number;
  aiThinking: boolean;
  turnRemainingSec: number;
  turnTimeLimitSec: number;
  online: OnlineLobbyState;
}

function queenStatusShort(status: QueenStatus, p2Short: string): string {
  switch (status) {
    case 'board':
      return 'Board';
    case 'pending-p0':
      return 'Cover P1';
    case 'pending-p1':
      return `Cover ${p2Short}`;
    case 'covered-p0':
      return 'P1 ✓';
    case 'covered-p1':
      return `${p2Short} ✓`;
  }
}

function PlayerAvatar({
  initials,
  isAi,
  active,
  accent,
  remainingSec,
  limitSec,
}: {
  initials: string;
  isAi: boolean;
  active: boolean;
  accent: 'light' | 'dark';
  remainingSec: number;
  limitSec: number;
}) {
  const ratio = limitSec > 0 ? Math.max(0, Math.min(1, remainingSec / limitSec)) : 1;
  // Calibrated for 15s turn: 15-9s gold (#F2C15A), 8-6s amber (#F59E0B), 5-1s crimson (#E11D2A)
  const isEndzone = active && remainingSec <= 5;
  const isWarning = active && remainingSec >= 6 && remainingSec <= 8;
  const ringColor = isEndzone ? '#E11D2A' : isWarning ? '#F59E0B' : '#F2C15A';
  const dashOffset = 100 * (1 - ratio);

  return (
    <div
      className={`relative flex shrink-0 items-center justify-center rounded-xl transition ${
        active
          ? isEndzone
            ? 'shadow-[0_0_16px_rgba(225,29,42,0.68)]'
            : isWarning
              ? 'shadow-[0_0_12px_rgba(245,158,11,0.5)]'
              : 'shadow-[0_0_12px_rgba(242,193,90,0.45)]'
          : 'border border-white/15 opacity-75'
      }`}
      style={{
        width: 'clamp(38px, 9.2vw, 48px)',
        height: 'clamp(38px, 9.2vw, 48px)',
        background:
          accent === 'light'
            ? 'linear-gradient(145deg, #3c2f24 0%, #241b15 100%)'
            : 'linear-gradient(145deg, #27272c 0%, #16161a 100%)',
      }}
    >
      {/* Crisp SVG shot-clock countdown stroke wrapping the active player's avatar */}
      {active && (
        <svg
          viewBox="0 0 48 48"
          className="pointer-events-none absolute -inset-[2px] h-[calc(100%+4px)] w-[calc(100%+4px)]"
          aria-hidden="true"
        >
          <rect
            x="2"
            y="2"
            width="44"
            height="44"
            rx="12"
            fill="none"
            stroke="rgba(255,255,255,0.12)"
            strokeWidth="3"
          />
          <rect
            x="2"
            y="2"
            width="44"
            height="44"
            rx="12"
            pathLength="100"
            fill="none"
            stroke={ringColor}
            strokeWidth="3"
            strokeLinecap="round"
            strokeDasharray="100"
            strokeDashoffset={dashOffset}
            style={{ transition: 'stroke-dashoffset 0.9s linear, stroke 0.25s ease' }}
          />
        </svg>
      )}

      {isAi ? (
        <svg viewBox="0 0 24 24" className="h-[58%] w-[58%] text-amber-300" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <rect x="4" y="7" width="16" height="12" rx="3" />
          <path d="M12 3v4" />
          <circle cx="9.2" cy="13" r="1.2" fill="currentColor" stroke="none" />
          <circle cx="14.8" cy="13" r="1.2" fill="currentColor" stroke="none" />
          <path d="M9.5 16.5h5" />
        </svg>
      ) : (
        <svg viewBox="0 0 24 24" className="h-[60%] w-[60%]" aria-hidden="true">
          <circle cx="12" cy="9" r="3.6" fill={accent === 'light' ? '#EFE0C4' : '#9ca3af'} />
          <path
            d="M5.5 19.2c0-3.2 2.9-5.2 6.5-5.2s6.5 2 6.5 5.2"
            fill={accent === 'light' ? '#EFE0C4' : '#9ca3af'}
          />
        </svg>
      )}

      {/* Compact tabular-nums remaining seconds badge on active avatar corner */}
      {active && (
        <span
          key={isEndzone ? remainingSec : 'ok'}
          className={`absolute -right-1.5 -bottom-1.5 flex h-4 min-w-[18px] items-center justify-center rounded-full px-1 font-mono text-[9px] font-bold tabular-nums ring-1 ring-[#14110e] ${
            isEndzone
              ? 'animate-bounce bg-[#E11D2A] text-white'
              : isWarning
                ? 'bg-[#F59E0B] text-[#1C140A]'
                : 'bg-[#F2C15A] text-[#1C140A]'
          }`}
        >
          {remainingSec}
        </span>
      )}
      <span className="sr-only">{initials}</span>
    </div>
  );
}

function CoinBadge({ kind }: { kind: 'white' | 'black' | 'queen' }) {
  const outer =
    kind === 'white' ? '#D5B98E' : kind === 'black' ? '#3A3E44' : '#8E1016';
  const fill =
    kind === 'white' ? '#EFE0C4' : kind === 'black' ? '#222428' : '#C91E20';
  const groove =
    kind === 'white' ? '#9c7848' : kind === 'black' ? '#5c626d' : '#ff9a9c';

  return (
    <svg
      viewBox="0 0 24 24"
      className="shrink-0 drop-shadow-sm"
      style={{ width: 'clamp(16px, 4vw, 22px)', height: 'clamp(16px, 4vw, 22px)' }}
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="10.5" fill={outer} stroke="#14110f" strokeWidth="1.2" />
      <circle cx="12" cy="12" r="8.6" fill={fill} />
      <circle cx="12" cy="12" r="6.1" fill="none" stroke={groove} strokeWidth="0.9" opacity="0.65" />
      <circle cx="12" cy="12" r="3.4" fill="none" stroke={groove} strokeWidth="0.8" opacity="0.55" />
    </svg>
  );
}

export default function Scoreboard({
  mode,
  playType,
  activePlayer,
  playerColors,
  scores,
  pocketedByPlayer,
  targetScore,
  queenStatus,
  dueCoins,
  toastMessage,
  toastKey,
  aiThinking,
  turnRemainingSec,
  turnTimeLimitSec,
  online,
}: ScoreboardProps) {
  const isOnline = online.active;
  const p1ColorLabel = playerColors[0] === 'white' ? 'White' : 'Black';
  const p2ColorLabel = playerColors[1] === 'white' ? 'White' : 'Black';
  const p1Name = isOnline && online.yourSeat === 0 ? 'You' : mode === 'carrom' ? p1ColorLabel : 'P1';
  const p2Short = isOnline ? 'P2' : playType === 'vs-ai' ? 'AI' : 'P2';
  const p2Name = isOnline
    ? online.yourSeat === 1
      ? 'You'
      : mode === 'carrom'
        ? p2ColorLabel
        : 'P2'
    : playType === 'vs-ai'
      ? 'AI'
      : mode === 'carrom'
        ? p2ColorLabel
        : 'P2';

  const isQueenPending = queenStatus === 'pending-p0' || queenStatus === 'pending-p1';
  const isQueenCovered = queenStatus === 'covered-p0' || queenStatus === 'covered-p1';

  const p1Display = mode === 'carrom' ? pocketedByPlayer[0] : scores[0];
  const p2Display = mode === 'carrom' ? pocketedByPlayer[1] : scores[1];

  return (
    <div
      className="z-10 flex w-full shrink-0 flex-col items-center gap-1"
      style={{ width: 'var(--board-size, min(94vw, 680px))', maxWidth: '100%' }}
    >
      {/* Symmetrical Player Header locked flush to the rendered board width */}
      <div className="grid w-full grid-cols-[1fr_auto_1fr] items-center gap-2 rounded-2xl border border-[#C9A45C]/25 bg-[#1E1712]/96 px-2.5 py-1.5 shadow-xl sm:px-4 sm:py-2">
        {/* Left Player (Player 0) */}
        <div className="flex items-center gap-2 sm:gap-2.5">
          <PlayerAvatar
            initials={p1Name}
            isAi={false}
            active={activePlayer === 0}
            accent="light"
            remainingSec={turnRemainingSec}
            limitSec={turnTimeLimitSec}
          />
          <div className="flex min-w-0 flex-col leading-none">
            <div className="flex items-center gap-1.5">
              <span
                className={`truncate font-semibold tracking-wide ${
                  activePlayer === 0 ? 'text-amber-100' : 'text-neutral-300'
                }`}
                style={{ fontSize: 'clamp(11px, 2.8vw, 13px)' }}
              >
                {p1Name}
              </span>
              {dueCoins[0] > 0 && (
                <span className="rounded bg-rose-500/25 px-1 py-0.5 text-[9px] font-semibold text-rose-300">
                  -{dueCoins[0]}
                </span>
              )}
            </div>
            <div className="mt-1 flex items-center gap-1.5">
              <span
                className="font-mono font-extrabold tracking-tight text-white tabular-nums"
                style={{ fontSize: 'clamp(18px, 4.6vw, 25px)', lineHeight: 1 }}
              >
                {p1Display}
              </span>
              <CoinBadge kind={playerColors[0]} />
              {mode === 'carrom' ? (
                <span className="text-[10px] font-medium text-neutral-500">/{targetScore}</span>
              ) : (
                <span className="hidden text-[10px] font-medium text-neutral-500 sm:inline">
                  /{targetScore}
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Center Focal Indicator (Queen Status / Mode / Ping) */}
        <div className="flex flex-col items-center gap-1">
          <div
            className={`flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px] font-semibold whitespace-nowrap ${
              isQueenPending
                ? 'animate-pulse border-[#C91E20]/80 bg-[#3B1717] text-[#F9C6C6]'
                : isQueenCovered
                  ? 'border-[#16653E]/80 bg-[#134E32]/65 text-[#D8F3E5]'
                  : 'border-[#C9A45C]/28 bg-[#261D16] text-[#F6EBDA]'
            }`}
          >
            <span className="h-2.5 w-2.5 rounded-full bg-[#C91E20] ring-1 ring-[#F6EBDA]/30" />
            <span>{queenStatusShort(queenStatus, p2Short)}</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="text-[9px] font-medium tracking-wider uppercase text-[#A8957E]">
              {mode === 'carrom' ? 'Classic' : 'Freestyle'}
            </span>
            {isOnline && online.pingMs !== null && (
              <span
                className={`rounded px-1 font-mono text-[9px] font-semibold ${
                  online.pingMs < 75
                    ? 'bg-emerald-500/15 text-emerald-300'
                    : online.pingMs < 150
                      ? 'bg-amber-500/15 text-amber-300'
                      : 'bg-rose-500/15 text-rose-300'
                }`}
              >
                {online.pingMs}ms
              </span>
            )}
          </div>
          {/* Turn / rule status integrated inside center column — never floats over the board */}
          {toastMessage && (
            <span
              key={toastKey}
              className="max-w-[160px] truncate text-center text-[10px] font-medium text-amber-200/90 sm:max-w-[220px]"
              title={toastMessage}
            >
              {toastMessage}
            </span>
          )}
        </div>

        {/* Right Player (Player 1 / AI / Opponent) */}
        <div className="flex items-center justify-end gap-2 sm:gap-2.5">
          <div className="flex min-w-0 flex-col items-end leading-none">
            <div className="flex items-center gap-1.5">
              {dueCoins[1] > 0 && (
                <span className="rounded bg-rose-500/25 px-1 py-0.5 text-[9px] font-semibold text-rose-300">
                  -{dueCoins[1]}
                </span>
              )}
              {aiThinking && (
                <span className="h-1.5 w-1.5 animate-ping rounded-full bg-amber-400" />
              )}
              <span
                className={`truncate font-semibold tracking-wide ${
                  activePlayer === 1 ? 'text-amber-100' : 'text-neutral-300'
                }`}
                style={{ fontSize: 'clamp(11px, 2.8vw, 13px)' }}
              >
                {p2Name}
              </span>
            </div>
            <div className="mt-1 flex items-center gap-1.5">
              {mode === 'carrom' ? (
                <span className="text-[10px] font-medium text-neutral-500">/{targetScore}</span>
              ) : (
                <span className="hidden text-[10px] font-medium text-neutral-500 sm:inline">
                  /{targetScore}
                </span>
              )}
              <CoinBadge kind={playerColors[1]} />
              <span
                className="font-mono font-extrabold tracking-tight text-white tabular-nums"
                style={{ fontSize: 'clamp(18px, 4.6vw, 25px)', lineHeight: 1 }}
              >
                {p2Display}
              </span>
            </div>
          </div>
          <PlayerAvatar
            initials={p2Name}
            isAi={!isOnline && playType === 'vs-ai'}
            active={activePlayer === 1}
            accent="dark"
            remainingSec={turnRemainingSec}
            limitSec={turnTimeLimitSec}
          />
        </div>
      </div>

      {/* Opponent disconnect grace banner */}
      {isOnline && !online.opponentConnected && !online.opponentForfeited && (
        <div className="rounded-full border border-rose-400/50 bg-rose-950/95 px-3 py-0.5 text-[10px] font-medium text-rose-200 shadow-lg">
          Opponent disconnected — waiting {online.opponentGraceSeconds}s to reconnect…
        </div>
      )}
    </div>
  );
}
