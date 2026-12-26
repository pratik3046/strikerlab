import {
  BOARD_HALF,
  BOARD_SIZE,
  STRIKER_MAX_X,
  STRIKER_MIN_X,
  STRIKER_RADIUS,
} from './constants';
import { POCKETS } from './pockets';
import type { RuleEngine, RuleState } from './rules/types';
import { isStrikerBlocked, resolveLegalStrikerX } from './strikerPlacement';
import type { AiDifficulty, Piece, PieceKind, PlayerIndex, WorldState } from './types';
import { clamp } from './vector';

export interface AiShotPlan {
  strikerX: number;
  dirX: number;
  dirY: number;
  powerRatio: number;
  targetId: number;
}

interface DifficultyConfig {
  baselineSamples: number;
  angleJitterRad: number;
  powerJitter: number;
  minCutDot: number;
  queenWeight: number;
}

const DIFFICULTY_CONFIG: Record<AiDifficulty, DifficultyConfig> = {
  easy: {
    baselineSamples: 9,
    angleJitterRad: 0.145,
    powerJitter: 0.18,
    minCutDot: 0.45,
    queenWeight: 1.05,
  },
  medium: {
    baselineSamples: 15,
    angleJitterRad: 0.055,
    powerJitter: 0.08,
    minCutDot: 0.3,
    queenWeight: 1.3,
  },
  hard: {
    baselineSamples: 23,
    angleJitterRad: 0.012,
    powerJitter: 0.025,
    minCutDot: 0.2,
    queenWeight: 1.55,
  },
};

function isLineClear(
  world: WorldState,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  clearanceRadius: number,
  ignoreA: number,
  ignoreB: number,
): boolean {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= 1e-6) {
    return true;
  }

  const pieces = world.pieces;
  for (let i = 0; i < pieces.length; i++) {
    const p = pieces[i];
    if (!p.active || p.pocketed || p.id === ignoreA || p.id === ignoreB) {
      continue;
    }
    const t = ((p.x - x1) * dx + (p.y - y1) * dy) / lenSq;
    if (t <= 0.02 || t >= 0.98) {
      continue;
    }
    const projX = x1 + dx * t;
    const projY = y1 + dy * t;
    const distSq = (p.x - projX) * (p.x - projX) + (p.y - projY) * (p.y - projY);
    const minClear = p.radius + clearanceRadius;
    if (distSq < minClear * minClear) {
      return false;
    }
  }
  return true;
}

function isBaselineSlotClear(world: WorldState, x: number, y: number): boolean {
  return !isStrikerBlocked(world.pieces, x, y, STRIKER_RADIUS);
}

function targetValueWeight(
  kind: PieceKind,
  ruleState: RuleState,
  cfg: DifficultyConfig,
): number {
  if (kind === 'queen') {
    if (ruleState.mode === 'disc-pool') {
      return 0;
    }
    return cfg.queenWeight * (ruleState.mode === 'freestyle' ? 1.4 : 1.15);
  }
  if (ruleState.mode === 'freestyle') {
    return kind === 'white' ? 1.25 : 1.0;
  }
  return 1.0;
}

/**
 * Pure, mode-aware ghost-ball raycast AI that computes a baseline position and shot vector.
 * Zero DOM/browser/audio dependencies.
 */
