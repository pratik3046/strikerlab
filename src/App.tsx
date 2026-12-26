import { useEffect, useRef, useState } from 'react';
import { DEFAULT_PHYSICS_PARAMS } from './engine/constants';
import type { CoinColor, GameMode, MatchConfig, PhysicsParams } from './engine/types';
import { GameController, type HudSnapshot } from './game/GameController';
import MatchEndModal from './ui/MatchEndModal';
import PhysicsModal, {
  clearSavedPhysicsParams,
  loadSavedPhysicsParams,
  persistPhysicsParams,
} from './ui/PhysicsModal';
import Scoreboard from './ui/Scoreboard';
import StartMenu from './ui/StartMenu';
import StrikerDragger from './ui/StrikerDragger';

const INITIAL_HUD: HudSnapshot = {
  phase: 'menu',
  config: {
    mode: 'carrom',
    playType: 'vs-ai',
    aiDifficulty: 'medium',
    preferredColor: 'white',
  },
  activePlayer: 0,
  playerColors: ['white', 'black'],
  scores: [0, 0],
  pocketedByPlayer: [0, 0],
  targetScore: 9,
  queenStatus: 'board',
  dueCoins: [0, 0],
  winner: null,
  toastMessage: '',
  toastKey: 0,
  allSleeping: true,
  aiThinking: false,
  strikerX: 0.5,
  strikerBlocked: false,
  muted: false,
  turnRemainingSec: 15,
  turnTimeLimitSec: 15,
  online: {
    active: false,
    connected: false,
    roomCode: null,
    status: 'idle',
    yourSeat: null,
    turnId: 0,
    pingMs: null,
    opponentConnected: false,
    opponentGraceSeconds: 0,
    opponentForfeited: false,
    error: null,
    rematchSelfReady: false,
    rematchOpponentReady: false,
  },
};

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const boardWrapRef = useRef<HTMLDivElement | null>(null);
  const controllerRef = useRef<GameController | null>(null);

  const [hud, setHud] = useState<HudSnapshot>(INITIAL_HUD);
  const [tunerOpen, setTunerOpen] = useState(false);
  const [params, setParams] = useState<PhysicsParams>(() => loadSavedPhysicsParams());

  // Apply persisted physics settings on mount (non-online default)
  useEffect(() => {
    controllerRef.current?.updateParams(params);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Pause shot timer while Physics Tuner drawer is open
  useEffect(() => {
    controllerRef.current?.setPaused(tunerOpen);
  }, [tunerOpen]);

  // Sync CSS variable --board-size directly from actual square board container size (zero React re-renders)
  useEffect(() => {
    const boardWrap = boardWrapRef.current;
    const stage = stageRef.current;
    if (!boardWrap || !stage) {
      return;
    }

    const syncBoardSize = () => {
      const rect = boardWrap.getBoundingClientRect();
      const pad = rect.width < 480 ? 8 : 16;
      const availW = Math.max(100, rect.width - pad * 2);
      const availH = Math.max(100, rect.height - pad * 2);
      const boardPx = Math.floor(Math.min(availW, availH));
      stage.style.setProperty('--board-size', `${boardPx}px`);
    };

    syncBoardSize();
    const ro = new ResizeObserver(syncBoardSize);
    ro.observe(boardWrap);
    return () => ro.disconnect();
  }, [hud.phase]);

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

  const handleStartMatch = (config: MatchConfig) => {
    controllerRef.current?.startMatch(config);
  };

  const handleCreateOnlineRoom = (mode: GameMode, preferredColor: CoinColor) => {
    void controllerRef.current?.createOnlineRoom(mode, preferredColor);
  };

  const handleJoinOnlineRoom = (roomCode: string) => {
    void controllerRef.current?.joinOnlineRoom(roomCode);
  };

  const handleClearOnlineError = () => {
    controllerRef.current?.clearOnlineError();
  };

  const handleRematch = () => {
    controllerRef.current?.rematch();
  };

  const handleReturnToMenu = () => {
    controllerRef.current?.returnToMenu();
  };

  const handleStrikerSlide = (player: 0 | 1, value: number) => {
    controllerRef.current?.setStrikerPositionForPlayer(player, value);
  };

  const handleToggleMute = () => {
    controllerRef.current?.toggleMute();
  };

  const handleSaveParams = (nextParams: PhysicsParams) => {
    setParams(nextParams);
    persistPhysicsParams(nextParams);
    controllerRef.current?.updateParams(nextParams);
    setTunerOpen(false);
    controllerRef.current?.showToast('Physics saved');
  };

  const handleResetParams = () => {
    const defaults = { ...DEFAULT_PHYSICS_PARAMS };
    setParams(defaults);
    clearSavedPhysicsParams();
    controllerRef.current?.resetParams();
    setTunerOpen(false);
    controllerRef.current?.showToast('Defaults restored');
  };

  const isOnline = hud.online.active;
  const isLocal2P = !isOnline && hud.config.playType === 'local-2p';

  const canInteractBase = hud.phase === 'playing' && hud.allSleeping && !hud.aiThinking;

  // Show top dragger in Local 2P (both ends visible), or in Online 1v1 when local player is seat 1.
  // Never render top dragger in vs-AI mode.
  const showTopDragger =
    (isLocal2P && hud.phase === 'playing') || (isOnline && hud.online.yourSeat === 1 && hud.phase === 'playing');
  const showBottomDragger =
    isLocal2P ||
    (!isOnline && hud.config.playType === 'vs-ai') ||
    (isOnline && hud.online.yourSeat !== 1);

  const topDraggerActive =
    canInteractBase && hud.activePlayer === 1 && (!isOnline || hud.online.yourSeat === 1);
  const bottomDraggerActive =
    canInteractBase && hud.activePlayer === 0 && (!isOnline || hud.online.yourSeat === 0);

  const normalizedStrikerX = Number.isFinite(hud.strikerX)
    ? Math.min(1, Math.max(0, hud.strikerX))
    : 0.5;

  return (
    <div className="relative flex h-dvh w-screen flex-col overflow-hidden overscroll-none bg-[#110D0A] text-[#F6EBDA] select-none">
      {/* Rich luxury clubroom radial studio backdrop */}
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'radial-gradient(circle at 50% 42%, #241B14 0%, #17120E 55%, #110D0A 100%)',
        }}
      />

      {/* Single-row luxury walnut Navbar (glass-free for smooth mobile 60-120 FPS) */}
      <header className="relative z-20 flex h-12 w-full shrink-0 items-center justify-between gap-2 bg-[#1E1712]/96 px-3 sm:px-4">
        {/* Left Brand Cluster */}
        <div className="flex min-w-0 shrink-0 items-center gap-2 whitespace-nowrap sm:gap-2.5">
          {/* Miniature inline SVG 8-point compass striker emblem */}
          <svg
            viewBox="0 0 36 36"
            className="h-7 w-7 shrink-0 drop-shadow-[0_2px_6px_rgba(0,0,0,0.45)]"
            aria-hidden="true"
          >
            <circle cx="18" cy="18" r="16" fill="#EFE0C4" stroke="#C9A45C" strokeWidth="1.6" />
            <circle cx="18" cy="18" r="13.2" fill="none" stroke="#1C1917" strokeWidth="0.9" />
            <circle cx="18" cy="18" r="11.4" fill="none" stroke="#C91E20" strokeWidth="0.85" />
            {[0, 45, 90, 135, 180, 225, 270, 315].map((deg, idx) => {
              const isCard = idx % 2 === 0;
              const tip = isCard ? 7.2 : 9.6;
              return (
                <g key={deg} transform={`rotate(${deg} 18 18)`}>
                  <polygon
                    points={`18,${tip} 16,15.6 18,18`}
                    fill={isCard ? '#1C1917' : '#7F1214'}
                  />
                  <polygon
                    points={`18,${tip} 20,15.6 18,18`}
                    fill={isCard ? '#C91E20' : '#EFE0C4'}
                  />
                </g>
              );
            })}
            <circle cx="18" cy="18" r="2.6" fill="#FBF2E2" stroke="#1C1917" strokeWidth="0.8" />
            <circle cx="18" cy="18" r="1.4" fill="#C91E20" />
          </svg>

          <h1 className="shrink-0 whitespace-nowrap text-sm font-bold tracking-[0.14em] uppercase text-[#F5E6C8] sm:text-[15px]">
            Striker<span className="text-[#E2B86B]">Lab</span>
          </h1>

          <span
            className={`hidden shrink-0 whitespace-nowrap rounded-full border px-2 py-0.5 text-[10px] font-semibold tracking-wider uppercase sm:inline-flex ${
              hud.config.mode === 'carrom'
                ? 'border-[#C9A45C]/40 bg-[#134E32]/85 text-[#EFE6CE]'
                : hud.config.mode === 'disc-pool'
                  ? 'border-[#C9A45C]/45 bg-[#12453A]/85 text-[#D8F3E5]'
                  : 'border-[#E2B86B]/45 bg-[#5C3A16]/75 text-[#F6DFA8]'
            }`}
          >
            {hud.config.mode === 'carrom'
              ? 'Classic'
              : hud.config.mode === 'disc-pool'
                ? 'Disc Pool'
                : 'Freestyle'}
          </span>

          {hud.online.active && hud.online.roomCode && (
            <span className="shrink-0 whitespace-nowrap rounded-full border border-[#C9A45C]/40 bg-[#2A2018] px-2 py-0.5 font-mono text-[10px] font-semibold tracking-widest text-[#F2C15A]">
              {hud.online.roomCode}
            </span>
          )}
        </div>

        {/* Right Action Controls (zero overlap, responsive icon+label collapse) */}
        <div className="flex shrink-0 items-center gap-1.5 whitespace-nowrap sm:gap-2">
          {/* Audio Toggle */}
          <button
            type="button"
            onClick={handleToggleMute}
            aria-label={hud.muted ? 'Unmute audio' : 'Mute audio'}
            aria-pressed={hud.muted}
            title={hud.muted ? 'Unmute Audio (M)' : 'Mute Audio (M)'}
            className={`inline-flex h-9 min-w-[36px] shrink-0 items-center justify-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium whitespace-nowrap transition ${
              hud.muted
                ? 'border-[#C91E20]/60 bg-[#3B1717] text-[#F9C6C6] hover:border-[#E03436]/80'
                : 'border-[#C9A45C]/25 bg-[#231B15] text-[#F0DFC0] hover:border-[#E2B86B]/60 hover:bg-[#2E241C]'
            }`}
          >
            {hud.muted ? (
              <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M11 5L6 9H2v6h4l5 4V5z" />
                <line x1="23" y1="9" x2="17" y2="15" />
                <line x1="17" y1="9" x2="23" y2="15" />
              </svg>
            ) : (
              <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M11 5L6 9H2v6h4l5 4V5z" />
                <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
                <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
              </svg>
            )}
            <span className="hidden rounded border border-[#C9A45C]/25 bg-[#1A140F] px-1 py-px font-mono text-[9px] text-[#A8957E] sm:inline">
              M
            </span>
          </button>

          {/* Reset (offline matches) */}
          {hud.phase !== 'menu' && !hud.online.active && (
            <button
              type="button"
              onClick={handleRematch}
              aria-label="Reset board (R)"
              title="Reset Board (R)"
              className="inline-flex h-9 min-w-[36px] shrink-0 items-center justify-center gap-1.5 rounded-lg border border-[#C9A45C]/25 bg-[#231B15] px-2.5 text-xs font-medium whitespace-nowrap text-[#F0DFC0] transition hover:border-[#E2B86B]/60 hover:bg-[#2E241C]"
            >
              <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
                <path d="M3 3v5h5" />
              </svg>
              <span className="hidden sm:inline">Reset</span>
              <span className="hidden rounded border border-[#C9A45C]/25 bg-[#1A140F] px-1 py-px font-mono text-[9px] text-[#A8957E] md:inline">
                R
              </span>
            </button>
          )}

          {/* Physics Tuner Toggle */}
          <button
            type="button"
            onClick={() => setTunerOpen((open) => !open)}
            aria-label="Toggle Physics Tuner"
            aria-pressed={tunerOpen}
            title="Physics Tuner"
            className={`inline-flex h-9 min-w-[36px] shrink-0 items-center justify-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium whitespace-nowrap transition ${
              tunerOpen
                ? 'border-[#F2C15A]/75 bg-[#3D2E1B] text-[#F2C15A] shadow-[0_0_10px_rgba(242,193,90,0.2)]'
                : 'border-[#C9A45C]/25 bg-[#231B15] text-[#F0DFC0] hover:border-[#E2B86B]/60 hover:bg-[#2E241C]'
            }`}
          >
            <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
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
            <span className="hidden md:inline">Physics</span>
          </button>

          {/* Menu / Leave */}
          {hud.phase !== 'menu' && (
            <button
              type="button"
              onClick={handleReturnToMenu}
              aria-label={hud.online.active ? 'Leave match' : 'Open menu'}
              title={hud.online.active ? 'Leave Match' : 'Main Menu'}
              className="inline-flex h-9 min-w-[36px] shrink-0 items-center justify-center gap-1.5 rounded-lg border border-[#C9A45C]/25 bg-[#231B15] px-2.5 text-xs font-medium whitespace-nowrap text-[#F0DFC0] transition hover:border-[#E2B86B]/60 hover:bg-[#2E241C]"
            >
              <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <rect x="3" y="3" width="7" height="7" rx="1.5" />
                <rect x="14" y="3" width="7" height="7" rx="1.5" />
                <rect x="3" y="14" width="7" height="7" rx="1.5" />
                <rect x="14" y="14" width="7" height="7" rx="1.5" />
              </svg>
              <span className="hidden sm:inline">{hud.online.active ? 'Leave' : 'Menu'}</span>
            </button>
          )}
        </div>

        {/* Subtle fading horizontal brass divider hairline */}
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-px bg-gradient-to-r from-transparent via-[#C9A45C]/35 to-transparent" />
      </header>

      {/* Normal Vertical Flex Game Stage (Scoreboard → Optional Top Dragger → Board → Bottom Dragger) */}
      <div
        ref={stageRef}
        className="relative flex min-h-0 flex-1 w-full flex-col items-center justify-between gap-1.5 px-1.5 py-1.5 sm:px-3"
      >
        {/* Slot 1: Scoreboard Header strictly ABOVE the board, flush to --board-size */}
        {hud.phase === 'playing' && (
          <Scoreboard
            mode={hud.config.mode}
            playType={hud.config.playType}
            activePlayer={hud.activePlayer}
            playerColors={hud.playerColors}
            scores={hud.scores}
            pocketedByPlayer={hud.pocketedByPlayer}
            targetScore={hud.targetScore}
            queenStatus={hud.queenStatus}
            dueCoins={hud.dueCoins}
            toastMessage={hud.toastMessage}
            toastKey={hud.toastKey}
            aiThinking={hud.aiThinking}
            turnRemainingSec={hud.turnRemainingSec}
            turnTimeLimitSec={hud.turnTimeLimitSec}
            online={hud.online}
          />
        )}

        {/* Slot 2a: Optional Top Wood-Track Striker Dragger (Local 2P Player 1, or Online Seat 1 only) */}
        {showTopDragger && (
          <div className="flex shrink-0 items-center justify-center">
            <StrikerDragger
              value={hud.activePlayer === 1 ? normalizedStrikerX : 0.5}
              active={topDraggerActive}
              blocked={topDraggerActive && hud.strikerBlocked}
              label="Player 2 top baseline striker position"
              onChange={(val) => handleStrikerSlide(1, val)}
            />
          </div>
        )}

        {/* Slot 2b: Square Board Container filling ONLY the remaining height/width */}
        <main
          ref={boardWrapRef}
          className="relative flex min-h-0 w-full flex-1 items-center justify-center will-change-transform"
          style={{ WebkitUserSelect: 'none' }}
        >
          <canvas
            ref={canvasRef}
            className="block touch-none select-none"
            style={{ touchAction: 'none', WebkitUserSelect: 'none' }}
            aria-label="Carrom board physics canvas"
          />
        </main>

        {/* Slot 3: Bottom Wood-Track Striker Dragger strictly BELOW the board */}
        <footer className="flex w-full shrink-0 items-center justify-center gap-3 pb-[max(0.25rem,env(safe-area-inset-bottom))]">
          {showBottomDragger && (
            <StrikerDragger
              value={hud.activePlayer === 0 ? normalizedStrikerX : 0.5}
              active={bottomDraggerActive}
              blocked={bottomDraggerActive && hud.strikerBlocked}
              label="Player 1 bottom baseline striker position"
              onChange={(val) => handleStrikerSlide(0, val)}
            />
          )}
        </footer>
      </div>

      {/* Top-level viewport modals (outside overflow-hidden stageRef / main to prevent clipping) */}
      {hud.phase === 'menu' && (
        <StartMenu
          initialConfig={hud.config}
          online={hud.online}
          onStart={handleStartMatch}
          onCreateOnlineRoom={handleCreateOnlineRoom}
          onJoinOnlineRoom={handleJoinOnlineRoom}
          onLeaveOnlineRoom={handleReturnToMenu}
          onClearOnlineError={handleClearOnlineError}
        />
      )}

      {hud.phase === 'ended' && (
        <MatchEndModal
          mode={hud.config.mode}
          playType={hud.config.playType}
          playerColors={hud.playerColors}
          winner={hud.winner}
          scores={hud.scores}
          queenStatus={hud.queenStatus}
          online={hud.online}
          onRematch={handleRematch}
          onMainMenu={handleReturnToMenu}
        />
      )}

      {tunerOpen && (
        <PhysicsModal
          currentParams={params}
          onlineLocked={hud.online.active}
          onSave={handleSaveParams}
          onRestoreDefaults={handleResetParams}
          onClose={() => setTunerOpen(false)}
        />
      )}
    </div>
  );
}
