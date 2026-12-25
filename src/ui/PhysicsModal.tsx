import { useEffect, useState } from 'react';
import { DEFAULT_PHYSICS_PARAMS } from '../engine/constants';
import type { PhysicsParams } from '../engine/types';

export const PHYSICS_STORAGE_KEY = 'strikerlab_physics_v1';

export interface PhysicsSliderConfig {
  key: keyof PhysicsParams;
  label: string;
  helper: string;
  min: number;
  max: number;
  step: number;
  format: (value: number) => string;
}

export const PHYSICS_SLIDERS: readonly PhysicsSliderConfig[] = [
  {
    key: 'friction',
    label: 'Board Friction',
    helper: 'Sliding deceleration across powdered ply',
    min: 150,
    max: 750,
    step: 10,
    format: (v) => `${v} u/s²`,
  },
  {
    key: 'linearDamping',
    label: 'Roll-out Damping',
    helper: 'Gentle viscous drag at low coin speeds',
    min: 0,
    max: 1.5,
    step: 0.02,
    format: (v) => v.toFixed(2),
  },
  {
    key: 'pieceRestitution',
    label: 'Coin Restitution',
    helper: 'Bounciness between coin & striker impacts',
    min: 0.5,
    max: 1.0,
    step: 0.01,
    format: (v) => v.toFixed(2),
  },
  {
    key: 'railRestitution',
    label: 'Rail Restitution',
    helper: 'Rebound liveliness off the hardwood frame',
    min: 0.4,
    max: 0.98,
    step: 0.01,
    format: (v) => v.toFixed(2),
  },
  {
    key: 'pieceTangentFriction',
    label: 'Cut Friction',
    helper: 'Spin & grip during angled cut shots',
    min: 0,
    max: 0.35,
    step: 0.01,
    format: (v) => v.toFixed(2),
  },
  {
    key: 'pocketCaptureFactor',
    label: 'Pocket Capture',
    helper: 'Effective capture width inside pocket rims',
    min: 0.5,
    max: 1.0,
    step: 0.01,
    format: (v) => `${Math.round(v * 100)}%`,
  },
  {
    key: 'maxLaunchSpeed',
    label: 'Max Shot Power',
    helper: 'Striker speed at full slingshot pull-back',
    min: 800,
    max: 2400,
    step: 25,
    format: (v) => `${v} u/s`,
  },
];

/**
 * Safely loads persisted physics overrides from localStorage, clamping every field
 * to valid slider bounds so corrupted storage can never break the simulation.
 */
export function loadSavedPhysicsParams(): PhysicsParams {
  const result: PhysicsParams = { ...DEFAULT_PHYSICS_PARAMS };
  try {
    const raw = localStorage.getItem(PHYSICS_STORAGE_KEY);
    if (!raw) {
      return result;
    }
    const parsed = JSON.parse(raw) as Partial<Record<keyof PhysicsParams, unknown>>;
    for (const slider of PHYSICS_SLIDERS) {
      const candidate = parsed[slider.key];
      if (typeof candidate === 'number' && Number.isFinite(candidate)) {
        result[slider.key] = Math.min(slider.max, Math.max(slider.min, candidate));
      }
    }
  } catch {
    // Ignore storage read / JSON parse errors and fall back to defaults
  }
  return result;
}

export function persistPhysicsParams(params: PhysicsParams): void {
  try {
    localStorage.setItem(PHYSICS_STORAGE_KEY, JSON.stringify(params));
  } catch {
    // Ignore storage quota errors
  }
}

