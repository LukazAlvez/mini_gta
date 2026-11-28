import type { System } from "../ecs/simulation";
import type { GameWorld } from "../ecs/world";
import type { Entity } from "../ecs/components";
import { generateCivilianAppearance } from "../content/appearance";
import { clamp, wrapAngle } from "../math";
import { findZone, getTrafficSignal, isSolidTile, obstaclesNear, T, TILE, tileAt, type CityMap } from "../world/cityGen";
import { burningRepulsion, isInAnyPlayerView } from "./aiHelpers";
import { exitVehicle } from "./character";

const TARGET_WALKERS = 26;
const TARGET_DRIVERS = 20;
const SPAWN_MIN_DIST = 64;
const VEH_SPAWN_MIN_DIST = 72;
const SPAWN_MAX_DIST = 158;
const DESPAWN_DIST = 185;
const PANIC_RADIUS = 24;
const PANIC_DURATION = 10;
const EXTRA_VEHICLE_CAP = 18;

const TRAFFIC_VEHICLE_POOL = [
  "uninho",
  "uninho",
  "golzinho",
  "golzinho",
  "fuskinha",
  "chevettao",
  "opala",
  "skyline",
  "motoca",
  "kombi",
  "kombi",
  "caminhonete",
  "caminhonete",
  "caminhao",
  "guincho",
  "viatura",
] as const;

const HIGHWAY_VEHICLE_POOL = [
  "caminhao",
  "caminhao",
  "carreta",
  "carreta",
  "guincho",
  "caminhonete",
  "caminhonete",
  "caminhonete",
  "kombi",
  "golzinho",
  "chevettao",
  "opala",
  "skyline",
  "uninho",
  "motoca",
  "viatura",
] as const;

const CIVILIAN_NAMES = [
  "Ana Paula", "Carlos", "Dona Maria", "Zé Carlos", "Júlia", "Pedro",
  "Fernanda", "Lucas", "Seu João", "Camila", "Rafael", "Beatriz",
  "Thiago", "Mariana", "Gabriel", "Larissa", "Marcos", "Patrícia",
  "Bruno", "Amanda", "Diego", "Letícia", "Mateus", "Vanessa",
  "Seu Chico", "Dona Rosa", "Vitor", "Gabi", "Danilo", "Renata",
];

const CIVILIAN_COLORS = [
  "#ff6b6b", "#4ecdc4", "#ffe66d", "#ff9f1c", "#a29bfe", "#55efc4",
  "#fd79a8", "#74b9ff", "#fab1a0", "#81ecec", "#f39c12", "#1abc9c",
  "#e84393", "#00cec9", "#fdcb6e", "#6c5ce7", "#e17055", "#00b894",
];

const CARDINALS: readonly [number, number][] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

const OCTALS: readonly [number, number][] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [Math.SQRT1_2, Math.SQRT1_2],
  [Math.SQRT1_2, -Math.SQRT1_2],
  [-Math.SQRT1_2, Math.SQRT1_2],
  [-Math.SQRT1_2, -Math.SQRT1_2],
];

const tileOf = (map: CityMap, tx: number, ty: number): T => {
  if (tx < 0 || ty < 0 || tx >= map.width || ty >= map.height) return T.Water;
  return map.tiles[ty * map.width + tx] as T;
};

function isNearBeach(map: CityMap, wx: number, wy: number): boolean {
  const orla = findZone(map, "orla_graciosa");
  if (orla) {
    const cx = orla.x + orla.w / 2;
    const cy = orla.y + orla.h / 2;
    if (Math.hypot(wx - cx, wy - cy) < 52) return true;
  }
  const tx = Math.floor(wx / TILE);
  const ty = Math.floor(wy / TILE);
  for (let dy = -6; dy <= 6; dy += 3) {
    for (let dx = -6; dx <= 6; dx += 3) {
      if (tileOf(map, tx + dx, ty + dy) === T.Sand) return true;
    }
  }
  return false;
}

const isDrivable = (t: T) => t === T.Road || t === T.Bridge;
const isWalkTile = (t: T) => t === T.Sidewalk || t === T.Plaza;

function nearestPlayerDist(players: Entity[], x: number, y: number): number {
  let best = Infinity;
  for (let i = 0; i < players.length; i++) {
    const p = players[i];
    const d = Math.hypot(p.t.x - x, p.t.y - y);
    if (d < best) best = d;
  }
  return best;
}

/** Mede distância lateral até sair de uma via dirigível e informa se bateu em canteiro central. */
function probeLateral(
  map: CityMap,
  x: number,
  y: number,
  ux: number,
  uy: number,
  maxDist = 10,
): { dist: number; hitMedian: boolean } {
  for (let d = 0.5; d <= maxDist; d += 0.5) {
    const t = tileAt(map, x + ux * d, y + uy * d);
    if (!isDrivable(t)) {
      return { dist: d, hitMedian: t === T.Median };
    }
  }
  return { dist: maxDist, hitMedian: false };
}

/** Mede distância longitudinal contínua em pista dirigível ao longo de um vetor unitário. */
function probeRoadSpan(map: CityMap, x: number, y: number, ux: number, uy: number, maxDist = 18): number {
  for (let d = 1.0; d <= maxDist; d += 1.0) {
    if (!isDrivable(tileAt(map, x + ux * d, y + uy * d))) {
      return d - 1.0;
    }
  }
  return maxDist;
}

/**
 * Analisa um tile de pista para determinar se pertence a um trecho reto ou curvo
 * (não cruzamento) e calcula a faixa mão-direita válida para spawn de tráfego.
 */
