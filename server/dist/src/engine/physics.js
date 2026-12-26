import { BOARD_HALF, BOARD_SIZE, COIN_MASS, COIN_RADIUS, PHYSICS_SUBSTEPS, QUEEN_MASS, STRIKER_BASELINE_Y, STRIKER_MASS, STRIKER_RADIUS, } from './constants';
import { applyPocketRimSlope, detectPocketCapture } from './pockets';
import { clamp } from './vector';
const MAX_EVENTS_PER_STEP = 64;
const POSITIONAL_SLOP = 0.01;
const POSITIONAL_PERCENT = 0.85;
function createPiece(id, kind, x, y, radius, mass) {
    return {
        id,
        kind,
        radius,
        mass,
        invMass: mass > 0 ? 1 / mass : 0,
        x,
        y,
        vx: 0,
        vy: 0,
        angle: 0,
        omega: 0,
        active: true,
        pocketed: false,
        pocketIndex: -1,
    };
}
function createEventBuffer() {
    const buffer = new Array(MAX_EVENTS_PER_STEP);
    for (let i = 0; i < MAX_EVENTS_PER_STEP; i++) {
        buffer[i] = {
            type: 'piece-hit',
            pieceId: -1,
            otherId: -1,
            speed: 0,
            pocketIndex: -1,
        };
    }
    return buffer;
}
function recordEvent(world, type, pieceId, otherId, speed, pocketIndex) {
    if (world.eventCount >= MAX_EVENTS_PER_STEP) {
        return;
    }
    const ev = world.eventBuffer[world.eventCount++];
    ev.type = type;
    ev.pieceId = pieceId;
    ev.otherId = otherId;
    ev.speed = speed;
    ev.pocketIndex = pocketIndex;
}
/**
 * Standard ICF hexagonal rack of 19 carrommen (1 queen, 9 white, 9 black) + 1 striker.
 */
