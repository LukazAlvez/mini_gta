import {
  BALL_DIAMETER,
  BALL_RADIUS,
  CUSHION_SEGMENTS,
  FIXED_DT,
  MAX_SHOT_SPEED,
  MIN_SHOT_SPEED,
  POCKETS,
  RESTITUTION_BALL,
  RESTITUTION_RAIL,
  ROLLING_DECEL,
  STOP_SPEED,
  TABLE_HEIGHT,
  TABLE_WIDTH,
  VISCOUS_DRAG,
} from "./constants";
import type { BallState, PhysicsEvent, ShotCommand, Vec2 } from "./types";

export interface StepTelemetry {
  events: PhysicsEvent[];
  firstCueContactBallId: number | null;
  anyRailHit: boolean;
}

export function cloneBalls(balls: BallState[]): BallState[] {
  return balls.map((b) => ({ ...b }));
}

export function applyShotImpulse(balls: BallState[], shot: ShotCommand): void {
  const cue = balls.find((b) => b.id === 0);
  if (!cue || cue.pocketed) return;

  const clampedPower = Math.max(0.04, Math.min(1, shot.power));
  // Slight quadratic curve gives finer control on gentle touch shots while preserving break power
  const speed = MIN_SHOT_SPEED + Math.pow(clampedPower, 1.35) * (MAX_SHOT_SPEED - MIN_SHOT_SPEED);
  cue.vx = Math.cos(shot.angle) * speed;
  cue.vy = Math.sin(shot.angle) * speed;
  cue.spinX = Math.max(-1, Math.min(1, shot.spinX));
  cue.spinY = Math.max(-1, Math.min(1, shot.spinY));
}

export function areBallsMoving(balls: BallState[]): boolean {
  for (let i = 0; i < balls.length; i++) {
    const b = balls[i];
    if (!b.pocketed && (b.vx !== 0 || b.vy !== 0)) {
      return true;
    }
  }
  return false;
}

/**
 * Advances the deterministic rigid-body simulation by one fixed step (dt = 1/120s).
 * Runs identically on server (authoritative) and client (prediction).
 */
