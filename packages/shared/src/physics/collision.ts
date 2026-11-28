import { TILE, T, OBSTACLE_CELL, isSolidTile, isWallTile, isBulletSolid, obstaclesNear, type CityMap } from "../world/cityGen";
import type { Entity } from "../ecs/components";
import type { ContentRegistry } from "../content/registry";
import { rayCircle } from "../math";

const solidAt = (map: CityMap, tx: number, ty: number, pred: (t: T) => boolean) => {
  if (tx < 0 || ty < 0 || tx >= map.width || ty >= map.height) return true;
  return pred(map.tiles[ty * map.width + tx] as T);
};

const nonWaterAt = (t: T) => t !== T.Water;

/** Mantém embarcações dentro dos tiles navegáveis de água (T.Water). */
export function resolveCircleVsWaterMap(map: CityMap, p: { x: number; y: number }, r: number) {
  let nx = 0, ny = 0;
  for (let iter = 0; iter < 3; iter++) {
    const tx0 = Math.floor((p.x - r) / TILE), tx1 = Math.floor((p.x + r) / TILE);
    const ty0 = Math.floor((p.y - r) / TILE), ty1 = Math.floor((p.y + r) / TILE);
    let moved = false;
    for (let ty = ty0; ty <= ty1; ty++) {
      for (let tx = tx0; tx <= tx1; tx++) {
        if (!solidAt(map, tx, ty, nonWaterAt)) continue;
        const cx = Math.max(tx * TILE, Math.min(p.x, (tx + 1) * TILE));
        const cy = Math.max(ty * TILE, Math.min(p.y, (ty + 1) * TILE));
        let dx = p.x - cx, dy = p.y - cy;
        const d2 = dx * dx + dy * dy;
        if (d2 >= r * r) continue;
        const d = Math.sqrt(d2);
        if (d < 1e-5) {
          const left = p.x - tx * TILE, right = (tx + 1) * TILE - p.x;
          const top = p.y - ty * TILE, bottom = (ty + 1) * TILE - p.y;
          const m = Math.min(left, right, top, bottom);
          dx = m === left ? -1 : m === right ? 1 : 0;
          dy = m === top ? -1 : m === bottom ? 1 : 0;
          p.x += dx * (m + r);
          p.y += dy * (m + r);
        } else {
          const push = r - d;
          dx /= d; dy /= d;
          p.x += dx * push;
          p.y += dy * push;
        }
        nx += dx; ny += dy;
        moved = true;
      }
    }
    if (!moved) break;
  }
  return { nx, ny };
}

/**
 * Empurra um círculo para fora dos tiles sólidos e obstáculos sólidos (árvores e postes).
 * Retorna a normal acumulada do empurrão (0,0 se não colidiu).
 */
export function resolveCircleVsMap(map: CityMap, p: { x: number; y: number }, r: number, allowWater = false) {
  let nx = 0, ny = 0;
  const pred = allowWater ? isWallTile : isSolidTile;
  for (let iter = 0; iter < 3; iter++) {
    const tx0 = Math.floor((p.x - r) / TILE), tx1 = Math.floor((p.x + r) / TILE);
    const ty0 = Math.floor((p.y - r) / TILE), ty1 = Math.floor((p.y + r) / TILE);
    let moved = false;
    for (let ty = ty0; ty <= ty1; ty++)
      for (let tx = tx0; tx <= tx1; tx++) {
        if (!solidAt(map, tx, ty, pred)) continue;
        const cx = Math.max(tx * TILE, Math.min(p.x, (tx + 1) * TILE));
        const cy = Math.max(ty * TILE, Math.min(p.y, (ty + 1) * TILE));
        let dx = p.x - cx, dy = p.y - cy;
        const d2 = dx * dx + dy * dy;
        if (d2 >= r * r) continue;
        let d = Math.sqrt(d2);
        if (d < 1e-5) {
          // centro dentro do tile: empurra para o lado mais próximo
          const left = p.x - tx * TILE, right = (tx + 1) * TILE - p.x;
          const top = p.y - ty * TILE, bottom = (ty + 1) * TILE - p.y;
          const m = Math.min(left, right, top, bottom);
          dx = m === left ? -1 : m === right ? 1 : 0;
          dy = m === top ? -1 : m === bottom ? 1 : 0;
          d = 0;
          p.x += dx * (m + r);
          p.y += dy * (m + r);
        } else {
          const push = r - d;
          dx /= d; dy /= d;
          p.x += dx * push;
          p.y += dy * push;
        }
        nx += dx; ny += dy;
        moved = true;
      }

    // colisão contra troncos de árvores e postes de concreto
    const nearObs = obstaclesNear(map, p.x, p.y, r);
    for (let i = 0; i < nearObs.length; i++) {
      const obs = nearObs[i];
      const minD = r + obs.r;
      let dx = p.x - obs.x;
      let dy = p.y - obs.y;
      const d2 = dx * dx + dy * dy;
      if (d2 >= minD * minD) continue;
      const d = Math.sqrt(d2);
      if (d < 1e-5) {
        dx = 1;
        dy = 0;
        p.x += minD;
      } else {
        const push = minD - d;
        dx /= d;
        dy /= d;
        p.x += dx * push;
        p.y += dy * push;
      }
      nx += dx;
      ny += dy;
      moved = true;
    }

    if (!moved) break;
  }
  return { nx, ny };
}

