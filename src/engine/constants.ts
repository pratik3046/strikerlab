import type { PhysicsParams } from './types';

/** Logical board playing surface size (1 unit = 1 mm, ICF 740x740 mm). */
export const BOARD_SIZE = 740;
export const BOARD_HALF = BOARD_SIZE / 2;

/** Wooden frame border thickness rendered outside the 740x740 surface. */
export const FRAME_THICKNESS = 68;
export const TOTAL_RENDER_SIZE = BOARD_SIZE + FRAME_THICKNESS * 2;

/** Piece radii in logical units (scaled up for bold, touch-friendly mobile Carrom proportions). */
export const COIN_RADIUS = 18.5; // 37.0 mm diameter
export const STRIKER_RADIUS = 24.0; // 48.0 mm diameter
export const POCKET_RADIUS = 26.5; // 53.0 mm diameter

/** Relative piece masses (ICF: coin ~5.2g, striker ~15g). */
export const COIN_MASS = 1.0;
export const QUEEN_MASS = 1.0;
export const STRIKER_MASS = 2.88;

/** ICF board geometry constants. */
export const CENTER_CIRCLE_RADIUS = 85;
export const CENTER_INNER_RADIUS = 15.9;

export const BASELINE_OUTER_OFFSET = 101.6;
export const BASELINE_WIDTH = 31.8;
export const BASELINE_CENTER_OFFSET = BASELINE_OUTER_OFFSET + BASELINE_WIDTH / 2;
/**
 * Inset of each baseline end-circle center from the adjacent inner rail.
 * Chosen so Math.SQRT2 * (inset - d) = 57.28 >= 2 * h + 18 (49.8) for clean corner clearance.
 */
export const BASELINE_END_MARGIN = 158;
export const BASELINE_MOON_RADIUS = 15.9;

/** Default striker placement Y (bottom baseline, facing up). */
export const STRIKER_BASELINE_Y = BOARD_SIZE - BASELINE_CENTER_OFFSET;
export const STRIKER_MIN_X = BASELINE_END_MARGIN;
export const STRIKER_MAX_X = BOARD_SIZE - BASELINE_END_MARGIN;

/** Maximum pull-back drag distance in logical board units. */
export const MAX_DRAG_DISTANCE = 140;

/** Fixed simulation step (120 Hz) with collision sub-stepping. */
export const FIXED_DT = 1 / 120;
export const PHYSICS_SUBSTEPS = 8;
export const MAX_ACCUMULATOR_DT = 0.05;

/** Default tunable physics parameters (ICF-inspired smooth powdered ply). */
export const DEFAULT_PHYSICS_PARAMS: Readonly<PhysicsParams> = {
  /** Linear sliding deceleration (board units / s^2). */
  friction: 390,
  /** Proportional viscous damping factor (1 / s) for realistic low-speed roll-out. */
  linearDamping: 0.42,
  /** Coefficient of restitution for piece-to-piece impacts (0..1). */
  pieceRestitution: 0.91,
  /** Coefficient of restitution for piece-to-rail impacts (0..1). */
  railRestitution: 0.78,
  /** Tangential friction factor during piece-to-piece impacts (0..1). */
  pieceTangentFriction: 0.08,
  /** Tangential friction factor during rail impacts (0..1). */
  railTangentFriction: 0.06,
  /** Fraction of pocket radius inside which a piece center falls into the pocket. */
  pocketCaptureFactor: 0.74,
  /** Maximum launch speed of the striker at full drag (board units / s). */
  maxLaunchSpeed: 1550,
  /** Speed threshold below which a moving piece snaps cleanly to rest. */
  sleepSpeed: 3.5,
  /** Maximum speed above which a piece skims partially over a pocket rim. */
  pocketRimMaxSpeed: 1200,
};
