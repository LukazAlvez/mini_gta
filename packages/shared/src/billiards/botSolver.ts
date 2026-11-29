import { BALL_DIAMETER, POCKETS } from "./constants";
import type { BallState, ShotCommand, Vec2 } from "./types";

function isPathClear(
  balls: BallState[],
  from: Vec2,
  to: Vec2,
  ignoreIds: Set<number>,
): boolean {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const segLenSq = dx * dx + dy * dy;
  if (segLenSq < 1e-4) return true;
  const clearanceSq = (BALL_DIAMETER * 0.96) * (BALL_DIAMETER * 0.96);

  for (const b of balls) {
    if (b.pocketed || ignoreIds.has(b.id)) continue;
    const t = Math.max(0, Math.min(1, ((b.x - from.x) * dx + (b.y - from.y) * dy) / segLenSq));
    const projX = from.x + t * dx;
    const projY = from.y + t * dy;
    const distSq = (b.x - projX) * (b.x - projX) + (b.y - projY) * (b.y - projY);
    if (distSq < clearanceSq) {
      return false;
    }
  }
  return true;
}

/**
 * Geometric billiards AI shot solver running authoritatively on the server.
 * Accepts the list of legal target ball IDs for the current seat/mode.
 */
export function computeBotShot(
  balls: BallState[],
  legalTargetIds: number[],
  isBreakShot: boolean,
): ShotCommand {
  const cue = balls.find((b) => b.id === 0);
  const seqId = `bot-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

  if (!cue || cue.pocketed) {
    return { seqId, angle: 0, power: 0.5, spinX: 0, spinY: 0 };
  }

  // Opening break shot aimed squarely at head ball of rack
  if (isBreakShot) {
    const headBall = balls.find((b) => b.id === 1 && !b.pocketed);
    const target = headBall ?? { x: 740, y: 250 };
    const angle = Math.atan2(target.y - cue.y, target.x - cue.x) + (Math.random() - 0.5) * 0.015;
    return { seqId, angle, power: 0.96, spinX: 0, spinY: 0.25 };
  }

  const legalSet = new Set(legalTargetIds);
  const legalTargets = balls.filter((b) => !b.pocketed && b.id !== 0 && legalSet.has(b.id));

  let bestScore = -Infinity;
  let bestAngle = 0;
  let bestPower = 0.55;
  let bestSpinY = 0;

  for (const target of legalTargets) {
    for (const pocket of POCKETS) {
      const toPocketX = pocket.x - target.x;
      const toPocketY = pocket.y - target.y;
      const distObjToPocket = Math.hypot(toPocketX, toPocketY);
      if (distObjToPocket < 1) continue;

      const dirX = toPocketX / distObjToPocket;
      const dirY = toPocketY / distObjToPocket;

      const ghost: Vec2 = {
        x: target.x - dirX * BALL_DIAMETER,
        y: target.y - dirY * BALL_DIAMETER,
      };

      const cueToGhostX = ghost.x - cue.x;
      const cueToGhostY = ghost.y - cue.y;
      const distCueToGhost = Math.hypot(cueToGhostX, cueToGhostY);
      if (distCueToGhost < 2) continue;

      const shotDirX = cueToGhostX / distCueToGhost;
      const shotDirY = cueToGhostY / distCueToGhost;

      const cutCos = shotDirX * dirX + shotDirY * dirY;
      if (cutCos < 0.28) continue;

      const ignoreIds = new Set([0, target.id]);
      const cueClear = isPathClear(balls, cue, ghost, ignoreIds);
      const objClear = isPathClear(balls, target, pocket, ignoreIds);

      let score = cutCos * 120 - (distCueToGhost + distObjToPocket) * 0.085;
      if (!cueClear) score -= 95;
      if (!objClear) score -= 110;
      if (!pocket.isCorner) score += 6;

      if (score > bestScore) {
        bestScore = score;
        bestAngle = Math.atan2(cueToGhostY, cueToGhostX);
        const totalDist = distCueToGhost + distObjToPocket;
        bestPower = Math.max(0.32, Math.min(0.86, 0.28 + totalDist / 1150 + (1 - cutCos) * 0.16));
        bestSpinY = cutCos > 0.85 ? 0.15 : -0.1;
      }
    }
  }

  // Fallback: direct legal contact toward closest legal ball
  if (bestScore < -40 && legalTargets.length > 0) {
    let closest = legalTargets[0];
    let minD = Infinity;
    for (const t of legalTargets) {
      const d = Math.hypot(t.x - cue.x, t.y - cue.y);
      if (d < minD) {
        minD = d;
        closest = t;
      }
    }
    bestAngle = Math.atan2(closest.y - cue.y, closest.x - cue.x);
    bestPower = 0.48;
    bestSpinY = 0;
  }

  const jitter = (Math.random() - 0.5) * 0.018;
  return {
    seqId,
    angle: bestAngle + jitter,
    power: bestPower,
    spinX: 0,
    spinY: bestSpinY,
  };
}