export function stepPhysics(
  balls: BallState[],
  stepIndex: number,
  dt: number = FIXED_DT,
): StepTelemetry {
  const events: PhysicsEvent[] = [];
  let firstCueContactBallId: number | null = null;
  let anyRailHit = false;

  // 1. Integrate positions & apply cloth friction
  for (let i = 0; i < balls.length; i++) {
    const b = balls[i];
    if (b.pocketed) continue;

    b.x += b.vx * dt;
    b.y += b.vy * dt;

    const speed = Math.hypot(b.vx, b.vy);
    if (speed > 0) {
      // Viscous + rolling resistance
      const dragFactor = Math.max(0, 1 - VISCOUS_DRAG * dt);
      let nextSpeed = speed * dragFactor - ROLLING_DECEL * dt;
      if (nextSpeed <= STOP_SPEED && speed < 32) {
        nextSpeed = 0;
      } else if (nextSpeed < 0) {
        nextSpeed = 0;
      }

      if (nextSpeed === 0) {
        b.vx = 0;
        b.vy = 0;
        b.spinX = 0;
        b.spinY = 0;
      } else {
        const scale = nextSpeed / speed;
        b.vx *= scale;
        b.vy *= scale;
        // Spin gently decays over travel
        b.spinX *= Math.max(0, 1 - 1.35 * dt);
        b.spinY *= Math.max(0, 1 - 1.85 * dt);
      }
    }
  }

  // 2. Check pocket capture first so balls entering pockets don't snag on rails
  for (let i = 0; i < balls.length; i++) {
    const b = balls[i];
    if (b.pocketed) continue;

    for (let p = 0; p < POCKETS.length; p++) {
      const pocket = POCKETS[p];
      const dx = b.x - pocket.x;
      const dy = b.y - pocket.y;
      const distSq = dx * dx + dy * dy;
      const captureR = pocket.radius;
      if (distSq < captureR * captureR) {
        const speed = Math.hypot(b.vx, b.vy);
        b.pocketed = true;
        b.pocketId = pocket.id;
        b.vx = 0;
        b.vy = 0;
        b.spinX = 0;
        b.spinY = 0;
        b.x = pocket.x;
        b.y = pocket.y;
        events.push({
          type: "pocket",
          intensity: Math.min(1, Math.max(0.25, speed / 750)),
          ballA: b.id,
          pocketId: pocket.id,
          step: stepIndex,
        });
        break;
      }
    }
  }

  // 3. Ball-cushion collisions (line segments with rounded jaw endpoints)
  for (let i = 0; i < balls.length; i++) {
    const b = balls[i];
    if (b.pocketed) continue;

    for (let s = 0; s < CUSHION_SEGMENTS.length; s++) {
      const seg = CUSHION_SEGMENTS[s];
      const segDx = seg.x2 - seg.x1;
      const segDy = seg.y2 - seg.y1;
      const segLenSq = segDx * segDx + segDy * segDy;
      let t = ((b.x - seg.x1) * segDx + (b.y - seg.y1) * segDy) / segLenSq;
      t = Math.max(0, Math.min(1, t));

      const closestX = seg.x1 + t * segDx;
      const closestY = seg.y1 + t * segDy;
      const dx = b.x - closestX;
      const dy = b.y - closestY;
      const distSq = dx * dx + dy * dy;

      if (distSq < BALL_RADIUS * BALL_RADIUS) {
        const dist = Math.sqrt(distSq);
        let nx: number;
        let ny: number;
        if (dist > 0.0001) {
          nx = dx / dist;
          ny = dy / dist;
        } else {
          nx = seg.nx;
          ny = seg.ny;
        }

        // Push out of penetration
        const overlap = BALL_RADIUS - dist;
        b.x += nx * overlap;
        b.y += ny * overlap;

        const vn = b.vx * nx + b.vy * ny;
        if (vn < 0) {
          const impactSpeed = -vn;
          b.vx -= (1 + RESTITUTION_RAIL) * vn * nx;
          b.vy -= (1 + RESTITUTION_RAIL) * vn * ny;

          // Apply side english (spinX) tangentially on rail rebound
          if (Math.abs(b.spinX) > 0.02) {
            const tx = -ny;
            const ty = nx;
            const englishKick = b.spinX * Math.min(240, impactSpeed * 0.42);
            b.vx += tx * englishKick;
            b.vy += ty * englishKick;
            b.spinX *= 0.45;
          }

          anyRailHit = true;
          if (impactSpeed > 18) {
            events.push({
              type: "ball_rail",
              intensity: Math.min(1, impactSpeed / 700),
              ballA: b.id,
              step: stepIndex,
            });
          }
        }
      }
    }

    // Hard safety containment if a fast ball slipped behind a pocket throat
    const outOfBounds =
      b.x < -BALL_RADIUS ||
      b.x > TABLE_WIDTH + BALL_RADIUS ||
      b.y < -BALL_RADIUS ||
      b.y > TABLE_HEIGHT + BALL_RADIUS;
    if (outOfBounds) {
      let nearest = POCKETS[0];
      let bestDist = Infinity;
      for (const p of POCKETS) {
        const d = Math.hypot(b.x - p.x, b.y - p.y);
        if (d < bestDist) {
          bestDist = d;
          nearest = p;
        }
      }
      b.pocketed = true;
      b.pocketId = nearest.id;
      b.vx = 0;
      b.vy = 0;
      b.x = nearest.x;
      b.y = nearest.y;
      events.push({
        type: "pocket",
        intensity: 0.5,
        ballA: b.id,
        pocketId: nearest.id,
        step: stepIndex,
      });
    }
  }

  // 4. Ball-ball elastic collisions (2 positional/impulse iterations for tight rack breaks)
  const minDistSq = BALL_DIAMETER * BALL_DIAMETER;
  for (let iter = 0; iter < 2; iter++) {
    for (let i = 0; i < balls.length; i++) {
      const a = balls[i];
      if (a.pocketed) continue;

      for (let j = i + 1; j < balls.length; j++) {
        const b = balls[j];
        if (b.pocketed) continue;

        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const distSq = dx * dx + dy * dy;

        if (distSq < minDistSq && distSq > 1e-8) {
          const dist = Math.sqrt(distSq);
          const nx = dx / dist;
          const ny = dy / dist;

          // Positional separation
          const overlap = (BALL_DIAMETER - dist) * 0.505;
          a.x -= nx * overlap;
          a.y -= ny * overlap;
          b.x += nx * overlap;
          b.y += ny * overlap;

          // Relative velocity along normal
          const rvx = b.vx - a.vx;
          const rvy = b.vy - a.vy;
          const velAlongNormal = rvx * nx + rvy * ny;

          if (velAlongNormal < 0) {
            const cueBeforeSpeed = a.id === 0 ? Math.hypot(a.vx, a.vy) : b.id === 0 ? Math.hypot(b.vx, b.vy) : 0;
            const cueBeforeDirX =
              a.id === 0 && cueBeforeSpeed > 1
                ? a.vx / cueBeforeSpeed
                : b.id === 0 && cueBeforeSpeed > 1
                  ? b.vx / cueBeforeSpeed
                  : 0;
            const cueBeforeDirY =
              a.id === 0 && cueBeforeSpeed > 1
                ? a.vy / cueBeforeSpeed
                : b.id === 0 && cueBeforeSpeed > 1
                  ? b.vy / cueBeforeSpeed
                  : 0;

            const impulse = (-(1 + RESTITUTION_BALL) * velAlongNormal) / 2;
            a.vx -= impulse * nx;
            a.vy -= impulse * ny;
            b.vx += impulse * nx;
            b.vy += impulse * ny;

            // Track first contact made by cue ball
            if (a.id === 0 && firstCueContactBallId === null) {
              firstCueContactBallId = b.id;
            } else if (b.id === 0 && firstCueContactBallId === null) {
              firstCueContactBallId = a.id;
            }

            // Apply follow / draw spin (spinY) on cue ball impact
            const cueBall = a.id === 0 ? a : b.id === 0 ? b : null;
            if (cueBall && Math.abs(cueBall.spinY) > 0.05 && cueBeforeSpeed > 30) {
              const spinBoost = cueBall.spinY * Math.min(320, Math.abs(velAlongNormal) * 0.52);
              cueBall.vx += cueBeforeDirX * spinBoost;
              cueBall.vy += cueBeforeDirY * spinBoost;
              cueBall.spinY *= 0.25;
            }

            const impactSpeed = -velAlongNormal;
            if (iter === 0 && impactSpeed > 14) {
              events.push({
                type: "ball_ball",
                intensity: Math.min(1, impactSpeed / 780),
                ballA: a.id,
                ballB: b.id,
                step: stepIndex,
              });
            }
          }
        }
      }
    }
  }

  return { events, firstCueContactBallId, anyRailHit };
}

