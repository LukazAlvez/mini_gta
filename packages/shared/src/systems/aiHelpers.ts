import type { Entity } from "../ecs/components.js";
import type { GameWorld } from "../ecs/world.js";
import { clamp, wrapAngle } from "../math.js";
import { raycastMap, raycastTiles } from "../physics/collision.js";
import { T, isSolidTile, obstaclesNear, tileAt } from "../world/cityGen.js";

/**
 * Calcula ângulo de mira preditivo compensando a velocidade do alvo.
 * Usa fator de antecipação moderado para parecer natural e não um aimbot perfeito.
 */
export function computeLeadAim(
  shooter: Entity,
  target: Entity,
  bulletSpeed = 48,
  leadFactor = 0.72,
): number {
  const dx = target.t.x - shooter.t.x;
  const dy = target.t.y - shooter.t.y;
  const dist = Math.hypot(dx, dy);
  const t = clamp((dist / bulletSpeed) * leadFactor, 0, 0.45);
  const px = target.t.x + target.vel.x * t;
  const py = target.t.y + target.vel.y * t;
  return Math.atan2(py - shooter.t.y, px - shooter.t.x);
}

/**
 * Vetor de repulsão para afastar NPCs de veículos em chamas prestes a explodir.
 */
export function burningRepulsion(
  w: GameWorld,
  x: number,
  y: number,
  selfId: number,
  radius = 9,
): { rx: number; ry: number } {
  let rx = 0;
  let ry = 0;
  for (const v of w.vehicles()) {
    if (v.id === selfId || !v.vehicle || v.vehicle.wrecked || v.vehicle.burning <= 0) continue;
    const dx = x - v.t.x;
    const dy = y - v.t.y;
    if (Math.abs(dx) > radius || Math.abs(dy) > radius) continue;
    const d = Math.hypot(dx, dy);
    if (d > 0.05 && d < radius) {
      const push = (1 - d / radius) * 1.6;
      rx += (dx / d) * push;
      ry += (dy / d) * push;
    }
  }
  return { rx, ry };
}

const FOOT_PROBE_ANGLES = [0, 0.55, -0.55, 1.15, -1.15, 1.9, -1.9];

/**
 * Navegação a pé com leque de sondagem contra prédios, água, árvores/postes e carros em chamas.
 */
export function steerFootAroundObstacles(
  w: GameWorld,
  ent: Entity,
  desiredAngle: number,
  probeDist = 4.2,
): { mx: number; my: number; directClear: number } {
  const x = ent.t.x;
  const y = ent.t.y;
  const directClear = raycastTiles(
    w.map,
    x,
    y,
    Math.cos(desiredAngle),
    Math.sin(desiredAngle),
    probeDist,
  );

  // Pré-coleta obstáculos e veículos próximos UMA única vez fora do leque de ângulos
  const localObs = obstaclesNear(w.map, x, y, 2.8);
  const nearVehs: { x: number; y: number; burning: boolean }[] = [];
  for (const v of w.vehicles()) {
    if (Math.abs(v.t.x - x) > 4.2 || Math.abs(v.t.y - y) > 4.2) continue;
    nearVehs.push({ x: v.t.x, y: v.t.y, burning: !!(v.vehicle && v.vehicle.burning > 0) });
  }

  let bestAng = desiredAngle;
  let bestScore = -1e9;
  const sideBias = ent.id % 2 === 0 ? 1 : -1;

  for (let i = 0; i < FOOT_PROBE_ANGLES.length; i++) {
    const rel = FOOT_PROBE_ANGLES[i];
    const ang = desiredAngle + rel;
    const ca = Math.cos(ang);
    const sa = Math.sin(ang);
    const clear = rel === 0 ? directClear : raycastTiles(w.map, x, y, ca, sa, probeDist);

    let penalty = 0;
    const t1 = tileAt(w.map, x + ca * 1.15, y + sa * 1.15);
    const t2 = tileAt(w.map, x + ca * 2.35, y + sa * 2.35);
    if (isSolidTile(t1)) penalty += 7.5;
    if (isSolidTile(t2)) penalty += 3.5;

    const sx = x + ca * 1.35;
    const sy = y + sa * 1.35;
    for (let oi = 0; oi < localObs.length; oi++) {
      const obs = localObs[oi];
      const odx = sx - obs.x;
      const ody = sy - obs.y;
      const lim = obs.r + 0.5;
      if (odx * odx + ody * ody < lim * lim) {
        penalty += 4.2;
        break;
      }
    }

    for (let vi = 0; vi < nearVehs.length; vi++) {
      const nv = nearVehs[vi];
      const vdx = sx - nv.x;
      const vdy = sy - nv.y;
      if (vdx * vdx + vdy * vdy < 1.9 * 1.9) {
        penalty += nv.burning ? 8 : 2.2;
        break;
      }
    }

    const score =
      (clear / probeDist) * 2.4 -
      Math.abs(rel) * 0.55 -
      penalty +
      (rel * sideBias > 0 ? 0.04 : 0);

    if (score > bestScore) {
      bestScore = score;
      bestAng = ang;
    }
  }

  let mx = Math.cos(bestAng);
  let my = Math.sin(bestAng);
  const rep = burningRepulsion(w, x, y, ent.id, 8.5);
  mx += rep.rx;
  my += rep.ry;
  const len = Math.hypot(mx, my);
  if (len > 1e-4) {
    mx /= len;
    my /= len;
  }

  return { mx, my, directClear };
}

const VEH_WHISKERS = [-0.9, -0.45, 0, 0.45, 0.9];

