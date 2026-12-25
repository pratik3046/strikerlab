import { useState } from 'react';
import type { AiDifficulty, GameMode, MatchConfig, PlayType } from '../engine/types';

interface StartMenuProps {
  initialConfig: MatchConfig;
  onStart: (config: MatchConfig) => void;
}

const DIFFICULTIES: readonly { id: AiDifficulty; label: string }[] = [
  { id: 'easy', label: 'Easy' },
  { id: 'medium', label: 'Medium' },
  { id: 'hard', label: 'Hard' },
];

export default function StartMenu({ initialConfig, onStart }: StartMenuProps) {
  const [mode, setMode] = useState<GameMode>(initialConfig.mode);
  const [playType, setPlayType] = useState<PlayType>(initialConfig.playType);
  const [aiDifficulty, setAiDifficulty] = useState<AiDifficulty>(initialConfig.aiDifficulty);

  const handleStart = () => {
    onStart({ mode, playType, aiDifficulty });
  };

  return (
    <div className="absolute inset-0 z-30 flex items-center justify-center bg-neutral-950/60 p-4 backdrop-blur-sm">
      <div className="w-full max-w-sm rounded-2xl border border-amber-300/20 bg-neutral-950/90 p-6 shadow-2xl shadow-black/70 backdrop-blur-xl">
        <div className="mb-5 text-center">
          <div className="mb-2 inline-flex items-center gap-2 rounded-full border border-amber-400/30 bg-amber-500/10 px-3 py-1 text-[10px] font-semibold tracking-widest uppercase text-amber-300">
            <span className="h-1.5 w-1.5 rounded-full bg-amber-400" />
            StrikerLab · Phase 3
          </div>
          <h2 className="text-2xl font-bold tracking-tight text-amber-50">Carrom</h2>
          <p className="mt-1 text-xs text-neutral-400">
            Deterministic physics · Procedural audio · Smart AI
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
                onClick={() => setMode(opt.id)}
                className={`rounded-xl border px-3 py-2.5 text-left transition ${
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

        {/* Opponent Selector */}
        <div className="mb-4">
          <div className="mb-1.5 text-[11px] font-medium tracking-wider uppercase text-neutral-400">
            Players
          </div>
          <div className="grid grid-cols-2 gap-2">
            {(
              [
                { id: 'vs-ai', label: 'vs AI' },
                { id: 'local-2p', label: 'Local 2P' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setPlayType(opt.id)}
                className={`rounded-lg border px-3 py-2 text-xs font-semibold transition ${
                  playType === opt.id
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
        {playType === 'vs-ai' && (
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

        <button
          type="button"
          onClick={handleStart}
          className="w-full rounded-xl bg-gradient-to-b from-amber-400 to-amber-500 py-2.5 text-sm font-bold text-neutral-950 shadow-lg shadow-amber-500/20 transition hover:from-amber-300 hover:to-amber-400 active:scale-[0.99]"
        >
          Start Match
        </button>
      </div>
    </div>
  );
}
