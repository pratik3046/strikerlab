import { useState } from 'react';
import type { AiDifficulty, CoinColor, GameMode, MatchConfig, PlayType } from '../engine/types';
import type { OnlineLobbyState } from '../game/GameController';

interface StartMenuProps {
  initialConfig: MatchConfig;
  online: OnlineLobbyState;
  onStart: (config: MatchConfig) => void;
  onCreateOnlineRoom: (mode: GameMode, preferredColor: CoinColor) => void;
  onJoinOnlineRoom: (roomCode: string) => void;
  onLeaveOnlineRoom: () => void;
  onClearOnlineError: () => void;
}

type MenuTab = 'vs-ai' | 'local-2p' | 'online';

const DIFFICULTIES: readonly { id: AiDifficulty; label: string }[] = [
  { id: 'easy', label: 'Easy' },
  { id: 'medium', label: 'Medium' },
  { id: 'hard', label: 'Hard' },
];

export default function StartMenu({
  initialConfig,
  online,
  onStart,
  onCreateOnlineRoom,
  onJoinOnlineRoom,
  onLeaveOnlineRoom,
  onClearOnlineError,
}: StartMenuProps) {
  const [mode, setMode] = useState<GameMode>(initialConfig.mode);
  const [preferredColor, setPreferredColor] = useState<CoinColor>(initialConfig.preferredColor);
  const [tab, setTab] = useState<MenuTab>(
    online.active ? 'online' : initialConfig.playType,
  );
  const [aiDifficulty, setAiDifficulty] = useState<AiDifficulty>(initialConfig.aiDifficulty);
  const [joinCode, setJoinCode] = useState('');
  const [copied, setCopied] = useState(false);

  const handleStartOffline = () => {
    const playType: PlayType = tab === 'local-2p' ? 'local-2p' : 'vs-ai';
    onStart({ mode, playType, aiDifficulty, preferredColor });
  };

  const handleCopyCode = async () => {
    if (!online.roomCode) {
      return;
    }
    try {
      await navigator.clipboard.writeText(online.roomCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard API unavailable in some non-HTTPS contexts
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0D0A08]/80 p-4">
      <div className="club-scroll max-h-[calc(100dvh-2rem)] w-full max-w-md overflow-y-auto rounded-2xl border border-[#C9A45C]/35 bg-[#1E1712] p-6 shadow-2xl">
        {/* Brand Header */}
        <div className="relative mb-5 pb-4 text-center">
          <div className="mx-auto mb-2.5 flex h-12 w-12 items-center justify-center rounded-full shadow-[0_6px_18px_rgba(0,0,0,0.45)]">
            <svg viewBox="0 0 40 40" className="h-12 w-12" aria-hidden="true">
              <circle cx="20" cy="20" r="18" fill="#EFE0C4" stroke="#C9A45C" strokeWidth="1.8" />
              <circle cx="20" cy="20" r="14.6" fill="none" stroke="#1C1917" strokeWidth="1" />
              <circle cx="20" cy="20" r="12.6" fill="none" stroke="#C91E20" strokeWidth="0.95" />
              {[0, 45, 90, 135, 180, 225, 270, 315].map((deg, idx) => {
                const isCard = idx % 2 === 0;
                const tip = isCard ? 7.8 : 10.6;
                return (
                  <g key={deg} transform={`rotate(${deg} 20 20)`}>
                    <polygon
                      points={`20,${tip} 17.8,17.2 20,20`}
                      fill={isCard ? '#1C1917' : '#7F1214'}
                    />
                    <polygon
                      points={`20,${tip} 22.2,17.2 20,20`}
                      fill={isCard ? '#C91E20' : '#EFE0C4'}
                    />
                  </g>
                );
              })}
              <circle cx="20" cy="20" r="2.9" fill="#FBF2E2" stroke="#1C1917" strokeWidth="0.9" />
              <circle cx="20" cy="20" r="1.55" fill="#C91E20" />
            </svg>
          </div>
          <h2 className="text-xl font-bold tracking-[0.16em] uppercase text-[#F6EBDA]">
            Striker<span className="text-[#E2B86B]">Lab</span>
          </h2>
          <p className="mt-1 text-xs text-[#A8957E]">
            Tournament Carrom · Local · AI · Online
          </p>
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-px bg-gradient-to-r from-transparent via-[#C9A45C]/35 to-transparent" />
        </div>

        {/* Mode Selector (Strictly 2 modes) */}
        <div className="mb-4">
          <div className="mb-1.5 text-[11px] font-semibold tracking-[0.12em] uppercase text-[#A8957E]">
            Game Mode
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            {(
              [
                { id: 'carrom', label: 'Carrom', sub: 'Classic White / Black' },
                { id: 'freestyle', label: 'Freestyle', sub: 'Points · First to 120' },
              ] as const
            ).map((opt) => {
              const selected = mode === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  disabled={online.status === 'waiting'}
                  onClick={() => setMode(opt.id)}
                  className={`relative rounded-xl border px-3 py-2.5 text-left transition disabled:opacity-60 ${
                    selected
                      ? 'border-[#F2C15A]/75 bg-[#16653E]/25 text-[#F6EBDA]'
                      : 'border-[#C9A45C]/20 bg-[#261D16] text-[#CBB89E] hover:border-[#C9A45C]/50 hover:text-[#F6EBDA]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <div className="flex items-center gap-1.5">
                      {opt.id === 'carrom' ? (
                        <svg viewBox="0 0 20 20" className="h-3.5 w-3.5 shrink-0" aria-hidden="true">
                          <circle cx="10" cy="10" r="8" fill="#EFE0C4" stroke="#1C1917" strokeWidth="1.2" />
                          <circle cx="10" cy="10" r="4" fill="#C91E20" />
                        </svg>
                      ) : (
                        <svg viewBox="0 0 20 20" className="h-3.5 w-3.5 shrink-0 text-[#F2C15A]" fill="currentColor" aria-hidden="true">
                          <path d="M10 2l2.1 5.2L17.5 8l-4.1 3.7 1.2 5.4L10 14.3 5.4 17.1l1.2-5.4L2.5 8l5.4-.8L10 2z" />
                        </svg>
                      )}
                      <span className="text-sm font-semibold">{opt.label}</span>
                    </div>
                    {selected && (
                      <span className="h-2 w-2 rounded-full bg-[#F2C15A]" />
                    )}
                  </div>
                  <div className="mt-0.5 text-[10px] text-[#A8957E]">{opt.sub}</div>
                </button>
              );
            })}
          </div>
        </div>

        {/* YOUR COINS Selector (Classic Carrom only) */}
        {mode === 'carrom' && (
          <div className="mb-4">
            <div className="mb-1.5 text-[11px] font-semibold tracking-[0.12em] uppercase text-[#A8957E]">
              Your Coins
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              {(['white', 'black'] as const).map((color) => {
                const selected = preferredColor === color;
                return (
                  <button
                    key={color}
                    type="button"
                    disabled={online.status === 'waiting'}
                    onClick={() => setPreferredColor(color)}
                    className={`flex items-center justify-center gap-2 rounded-xl border px-3 py-2 text-xs font-semibold capitalize transition disabled:opacity-60 ${
                      selected
                        ? 'border-[#F2C15A]/75 bg-[#16653E]/25 text-[#F6EBDA]'
                        : 'border-[#C9A45C]/20 bg-[#261D16] text-[#CBB89E] hover:border-[#C9A45C]/50 hover:text-[#F6EBDA]'
                    }`}
                  >
                    <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0" aria-hidden="true">
                      <circle
                        cx="12"
                        cy="12"
                        r="10"
                        fill={color === 'white' ? '#D5B98E' : '#3A3E44'}
                        stroke="#14110f"
                        strokeWidth="1.2"
                      />
                      <circle
                        cx="12"
                        cy="12"
                        r="8"
                        fill={color === 'white' ? '#EFE0C4' : '#222428'}
                      />
                      <circle
                        cx="12"
                        cy="12"
                        r="5.4"
                        fill="none"
                        stroke={color === 'white' ? '#9c7848' : '#5c626d'}
                        strokeWidth="0.9"
                        opacity="0.7"
                      />
                    </svg>
                    <span>{color}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Players Selector */}
        <div className="mb-4">
          <div className="mb-1.5 text-[11px] font-semibold tracking-[0.12em] uppercase text-[#A8957E]">
            Players
          </div>
          <div className="grid grid-cols-3 gap-2">
            {(
              [
                { id: 'vs-ai', label: 'vs AI' },
                { id: 'local-2p', label: 'Local 2P' },
                { id: 'online', label: 'Online 1v1' },
              ] as const
            ).map((opt) => {
              const selected = tab === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  disabled={online.status === 'waiting'}
                  onClick={() => {
                    onClearOnlineError();
                    setTab(opt.id);
                  }}
                  className={`flex flex-col items-center justify-center gap-1 rounded-xl border px-2 py-2.5 text-[11px] font-semibold transition disabled:opacity-60 ${
                    selected
                      ? 'border-[#F2C15A]/75 bg-[#16653E]/25 text-[#F6EBDA]'
                      : 'border-[#C9A45C]/20 bg-[#261D16] text-[#CBB89E] hover:border-[#C9A45C]/50 hover:text-[#F6EBDA]'
                  }`}
                >
                  {opt.id === 'vs-ai' ? (
                    <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <rect x="4" y="7" width="16" height="12" rx="3" />
                      <path d="M12 3v4" />
                      <circle cx="9.2" cy="13" r="1.2" fill="currentColor" stroke="none" />
                      <circle cx="14.8" cy="13" r="1.2" fill="currentColor" stroke="none" />
                    </svg>
                  ) : opt.id === 'local-2p' ? (
                    <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <circle cx="9" cy="8" r="3" />
                      <circle cx="16" cy="9" r="2.5" />
                      <path d="M3.5 18c0-2.6 2.4-4.2 5.5-4.2s5.5 1.6 5.5 4.2" />
                      <path d="M15 14c2.4 0 4.5 1.3 4.5 3.6" />
                    </svg>
                  ) : (
                    <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <circle cx="12" cy="12" r="9" />
                      <path d="M3 12h18" />
                      <path d="M12 3a14 14 0 0 1 0 18a14 14 0 0 1 0-18" />
                    </svg>
                  )}
                  <span>{opt.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* AI Difficulty Selector */}
        {tab === 'vs-ai' && (
          <div className="mb-5">
            <div className="mb-1.5 text-[11px] font-semibold tracking-[0.12em] uppercase text-[#A8957E]">
              AI Difficulty
            </div>
            <div className="grid grid-cols-3 gap-2">
              {DIFFICULTIES.map((diff) => {
                const selected = aiDifficulty === diff.id;
                return (
                  <button
                    key={diff.id}
                    type="button"
                    onClick={() => setAiDifficulty(diff.id)}
                    className={`rounded-lg border py-2 text-xs font-semibold transition ${
                      selected
                        ? 'border-[#F2C15A]/75 bg-[#16653E]/25 text-[#F6EBDA]'
                        : 'border-[#C9A45C]/20 bg-[#261D16] text-[#CBB89E] hover:border-[#C9A45C]/50 hover:text-[#F6EBDA]'
                    }`}
                  >
                    {diff.label}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Online 1v1 Lobby */}
        {tab === 'online' ? (
          online.status === 'waiting' && online.roomCode ? (
            <div className="space-y-3 rounded-xl border border-[#C9A45C]/30 bg-[#261D16] p-4 text-center">
              <div className="text-[11px] font-semibold tracking-wider uppercase text-[#F2C15A]">
                Waiting for opponent…
              </div>
              <div className="flex items-center justify-center gap-2">
                <span className="rounded-lg border border-[#C9A45C]/25 bg-[#16110D] px-3 py-1.5 font-mono text-2xl font-bold tracking-[0.2em] text-[#F2C15A]">
                  {online.roomCode}
                </span>
                <button
                  type="button"
                  onClick={handleCopyCode}
                  className="min-h-[42px] rounded-lg border border-[#C9A45C]/35 bg-[#1E1712] px-3 text-[11px] font-semibold text-[#F0DFC0] transition hover:border-[#E2B86B] hover:text-[#F2C15A]"
                >
                  {copied ? 'Copied!' : 'Copy'}
                </button>
              </div>
              <button
                type="button"
                onClick={onLeaveOnlineRoom}
                className="min-h-[40px] w-full rounded-lg border border-[#C9A45C]/20 bg-[#1E1712] text-xs font-medium text-[#A8957E] transition hover:border-[#C91E20]/60 hover:text-[#F9C6C6]"
              >
                Cancel Room
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              {online.error && (
                <div className="rounded-lg border border-[#C91E20]/50 bg-[#3B1717] px-3 py-2 text-xs text-[#F9C6C6]">
                  {online.error}
                </div>
              )}

              <button
                type="button"
                disabled={online.status === 'creating' || online.status === 'joining'}
                onClick={() => onCreateOnlineRoom(mode, preferredColor)}
                className="h-12 w-full rounded-xl border border-[#C9A45C]/55 bg-[#16653E] text-sm font-semibold tracking-wide text-[#F6EBDA] shadow-lg transition hover:bg-[#1B7A4B] disabled:opacity-50"
              >
                {online.status === 'creating' ? 'Creating Room…' : 'Create Room'}
              </button>

              <div className="flex items-center gap-2 text-[10px] font-medium tracking-wider text-[#A8957E]">
                <span className="h-px flex-1 bg-[#C9A45C]/20" />
                <span>OR JOIN</span>
                <span className="h-px flex-1 bg-[#C9A45C]/20" />
              </div>

              <div className="flex gap-2">
                <input
                  type="text"
                  maxLength={6}
                  value={joinCode}
                  onChange={(e) => {
                    onClearOnlineError();
                    setJoinCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''));
                  }}
                  placeholder="ROOM CODE"
                  className="flex-1 rounded-xl border border-[#C9A45C]/25 bg-[#16110D] px-3 py-2.5 font-mono text-sm tracking-widest uppercase text-[#F6EBDA] placeholder:text-[#6E5E4B] focus:border-[#F2C15A]/70 focus:outline-none"
                />
                <button
                  type="button"
                  disabled={joinCode.length !== 6 || online.status === 'joining'}
                  onClick={() => onJoinOnlineRoom(joinCode)}
                  className="min-h-[44px] rounded-xl border border-[#C9A45C]/45 bg-[#261D16] px-5 text-xs font-semibold text-[#F2C15A] transition hover:border-[#F2C15A] hover:bg-[#2E241C] disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {online.status === 'joining' ? '…' : 'Join'}
                </button>
              </div>
            </div>
          )
        ) : (
          <button
            type="button"
            onClick={handleStartOffline}
            className="h-12 w-full rounded-xl border border-[#C9A45C]/55 bg-[#16653E] text-sm font-semibold tracking-wide text-[#F6EBDA] shadow-lg transition hover:bg-[#1B7A4B] active:scale-[0.99]"
          >
            Start Match
          </button>
        )}
      </div>
    </div>
  );
}
