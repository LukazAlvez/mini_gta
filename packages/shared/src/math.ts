export interface Vec2 {
  x: number;
  y: number;
}

export const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** Normaliza ângulo para (-PI, PI]. */
export function wrapAngle(a: number): number {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a <= -Math.PI) a += Math.PI * 2;
  return a;
}

export function lerpAngle(a: number, b: number, t: number): number {
  return wrapAngle(a + wrapAngle(b - a) * t);
}

export const dist2 = (ax: number, ay: number, bx: number, by: number) => {
  const dx = ax - bx;
  const dy = ay - by;
  return dx * dx + dy * dy;
};

/** PRNG determinístico (mulberry32) — mesma seed gera a mesma cidade no cliente e no servidor. */
export function makeRng(seed: number) {
  let s = seed >>> 0;
  const next = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    range: (min: number, max: number) => min + next() * (max - min),
    int: (min: number, max: number) => Math.floor(min + next() * (max - min + 1)),
    pick: <T>(arr: readonly T[]): T => arr[Math.floor(next() * arr.length)],
    chance: (p: number) => next() < p,
  };
}
export type Rng = ReturnType<typeof makeRng>;

/** Interseção raio x círculo. Retorna distância ao longo do raio ou null. (dir normalizado) */
export function rayCircle(
  ox: number, oy: number, dx: number, dy: number,
  cx: number, cy: number, r: number, maxDist: number,
): number | null {
  const fx = ox - cx;
  const fy = oy - cy;
  const b = fx * dx + fy * dy;
  const c = fx * fx + fy * fy - r * r;
  const disc = b * b - c;
  if (disc < 0) return null;
  const sq = Math.sqrt(disc);
  let t = -b - sq;
  if (t < 0) t = -b + sq;
  if (t < 0 || t > maxDist) return null;
  return t;
}

/**
 * Interseção raio 3D x cilindro vertical finito em mundo planar (x,y horizontal, z altura).
 * O vetor direção (dx, dy, dh) não precisa ter norma unitária no plano horizontal,
 * e t retornado está na parametrização (ox, oy, oz) + t * (dx, dy, dh).
 */
export function rayCylinder3D(
  ox: number, oy: number, oz: number,
  dx: number, dy: number, dh: number,
  cx: number, cy: number, r: number,
  hMin: number, hMax: number,
  maxT: number,
  minT = 0,
): number | null {
  const fx = ox - cx;
  const fy = oy - cy;
  const a = dx * dx + dy * dy;
  const b = 2 * (fx * dx + fy * dy);
  const c = fx * fx + fy * fy - r * r;

  let tMinXY = -Infinity;
  let tMaxXY = Infinity;
  if (a < 1e-8) {
    if (c > 0) return null;
  } else {
    const disc = b * b - 4 * a * c;
    if (disc < 0) return null;
    const sq = Math.sqrt(disc);
    const inv2a = 1 / (2 * a);
    tMinXY = (-b - sq) * inv2a;
    tMaxXY = (-b + sq) * inv2a;
  }

  let tMinH = -Infinity;
  let tMaxH = Infinity;
  if (Math.abs(dh) < 1e-8) {
    if (oz < hMin || oz > hMax) return null;
  } else {
    const t1 = (hMin - oz) / dh;
    const t2 = (hMax - oz) / dh;
    tMinH = Math.min(t1, t2);
    tMaxH = Math.max(t1, t2);
  }

  const tEnter = Math.max(minT, tMinXY, tMinH);
  const tExit = Math.min(maxT, tMaxXY, tMaxH);
  if (tEnter > tExit) return null;
  return tEnter;
}