/** Distância até a primeira parede sólida ao longo do raio (sem árvores/postes, zero alocações). */
export function raycastTiles(map: CityMap, ox: number, oy: number, dx: number, dy: number, maxDist: number): number {
  const step = 0.36;
  for (let d = 0; d <= maxDist; d += step) {
    const x = ox + dx * d;
    const y = oy + dy * d;
    if (solidAt(map, Math.floor(x / TILE), Math.floor(y / TILE), isBulletSolid)) {
      let lo = Math.max(0, d - step);
      let hi = d;
      for (let k = 0; k < 2; k++) {
        const mid = (lo + hi) * 0.5;
        if (solidAt(map, Math.floor((ox + dx * mid) / TILE), Math.floor((oy + dy * mid) / TILE), isBulletSolid)) hi = mid;
        else lo = mid;
      }
      return hi;
    }
  }
  return maxDist;
}

/** Distância até a primeira parede ou obstáculo (árvore/poste) ao longo do raio. */
export function raycastMap(map: CityMap, ox: number, oy: number, dx: number, dy: number, maxDist: number): number {
  let best = raycastTiles(map, ox, oy, dx, dy, maxDist);
  if (best <= 0) return best;

  const gridCols = Math.ceil((map.width * TILE) / OBSTACLE_CELL);
  const gridRows = Math.ceil((map.height * TILE) / OBSTACLE_CELL);
  const ex = ox + dx * best;
  const ey = oy + dy * best;
  const pad = 1.25;
  const r0 = Math.max(0, Math.floor((Math.min(oy, ey) - pad) / OBSTACLE_CELL));
  const r1 = Math.min(gridRows - 1, Math.floor((Math.max(oy, ey) + pad) / OBSTACLE_CELL));

  for (let ry = r0; ry <= r1; ry++) {
    let xMin = Math.min(ox, ex);
    let xMax = Math.max(ox, ex);
    if (Math.abs(dy) > 1e-5) {
      const yLo = ry * OBSTACLE_CELL - pad;
      const yHi = (ry + 1) * OBSTACLE_CELL + pad;
      const ta = Math.max(0, Math.min(best, (yLo - oy) / dy));
      const tb = Math.max(0, Math.min(best, (yHi - oy) / dy));
      const xa = ox + dx * ta;
      const xb = ox + dx * tb;
      xMin = Math.min(xa, xb);
      xMax = Math.max(xa, xb);
    }
    const c0 = Math.max(0, Math.floor((xMin - pad) / OBSTACLE_CELL));
    const c1 = Math.min(gridCols - 1, Math.floor((xMax + pad) / OBSTACLE_CELL));
    const rowOff = ry * gridCols;
    for (let cx = c0; cx <= c1; cx++) {
      const cell = map.obstacleGrid[rowOff + cx];
      if (!cell || cell.length === 0) continue;
      for (let i = 0; i < cell.length; i++) {
        const o = cell[i];
        const t = rayCircle(ox, oy, dx, dy, o.x, o.y, o.r, best);
        if (t != null && t < best) best = t;
      }
    }
  }
  return best;
}

/** Círculos de colisão de um veículo (frente/trás para carros, um só para moto). */
export function vehicleCircles(e: Entity, content: ContentRegistry): { x: number; y: number; r: number }[] {
  const def = content.vehicle(e.vehicle!.defId);
  const c = Math.cos(e.t.rot), s = Math.sin(e.t.rot);
  const r = def.width / 2 + 0.05;
  if (def.kind === "moto") return [{ x: e.t.x, y: e.t.y, r: 0.55 }];
  const off = def.length / 2 - r;
  return [
    { x: e.t.x + c * off, y: e.t.y + s * off, r },
    { x: e.t.x, y: e.t.y, r },
    { x: e.t.x - c * off, y: e.t.y - s * off, r },
  ];
}

/** Empurra um círculo para fora de objetos sólidos colocados no Modo Construtor (OBB). */
export function resolveCircleVsSandboxProps(
  props: Iterable<Entity>,
  p: { x: number; y: number },
  r: number,
  airY = 0,
): { nx: number; ny: number } {
  let nx = 0;
  let ny = 0;
  for (const prop of props) {
    if (!prop.tags.solid) continue;
    const h = Number(prop.tags.h ?? 2);
    if (airY > h * 0.9) continue;
    const hw = Number(prop.tags.w ?? 1) * 0.5;
    const hd = Number(prop.tags.d ?? 1) * 0.5;
    const dx = p.x - prop.t.x;
    const dy = p.y - prop.t.y;
    const maxR = Math.hypot(hw, hd) + r;
    if (dx * dx + dy * dy > maxR * maxR) continue;

    const c = Math.cos(prop.t.rot);
    const s = Math.sin(prop.t.rot);
    const lx = dx * c + dy * s;
    const ly = -dx * s + dy * c;
    const cx = Math.max(-hw, Math.min(hw, lx));
    const cy = Math.max(-hd, Math.min(hd, ly));
    let ox = lx - cx;
    let oy = ly - cy;
    const d2 = ox * ox + oy * oy;
    if (d2 >= r * r) continue;

    let lPushX = 0;
    let lPushY = 0;
    if (d2 < 1e-6) {
      const penX = hw - Math.abs(lx) + r;
      const penY = hd - Math.abs(ly) + r;
      if (penX < penY) {
        lPushX = lx >= 0 ? penX : -penX;
        ox = lx >= 0 ? 1 : -1;
        oy = 0;
      } else {
        lPushY = ly >= 0 ? penY : -penY;
        ox = 0;
        oy = ly >= 0 ? 1 : -1;
      }
    } else {
      const d = Math.sqrt(d2);
      ox /= d;
      oy /= d;
      const push = r - d;
      lPushX = ox * push;
      lPushY = oy * push;
    }

    p.x += lPushX * c - lPushY * s;
    p.y += lPushX * s + lPushY * c;
    nx += ox * c - oy * s;
    ny += ox * s + oy * c;
  }
  return { nx, ny };
}