/**
 * Direção veicular de perseguição com "bigodes" frontais para desviar de esquinas,
 * água, obstáculos e outros veículos, mantendo preferência por vias pavimentadas.
 */
export function steerVehiclePursuit(
  w: GameWorld,
  veh: Entity,
  targetX: number,
  targetY: number,
  dt: number,
  stuckTimer: number,
): {
  up: boolean;
  down: boolean;
  left: boolean;
  right: boolean;
  stuckTimer: number;
} {
  const spd = Math.hypot(veh.vel.x, veh.vel.y);
  if (spd < 1.6) stuckTimer += dt;
  else stuckTimer = Math.max(0, stuckTimer - dt * 2);

  const angToTarget = Math.atan2(targetY - veh.t.y, targetX - veh.t.x);
  const probeDist = clamp(11 + spd * 0.65, 11, 22);

  let bestWhisker = 0;
  let bestScore = -1e9;
  let leftClear = 0;
  let rightClear = 0;
  let centerClear = probeDist;

  for (const rel of VEH_WHISKERS) {
    const ang = veh.t.rot + rel;
    const ca = Math.cos(ang);
    const sa = Math.sin(ang);
    let clear = raycastMap(w.map, veh.t.x, veh.t.y, ca, sa, probeDist);

    // Verifica água, prédios e bônus de pista nos pontos intermediários
    let roadBonus = 0;
    for (const frac of [0.3, 0.65]) {
      const px = veh.t.x + ca * probeDist * frac;
      const py = veh.t.y + sa * probeDist * frac;
      const t = tileAt(w.map, px, py);
      if (isSolidTile(t)) {
        clear = Math.min(clear, probeDist * frac * 0.85);
      } else if (t === T.Road || t === T.Bridge) {
        roadBonus += 0.22;
      }
      for (const obs of obstaclesNear(w.map, px, py, 1.5)) {
        if (Math.hypot(px - obs.x, py - obs.y) < obs.r + 1.15) {
          clear = Math.min(clear, probeDist * frac);
          break;
        }
      }
    }

    // Penaliza veículos no caminho do bigode
    for (const other of w.vehicles()) {
      if (other.id === veh.id) continue;
      const odx = other.t.x - veh.t.x;
      const ody = other.t.y - veh.t.y;
      const proj = odx * ca + ody * sa;
      if (proj > 1 && proj < probeDist) {
        const perp = Math.abs(-odx * sa + ody * ca);
        if (perp < 2.2) {
          clear = Math.min(clear, proj - 1.5);
        }
      }
    }

    if (rel < -0.3) leftClear = Math.max(leftClear, clear);
    else if (rel > 0.3) rightClear = Math.max(rightClear, clear);
    else centerClear = clear;

    const targetAlign = Math.abs(wrapAngle(ang - angToTarget));
    const score = (clear / probeDist) * 2.6 + roadBonus - targetAlign * 0.95 - Math.abs(rel) * 0.12;
    if (score > bestScore) {
      bestScore = score;
      bestWhisker = rel;
    }
  }

  // Se estiver preso, dá ré virando para o lado com mais espaço livre
  if (stuckTimer > 0.95 && stuckTimer < 1.75) {
    const turnLeftInReverse = rightClear >= leftClear;
    return {
      up: false,
      down: true,
      left: turnLeftInReverse,
      right: !turnLeftInReverse,
      stuckTimer,
    };
  }
  if (stuckTimer >= 1.75) stuckTimer = 0;

  // Se o centro está livre e alinhado com o alvo, segue o ângulo direto do alvo
  const directDiff = wrapAngle(angToTarget - veh.t.rot);
  const steerDiff =
    centerClear > 9.5 && Math.abs(directDiff) < 0.45 ? directDiff : bestWhisker;

  return {
    up: true,
    down: false,
    left: steerDiff < -0.12,
    right: steerDiff > 0.12,
    stuckTimer,
  };
}

/**
 * Verifica se a coordenada (x, y) está visível para algum jogador ativo.
 * Bloqueia 360° em distância curta/média e, até o limite de renderização em 3ª pessoa,
 * verifica cone frontal amplo e oclusão por construções/terreno sólido.
 */
export function isInAnyPlayerView(
  w: GameWorld,
  players: Entity[],
  x: number,
  y: number,
  kind: "npc" | "vehicle" = "vehicle",
): boolean {
  const minAllAround = kind === "npc" ? 64 : 72;
  const maxViewDist = kind === "npc" ? 116 : 142;
  const minSq = minAllAround * minAllAround;
  const maxSq = maxViewDist * maxViewDist;

  for (let i = 0; i < players.length; i++) {
    const p = players[i];
    if (!p.character || p.character.interiorId != null) continue;
    const dx = x - p.t.x;
    const dy = y - p.t.y;
    const dSq = dx * dx + dy * dy;
    if (dSq < minSq) return true;
    if (dSq >= maxSq) continue;

    const dist = Math.sqrt(dSq);
    const ux = dx / dist;
    const uy = dy / dist;

    const aimAngle = p.character.aim ?? p.t.rot;
    let inCone = Math.cos(aimAngle) * ux + Math.sin(aimAngle) * uy > 0.2;
    if (!inCone && p.character.vehicleId != null) {
      const veh = w.get(p.character.vehicleId);
      if (veh) {
        inCone = Math.cos(veh.t.rot) * ux + Math.sin(veh.t.rot) * uy > 0.2;
      }
    }
    if (!inCone) continue;

    if (raycastTiles(w.map, p.t.x, p.t.y, ux, uy, dist) >= dist - 2.0) {
      return true;
    }
  }
  return false;
}
