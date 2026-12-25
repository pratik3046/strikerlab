import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';

interface StrikerDraggerProps {
  /** Normalized striker baseline position in [0, 1]. */
  value: number;
  /** Whether this player's dragger is currently interactive & highlighted. */
  active: boolean;
  /** True when the striker is overlapping/touching a coin and cannot shoot yet. */
  blocked?: boolean;
  /** Accessible label for the dragger. */
  label: string;
  /** Optional short badge shown beside the track when relevant. */
  onChange: (normalizedX: number) => void;
}

/**
 * Tactile hardwood-track baseline dragger with an oversized ivory striker compass knob.
 * Uses direct Pointer Events + pointer capture for zero-lag mobile & desktop dragging.
 */
export default function StrikerDragger({
  value,
  active,
  blocked = false,
  label,
  onChange,
}: StrikerDraggerProps) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const draggingRef = useRef(false);
  const [dragging, setDragging] = useState(false);

  const clamped = Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0.5;
  const prevValueRef = useRef(clamped);
  const [jumping, setJumping] = useState(false);
  const jumpTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const delta = Math.abs(clamped - prevValueRef.current);
    prevValueRef.current = clamped;
    // Animate the knob only on a coin-hop jump, never during normal 1:1 sliding
    if (delta > 0.025) {
      setJumping(true);
      if (jumpTimerRef.current) clearTimeout(jumpTimerRef.current);
      jumpTimerRef.current = setTimeout(() => {
        setJumping(false);
        jumpTimerRef.current = null;
      }, 150);
    }
  }, [clamped]);

  useEffect(() => {
    return () => {
      if (jumpTimerRef.current) clearTimeout(jumpTimerRef.current);
    };
  }, []);

  const updateFromClientX = (clientX: number) => {
    const track = trackRef.current;
    if (!track) {
      return;
    }
    const rect = track.getBoundingClientRect();
    if (rect.width <= 0) {
      return;
    }
    // Account for half thumb overhang so the striker stops neatly at both track ends
    const pad = Math.min(18, rect.height * 0.65);
    const usable = Math.max(1, rect.width - pad * 2);
    const norm = Math.min(1, Math.max(0, (clientX - rect.left - pad) / usable));
    onChange(norm);
  };

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!active) {
      return;
    }
    draggingRef.current = true;
    setDragging(true);
    event.currentTarget.setPointerCapture(event.pointerId);
    updateFromClientX(event.clientX);
    event.preventDefault();
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current || !active) {
      return;
    }
    updateFromClientX(event.clientX);
  };

  const handlePointerEnd = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) {
      return;
    }
    draggingRef.current = false;
    setDragging(false);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  return (
    <div
      className={`relative flex min-h-[48px] items-center justify-center transition-opacity ${
        active ? 'opacity-100' : 'pointer-events-none opacity-40'
      }`}
      style={{
        width: 'clamp(220px, calc(var(--board-size, 420px) * 0.72), 420px)',
        maxWidth: '100%',
        touchAction: 'none',
        userSelect: 'none',
        WebkitUserSelect: 'none',
      }}
      role="slider"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(clamped * 100)}
      aria-disabled={!active}
      tabIndex={active ? 0 : -1}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerEnd}
      onPointerCancel={handlePointerEnd}
    >
      {/* Recessed Satin Hardwood Pill Track */}
      <div
        ref={trackRef}
        className="relative w-full rounded-full"
        style={{
          height: 'clamp(20px, 4.2vw, 28px)',
          border: '2px solid #2A1D12',
          background:
            'repeating-linear-gradient(0deg, rgba(64,38,14,0.09) 0px, rgba(64,38,14,0.09) 1px, transparent 1px, transparent 4px), linear-gradient(180deg, #C8924C 0%, #E4B671 42%, #B67B37 100%)',
          boxShadow:
            'inset 0 2px 5px rgba(0, 0, 0, 0.45), 0 4px 12px rgba(0, 0, 0, 0.5)',
        }}
      >
        {/* Subtle recessed center slot groove */}
        <div
          className="pointer-events-none absolute top-1/2 right-4 left-4 h-[3px] -translate-y-1/2 rounded-full"
          style={{
            background: 'rgba(42, 26, 12, 0.36)',
            boxShadow: 'inset 0 1px 2px rgba(0,0,0,0.45)',
          }}
        />

        {/* Oversized Ivory Striker Compass Knob */}
        <div
          className={`pointer-events-none absolute top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full ${
            active
              ? blocked
                ? 'shadow-[0_0_14px_rgba(225,29,42,0.68),0_4px_10px_rgba(0,0,0,0.55)]'
                : dragging
                  ? 'shadow-[0_0_18px_rgba(251,191,36,0.85),0_4px_10px_rgba(0,0,0,0.55)]'
                  : 'shadow-[0_0_12px_rgba(251,191,36,0.48),0_4px_10px_rgba(0,0,0,0.5)]'
              : 'shadow-[0_3px_8px_rgba(0,0,0,0.45)]'
          }`}
          style={{
            left: `calc(18px + ${clamped} * (100% - 36px))`,
            transition: jumping ? 'left 140ms cubic-bezier(0.22, 1, 0.36, 1)' : 'none',
            width: 'clamp(34px, 7.5vw, 44px)',
            height: 'clamp(34px, 7.5vw, 44px)',
            background:
              'radial-gradient(circle at 36% 32%, #FBF2E2 0%, #EFE0C4 62%, #CBB084 100%)',
            border: active
              ? blocked
                ? '2px solid #E11D2A'
                : '2px solid #f59e0b'
              : '2px solid #2A1D12',
          }}
        >
          {/* Miniature Inline SVG 8-Point Red-and-Black Compass Star Emblem */}
          <svg viewBox="0 0 40 40" className="h-full w-full" aria-hidden="true">
            <circle cx="20" cy="20" r="15.5" fill="none" stroke="#1C1917" strokeWidth="1.2" />
            <circle cx="20" cy="20" r="13.4" fill="none" stroke="#C91E20" strokeWidth="1.1" />
            {[0, 45, 90, 135, 180, 225, 270, 315].map((deg, idx) => {
              const isCard = idx % 2 === 0;
              const tip = isCard ? 7.4 : 10.2;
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
            <circle cx="20" cy="20" r="3" fill="#FBF2E2" stroke="#1C1917" strokeWidth="0.9" />
            <circle cx="20" cy="20" r="1.6" fill="#C91E20" />
          </svg>
        </div>
      </div>
    </div>
  );
}