export interface AimPreviewResult {
  hitPoint: Vec2;
  hitBallId: number | null;
  objectDirection: Vec2 | null;
  cueDeflection: Vec2 | null;
}

/**
 * Raycasts from the cue ball along `angle` to compute the ghost ball center,
 * target object ball deflection line, and cue ball tangent line.
 */
export function computeAimPreview(balls: BallState[], angle: number): AimPreviewResult | null {
  const cue = balls.find((b) => b.id === 0);
  if (!cue || cue.pocketed) return null;

  const dirX = Math.cos(angle);
  const dirY = Math.sin(angle);

  let bestT = 2000;
  let hitBall: BallState | null = null;

  // Check cushion bounding box walls (inset by BALL_RADIUS)
  const minX = BALL_RADIUS;
  const maxX = TABLE_WIDTH - BALL_RADIUS;
  const minY = BALL_RADIUS;
  const maxY = TABLE_HEIGHT - BALL_RADIUS;

  if (Math.abs(dirX) > 1e-6) {
    const tx = dirX > 0 ? (maxX - cue.x) / dirX : (minX - cue.x) / dirX;
    if (tx > 0 && tx < bestT) bestT = tx;
  }
  if (Math.abs(dirY) > 1e-6) {
    const ty = dirY > 0 ? (maxY - cue.y) / dirY : (minY - cue.y) / dirY;
    if (ty > 0 && ty < bestT) bestT = ty;
  }

  // Check ray-circle intersection against every active object ball (expanded radius = 2 * BALL_RADIUS)
  const combinedR = BALL_DIAMETER;
  const combinedRSq = combinedR * combinedR;

  for (let i = 0; i < balls.length; i++) {
    const b = balls[i];
    if (b.id === 0 || b.pocketed) continue;

    const ocX = b.x - cue.x;
    const ocY = b.y - cue.y;
    const proj = ocX * dirX + ocY * dirY;
    if (proj <= 0) continue;

    const perpSq = ocX * ocX + ocY * ocY - proj * proj;
    if (perpSq >= combinedRSq) continue;

    const thc = Math.sqrt(combinedRSq - perpSq);
    const t = proj - thc;
    if (t > 0 && t < bestT) {
      bestT = t;
      hitBall = b;
    }
  }

  const hitPoint: Vec2 = {
    x: cue.x + dirX * bestT,
    y: cue.y + dirY * bestT,
  };

  if (!hitBall) {
    return {
      hitPoint,
      hitBallId: null,
      objectDirection: null,
      cueDeflection: null,
    };
  }

  const nx = (hitBall.x - hitPoint.x) / combinedR;
  const ny = (hitBall.y - hitPoint.y) / combinedR;

  // Cue ball deflection follows tangent perpendicular to normal
  const dot = dirX * nx + dirY * ny;
  const defX = dirX - dot * nx;
  const defY = dirY - dot * ny;
  const defLen = Math.hypot(defX, defY);

  return {
    hitPoint,
    hitBallId: hitBall.id,
    objectDirection: { x: nx, y: ny },
    cueDeflection: defLen > 0.05 ? { x: defX / defLen, y: defY / defLen } : null,
  };
}