export function clearSavedPhysicsParams(): void {
  try {
    localStorage.removeItem(PHYSICS_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}

interface PhysicsModalProps {
  currentParams: PhysicsParams;
  onlineLocked: boolean;
  onSave: (nextParams: PhysicsParams) => void;
  onRestoreDefaults: () => void;
  onClose: () => void;
}

export default function PhysicsModal({
  currentParams,
  onlineLocked,
  onSave,
  onRestoreDefaults,
  onClose,
}: PhysicsModalProps) {
  const [draft, setDraft] = useState<PhysicsParams>(() => ({ ...currentParams }));

  // Escape closes without committing draft changes
  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [onClose]);

  const handleField = (key: keyof PhysicsParams, rawValue: number) => {
    if (onlineLocked || !Number.isFinite(rawValue)) {
      return;
    }
    setDraft((prev) => ({ ...prev, [key]: rawValue }));
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0D0A08]/80 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="physics-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div className="flex max-h-[calc(100dvh-2rem)] w-full max-w-md flex-col overflow-hidden rounded-2xl border border-[#C9A45C]/35 bg-[#1E1712] shadow-2xl">
        {/* Header (pinned) */}
        <div className="relative flex shrink-0 items-center justify-between bg-[#261D16] px-4 py-3.5 sm:px-5">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#C9A45C]/35 bg-[#1E1712] text-[#F2C15A]">
              <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <line x1="4" y1="21" x2="4" y2="14" />
                <line x1="4" y1="10" x2="4" y2="3" />
                <line x1="12" y1="21" x2="12" y2="12" />
                <line x1="12" y1="8" x2="12" y2="3" />
                <line x1="20" y1="21" x2="20" y2="16" />
                <line x1="20" y1="12" x2="20" y2="3" />
                <line x1="1" y1="14" x2="7" y2="14" />
                <line x1="9" y1="8" x2="15" y2="8" />
                <line x1="17" y1="16" x2="23" y2="16" />
              </svg>
            </span>
            <div>
              <h2 id="physics-modal-title" className="text-sm font-bold tracking-wide text-[#F6EBDA]">
                Physics Tuning
              </h2>
              <p className="text-[11px] text-[#A8957E]">Board feel &amp; rebound</p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close Physics Tuning"
            className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#C9A45C]/25 bg-[#1E1712] text-[#F0DFC0] transition hover:border-[#E2B86B]/70 hover:text-[#F2C15A]"
          >
            <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>

          {/* Subtle brass gradient divider */}
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-px bg-gradient-to-r from-transparent via-[#C9A45C]/45 to-transparent" />
        </div>

        {/* Scrollable Slider Body */}
        <div className="club-scroll min-h-0 flex-1 space-y-3.5 overflow-y-auto px-4 py-4 sm:px-5">
          {onlineLocked && (
            <div className="rounded-xl border border-[#C9A45C]/30 bg-[#2A2018] px-3 py-2 text-[11px] text-[#E2B86B]">
              Locked during Online 1v1 so both players share identical deterministic physics.
            </div>
          )}

          {PHYSICS_SLIDERS.map((slider) => (
            <label key={slider.key} className={`block ${onlineLocked ? 'opacity-55' : ''}`}>
              <div className="mb-1 flex items-baseline justify-between gap-2">
                <div className="min-w-0">
                  <span className="block text-xs font-semibold text-[#F6EBDA]">
                    {slider.label}
                  </span>
                  <span className="block text-[10px] text-[#A8957E]">{slider.helper}</span>
                </div>
                <span className="shrink-0 font-mono text-xs font-semibold tabular-nums text-[#F2C15A]">
                  {slider.format(draft[slider.key])}
                </span>
              </div>
              <input
                type="range"
                min={slider.min}
                max={slider.max}
                step={slider.step}
                disabled={onlineLocked}
                value={draft[slider.key]}
                onChange={(e) => handleField(slider.key, parseFloat(e.target.value))}
                className="mt-1 h-2 w-full cursor-pointer appearance-none rounded-full border border-[#2A1D12] bg-gradient-to-r from-[#5C3D1E] via-[#8F6432] to-[#C8924C] accent-[#F2C15A] disabled:cursor-not-allowed"
              />
            </label>
          ))}
        </div>

        {/* Pinned Footer Actions */}
        <div className="relative flex shrink-0 items-center gap-2.5 bg-[#261D16] px-4 py-3 sm:px-5">
          <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-[#C9A45C]/35 to-transparent" />
          <button
            type="button"
            disabled={onlineLocked}
            onClick={onRestoreDefaults}
            className="min-h-[42px] flex-1 rounded-xl border border-[#C9A45C]/40 bg-[#231B15] px-4 text-xs font-semibold text-[#F0DFC0] transition hover:border-[#E2B86B] hover:bg-[#2E241C] disabled:cursor-not-allowed disabled:opacity-45"
          >
            Default
          </button>
          <button
            type="button"
            disabled={onlineLocked}
            onClick={() => onSave(draft)}
            className="min-h-[42px] flex-1 rounded-xl border border-[#C9A45C]/50 bg-[#16653E] px-4 text-xs font-semibold text-[#F6EBDA] shadow-md transition hover:bg-[#1B7A4B] disabled:cursor-not-allowed disabled:opacity-45"
          >
            Save
          </button>
        </div>
      </div>
    </div>
  );
}
