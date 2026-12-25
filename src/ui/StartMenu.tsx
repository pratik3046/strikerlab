import { useState } from 'react';
import type { AiDifficulty, GameMode, MatchConfig, PlayType } from '../engine/types';
import type { OnlineLobbyState } from '../game/GameController';

interface StartMenuProps {
  initialConfig: MatchConfig;
  online: OnlineLobbyState;
  onStart: (config: MatchConfig) => void;
  onCreateOnlineRoom: (mode: GameMode) => void;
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
  const [tab, setTab] = useState<MenuTab>(
    online.active ? 'online' : initialConfig.playType,
  );
  const [aiDifficulty, setAiDifficulty] = useState<AiDifficulty>(initialConfig.aiDifficulty);
  const [joinCode, setJoinCode] = useState('');
  const [copied, setCopied] = useState(false);

  const handleStartOffline = () => {
    const playType: PlayType = tab === 'local-2p' ? 'local-2p' : 'vs-ai';
    onStart({ mode, playType, aiDifficulty });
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
    <div className="absolute inset-0 z-30 flex items-center justify-center bg-neutral-950/60 p-4 backdrop-blur-sm">
      <div className="w-full max-w-sm rounded-2xl border border-amber-300/20 bg-neutral-950/92 p-6 shadow-2xl shadow-black/70 backdrop-blur-xl">
        <div className="mb-5 text-center">
          <div className="mb-2 inline-flex items-center gap-2 rounded-full border border-amber-400/30 bg-amber-500/10 px-3 py-1 text-[10px] font-semibold tracking-widest uppercase text-amber-300">
            <span className="h-1.5 w-1.5 rounded-full bg-amber-400" />
            StrikerLab · Phase 4
          </div>
          <h2 className="text-2xl font-bold tracking-tight text-amber-50">Carrom</h2>
          <p className="mt-1 text-xs text-neutral-400">
            Shot-vector online 1v1 · Local 2P · Smart AI
          </p>
        </div>

        {/* Mode Selector (Strictly 2 modes) */}
        <div className="mb-4">
          <div className="mb-1.5 text-[11px] font-medium tracking-wider uppercase text-neutral-400">
            Game Mode
          </div>
          <div className="grid grid-cols-2 gap-2">
            {(
              [
                { id: 'carrom', label: 'Carrom', sub: 'Classic White / Black' },
                { id: 'freestyle', label: 'Freestyle', sub: 'Points · First to 120' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                disabled={online.status === 'waiting'}
                onClick={() => setMode(opt.id)}
                className={`rounded-xl border px-3 py-2.5 text-left transition disabled:opacity-60 ${
                  mode === opt.id
                    ? 'border-amber-400/70 bg-amber-500/15 text-amber-100 shadow-inner'
                    : 'border-white/10 bg-neutral-900/70 text-neutral-400 hover:border-white/25 hover:text-neutral-200'
                }`}
              >
                <div className="text-sm font-semibold">{opt.label}</div>
                <div className="text-[10px] opacity-75">{opt.sub}</div>
              </button>
            ))}
          </div>
        </div>

        {/* Play Type Tabs */}
        <div className="mb-4">
          <div className="mb-1.5 text-[11px] font-medium tracking-wider uppercase text-neutral-400">
            Players
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            {(
              [
                { id: 'vs-ai', label: 'vs AI' },
                { id: 'local-2p', label: 'Local 2P' },
                { id: 'online', label: 'Online 1v1' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                disabled={online.status === 'waiting'}
                onClick={() => {
                  onClearOnlineError();
                  setTab(opt.id);
                }}
                className={`rounded-lg border px-2 py-2 text-xs font-semibold transition disabled:opacity-60 ${
                  tab === opt.id
                    ? 'border-amber-400/70 bg-amber-500/15 text-amber-100'
                    : 'border-white/10 bg-neutral-900/70 text-neutral-400 hover:border-white/25 hover:text-neutral-200'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* AI Difficulty Selector */}
        {tab === 'vs-ai' && (
          <div className="mb-5">
            <div className="mb-1.5 text-[11px] font-medium tracking-wider uppercase text-neutral-400">
              AI Difficulty
            </div>
            <div className="grid grid-cols-3 gap-2">
              {DIFFICULTIES.map((diff) => (
                <button
                  key={diff.id}
                  type="button"
                  onClick={() => setAiDifficulty(diff.id)}
                  className={`rounded-lg border py-1.5 text-xs font-medium transition ${
                    aiDifficulty === diff.id
                      ? 'border-amber-400/70 bg-amber-500/20 text-amber-100'
                      : 'border-white/10 bg-neutral-900/70 text-neutral-400 hover:border-white/25 hover:text-neutral-200'
                  }`}
                >
                  {diff.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Online 1v1 Lobby */}
        {tab === 'online' ? (
          online.status === 'waiting' && online.roomCode ? (
            <div className="space-y-3 rounded-xl border border-amber-400/25 bg-neutral-900/80 p-4 text-center">
              <div className="text-[11px] font-medium tracking-wider uppercase text-amber-300">
                Waiting for opponent…
              </div>
              <div className="flex items-center justify-center gap-2">
                <span className="rounded-lg bg-neutral-950 px-3 py-1.5 font-mono text-2xl font-bold tracking-[0.2em] text-amber-200 ring-1 ring-white/10">
                  {online.roomCode}
                </span>
                <button
                  type="button"
                  onClick={handleCopyCode}
                  className="rounded-lg border border-white/15 bg-neutral-800 px-2.5 py-2 text-[11px] font-medium text-neutral-200 transition hover:border-amber-400/50 hover:text-amber-200"
                >
                  {copied ? 'Copied!' : 'Copy'}
                </button>
              </div>
              <button
                type="button"
                onClick={onLeaveOnlineRoom}
                className="w-full rounded-lg border border-white/10 bg-neutral-950 py-1.5 text-xs text-neutral-400 transition hover:border-rose-400/40 hover:text-rose-200"
              >
                Cancel Room
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              {online.error && (
                <div className="rounded-lg border border-rose-400/40 bg-rose-500/15 px-3 py-2 text-xs text-rose-200">
                  {online.error}
                </div>
              )}

              <button
                type="button"
                disabled={online.status === 'creating' || online.status === 'joining'}
                onClick={() => onCreateOnlineRoom(mode)}
                className="w-full rounded-xl bg-gradient-to-b from-amber-400 to-amber-500 py-2.5 text-sm font-bold text-neutral-950 shadow-lg shadow-amber-500/20 transition hover:from-amber-300 hover:to-amber-400 disabled:opacity-50"
              >
                {online.status === 'creating' ? 'Creating Room…' : 'Create Room'}
              </button>

              <div className="flex items-center gap-2 text-[10px] text-neutral-500">
                <span className="h-px flex-1 bg-white/10" />
                <span>OR JOIN</span>
                <span className="h-px flex-1 bg-white/10" />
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
                  className="flex-1 rounded-lg border border-white/15 bg-neutral-900 px-3 py-2 font-mono text-sm tracking-widest uppercase text-amber-100 placeholder:text-neutral-600 focus:border-amber-400/60 focus:outline-none"
                />
                <button
                  type="button"
                  disabled={joinCode.length !== 6 || online.status === 'joining'}
                  onClick={() => onJoinOnlineRoom(joinCode)}
                  className="rounded-lg border border-amber-400/50 bg-amber-500/20 px-4 py-2 text-xs font-semibold text-amber-100 transition hover:bg-amber-500/30 disabled:cursor-not-allowed disabled:opacity-40"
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
            className="w-full rounded-xl bg-gradient-to-b from-amber-400 to-amber-500 py-2.5 text-sm font-bold text-neutral-950 shadow-lg shadow-amber-500/20 transition hover:from-amber-300 hover:to-amber-400 active:scale-[0.99]"
          >
            Start Match
          </button>
        )}
      </div>
    </div>
  );
}
