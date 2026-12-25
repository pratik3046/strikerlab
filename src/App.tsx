import { useEffect, useRef, useState } from 'react';
import { DEFAULT_PHYSICS_PARAMS } from './engine/constants';
import type { GameMode, PhysicsParams } from './engine/types';
import { GameController, type HudSnapshot } from './game/GameController';

const INITIAL_HUD: HudSnapshot = {
  mode: 'carrom',
  pocketedCount: 0,
  remainingCoins: 19,
  lastShotSpeed: 0,
  allSleeping: true,
  shotCount: 0,
  strikerX: 0.5,
  muted: false,
};

interface SliderConfig {
  key: keyof PhysicsParams;
  label: string;
  min: number;
  max: number;
  step: number;
  format: (value: number) => string;
}

const TUNER_SLIDERS: readonly SliderConfig[] = [
  {
    key: 'friction',
    label: 'Board Friction',
    min: 150,
    max: 750,
    step: 10,
    format: (v) => `${v} u/s²`,
  },
  {
    key: 'linearDamping',
    label: 'Roll-out Damping',
    min: 0,
    max: 1.5,
    step: 0.02,
    format: (v) => v.toFixed(2),
  },
  {
    key: 'pieceRestitution',
    label: 'Coin Restitution',
    min: 0.5,
    max: 1.0,
    step: 0.01,
    format: (v) => v.toFixed(2),
  },
  {
    key: 'railRestitution',
    label: 'Rail Restitution',
    min: 0.4,
    max: 0.98,
    step: 0.01,
    format: (v) => v.toFixed(2),
  },
  {
    key: 'pieceTangentFriction',
    label: 'Cut Friction',
    min: 0,
    max: 0.35,
    step: 0.01,
    format: (v) => v.toFixed(2),
  },
  {
    key: 'pocketCaptureFactor',
    label: 'Pocket Capture',
    min: 0.5,
    max: 1.0,
    step: 0.01,
    format: (v) => `${Math.round(v * 100)}%`,
  },
  {
    key: 'maxLaunchSpeed',
    label: 'Max Shot Power',
    min: 800,
    max: 2400,
    step: 25,
    format: (v) => `${v} u/s`,
  },
];

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const controllerRef = useRef<GameController | null>(null);

  const [hud, setHud] = useState<HudSnapshot>(INITIAL_HUD);
  const [tunerOpen, setTunerOpen] = useState(false);
  const [params, setParams] = useState<PhysicsParams>(() => ({ ...DEFAULT_PHYSICS_PARAMS }));

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) {
      return;
    }
    const controller = new GameController(canvas, (snapshot) => {
      setHud(snapshot);
    });
    controllerRef.current = controller;

    return () => {
      controller.destroy();
      controllerRef.current = null;
    };
  }, []);

  const handleModeChange = (mode: GameMode) => {
    controllerRef.current?.setMode(mode);
  };

  const handleResetBoard = () => {
    controllerRef.current?.resetBoard();
  };

  const handleStrikerSlide = (value: number) => {
    controllerRef.current?.setStrikerPositionNormalized(value);
  };

  const handleToggleMute = () => {
    controllerRef.current?.toggleMute();
  };

  const handleParamChange = (key: keyof PhysicsParams, value: number) => {
    setParams((prev) => {
      const next = { ...prev, [key]: value };
      controllerRef.current?.updateParams({ [key]: value });
      return next;
    });
  };

  const handleResetParams = () => {
    const defaults = { ...DEFAULT_PHYSICS_PARAMS };
    setParams(defaults);
    controllerRef.current?.resetParams();
  };

  return (
    <div className="relative flex h-dvh w-screen flex-col overflow-hidden overscroll-none bg-neutral-950 text-neutral-100 select-none">
      {/* Subtle radial studio backdrop */}
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'radial-gradient(circle at 50% 45%, rgba(120, 72, 32, 0.22), rgba(10, 10, 10, 0.96) 72%)',
        }}
      />

      {/* Top HUD Bar */}
      <header className="relative z-10 flex items-center justify-between border-b border-white/10 bg-neutral-950/75 px-4 py-2.5 backdrop-blur-md">
        <div className="flex items-center gap-4">
          <div className="flex items-center gap-2">
            <span className="h-2.5 w-2.5 rounded-full bg-amber-400 shadow-[0_0_10px_rgba(251,191,36,0.7)]" />
            <h1 className="text-sm font-semibold tracking-wider uppercase text-amber-100">
              StrikerLab
            </h1>
            <span className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] font-medium tracking-wide text-neutral-300">
              Phase 2
            </span>
          </div>

          <div className="hidden items-center rounded-md border border-white/10 bg-neutral-900/80 p-0.5 sm:flex">
            {(['carrom', 'freestyle'] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => handleModeChange(mode)}
                className={`rounded px-2.5 py-1 text-xs font-medium capitalize transition ${
                  hud.mode === mode
                    ? 'bg-amber-500/20 text-amber-200 ring-1 ring-amber-400/40'
                    : 'text-neutral-400 hover:text-neutral-200'
                }`}
              >
                {mode}
              </button>
            ))}
          </div>
        </div>

        {/* Live telemetry counters */}
        <div className="flex items-center gap-4 text-xs">
          <div className="flex items-center gap-1.5 text-neutral-300">
            <span className="text-neutral-500">Coins</span>
            <span className="font-mono font-semibold text-neutral-100">{hud.remainingCoins}</span>
          </div>
          <div className="flex items-center gap-1.5 text-neutral-300">
            <span className="text-neutral-500">Pocketed</span>
            <span className="font-mono font-semibold text-amber-300">{hud.pocketedCount}</span>
          </div>
          <div className="hidden items-center gap-1.5 text-neutral-300 md:flex">
            <span className="text-neutral-500">Shots</span>
            <span className="font-mono font-semibold text-neutral-100">{hud.shotCount}</span>
          </div>
          <div className="hidden items-center gap-1.5 text-neutral-300 md:flex">
            <span className="text-neutral-500">Speed</span>
            <span className="font-mono font-semibold text-neutral-100">
              {hud.lastShotSpeed} <span className="text-[10px] text-neutral-500">u/s</span>
            </span>
          </div>

          <button
            type="button"
            onClick={handleToggleMute}
            aria-label={hud.muted ? 'Unmute audio' : 'Mute audio'}
            aria-pressed={hud.muted}
            title="Toggle Sound (M)"
            className={`rounded-md border px-2.5 py-1 text-xs font-medium transition ${
              hud.muted
                ? 'border-rose-400/40 bg-rose-500/15 text-rose-200 hover:border-rose-400/60'
                : 'border-white/15 bg-neutral-900 text-neutral-200 hover:border-amber-400/50 hover:text-amber-200'
            }`}
          >
            {hud.muted ? 'Muted (M)' : 'Sound (M)'}
          </button>

          <button
            type="button"
            onClick={handleResetBoard}
            className="rounded-md border border-white/15 bg-neutral-900 px-2.5 py-1 text-xs font-medium text-neutral-200 transition hover:border-amber-400/50 hover:text-amber-200"
          >
            Reset (R)
          </button>

          <button
            type="button"
            onClick={() => setTunerOpen((open) => !open)}
            className={`rounded-md border px-2.5 py-1 text-xs font-medium transition ${
              tunerOpen
                ? 'border-amber-400/60 bg-amber-500/20 text-amber-200'
                : 'border-white/15 bg-neutral-900 text-neutral-200 hover:border-white/30'
            }`}
          >
            Physics Tuner
          </button>
        </div>
      </header>

      {/* Main Canvas Stage */}
      <main className="relative flex min-h-0 flex-1 items-center justify-center">
        <canvas
          ref={canvasRef}
          className="block touch-none select-none"
          aria-label="Carrom board physics canvas"
        />

        {/* Toggleable Physics Tuner Panel */}
        {tunerOpen && (
          <aside className="absolute top-3 right-3 z-20 w-72 rounded-xl border border-white/12 bg-neutral-950/90 p-4 shadow-2xl backdrop-blur-xl">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-xs font-semibold tracking-wider uppercase text-amber-200">
                Physics Tuner
              </h2>
              <button
                type="button"
                onClick={handleResetParams}
                className="text-[11px] text-neutral-400 transition hover:text-amber-300"
              >
                Defaults
              </button>
            </div>

            <div className="space-y-3">
              {TUNER_SLIDERS.map((slider) => (
                <label key={slider.key} className="block">
                  <div className="mb-1 flex items-center justify-between text-[11px]">
                    <span className="text-neutral-300">{slider.label}</span>
                    <span className="font-mono text-amber-200/90">
                      {slider.format(params[slider.key])}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={slider.min}
                    max={slider.max}
                    step={slider.step}
                    value={params[slider.key]}
                    onChange={(e) => handleParamChange(slider.key, parseFloat(e.target.value))}
                    className="h-1.5 w-full cursor-pointer appearance-none rounded-full bg-neutral-800 accent-amber-400"
                  />
                </label>
              ))}
            </div>
          </aside>
        )}
      </main>

      {/* Bottom Baseline Slider Bar */}
      <footer className="relative z-10 flex items-center justify-center gap-3 border-t border-white/10 bg-neutral-950/80 px-4 py-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] backdrop-blur-md">
        <span className="hidden text-[11px] text-neutral-500 sm:inline">
          Drag baseline to position · Pull striker back to shoot
        </span>
        <div className="flex w-full max-w-xs items-center gap-2.5">
          <span className="text-[10px] font-medium tracking-wider uppercase text-neutral-400">
            Striker
          </span>
          <input
            type="range"
            min={0}
            max={1}
            step={0.005}
            value={Number.isFinite(hud.strikerX) ? Math.min(1, Math.max(0, hud.strikerX)) : 0.5}
            disabled={!hud.allSleeping}
            onChange={(e) => handleStrikerSlide(parseFloat(e.target.value))}
            className="h-1.5 w-full cursor-pointer appearance-none rounded-full bg-neutral-800 accent-amber-400 disabled:cursor-not-allowed disabled:opacity-40"
            aria-label="Striker baseline position"
          />
        </div>
        <span
          className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
            hud.allSleeping
              ? 'bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/30'
              : 'bg-amber-500/15 text-amber-300 ring-1 ring-amber-500/30'
          }`}
        >
          {hud.allSleeping ? 'Ready' : 'Simulating'}
        </span>
      </footer>
    </div>
  );
}