function analyzeRoadLane(
  map: CityMap,
  tx: number,
  ty: number,
  pickSecond: boolean,
): { x: number; y: number; rot: number; dirX: number; dirY: number } | null {
  if (!isDrivable(tileOf(map, tx, ty))) return null;

  let leftX = tx;
  while (leftX > 1 && isDrivable(tileOf(map, leftX - 1, ty)) && tx - leftX < 8) leftX--;
  let rightX = tx;
  while (rightX < map.width - 2 && isDrivable(tileOf(map, rightX + 1, ty)) && rightX - tx < 8) rightX++;
  const xSpan = rightX - leftX + 1;

  let topY = ty;
  while (topY > 1 && isDrivable(tileOf(map, tx, topY - 1)) && ty - topY < 8) topY--;
  let botY = ty;
  while (botY < map.height - 2 && isDrivable(tileOf(map, tx, botY + 1)) && botY - ty < 8) botY++;
  const ySpan = botY - topY + 1;

  // Trecho Norte-Sul reto
  if (xSpan <= 5 && ySpan >= 6) {
    const westEdge = tileOf(map, leftX - 1, ty);
    const eastEdge = tileOf(map, rightX + 1, ty);
    const y = (ty + 0.5) * TILE;
    if (eastEdge === T.Median) {
      return { x: (leftX + rightX + 1) * 0.5 * TILE, y, rot: Math.PI / 2, dirX: 0, dirY: 1 };
    }
    if (westEdge === T.Median) {
      return { x: (leftX + rightX + 1) * 0.5 * TILE, y, rot: -Math.PI / 2, dirX: 0, dirY: -1 };
    }
    if (pickSecond) {
      return { x: (rightX + 0.25) * TILE, y, rot: -Math.PI / 2, dirX: 0, dirY: -1 };
    }
    return { x: (leftX + 0.75) * TILE, y, rot: Math.PI / 2, dirX: 0, dirY: 1 };
  }

  // Trecho Leste-Oeste reto (avenidas, ruas locais e ponte)
  if (ySpan <= 6 && xSpan >= 6) {
    const northEdge = tileOf(map, tx, topY - 1);
    const southEdge = tileOf(map, tx, botY + 1);
    const x = (tx + 0.5) * TILE;
    if (southEdge === T.Median) {
      return { x, y: (topY + botY + 1) * 0.5 * TILE, rot: Math.PI, dirX: -1, dirY: 0 };
    }
    if (northEdge === T.Median) {
      return { x, y: (topY + botY + 1) * 0.5 * TILE, rot: 0, dirX: 1, dirY: 0 };
    }
    if (pickSecond) {
      return { x, y: (botY + 0.25) * TILE, rot: 0, dirX: 1, dirY: 0 };
    }
    return { x, y: (topY + 0.75) * TILE, rot: Math.PI, dirX: -1, dirY: 0 };
  }

  // Trecho curvo ou diagonal (rodovias sinuosas, parkways e rotatórias)
  const cx = (tx + 0.5) * TILE;
  const cy = (ty + 0.5) * TILE;
  let bestScore = -1;
  let bestUx = 1;
  let bestUy = 0;
  let bestRLat = { dist: 0, hitMedian: false };
  let bestLLat = { dist: 0, hitMedian: false };

  for (let k = 0; k < 12; k++) {
    const ang = (k / 12) * Math.PI;
    const ux = Math.cos(ang);
    const uy = Math.sin(ang);
    const rx = -uy;
    const ry = ux;
    const fwd = probeRoadSpan(map, cx, cy, ux, uy, 16);
    const bwd = probeRoadSpan(map, cx, cy, -ux, -uy, 16);
    if (fwd + bwd < 14) continue;
    const rLat = probeLateral(map, cx, cy, rx, ry, 9);
    const lLat = probeLateral(map, cx, cy, -rx, -ry, 9);
    const width = rLat.dist + lLat.dist;
    if (width < 4.0 || width > 18.0) continue;
    const score = fwd + bwd - width * 0.35;
    if (score > bestScore) {
      bestScore = score;
      bestUx = ux;
      bestUy = uy;
      bestRLat = rLat;
      bestLLat = lLat;
    }
  }

  if (bestScore < 0) return null;

  let dirX = bestUx;
  let dirY = bestUy;
  let rSpace = bestRLat;
  let lSpace = bestLLat;

  // Em via duplicada, canteiro central fica sempre à esquerda (mão direita)
  if (rSpace.hitMedian && !lSpace.hitMedian) {
    dirX = -bestUx;
    dirY = -bestUy;
    rSpace = bestLLat;
    lSpace = bestRLat;
  } else if (!lSpace.hitMedian && !rSpace.hitMedian && pickSecond) {
    dirX = -bestUx;
    dirY = -bestUy;
    rSpace = bestLLat;
    lSpace = bestRLat;
  }

  const rx = -dirY;
  const ry = dirX;
  const centerShift = lSpace.hitMedian
    ? (rSpace.dist - lSpace.dist) * 0.5
    : clamp((rSpace.dist - lSpace.dist) * 0.5 + 1.2, -lSpace.dist + 1.4, rSpace.dist - 1.4);

  return {
    x: cx + rx * centerShift,
    y: cy + ry * centerShift,
    rot: Math.atan2(dirY, dirX),
    dirX,
    dirY,
  };
}

/** Verifica se a direção candidata tem pista válida adiante e não entra na contramão de avenida. */
function isValidTurnDirection(map: CityMap, px: number, py: number, ndx: number, ndy: number): boolean {
  const rx = -ndy;
  const ry = ndx;
  for (const dist of [6, 10, 15, 20]) {
    const tx = px + ndx * dist;
    const ty = py + ndy * dist;
    if (!isDrivable(tileAt(map, tx, ty))) return false;
    if (dist >= 10) {
      // Se houver canteiro central à direita, a direção é contramão de avenida duplicada
      const rightProbe = probeLateral(map, tx, ty, rx, ry, 7.5);
      if (rightProbe.hitMedian && rightProbe.dist < 6.5) return false;
    }
  }
  return true;
}

/**
 * Sistema de vida urbana: pedestres nas calçadas, pânico/fuga sob perigo e motoristas
 * civis circulando pelas avenidas e ruas de Palmas.
 */