export function createInitialWorld(mode = 'carrom') {
    const pieces = [];
    let nextId = 0;
    // Queen at the exact center (omitted in Disc Pool mode — 9 White + 9 Black = 18 coins)
    if (mode !== 'disc-pool') {
        pieces.push(createPiece(nextId++, 'queen', BOARD_HALF, BOARD_HALF, COIN_RADIUS, QUEEN_MASS));
    }
    // Inner ring (6 coins): alternating white and black
    const innerRingDist = COIN_RADIUS * 2.02;
    for (let i = 0; i < 6; i++) {
        const angle = (i * Math.PI) / 3 - Math.PI / 2;
        const kind = i % 2 === 0 ? 'white' : 'black';
        pieces.push(createPiece(nextId++, kind, BOARD_HALF + Math.cos(angle) * innerRingDist, BOARD_HALF + Math.sin(angle) * innerRingDist, COIN_RADIUS, COIN_MASS));
    }
    // Outer ring (12 coins): 6 corner coins (white) and 6 edge coins (black)
    const outerCornerDist = innerRingDist * 2;
    const outerEdgeDist = innerRingDist * Math.sqrt(3);
    for (let i = 0; i < 6; i++) {
        const cornerAngle = (i * Math.PI) / 3 - Math.PI / 2;
        pieces.push(createPiece(nextId++, 'white', BOARD_HALF + Math.cos(cornerAngle) * outerCornerDist, BOARD_HALF + Math.sin(cornerAngle) * outerCornerDist, COIN_RADIUS, COIN_MASS));
        const edgeAngle = cornerAngle + Math.PI / 6;
        pieces.push(createPiece(nextId++, 'black', BOARD_HALF + Math.cos(edgeAngle) * outerEdgeDist, BOARD_HALF + Math.sin(edgeAngle) * outerEdgeDist, COIN_RADIUS, COIN_MASS));
    }
    // Striker on the bottom baseline
    const strikerId = nextId++;
    pieces.push(createPiece(strikerId, 'striker', BOARD_HALF, STRIKER_BASELINE_Y, STRIKER_RADIUS, STRIKER_MASS));
    return {
        mode,
        pieces,
        strikerId,
        tick: 0,
        allSleeping: true,
        pocketedCount: 0,
        lastShotSpeed: 0,
        eventBuffer: createEventBuffer(),
        eventCount: 0,
    };
}
export function getStriker(world) {
    return world.pieces[world.strikerId];
}
export function resetStrikerToBaseline(world, x = BOARD_HALF) {
    const striker = getStriker(world);
    striker.x = x;
    striker.y = STRIKER_BASELINE_Y;
    striker.vx = 0;
    striker.vy = 0;
    striker.omega = 0;
    striker.active = true;
    striker.pocketed = false;
    striker.pocketIndex = -1;
}
export function isStrikerPlacementClear(world, x, y) {
    const striker = getStriker(world);
    const pieces = world.pieces;
    for (let i = 0; i < pieces.length; i++) {
        const p = pieces[i];
        if (p.id === striker.id || !p.active || p.pocketed) {
            continue;
        }
        const minDist = striker.radius + p.radius + 0.5;
        const dx = x - p.x;
        const dy = y - p.y;
        if (dx * dx + dy * dy < minDist * minDist) {
            return false;
        }
    }
    return true;
}
export function launchStriker(world, vx, vy) {
    const striker = getStriker(world);
    if (!striker.active || striker.pocketed) {
        return;
    }
    striker.vx = vx;
    striker.vy = vy;
    world.lastShotSpeed = Math.sqrt(vx * vx + vy * vy);
    world.allSleeping = false;
}
function applyFriction(piece, dt, params) {
    const vx = piece.vx;
    const vy = piece.vy;
    const speedSq = vx * vx + vy * vy;
    if (speedSq === 0) {
        piece.omega *= 0.85;
        if (Math.abs(piece.omega) < 0.05) {
            piece.omega = 0;
        }
        return;
    }
    const speed = Math.sqrt(speedSq);
    // Combine constant Coulomb sliding deceleration with slight viscous roll-out damping.
    const newSpeed = Math.max(0, speed - (params.friction + speed * params.linearDamping) * dt);
    if (newSpeed <= params.sleepSpeed && speed <= params.sleepSpeed * 2.5) {
        piece.vx = 0;
        piece.vy = 0;
        piece.omega = 0;
        return;
    }
    const scale = newSpeed / speed;
    piece.vx = vx * scale;
    piece.vy = vy * scale;
    // Angular damping
    const omegaDecay = Math.exp(-params.linearDamping * 5.5 * dt);
    piece.omega *= omegaDecay;
    piece.angle += piece.omega * dt;
}
function resolveRailCollision(world, piece, params) {
    const r = piece.radius;
    const maxCoord = BOARD_SIZE - r;
    const e = params.railRestitution;
    const mu = params.railTangentFriction;
    if (piece.x < r) {
        piece.x = r;
        if (piece.vx < 0) {
            const impact = -piece.vx;
            piece.vx = impact * e;
            piece.vy *= 1 - mu;
            piece.omega -= (piece.vy / r) * mu * 0.5;
            if (impact > 40) {
                recordEvent(world, 'rail-hit', piece.id, -1, impact, -1);
            }
        }
    }
    else if (piece.x > maxCoord) {
        piece.x = maxCoord;
        if (piece.vx > 0) {
            const impact = piece.vx;
            piece.vx = -impact * e;
            piece.vy *= 1 - mu;
            piece.omega += (piece.vy / r) * mu * 0.5;
            if (impact > 40) {
                recordEvent(world, 'rail-hit', piece.id, -1, impact, -1);
            }
        }
    }
    if (piece.y < r) {
        piece.y = r;
        if (piece.vy < 0) {
            const impact = -piece.vy;
            piece.vy = impact * e;
            piece.vx *= 1 - mu;
            piece.omega += (piece.vx / r) * mu * 0.5;
            if (impact > 40) {
                recordEvent(world, 'rail-hit', piece.id, -1, impact, -1);
            }
        }
    }
    else if (piece.y > maxCoord) {
        piece.y = maxCoord;
        if (piece.vy > 0) {
            const impact = piece.vy;
            piece.vy = -impact * e;
            piece.vx *= 1 - mu;
            piece.omega -= (piece.vx / r) * mu * 0.5;
            if (impact > 40) {
                recordEvent(world, 'rail-hit', piece.id, -1, impact, -1);
            }
        }
    }
}
function resolvePiecePair(world, a, b, params) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const minDist = a.radius + b.radius;
    const distSq = dx * dx + dy * dy;
    if (distSq >= minDist * minDist || distSq <= 1e-12) {
        return;
    }
    const dist = Math.sqrt(distSq);
    const nx = dx / dist;
    const ny = dy / dist;
    // Positional correction to prevent overlap drift
    const invMassSum = a.invMass + b.invMass;
    if (invMassSum <= 0) {
        return;
    }
    const penetration = minDist - dist;
    if (penetration > POSITIONAL_SLOP) {
        const corr = ((penetration - POSITIONAL_SLOP) / invMassSum) * POSITIONAL_PERCENT;
        a.x -= nx * corr * a.invMass;
        a.y -= ny * corr * a.invMass;
        b.x += nx * corr * b.invMass;
        b.y += ny * corr * b.invMass;
    }
    // Relative velocity along contact normal
    const rvx = b.vx - a.vx;
    const rvy = b.vy - a.vy;
    const velAlongNormal = rvx * nx + rvy * ny;
    if (velAlongNormal > 0) {
        return;
    }
    const e = params.pieceRestitution;
    const j = (-(1 + e) * velAlongNormal) / invMassSum;
    const impulseX = j * nx;
    const impulseY = j * ny;
    a.vx -= impulseX * a.invMass;
    a.vy -= impulseY * a.invMass;
    b.vx += impulseX * b.invMass;
    b.vy += impulseY * b.invMass;
    // Tangential friction impulse for subtle spin and cut-shot feel
    const tx = -ny;
    const ty = nx;
    const vt = rvx * tx + rvy * ty;
    const jtMax = j * params.pieceTangentFriction;
    const jt = clamp(-vt / invMassSum, -jtMax, jtMax);
    const txImpulse = jt * tx;
    const tyImpulse = jt * ty;
    a.vx -= txImpulse * a.invMass;
    a.vy -= tyImpulse * a.invMass;
    b.vx += txImpulse * b.invMass;
    b.vy += tyImpulse * b.invMass;
    // Approximate induced angular velocity from tangential slip
    a.omega -= (jt / a.radius) * a.invMass * 0.65;
    b.omega += (jt / b.radius) * b.invMass * 0.65;
    const impactSpeed = -velAlongNormal;
    if (impactSpeed > 25) {
        recordEvent(world, 'piece-hit', a.id, b.id, impactSpeed, -1);
    }
}
/**
 * Advances the physics world by one fixed tick using sub-stepping.
 * Pure, deterministic, and allocation-free.
 */