export function computeAiShot(
  world: WorldState,
  ruleEngine: RuleEngine,
  ruleState: RuleState,
  player: PlayerIndex,
  baselineY: number,
  difficulty: AiDifficulty,
  rng: () => number = Math.random,
): AiShotPlan {
  const cfg = DIFFICULTY_CONFIG[difficulty];
  const strikerId = world.strikerId;
  const targetKinds = ruleEngine.getTargetKinds(ruleState, player);
  const targets: Piece[] = [];

  // Classic Carrom rule: with 1 own coin remaining and Queen still on the board, AI must target the Queen.
  const myColor = ruleState.playerColors[player];
  let ownRemaining = 0;
  let queenPiece: Piece | null = null;
  for (let i = 0; i < world.pieces.length; i++) {
    const p = world.pieces[i];
    if (!p.active || p.pocketed || p.id === strikerId) {
      continue;
    }
    if (p.kind === myColor) ownRemaining += 1;
    if (p.kind === 'queen') queenPiece = p;
  }
  const mustTargetQueen =
    ruleState.mode === 'carrom' &&
    ruleState.queenStatus === 'board' &&
    ownRemaining === 1 &&
    queenPiece !== null;

  if (mustTargetQueen && queenPiece) {
    targets.push(queenPiece);
  } else {
    for (let i = 0; i < world.pieces.length; i++) {
      const p = world.pieces[i];
      if (!p.active || p.pocketed || p.id === strikerId) {
        continue;
      }
      if (targetKinds.includes(p.kind)) {
        targets.push(p);
      }
    }
  }

  let bestScore = -Infinity;
  let bestPlan: AiShotPlan | null = null;

  const span = STRIKER_MAX_X - STRIKER_MIN_X;

  for (let s = 0; s < cfg.baselineSamples; s++) {
    const t = cfg.baselineSamples > 1 ? s / (cfg.baselineSamples - 1) : 0.5;
    const strikerX = STRIKER_MIN_X + t * span;

    if (!isBaselineSlotClear(world, strikerX, baselineY)) {
      continue;
    }

    for (let ti = 0; ti < targets.length; ti++) {
      const target = targets[ti];
      const weight = targetValueWeight(target.kind, ruleState, cfg);

      for (let pi = 0; pi < POCKETS.length; pi++) {
        const pocket = POCKETS[pi];

        const tpX = pocket.x - target.x;
        const tpY = pocket.y - target.y;
        const tpDist = Math.sqrt(tpX * tpX + tpY * tpY);
        if (tpDist < 1) {
          continue;
        }
        const tpNx = tpX / tpDist;
        const tpNy = tpY / tpDist;

        // Ghost ball point placed exactly (strikerRadius + coinRadius) behind target along pocket line
        const contactDist = STRIKER_RADIUS + target.radius;
        const ghostX = target.x - tpNx * contactDist;
        const ghostY = target.y - tpNy * contactDist;

        // Ignore ghost balls outside the playing surface
        if (
          ghostX < STRIKER_RADIUS ||
          ghostX > BOARD_SIZE - STRIKER_RADIUS ||
          ghostY < STRIKER_RADIUS ||
          ghostY > BOARD_SIZE - STRIKER_RADIUS
        ) {
          continue;
        }

        const sgX = ghostX - strikerX;
        const sgY = ghostY - baselineY;
        const sgDist = Math.sqrt(sgX * sgX + sgY * sgY);
        if (sgDist < 8) {
          continue;
        }
        const sgNx = sgX / sgDist;
        const sgNy = sgY / sgDist;

        // Cut angle quality: 1.0 = dead straight, 0.0 = 90° graze
        const cutDot = sgNx * tpNx + sgNy * tpNy;
        if (cutDot < cfg.minCutDot) {
          continue;
        }

        // Check line of sight for both segments
        const pathToTargetClear = isLineClear(
          world,
          strikerX,
          baselineY,
          ghostX,
          ghostY,
          STRIKER_RADIUS * 0.92,
          strikerId,
          target.id,
        );
        if (!pathToTargetClear) {
          continue;
        }

        const pathToPocketClear = isLineClear(
          world,
          target.x,
          target.y,
          pocket.x,
          pocket.y,
          target.radius * 0.88,
          strikerId,
          target.id,
        );
        if (!pathToPocketClear) {
          continue;
        }

        // Prefer straight cuts, closer pockets, and higher-value targets
        const distPenalty = (sgDist + tpDist * 1.15) / (BOARD_SIZE * 1.8);
        const score = (cutDot * 2.2 - distPenalty) * weight;

        if (score > bestScore) {
          bestScore = score;
          const basePower = clamp(0.42 + (sgDist + tpDist) / 1450 + (1 - cutDot) * 0.16, 0.36, 0.96);
          bestPlan = {
            strikerX,
            dirX: sgNx,
            dirY: sgNy,
            powerRatio: basePower,
            targetId: target.id,
          };
        }
      }
    }
  }

  // Fallback: aim a controlled scatter shot at the closest legal target coin
  if (!bestPlan) {
    let fallbackTarget: Piece | null = targets.length > 0 ? targets[0] : null;
    if (!fallbackTarget) {
      for (let i = 0; i < world.pieces.length; i++) {
        const p = world.pieces[i];
        if (p.active && !p.pocketed && p.id !== strikerId) {
          fallbackTarget = p;
          break;
        }
      }
    }

    const strikerX = resolveLegalStrikerX(
      world.pieces,
      BOARD_HALF,
      baselineY,
      STRIKER_RADIUS,
      STRIKER_MIN_X,
      STRIKER_MAX_X,
    ).x;

    const tx = fallbackTarget ? fallbackTarget.x : BOARD_HALF;
    const ty = fallbackTarget ? fallbackTarget.y : BOARD_HALF;
    const dx = tx - strikerX;
    const dy = ty - baselineY;
    const len = Math.sqrt(dx * dx + dy * dy) || 1;

    bestPlan = {
      strikerX,
      dirX: dx / len,
      dirY: dy / len,
      powerRatio: 0.72,
      targetId: fallbackTarget ? fallbackTarget.id : -1,
    };
  }

  // Apply difficulty-scaled human-like jitter
  const angle = Math.atan2(bestPlan.dirY, bestPlan.dirX);
  const jitteredAngle = angle + (rng() * 2 - 1) * cfg.angleJitterRad;
  const jitteredPower = clamp(
    bestPlan.powerRatio + (rng() * 2 - 1) * cfg.powerJitter,
    0.26,
    0.98,
  );

  return {
    strikerX: bestPlan.strikerX,
    dirX: Math.cos(jitteredAngle),
    dirY: Math.sin(jitteredAngle),
    powerRatio: jitteredPower,
    targetId: bestPlan.targetId,
  };
}