export function createTrafficSystem(): System {
  const trafficVehicles = new Set<number>();
  const stuckTime = new Map<number, number>();
  const reverseTime = new Map<number, number>();
  const reverseSteer = new Map<number, number>();
  const overtakePlan = new Map<number, { side: number; until: number }>();
  const waitBehindCar = new Map<number, number>();
  const hornCooldownAi = new Map<number, number>();
  const hornPulse = new Map<number, number>();
  let manageTimer = 0.2;
  let lastPanicTime = -99;
  let lastPanicX = 0;
  let lastPanicY = 0;

  function panicNear(
    w: GameWorld,
    x: number,
    y: number,
    radius: number,
    directVictimId?: number,
    sourceX?: number,
    sourceY?: number,
  ) {
    if (
      directVictimId == null &&
      w.time - lastPanicTime < 0.28 &&
      Math.abs(x - lastPanicX) < 9 &&
      Math.abs(y - lastPanicY) < 9
    ) {
      return;
    }
    lastPanicTime = w.time;
    lastPanicX = x;
    lastPanicY = y;
    const r2 = radius * radius;
    const sx = sourceX ?? x;
    const sy = sourceY ?? y;
    for (const e of w.characters()) {
      const ai = e.ai;
      if (!ai || ai.kind !== "civilian" || e.health?.dead) continue;
      const dx = e.t.x - x;
      const dy = e.t.y - y;
      const isDirect = directVictimId != null && e.id === directVictimId;
      if (!isDirect && (Math.abs(dx) > radius || Math.abs(dy) > radius || dx * dx + dy * dy > r2)) continue;

      if (e.character!.vehicleId != null) {
        // Motorista baleado diretamente ou em veículo em perigo acelera / foge
        ai.panicUntil = w.time + PANIC_DURATION;
        if (isDirect) {
          ai.targetSpeed = Math.max(ai.targetSpeed, 11);
        }
        continue;
      }

      let fx = e.t.x - sx;
      let fy = e.t.y - sy;
      const len = Math.hypot(fx, fy);
      if (len > 1e-3) {
        fx /= len;
        fy /= len;
      } else {
        const a = w.rng.range(0, Math.PI * 2);
        fx = Math.cos(a);
        fy = Math.sin(a);
      }
      ai.mode = "flee";
      ai.dirX = fx;
      ai.dirY = fy;
      ai.panicUntil = w.time + PANIC_DURATION;
      ai.timer = 0.35;
    }
  }

  function spawnWalker(w: GameWorld, players: Entity[]): boolean {
    const anchor = w.rng.pick(players);
    for (let attempt = 0; attempt < 36; attempt++) {
      const ang = w.rng.range(0, Math.PI * 2);
      const dist = w.rng.range(SPAWN_MIN_DIST, 148);
      const tx = Math.floor((anchor.t.x + Math.cos(ang) * dist) / TILE);
      const ty = Math.floor((anchor.t.y + Math.sin(ang) * dist) / TILE);
      if (tx < 4 || ty < 4 || tx >= w.map.width - 4 || ty >= w.map.height - 4) continue;
      const tCur = tileOf(w.map, tx, ty);
      if (tCur !== T.Sidewalk && tCur !== T.Plaza) continue;

      const wx = (tx + 0.5) * TILE;
      const wy = (ty + 0.5) * TILE;
      if (isInAnyPlayerView(w, players, wx, wy, "npc")) continue;
      if (obstaclesNear(w.map, wx, wy, 0.85).length > 0) continue;

      let crowded = false;
      for (const c of w.characters()) {
        if (Math.hypot(c.t.x - wx, c.t.y - wy) < 2.2) { crowded = true; break; }
      }
      if (crowded) continue;
      for (const v of w.vehicles()) {
        if (Math.hypot(v.t.x - wx, v.t.y - wy) < 2.6) { crowded = true; break; }
      }
      if (crowded) continue;

      // Escolhe direção inicial seguindo a calçada
      const validDirs = CARDINALS.filter(([dx, dy]) => tileOf(w.map, tx + dx, ty + dy) === T.Sidewalk);
      const [dirX, dirY] = validDirs.length > 0 ? w.rng.pick(validDirs) : w.rng.pick(CARDINALS);

      const appearance = generateCivilianAppearance(w.rng, { nearBeach: isNearBeach(w.map, wx, wy) });
      const civ = w.spawnCharacter({
        x: wx,
        y: wy,
        rot: Math.atan2(dirY, dirX),
        playerId: null,
        name: w.rng.pick(CIVILIAN_NAMES),
        color: appearance.topColor || w.rng.pick(CIVILIAN_COLORS),
        appearance,
        weapons: [],
        hp: 45,
      });
      civ.ai = {
        kind: "civilian",
        mode: "walk",
        dirX,
        dirY,
        timer: w.rng.range(4, 12),
        panicUntil: 0,
        targetSpeed: 1,
        homeVehicleId: null,
      };
      return true;
    }
    return false;
  }

  function isHighwayCoord(map: CityMap, wx: number, wy: number): boolean {
    const tx = wx / TILE;
    const ty = wy / TILE;
    for (const d of map.districts) {
      if (tx >= d.x0 && ty >= d.y0 && tx < d.x1 && ty < d.y1) {
        return d.kind === "rodovia" || d.kind === "rural";
      }
    }
    return false;
  }

  function seatNewDriver(w: GameWorld, vehicle: Entity, dirX: number, dirY: number): Entity {
    const onHighway = isHighwayCoord(w.map, vehicle.t.x, vehicle.t.y);
    const appearance = generateCivilianAppearance(w.rng, { nearBeach: isNearBeach(w.map, vehicle.t.x, vehicle.t.y) });
    const civ = w.spawnCharacter({
      x: vehicle.t.x,
      y: vehicle.t.y,
      rot: vehicle.t.rot,
      playerId: null,
      name: w.rng.pick(CIVILIAN_NAMES),
      color: appearance.topColor || w.rng.pick(CIVILIAN_COLORS),
      appearance,
      weapons: [],
      hp: 45,
    });
    vehicle.vehicle!.seats[0] = civ.id;
    civ.character!.vehicleId = vehicle.id;
    civ.character!.seat = 0;
    civ.ai = {
      kind: "civilian",
      mode: "drive",
      dirX,
      dirY,
      timer: onHighway ? w.rng.range(4, 9) : w.rng.range(2, 5),
      panicUntil: 0,
      targetSpeed: onHighway ? w.rng.range(15, 22) : w.rng.range(6.5, 11),
      homeVehicleId: vehicle.id,
    };
    return civ;
  }

  function spawnDriver(w: GameWorld, players: Entity[], totalVehicles: number): boolean {
    const preferReuse = totalVehicles >= w.settings.maxVehicles + 8 || w.rng.chance(0.35);

    // 1. Tenta assumir um veículo estacionado/vazio já existente na faixa de alcance
    if (preferReuse) {
      const candidates: Entity[] = [];
      for (const v of w.vehicles()) {
        const vc = v.vehicle!;
        if (vc.wrecked || vc.burning > 0 || v.tags.mission) continue;
        if (!vc.seats.every((s) => s == null)) continue;
        if (!(TRAFFIC_VEHICLE_POOL as readonly string[]).includes(vc.defId)) continue;
        const d = nearestPlayerDist(players, v.t.x, v.t.y);
        if (d < VEH_SPAWN_MIN_DIST || d > SPAWN_MAX_DIST) continue;
        if (isInAnyPlayerView(w, players, v.t.x, v.t.y, "vehicle")) continue;
        const tx = Math.floor(v.t.x / TILE);
        const ty = Math.floor(v.t.y / TILE);
        if (!isDrivable(tileOf(w.map, tx, ty))) continue;
        candidates.push(v);
      }
      if (candidates.length > 0) {
        const v = w.rng.pick(candidates);
        const tx = Math.floor(v.t.x / TILE);
        const ty = Math.floor(v.t.y / TILE);
        const lane = analyzeRoadLane(w.map, tx, ty, w.rng.chance(0.5));
        if (lane && !isInAnyPlayerView(w, players, lane.x, lane.y, "vehicle")) {
          let blocked = false;
          for (const o of w.vehicles()) {
            if (o.id === v.id) continue;
            if (Math.hypot(o.t.x - lane.x, o.t.y - lane.y) < 6.5) { blocked = true; break; }
          }
          if (!blocked) {
            v.t.x = lane.x;
            v.t.y = lane.y;
            v.t.rot = lane.rot;
            seatNewDriver(w, v, lane.dirX, lane.dirY);
            return true;
          }
        }
      }
    }

    // 2. Spawna um novo veículo de tráfego alinhado a uma via T.Road / T.Bridge
    const anchor = w.rng.pick(players);
    for (let attempt = 0; attempt < 40; attempt++) {
      const ang = w.rng.range(0, Math.PI * 2);
      const dist = w.rng.range(VEH_SPAWN_MIN_DIST, SPAWN_MAX_DIST);
      const tx = Math.floor((anchor.t.x + Math.cos(ang) * dist) / TILE);
      const ty = Math.floor((anchor.t.y + Math.sin(ang) * dist) / TILE);
      if (tx < 4 || ty < 4 || tx >= w.map.width - 4 || ty >= w.map.height - 4) continue;

      const lane = analyzeRoadLane(w.map, tx, ty, w.rng.chance(0.5));
      if (!lane) continue;
      if (isInAnyPlayerView(w, players, lane.x, lane.y, "vehicle")) continue;
      if (!isDrivable(tileAt(w.map, lane.x + lane.dirX * 8, lane.y + lane.dirY * 8))) continue;
      if (obstaclesNear(w.map, lane.x, lane.y, 2.2).length > 0) continue;

      let blocked = false;
      for (const o of w.vehicles()) {
        if (Math.hypot(o.t.x - lane.x, o.t.y - lane.y) < 9.5) { blocked = true; break; }
      }
      if (blocked) continue;
      for (const c of w.characters()) {
        if (Math.hypot(c.t.x - lane.x, c.t.y - lane.y) < 4.5) { blocked = true; break; }
      }
      if (blocked) continue;

      const pool = isHighwayCoord(w.map, lane.x, lane.y) ? HIGHWAY_VEHICLE_POOL : TRAFFIC_VEHICLE_POOL;
      const defId = w.rng.pick(pool);
      if (!w.content.vehicles.has(defId)) continue;
      const v = w.spawnVehicle(defId, lane.x, lane.y, lane.rot);
      trafficVehicles.add(v.id);
      seatNewDriver(w, v, lane.dirX, lane.dirY);
      return true;
    }
    return false;
  }

  function pickWalkDirection(w: GameWorld, e: Entity, curX: number, curY: number): [number, number] {
    const tx = Math.floor(e.t.x / TILE);
    const ty = Math.floor(e.t.y / TILE);
    const perp: [number, number][] = [];
    const same: [number, number][] = [];
    const back: [number, number][] = [];

    for (const [dx, dy] of CARDINALS) {
      const t1 = tileOf(w.map, tx + dx, ty + dy);
      if (!isWalkTile(t1)) continue;
      if (obstaclesNear(w.map, e.t.x + dx * 1.4, e.t.y + dy * 1.4, 0.55).length > 0) continue;
      if (dx === curX && dy === curY) same.push([dx, dy]);
      else if (dx === -curX && dy === -curY) back.push([dx, dy]);
      else perp.push([dx, dy]);
    }

    if (perp.length > 0) return w.rng.pick(perp);
    if (same.length > 0) return same[0];
    if (back.length > 0) return back[0];

    // Suporte a calçadas curvas/diagonais
    for (const [dx, dy] of OCTALS.slice(4)) {
      const ntx = Math.floor((e.t.x + dx * TILE) / TILE);
      const nty = Math.floor((e.t.y + dy * TILE) / TILE);
      if (isWalkTile(tileOf(w.map, ntx, nty)) && obstaclesNear(w.map, e.t.x + dx * 1.4, e.t.y + dy * 1.4, 0.55).length === 0) {
        return [dx, dy];
      }
    }

    // Se saiu da calçada (ex.: após fugir), procura qualquer direção não sólida preferindo calçada próxima
    let bestDir: [number, number] = [-curX || 1, -curY];
    let bestScore = -Infinity;
    for (const [dx, dy] of CARDINALS) {
      const nt = tileOf(w.map, tx + dx, ty + dy);
      if (isSolidTile(nt)) continue;
      let score = 0;
      if (isWalkTile(nt)) score += 10;
      else if (isWalkTile(tileOf(w.map, tx + dx * 2, ty + dy * 2))) score += 6;
      else if (isWalkTile(tileOf(w.map, tx + dx * 3, ty + dy * 3))) score += 3;
      if (dx === curX && dy === curY) score += 1;
      score += w.rng.next() * 0.5;
      if (score > bestScore) { bestScore = score; bestDir = [dx, dy]; }
    }
    return bestDir;
  }

  function updateWalker(w: GameWorld, e: Entity, dt: number) {
    const ai = e.ai!;
    if (ai.kind !== "civilian") return;
    const inp = e.input!;
    inp.fire = false;
    inp.aiming = false;
    inp.handbrake = false;
    inp.run = false;

    ai.timer -= dt;
    const aheadX = e.t.x + ai.dirX * 1.5;
    const aheadY = e.t.y + ai.dirY * 1.5;
    const aheadTile = tileAt(w.map, aheadX, aheadY);
    const curTile = tileAt(w.map, e.t.x, e.t.y);
    const speed = Math.hypot(e.vel.x, e.vel.y);

    // Detecta esquina, fim de calçada, parede ou bloqueio
    let blockedByCar = false;
    for (const v of w.vehicles()) {
      if (Math.abs(v.t.x - aheadX) < 2.2 && Math.abs(v.t.y - aheadY) < 2.2) {
        blockedByCar = true;
        break;
      }
    }

    const stuck = speed < 0.7 ? (stuckTime.get(e.id) ?? 0) + dt : 0;
    stuckTime.set(e.id, stuck);

    const hitEdge = (isWalkTile(curTile) && !isWalkTile(aheadTile)) || isSolidTile(aheadTile) || blockedByCar;
    if (hitEdge || stuck > 0.65 || ai.timer <= 0) {
      const [ndx, ndy] = pickWalkDirection(w, e, ai.dirX, ai.dirY);
      ai.dirX = ndx;
      ai.dirY = ndy;
      ai.timer = w.rng.range(4, 12);
      stuckTime.set(e.id, 0);
    }

    // Desvio proativo de veículos em alta velocidade vindo na direção do pedestre
    let dodgeX = 0;
    let dodgeY = 0;
    for (const v of w.vehicles()) {
      const spd = Math.hypot(v.vel.x, v.vel.y);
      if (spd < 4) continue;
      const toPedX = e.t.x - v.t.x;
      const toPedY = e.t.y - v.t.y;
      const d2 = toPedX * toPedX + toPedY * toPedY;
      if (d2 > 121 || d2 < 0.01) continue;
      const vx = v.vel.x / spd;
      const vy = v.vel.y / spd;
      const fwd = toPedX * vx + toPedY * vy;
      if (fwd > 0 && fwd < 10.5) {
        const latSigned = -toPedX * vy + toPedY * vx;
        if (Math.abs(latSigned) < 2.6) {
          const sign = latSigned >= 0 ? 1 : -1;
          dodgeX += -vy * sign * 1.4;
          dodgeY += vx * sign * 1.4;
          if (fwd < 7.5) inp.run = true;
        }
      }
    }

    const burnRep = burningRepulsion(w, e.t.x, e.t.y, e.id, 8.5);
    if (Math.hypot(burnRep.rx, burnRep.ry) > 0.25) inp.run = true;

    // Desvio suave de postes e árvores na calçada (movimento diagonal temporário)
    let mx = ai.dirX + dodgeX + burnRep.rx;
    let my = ai.dirY + dodgeY + burnRep.ry;
    const nearObs = obstaclesNear(w.map, e.t.x + ai.dirX * 1.15, e.t.y + ai.dirY * 1.15, 0.72);
    if (nearObs.length > 0 && dodgeX === 0 && dodgeY === 0) {
      const obs = nearObs[0];
      const rx = -ai.dirY;
      const ry = ai.dirX;
      const side = (e.t.x - obs.x) * rx + (e.t.y - obs.y) * ry >= 0 ? 1 : -1;
      mx += rx * side * 0.85;
      my += ry * side * 0.85;
    } else if (isWalkTile(curTile) && dodgeX === 0 && dodgeY === 0) {
      // Mantém o pedestre centralizado na faixa da calçada
      const cx = (Math.floor(e.t.x / TILE) + 0.5) * TILE;
      const cy = (Math.floor(e.t.y / TILE) + 0.5) * TILE;
      if (Math.abs(ai.dirX) > 0.5 && Math.abs(e.t.y - cy) > 0.45) {
        my += Math.sign(cy - e.t.y) * 0.4;
      } else if (Math.abs(ai.dirY) > 0.5 && Math.abs(e.t.x - cx) > 0.45) {
        mx += Math.sign(cx - e.t.x) * 0.4;
      }
    }

    inp.right = mx > 0.25;
    inp.left = mx < -0.25;
    inp.down = my > 0.25;
    inp.up = my < -0.25;
  }

  function updateFlee(w: GameWorld, e: Entity, dt: number) {
    const ai = e.ai!;
    if (ai.kind !== "civilian") return;
    const inp = e.input!;
    inp.fire = false;
    inp.aiming = false;
    inp.handbrake = false;

    if (w.time >= ai.panicUntil) {
      ai.mode = "walk";
      const [ndx, ndy] = pickWalkDirection(w, e, Math.round(ai.dirX), Math.round(ai.dirY));
      ai.dirX = ndx;
      ai.dirY = ndy;
      ai.timer = w.rng.range(4, 10);
      inp.run = false;
      return;
    }

    inp.run = true;
    ai.timer -= dt;
    const aheadX = e.t.x + ai.dirX * 1.6;
    const aheadY = e.t.y + ai.dirY * 1.6;
    const aheadTile = tileAt(w.map, aheadX, aheadY);
    const blocked =
      isSolidTile(aheadTile) ||
      obstaclesNear(w.map, aheadX, aheadY, 0.55).length > 0;
    const speed = Math.hypot(e.vel.x, e.vel.y);
    const stuck = speed < 1.2 ? (stuckTime.get(e.id) ?? 0) + dt : 0;
    stuckTime.set(e.id, stuck);

    if (blocked || stuck > 0.45) {
      const base = Math.atan2(ai.dirY, ai.dirX);
      const offsets = [Math.PI / 4, -Math.PI / 4, Math.PI / 2, -Math.PI / 2, (3 * Math.PI) / 4, -(3 * Math.PI) / 4, Math.PI];
      for (const off of offsets) {
        const a = base + off;
        const cx = Math.cos(a);
        const cy = Math.sin(a);
        const tx = e.t.x + cx * 2.0;
        const ty = e.t.y + cy * 2.0;
        const tt = tileAt(w.map, tx, ty);
        if (!isSolidTile(tt) && obstaclesNear(w.map, tx, ty, 0.55).length === 0) {
          ai.dirX = cx;
          ai.dirY = cy;
          break;
        }
      }
      stuckTime.set(e.id, 0);
    }

    const burnRep = burningRepulsion(w, e.t.x, e.t.y, e.id, 9.5);
    const mx = ai.dirX + burnRep.rx;
    const my = ai.dirY + burnRep.ry;
    inp.right = mx > 0.25;
    inp.left = mx < -0.25;
    inp.down = my > 0.25;
    inp.up = my < -0.25;
  }

  function updateDriver(w: GameWorld, e: Entity, dt: number, vehicles: Entity[], onFoot: Entity[], solidProps: Entity[]) {
    const ai = e.ai!;
    if (ai.kind !== "civilian") return;
    const inp = e.input!;
    inp.fire = false;
    inp.aiming = false;
    inp.run = false;
    inp.horn = false;

    const v = w.vehicleOf(e);
    if (!v?.vehicle || e.character!.seat !== 0) {
      ai.mode = w.time < ai.panicUntil ? "flee" : "walk";
      ai.homeVehicleId = null;
      return;
    }

    // Se o carro pegou fogo ou destruiu, sai correndo imediatamente
    if (v.vehicle.burning > 0 || v.vehicle.wrecked) {
      exitVehicle(w, e);
      return;
    }

    const def = w.content.vehicle(v.vehicle.defId);
    const halfW = def.width * 0.5;
    const halfL = def.length * 0.5;

    const dx = ai.dirX;
    const dy = ai.dirY;
    const rx = -dy;
    const ry = dx;
    const fx = Math.cos(v.t.rot);
    const fy = Math.sin(v.t.rot);
    const vrx = -fy;
    const vry = fx;

    const rRoad = probeLateral(w.map, v.t.x, v.t.y, vrx, vry, 8);
    const lRoad = probeLateral(w.map, v.t.x, v.t.y, -vrx, -vry, 8);

    // 1. Detecção de veículos, sirenes, carros em chamas, obstáculos e pedestres à frente
    let hardBrake = false;
    let slowDown = false;
    let dodgeSide = 0; // -1 = esquerda, +1 = direita
    let dodgeUrgency = 0;
    let sirenYield = false;
    let leftLaneBusy = false;
    let rightLaneBusy = false;
    let stoppedCarAhead = false;
    let atRedLight = false;

    for (let i = 0; i < vehicles.length; i++) {
      const o = vehicles[i];
      if (o.id === v.id) continue;
      const ox = o.t.x - v.t.x;
      const oy = o.t.y - v.t.y;
      const d2 = ox * ox + oy * oy;
      if (d2 > 576) continue; // > 24m

      // Cede passagem para viaturas com sirene ligada
      if (o.vehicle?.siren && d2 < 484) {
        sirenYield = true;
      }

      const fwd = ox * fx + oy * fy;
      const latSigned = ox * vrx + oy * vry;
      const lat = Math.abs(latSigned);
      const oFx = Math.cos(o.t.rot);
      const oFy = Math.sin(o.t.rot);
      const isOncoming = fx * oFx + fy * oFy < -0.3;

      // Verifica se as faixas laterais estão ocupadas (incluindo carros vindo na mão oposta)
      if (fwd > -3 && fwd < 12) {
        if (latSigned < -1.3 && latSigned > -5.8) leftLaneBusy = true;
        if (latSigned > 1.3 && latSigned < 5.8) rightLaneBusy = true;
      }
      if (isOncoming && fwd > 0 && fwd < 22 && latSigned < -0.8 && latSigned > -6.5) {
        leftLaneBusy = true;
      }

      if (d2 > 225) continue; // > 15m para frenagem/desvio direto

      const oDef = w.content.vehicle(o.vehicle!.defId);
      const frontOffset = halfL + oDef.length * 0.5;
      const gapFwd = fwd - frontOffset;
      const combinedHalfW = halfW + oDef.width * 0.5 + 0.45;

      // Evita veículos em chamas à frente
      if (o.vehicle!.burning > 0 && gapFwd > -0.5 && gapFwd < 10.5 && lat < combinedHalfW + 1.2) {
        const preferSide = latSigned >= 0 ? -1 : 1;
        if (gapFwd < 3.5) {
          hardBrake = true;
        } else {
          slowDown = true;
          dodgeSide = preferSide;
          dodgeUrgency = Math.max(dodgeUrgency, 0.75);
        }
        continue;
      }

      // Cruzamento: cede passagem se outro carro estiver cruzando rápido à frente
      if (gapFwd > 0.4 && gapFwd < 8.5 && lat < combinedHalfW + 2.6) {
        const oSpd = Math.hypot(o.vel.x, o.vel.y);
        const crossDot = Math.abs(o.vel.x * fx + o.vel.y * fy);
        if (oSpd > 3.2 && crossDot < oSpd * 0.45) {
          if (gapFwd < 3.8) hardBrake = true;
          else slowDown = true;
        }
      }

      if (gapFwd > -0.4 && gapFwd < 10.5 && lat < combinedHalfW) {
        const isStopped = Math.abs(o.vehicle!.speed) < 0.65;
        if (isStopped) {
          stoppedCarAhead = true;
          // Escolhe lado livre para ultrapassar/desviar (prefere esquerda, ou direita se esquerda ocupada)
          const canLeft = !leftLaneBusy && lRoad.dist > halfW + 1.4 && !lRoad.hitMedian;
          const canRight = !rightLaneBusy && rRoad.dist > halfW + 1.4;
          let chosenSide = 0;
          if (latSigned >= -0.25 && canLeft) chosenSide = -1;
          else if (latSigned < -0.25 && canRight) chosenSide = 1;
          else if (canLeft) chosenSide = -1;
          else if (canRight) chosenSide = 1;

          if (chosenSide !== 0 && gapFwd > 1.1) {
            dodgeSide = chosenSide;
            dodgeUrgency = Math.max(dodgeUrgency, gapFwd < 4.5 ? 0.8 : 0.55);
            slowDown = true;
          } else if (gapFwd < 2.2) {
            hardBrake = true;
          } else {
            slowDown = true;
          }
        } else {
          // Veículo à frente em movimento
          if (gapFwd < 1.8) {
            hardBrake = true;
          } else if (gapFwd < 5.5) {
            slowDown = true;
          }
        }
      }
    }

    // 1b. Desvio de obstáculos estáticos do mapa (postes, árvores, pedras, barreiras) e props do Modo Construtor
    const probeCenterX = v.t.x + fx * (halfL + 4.2);
    const probeCenterY = v.t.y + fy * (halfL + 4.2);
    const nearObs = obstaclesNear(w.map, probeCenterX, probeCenterY, 5.2);
    for (let i = 0; i < nearObs.length; i++) {
      const obs = nearObs[i];
      const ox = obs.x - v.t.x;
      const oy = obs.y - v.t.y;
      const fwd = ox * fx + oy * fy;
      const gapFwd = fwd - halfL - obs.r;
      if (gapFwd < -0.3 || gapFwd > 9.0) continue;
      const latSigned = ox * vrx + oy * vry;
      const clearance = halfW + obs.r + 0.4;
      if (Math.abs(latSigned) < clearance) {
        const preferSide = latSigned >= 0 ? -1 : 1;
        dodgeSide = preferSide;
        dodgeUrgency = Math.max(dodgeUrgency, gapFwd < 4.0 ? 0.85 : 0.58);
        if (gapFwd < 1.0) hardBrake = true;
        else slowDown = true;
      }
    }

    for (let i = 0; i < solidProps.length; i++) {
      const prop = solidProps[i];
      const ox = prop.t.x - v.t.x;
      const oy = prop.t.y - v.t.y;
      if (ox * ox + oy * oy > 169) continue; // > 13m
      const fwd = ox * fx + oy * fy;
      const propR = Number(prop.tags.r ?? 1.2);
      const gapFwd = fwd - halfL - propR;
      if (gapFwd < -0.3 || gapFwd > 9.0) continue;
      const latSigned = ox * vrx + oy * vry;
      if (Math.abs(latSigned) < halfW + propR + 0.5) {
        dodgeSide = latSigned >= 0 ? -1 : 1;
        dodgeUrgency = Math.max(dodgeUrgency, 0.8);
        if (gapFwd < 1.1) hardBrake = true;
        else slowDown = true;
      }
    }

    // Bigodes curtos para evitar quinas de prédios / paredes imediatamente à frente
    const fwdTileClose = tileAt(w.map, v.t.x + fx * (halfL + 2.0), v.t.y + fy * (halfL + 2.0));
    if (isSolidTile(fwdTileClose)) {
      hardBrake = true;
      dodgeSide = lRoad.dist >= rRoad.dist ? -1 : 1;
      dodgeUrgency = 0.85;
    }

    if (!hardBrake) {
      for (let i = 0; i < onFoot.length; i++) {
        const p = onFoot[i];
        const px = p.t.x - v.t.x;
        const py = p.t.y - v.t.y;
        if (px * px + py * py > 64) continue;
        const fwd = px * fx + py * fy;
        const lat = Math.abs(px * vrx + py * vry);
        if (fwd > halfL * 0.4 && fwd < halfL + 4.8 && lat < halfW + 0.65) {
          hardBrake = true;
          stoppedCarAhead = false; // Pedestre na frente, freia sem ficar travado em modo buzina contínua
          break;
        }
      }
    }

    // 1c. Respeito a semáforos nos cruzamentos de avenidas (exceto em fuga)
    if (!hardBrake && w.time >= ai.panicUntil && w.map.trafficLights?.length) {
      const axis = Math.abs(dy) > Math.abs(dx) ? "ns" : "ew";
      for (const tl of w.map.trafficLights) {
        const fwd = (tl.x - v.t.x) * dx + (tl.y - v.t.y) * dy;
        if (fwd < tl.halfW + 1.4 || fwd > tl.halfW + 12) continue;
        const lat = Math.abs((tl.x - v.t.x) * -dy + (tl.y - v.t.y) * dx);
        if (lat > tl.halfW + 2.5) continue;
        const sig = getTrafficSignal(w.time, tl.phaseOffset, axis);
        if (sig === "red" || (sig === "yellow" && fwd > tl.halfW + 4.5)) {
          atRedLight = true;
          if (fwd <= tl.halfW + 7.5) hardBrake = true;
          else slowDown = true;
          break;
        }
      }
    }

    // Mantém compromisso de desvio por ~1.5s para evitar zigue-zague
    if (dodgeSide !== 0) {
      overtakePlan.set(v.id, { side: dodgeSide, until: w.time + 1.45 });
    } else {
      const plan = overtakePlan.get(v.id);
      if (plan && w.time < plan.until) {
        dodgeSide = plan.side;
        dodgeUrgency = Math.max(dodgeUrgency, 0.45);
      } else if (plan) {
        overtakePlan.delete(v.id);
      }
    }

    // 1d. Buzina quando há carro parado bloqueando a frente (fora de semáforo vermelho)
    if (stoppedCarAhead && !atRedLight && Math.abs(v.vehicle.speed) < 2.2) {
      const wt = (waitBehindCar.get(v.id) ?? 0) + dt;
      waitBehindCar.set(v.id, wt);
      let pulse = (hornPulse.get(v.id) ?? 0) - dt;
      let hCd = (hornCooldownAi.get(v.id) ?? 0.65) - dt;
      if (wt > 0.6 && hCd <= 0) {
        pulse = 0.24;
        // Ocasionalmente dá uma buzinada dupla rápida, senão aguarda 1.8s–3.4s
        hCd = w.rng.chance(0.28) ? 0.55 : w.rng.range(1.8, 3.4);
      }
      if (pulse > 0) {
        inp.horn = true;
        hornPulse.set(v.id, pulse);
      } else {
        hornPulse.delete(v.id);
      }
      hornCooldownAi.set(v.id, hCd);
    } else {
      const wt = Math.max(0, (waitBehindCar.get(v.id) ?? 0) - dt * 2.0);
      if (wt <= 0) waitBehindCar.delete(v.id);
      else waitBehindCar.set(v.id, wt);
      hornPulse.delete(v.id);
      if (!stoppedCarAhead) hornCooldownAi.set(v.id, w.rng.range(0.55, 1.1));
    }

    // 2. Decisão de curva contínua (rodovias curvas / rotatórias) ou cruzamentos
    ai.timer -= dt;
    const straightOk =
      isDrivable(tileAt(w.map, v.t.x + dx * 7, v.t.y + dy * 7)) &&
      isDrivable(tileAt(w.map, v.t.x + dx * 12, v.t.y + dy * 12));

    const rightProbe = probeLateral(w.map, v.t.x, v.t.y, rx, ry, 9);
    const leftProbe = probeLateral(w.map, v.t.x, v.t.y, -rx, -ry, 9);
    const inIntersection = rightProbe.dist >= 6.5 || leftProbe.dist >= 6.5;
    const driftingToEdge = rightProbe.dist < 1.35 || leftProbe.dist < 1.15 || rightProbe.hitMedian;

    if (!straightOk || driftingToEdge) {
      // Tenta acompanhar a tangente da curva suave antes de optar por dobra de 90° ou retorno
      const baseCurAng = Math.atan2(dy, dx);
      const curveOffsets = [0, 0.22, -0.22, 0.44, -0.44, 0.7, -0.7, 1.0, -1.0, 1.32, -1.32];
      let bestCurve: { dx: number; dy: number; score: number } | null = null;
      for (const off of curveOffsets) {
        if (inIntersection && Math.abs(off) > 0.5) continue;
        const a = baseCurAng + off;
        const cx = Math.cos(a);
        const cy = Math.sin(a);
        if (!isDrivable(tileAt(w.map, v.t.x + cx * 6, v.t.y + cy * 6))) continue;
        if (!isDrivable(tileAt(w.map, v.t.x + cx * 10, v.t.y + cy * 10))) continue;
        const rCheck1 = probeLateral(w.map, v.t.x + cx * 7, v.t.y + cy * 7, -cy, cx, 7.5);
        const rCheck2 = probeLateral(w.map, v.t.x + cx * 13, v.t.y + cy * 13, -cy, cx, 7.5);
        if ((rCheck1.hitMedian && rCheck1.dist < 6.5) || (rCheck2.hitMedian && rCheck2.dist < 6.5)) continue;
        const span = probeRoadSpan(w.map, v.t.x, v.t.y, cx, cy, 20);
        const score = span - Math.abs(off) * 3.8 + Math.min(rCheck1.dist, 2.4) * 0.9;
        if (!bestCurve || score > bestCurve.score) {
          bestCurve = { dx: cx, dy: cy, score };
        }
      }

      if (bestCurve && bestCurve.score >= 10) {
        ai.dirX = bestCurve.dx;
        ai.dirY = bestCurve.dy;
      } else if (!straightOk) {
        const rdx = -dy;
        const rdy = dx;
        const ldx = dy;
        const ldy = -dx;
        const canRight = isValidTurnDirection(w.map, v.t.x + dx * 2.5, v.t.y + dy * 2.5, rdx, rdy);
        const canLeft = isValidTurnDirection(w.map, v.t.x + dx * 6.0, v.t.y + dy * 6.0, ldx, ldy);

        if (canRight && canLeft) {
          if (w.rng.chance(0.58)) { ai.dirX = rdx; ai.dirY = rdy; }
          else { ai.dirX = ldx; ai.dirY = ldy; }
        } else if (canRight) {
          ai.dirX = rdx; ai.dirY = rdy;
        } else if (canLeft) {
          ai.dirX = ldx; ai.dirY = ldy;
        } else if (isValidTurnDirection(w.map, v.t.x, v.t.y, -dx, -dy)) {
          // Fim sem saída em via de mão dupla: faz retorno
          ai.dirX = -dx; ai.dirY = -dy;
        }
        ai.timer = 2.8;
      }
    } else if (inIntersection && ai.timer <= 0) {
      const rdx = -dy;
      const rdy = dx;
      const ldx = dy;
      const ldy = -dx;
      const canRight = isValidTurnDirection(w.map, v.t.x + dx * 2.5, v.t.y + dy * 2.5, rdx, rdy);
      const canLeft = isValidTurnDirection(w.map, v.t.x + dx * 6.0, v.t.y + dy * 6.0, ldx, ldy);
      const roll = w.rng.next();
      if (roll < 0.28 && canRight) {
        ai.dirX = rdx; ai.dirY = rdy;
        ai.timer = 3.8;
      } else if (roll < 0.46 && canLeft) {
        ai.dirX = ldx; ai.dirY = ldy;
        ai.timer = 3.8;
      } else {
        ai.timer = w.rng.range(2.2, 4.5);
      }
    }

    // 3. Direção alvo com manutenção rigorosa da mão direita + desvio ativo
    const baseAng = Math.atan2(ai.dirY, ai.dirX);
    let laneCorrection = 0;
    const nrX = -ai.dirY;
    const nrY = ai.dirX;
    const rSpace = probeLateral(w.map, v.t.x, v.t.y, nrX, nrY, 12);
    const lSpace = probeLateral(w.map, v.t.x, v.t.y, -nrX, -nrY, 12);
    if (rSpace.hitMedian && !lSpace.hitMedian && isValidTurnDirection(w.map, v.t.x, v.t.y, -ai.dirX, -ai.dirY)) {
      // Carro entrou na pista contrária de avenida dividida: corrige direção para seguir o fluxo
      ai.dirX = -ai.dirX;
      ai.dirY = -ai.dirY;
      ai.timer = 3.0;
    } else if (lSpace.hitMedian) {
      // Pista duplicada: centraliza na faixa exclusiva do sentido
      const desiredRight = clamp((rSpace.dist + lSpace.dist) * 0.5, 1.6, 3.8);
      laneCorrection = clamp((rSpace.dist - desiredRight) * 0.18, -0.38, 0.38);
    } else if (rSpace.dist < 11.5) {
      // Via de mão dupla: mantém sempre na faixa da direita (mesmo se tiver sido empurrado para a esquerda)
      const totalWidth = rSpace.dist + lSpace.dist;
      const desiredRight = totalWidth < 5.2 ? totalWidth * 0.5 : clamp(totalWidth * 0.24, 1.45, 2.2);
      laneCorrection = clamp((rSpace.dist - desiredRight) * 0.2, -0.42, 0.42);
    }
    if (dodgeSide < 0 && lSpace.dist > halfW + 0.8) {
      laneCorrection = clamp(laneCorrection - Math.max(0.45, dodgeUrgency), -0.85, 0.32);
    } else if (dodgeSide > 0 && rSpace.dist > halfW + 0.8) {
      laneCorrection = clamp(laneCorrection + Math.max(0.45, dodgeUrgency), -0.32, 0.85);
    } else if (sirenYield && rSpace.dist > 1.35) {
      // Encosta suavemente para a direita ao ouvir sirene policial
      laneCorrection = clamp(laneCorrection + 0.3, -0.32, 0.46);
    }

    const targetAng = wrapAngle(baseAng + laneCorrection);
    const diff = wrapAngle(targetAng - v.t.rot);

    // 4. Recuperação inteligente de travamento / engarrafamento
    let rev = reverseTime.get(v.id) ?? 0;
    if (rev > 0) {
      rev -= dt;
      if (rev <= 0) {
        reverseTime.delete(v.id);
        reverseSteer.delete(v.id);
      } else {
        reverseTime.set(v.id, rev);
      }
    } else if (!atRedLight && Math.abs(v.vehicle.speed) < 0.5) {
      // Mesmo se hardBrake estiver ativo por carro/obstáculo parado, contabiliza tempo travado para manobrar
      const st = (stuckTime.get(v.id) ?? 0) + dt;
      stuckTime.set(v.id, st);
      const stuckLimit = hardBrake ? 2.1 : 1.45;
      if (st > stuckLimit) {
        stuckTime.set(v.id, 0);
        reverseTime.set(v.id, 1.05);
        rev = 1.05;
        // Escolhe lado mais livre para desviar após a ré
        const goLeft = !leftLaneBusy && lRoad.dist >= rRoad.dist - 0.5;
        const side = dodgeSide !== 0 ? dodgeSide : (goLeft ? -1 : 1);
        reverseSteer.set(v.id, side);
        overtakePlan.set(v.id, { side, until: w.time + 2.8 });
      }
    } else {
      stuckTime.set(v.id, 0);
    }

    if (rev > 0) {
      inp.up = false;
      inp.down = true;
      inp.handbrake = false;
      // Em ré, esterça para apontar o nariz na direção do desvio planejado
      const rSide = reverseSteer.get(v.id);
      if (rSide != null) {
        inp.left = rSide > 0;
        inp.right = rSide < 0;
      } else {
        inp.left = diff >= 0;
        inp.right = diff < 0;
      }
      return;
    }

    if (hardBrake) {
      inp.up = false;
      inp.down = v.vehicle.speed > 1.0;
      inp.handbrake = v.vehicle.speed > 0.25;
      inp.left = false;
      inp.right = false;
      return;
    }

    const panicBoost = w.time < ai.panicUntil ? 1.25 : 1;
    let speedCap = ai.targetSpeed * panicBoost;
    if (Math.abs(diff) > 0.55) speedCap = Math.min(speedCap, 5.2);
    else if (sirenYield && w.time >= ai.panicUntil) speedCap = Math.min(speedCap, 2.2);
    else if (slowDown) speedCap = Math.min(speedCap, 3.8);

    inp.up = v.vehicle.speed < speedCap;
    inp.down = v.vehicle.speed > speedCap + 2.5;
    inp.handbrake = false;
    inp.right = diff > 0.08;
    inp.left = diff < -0.08;
  }

  return {
    name: "traffic",

    init(w) {
      w.events.on("shot", ({ shooterId }) => {
        const s = w.get(shooterId);
        if (s) panicNear(w, s.t.x, s.t.y, PANIC_RADIUS);
      });

      w.events.on("vehicleDestroyed", ({ vehicleId }) => {
        const v = w.get(vehicleId);
        if (v) panicNear(w, v.t.x, v.t.y, PANIC_RADIUS + 4);
      });

      w.events.on("damaged", ({ targetId, attackerId }) => {
        const target = w.get(targetId);
        if (!target) return;
        const attacker = w.get(attackerId);
        panicNear(
          w,
          target.t.x,
          target.t.y,
          PANIC_RADIUS,
          targetId,
          attacker?.t.x ?? target.t.x,
          attacker?.t.y ?? target.t.y,
        );
      });

      w.events.on("vehicleExited", ({ characterId, vehicleId }) => {
        const e = w.get(characterId);
        if (!e?.ai || e.ai.kind !== "civilian" || e.health?.dead) return;
        const v = w.get(vehicleId);
        let fx = e.t.x - (v?.t.x ?? e.t.x);
        let fy = e.t.y - (v?.t.y ?? e.t.y);
        const len = Math.hypot(fx, fy);
        if (len > 1e-3) {
          fx /= len;
          fy /= len;
        } else {
          const a = w.rng.range(0, Math.PI * 2);
          fx = Math.cos(a);
          fy = Math.sin(a);
        }
        e.ai.mode = "flee";
        e.ai.dirX = fx;
        e.ai.dirY = fy;
        e.ai.panicUntil = w.time + PANIC_DURATION;
        e.ai.homeVehicleId = null;
        e.ai.timer = 0.4;
        if (e.input) {
          e.input.run = true;
          e.input.right = fx > 0.25;
          e.input.left = fx < -0.25;
          e.input.down = fy > 0.25;
          e.input.up = fy < -0.25;
        }
      });

      w.events.on("horn", ({ vehicleId, x, y }) => {
        for (const c of w.characters()) {
          const ai = c.ai;
          if (!ai || ai.kind !== "civilian" || c.health?.dead) continue;
          const dx = c.t.x - x;
          const dy = c.t.y - y;
          const d = Math.hypot(dx, dy);
          if (c.character!.vehicleId == null) {
            if (d > 12) continue;
            // Pedestres saem apressados da pista/passagem ao ouvir buzina
            const len = d > 1e-3 ? d : 1;
            const nx = dx / len;
            const ny = dy / len;
            const curT = tileAt(w.map, c.t.x, c.t.y);
            if (!isWalkTile(curT)) {
              ai.mode = "flee";
              ai.dirX = nx;
              ai.dirY = ny;
              ai.panicUntil = Math.max(ai.panicUntil, w.time + 2.5);
              ai.timer = 0.25;
            } else if (ai.mode === "walk" && d < 7) {
              ai.dirX = Math.abs(nx) >= Math.abs(ny) ? Math.sign(nx || 1) : 0;
              ai.dirY = Math.abs(ny) > Math.abs(nx) ? Math.sign(ny || 1) : 0;
              ai.timer = 1.5;
            }
          } else if (c.character!.vehicleId !== vehicleId && d < 12) {
            ai.targetSpeed = Math.max(ai.targetSpeed, 10.5);
          }
        }
      });

      w.events.on("entityRemoved", ({ id }) => {
        trafficVehicles.delete(id);
        stuckTime.delete(id);
        reverseTime.delete(id);
        reverseSteer.delete(id);
        overtakePlan.delete(id);
        waitBehindCar.delete(id);
        hornCooldownAi.delete(id);
        hornPulse.delete(id);
      });
    },

    update(w, dt) {
      const players = [...w.players()];
      const vehicles = [...w.vehicles()];
      const solidProps: Entity[] = [];
      for (const p of w.props()) {
        if (p.tags.solid) solidProps.push(p);
      }
      const onFoot: Entity[] = [];
      const civilians: Entity[] = [];

      for (const e of w.characters()) {
        if (!e.health?.dead && e.character!.vehicleId == null) onFoot.push(e);
        if (e.ai?.kind === "civilian") civilians.push(e);
      }

      // 1. Atualiza comportamento de cada civil vivo
      for (let i = 0; i < civilians.length; i++) {
        const e = civilians[i];
        if (e.health?.dead) continue;
        const ai = e.ai!;
        if (ai.kind !== "civilian") continue;
        if (ai.mode === "drive") {
          updateDriver(w, e, dt, vehicles, onFoot, solidProps);
        } else if (ai.mode === "flee") {
          updateFlee(w, e, dt);
        } else {
          updateWalker(w, e, dt);
        }
      }

      // 2. Gerenciamento periódico de spawn/despawn e limpeza de veículos de tráfego
      manageTimer -= dt;
      if (manageTimer > 0) return;
      manageTimer = 0.5;

      // Despawn civis não engajados a mais de 125m de todos os jogadores (ou quando sala está vazia)
      let walkerCount = 0;
      let driverCount = 0;
      for (const e of civilians) {
        if (e.tags.mission) continue;
        const ai = e.ai!;
        if (ai.kind !== "civilian") continue;
        const dist = players.length > 0 ? nearestPlayerDist(players, e.t.x, e.t.y) : Infinity;

        if (dist > DESPAWN_DIST) {
          const v = w.vehicleOf(e);
          if (v?.vehicle) {
            const hasPlayerInside = v.vehicle.seats.some((sid) => {
              const occ = w.get(sid);
              return !!occ?.character?.playerId;
            });
            if (hasPlayerInside) {
              driverCount++;
              continue;
            }
            // Limpa assento ou remove o veículo de tráfego junto
            if (trafficVehicles.has(v.id) && !v.tags.mission) {
              v.vehicle.seats[e.character!.seat] = null;
              w.remove(e.id);
              if (v.vehicle.seats.every((s) => s == null)) {
                w.remove(v.id);
              }
              continue;
            } else {
              if (e.character!.seat >= 0) v.vehicle.seats[e.character!.seat] = null;
            }
          }
          w.remove(e.id);
          continue;
        }

        if (!e.health?.dead) {
          if (ai.mode === "drive" && e.character!.vehicleId != null) driverCount++;
          else walkerCount++;
        }
      }

      // Limpeza de veículos de tráfego vazios se o total exceder maxVehicles + 14
      const allVehicles = [...w.vehicles()];
      const maxAllowed = w.settings.maxVehicles + EXTRA_VEHICLE_CAP;
      if (allVehicles.length > maxAllowed) {
        const removable = allVehicles
          .filter((v) => trafficVehicles.has(v.id) && !v.tags.mission && v.vehicle!.seats.every((s) => s == null))
          .sort((a, b) => nearestPlayerDist(players, b.t.x, b.t.y) - nearestPlayerDist(players, a.t.x, a.t.y));
        let excess = allVehicles.length - maxAllowed;
        for (const v of removable) {
          if (excess <= 0) break;
          if (players.length > 0 && isInAnyPlayerView(w, players, v.t.x, v.t.y, "vehicle")) continue;
          w.remove(v.id);
          excess--;
        }
      }

      if (players.length === 0) return;

      // Repõe pedestres e motoristas gradualmente (até 2 por ciclo de 0.5s)
      let spawnBudget = 2;
      while (walkerCount < TARGET_WALKERS && spawnBudget > 0) {
        if (!spawnWalker(w, players)) break;
        walkerCount++;
        spawnBudget--;
      }

      let driverBudget = 2;
      let totalVeh = [...w.vehicles()].length;
      while (driverCount < TARGET_DRIVERS && driverBudget > 0) {
        if (!spawnDriver(w, players, totalVeh)) break;
        driverCount++;
        totalVeh = [...w.vehicles()].length;
        driverBudget--;
      }
    },
  };
}