export function stepPhysics(world, dt, params) {
    world.eventCount = 0;
    const subDt = dt / PHYSICS_SUBSTEPS;
    const pieces = world.pieces;
    const count = pieces.length;
    for (let s = 0; s < PHYSICS_SUBSTEPS; s++) {
        // 1. Integrate positions
        for (let i = 0; i < count; i++) {
            const p = pieces[i];
            if (!p.active || p.pocketed) {
                continue;
            }
            p.x += p.vx * subDt;
            p.y += p.vy * subDt;
        }
        // 2. Pairwise circle-to-circle collisions
        for (let i = 0; i < count; i++) {
            const a = pieces[i];
            if (!a.active || a.pocketed) {
                continue;
            }
            for (let j = i + 1; j < count; j++) {
                const b = pieces[j];
                if (!b.active || b.pocketed) {
                    continue;
                }
                resolvePiecePair(world, a, b, params);
            }
        }
        // 3. Pocket detection & rail collisions
        for (let i = 0; i < count; i++) {
            const p = pieces[i];
            if (!p.active || p.pocketed) {
                continue;
            }
            const pocket = detectPocketCapture(p, params.pocketCaptureFactor, params.pocketRimMaxSpeed);
            if (pocket !== null) {
                const speed = Math.sqrt(p.vx * p.vx + p.vy * p.vy);
                p.active = false;
                p.pocketed = true;
                p.pocketIndex = pocket.index;
                p.vx = 0;
                p.vy = 0;
                p.omega = 0;
                p.x = pocket.x;
                p.y = pocket.y;
                world.pocketedCount += 1;
                recordEvent(world, 'pocket', p.id, -1, speed, pocket.index);
                continue;
            }
            resolveRailCollision(world, p, params);
        }
    }
    // 4. Apply rim slope pull, re-check capture, surface friction, hard anti-clip clamp & sleep state
    let anyMoving = false;
    for (let i = 0; i < count; i++) {
        const p = pieces[i];
        if (!p.active || p.pocketed) {
            continue;
        }
        const onSlope = applyPocketRimSlope(p, dt, params.pocketRimMaxSpeed);
        if (onSlope) {
            const pocket = detectPocketCapture(p, params.pocketCaptureFactor, params.pocketRimMaxSpeed);
            if (pocket !== null) {
                const speed = Math.sqrt(p.vx * p.vx + p.vy * p.vy);
                p.active = false;
                p.pocketed = true;
                p.pocketIndex = pocket.index;
                p.vx = 0;
                p.vy = 0;
                p.omega = 0;
                p.x = pocket.x;
                p.y = pocket.y;
                world.pocketedCount += 1;
                recordEvent(world, 'pocket', p.id, -1, speed, pocket.index);
                continue;
            }
        }
        applyFriction(p, dt, params);
        const r = p.radius;
        p.x = clamp(p.x, r, BOARD_SIZE - r);
        p.y = clamp(p.y, r, BOARD_SIZE - r);
        if (p.vx !== 0 || p.vy !== 0) {
            anyMoving = true;
        }
    }
    world.allSleeping = !anyMoving;
    world.tick += 1;
}
//# sourceMappingURL=physics.js.map