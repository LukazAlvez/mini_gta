import { makeRng, type Rng } from "../math";

/**
 * Mapa Regional Fixo — "Estado do Capim Dourado" (2048m × 2048m / 1024 × 1024 tiles):
 *  - Relevo 3D completo (`elevation: Float32Array`) com praias suaves, planícies urbanas,
 *    morros/periferias elevadas, vales, chapadas e Serras de até ~27m, com rodovias e
 *    pontes niveladas suavemente.
 *  - Geometria orgânica com curvas: litoral recortado com baías e ilhas, Rio & Lago Tocantins
 *    meandrante, afluente Ribeirão do Lajeado, rodovias sinuosas, rotatórias e estradas vicinais
 *    curvas de terra batida.
 *  - Contraste claro entre bairros nobres (limpos, arborizados, mansões/torres) e periferias /
 *    morros densos (alta densidade, vielas de terra, entulho/caçambas), além de matas ciliares
 *    e reservas florestais densas do Cerrado.
 */

export const TILE = 2; // metros por tile
export const MAP_W = 1024;
export const MAP_H = 1024;
export const FIXED_MAP_SEED = 2026;

export enum T {
  Grass = 0,
  Road = 1,
  Sidewalk = 2,
  Building = 3,
  Water = 4,
  Sand = 5,
  Plaza = 6,
  Median = 7,
  Bridge = 8,
  Serra = 9,
  Dirt = 10,
  Lot = 11,
}

export type BuildingStyle =
  | "house"
  | "apartment"
  | "tower"
  | "shop"
  | "industrial"
  | "landmark"
  | "hospital"
  | "posto"
  | "feira"
  | "boutique"
  | "bar";

export interface Building {
  /** em tiles */
  x: number;
  y: number;
  w: number;
  h: number;
  /** altura em metros */
  height: number;
  color: string;
  roof: string;
  style: BuildingStyle;
  seed: number;
}

export type TreeKind = "ipe_amarelo" | "ipe_roxo" | "cerrado" | "buriti" | "girassol" | "capim";
export interface Tree {
  x: number;
  y: number;
  kind: TreeKind;
  scale: number;
}

export interface StreetPole {
  x: number;
  z: number;
  lampX: number;
  lampZ: number;
  yaw: number;
}

export interface Obstacle {
  x: number;
  y: number;
  r: number;
  kind: "tree" | "pole" | "prop";
}

export type DistrictKind =
  | "centro"
  | "nobre"
  | "orla"
  | "comercio"
  | "residencial"
  | "periferia"
  | "industrial"
  | "municipio"
  | "vila"
  | "mata"
  | "rural"
  | "rodovia"
  | "oceano";

export interface District {
  name: string;
  kind: DistrictKind;
  grime: number; // 0 = impecável, 1 = muito sujo
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export type TrashKind = "saco_lixo" | "cacamba" | "caixa" | "papel" | "entulho" | "lixeira" | "hidrante";
export interface TrashProp {
  id: number;
  x: number;
  y: number;
  kind: TrashKind;
  rot: number;
  scale: number;
}

export type SignalColor = "green" | "yellow" | "red";

export interface TrafficLight {
  x: number;
  y: number;
  halfW: number;
  phaseOffset: number;
}

export function getTrafficSignal(worldTime: number, phaseOffset: number, axis: "ns" | "ew"): SignalColor {
  const CYCLE = 18;
  const t = (((worldTime + phaseOffset) % CYCLE) + CYCLE) % CYCLE;
  if (axis === "ns") {
    if (t < 7.5) return "green";
    if (t < 9.0) return "yellow";
    return "red";
  }
  if (t >= 9.0 && t < 16.5) return "green";
  if (t >= 16.5) return "yellow";
  return "red";
}

/** Áreas nomeadas (em metros) usadas por missões, HUD e respawn. */
export interface Zone {
  id: string;
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Spawn {
  x: number;
  y: number;
  rot: number;
}

export interface GasStation {
  id: string;
  name: string;
  x: number;
  y: number;
  rot: number;
}

export interface FarmPlotSpot {
  id: string;
  x: number;
  y: number;
  illicit: boolean;
}

export interface FarmField {
  id: string;
  name: string;
  x: number;
  y: number;
  illicit: boolean;
  plots: FarmPlotSpot[];
}

export interface BuyableHouse {
  id: string;
  name: string;
  district: string;
  price: number;
  doorX: number;
  doorY: number;
  garageX: number;
  garageY: number;
  garageRot: number;
}

export interface Billboard {
  x: number;
  y: number;
  rot: number;
  theme: number;
}

export type RoadCurveKind = "highway" | "avenue" | "street" | "dirt";

export interface RoadCurve {
  /** Pontos amostrados suavemente em metros do mundo */
  points: [number, number][];
  /** Meia-largura do leito carroçável em metros */
  halfWidth: number;
  kind: RoadCurveKind;
  divided: boolean;
  sidewalk: boolean;
}

export interface RoadRoundabout {
  /** Centro e raios em metros do mundo */
  x: number;
  y: number;
  innerR: number;
  outerR: number;
  sidewalk: boolean;
}

export const OBSTACLE_CELL = 16;

export interface CityMap {
  seed: number;
  width: number;
  height: number;
  tiles: Uint8Array;
  grime: Uint8Array;
  /** Altura do terreno em metros (comprimento width * height). */
  elevation: Float32Array;
  /** Curvas suaves de rodovias, avenidas e estradas rurais para renderização vetorial sem arestas. */
  roadCurves: RoadCurve[];
  /** Rotatórias circulares para renderização vetorial perfeitamente arredondada. */
  roundabouts: RoadRoundabout[];
  /** 1 = tile coberto por malha vetorial curva/rotatória (evita serrilhado no chão). */
  vectorRoadMask: Uint8Array;
  /** Tile natural sob o traçado vetorial para transição limpa sem degraus quadrados. */
  underRoadTile: Uint8Array;
  buildings: Building[];
  trees: Tree[];
  poles: StreetPole[];
  trash: TrashProp[];
  trafficLights: TrafficLight[];
  boatSpawns: Spawn[];
  obstacles: Obstacle[];
  /** @internal grade espacial (células de 16m) para busca O(1) de obstáculos */
  obstacleGrid: Obstacle[][];
  zones: Zone[];
  districts: District[];
  gasStations: GasStation[];
  farmFields: FarmField[];
  houses: BuyableHouse[];
  billboards: Billboard[];
  vehicleSpawns: Spawn[];
  playerSpawns: Spawn[];
  respawnPoints: Spawn[];
  mainAvX: number;
  mainAvY: number;
}

/** Mantido por compatibilidade; o mapa oficial agora é fixo (FIXED_MAP_SEED). */
export function randomCitySeed(): number {
  return FIXED_MAP_SEED;
}

const WALL_COLORS = [
  "#e9d8a6", "#f4a261", "#e76f51", "#f2e8cf", "#a8dadc", "#b5e48c", "#ffd166",
  "#ef8354", "#cdb4db", "#f6bd60", "#84a59d", "#f7ede2", "#d4a373", "#e0c097",
];
const NOBRE_WALLS = [
  "#faf8f5", "#f4efe6", "#eae6df", "#e4edf2", "#f6f2e9", "#dde8e4", "#fffdf9", "#ebe5dc",
];
const NOBRE_ROOFS = ["#4a5568", "#64748b", "#8b5a3c", "#705d4f", "#334155"];
const PERIFERIA_WALLS = [
  "#c98b6b", "#d9b99b", "#b87a5e", "#c4c0b8", "#d6a77a", "#a38f7c",
  "#e0c39c", "#9fa8ad", "#b56952", "#d89c74", "#8e887e", "#b87b64",
];
const ROOF_COLORS = ["#b5523b", "#a0442f", "#8c3b2a", "#c46a4a", "#9a9a9a", "#7d6e5d"];
const APT_COLORS = ["#ece7df", "#d9d4cc", "#c9d6df", "#e8dccb", "#bfc7c9", "#f0e6d6"];
const TOWER_COLORS = ["#dbe5ec", "#c5d6e2", "#eaeff4", "#b8cad6", "#edf2f6", "#cfdbe3"];
const TOWER_ROOFS = ["#6c7a86", "#7d8b96", "#5a6874"];
const INDUSTRIAL_WALLS = ["#8f969c", "#7d858c", "#a1988c", "#747d82"];
const INDUSTRIAL_ROOFS = ["#575d63", "#6b5e54", "#4d5257"];
const RURAL_WALLS = ["#f5ebe0", "#eddcd2", "#ffe5b4", "#e6ccb2", "#d8e2dc"];

function clampVal(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function hash2i(seed: number, ix: number, iy: number): number {
  let n = (ix * 374761393 + iy * 668265263 + seed * 1442695041) | 0;
  n = (n ^ (n >>> 13)) * 1274126177;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

function smoothNoiseSample(seed: number, sx: number, sy: number): number {
  const ix = Math.floor(sx);
  const iy = Math.floor(sy);
  const fx = sx - ix;
  const fy = sy - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash2i(seed, ix, iy);
  const b = hash2i(seed, ix + 1, iy);
  const c = hash2i(seed, ix, iy + 1);
  const d = hash2i(seed, ix + 1, iy + 1);
  return (a * (1 - ux) + b * ux) * (1 - uy) + (c * (1 - ux) + d * ux) * uy;
}

function noise2D(seed: number, x: number, y: number): number {
  return (smoothNoiseSample(seed, x / 18, y / 18) * 0.65 + smoothNoiseSample(seed, x / 6, y / 6) * 0.35) * 2 - 1;
}

function fbm2D(seed: number, x: number, y: number, scale = 96): number {
  const n1 = smoothNoiseSample(seed, x / scale, y / scale) * 2 - 1;
  const n2 = smoothNoiseSample(seed + 101, x / (scale * 0.45), y / (scale * 0.45)) * 2 - 1;
  const n3 = smoothNoiseSample(seed + 307, x / (scale * 0.2), y / (scale * 0.2)) * 2 - 1;
  return n1 * 0.58 + n2 * 0.28 + n3 * 0.14;
}

/** Amostra Catmull-Rom fechada ou aberta em pontos densos para estradas orgânicas. */
function sampleCatmullRom(pts: readonly [number, number][], stepTiles = 0.35): [number, number][] {
  if (pts.length < 2) return pts.slice();
  const out: [number, number][] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[Math.min(pts.length - 1, i + 2)];
    const segLen = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
    const steps = Math.max(4, Math.ceil(segLen / stepTiles));
    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      const t2 = t * t;
      const t3 = t2 * t;
      const x =
        0.5 *
        (2 * p1[0] +
          (-p0[0] + p2[0]) * t +
          (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 +
          (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3);
      const y =
        0.5 *
        (2 * p1[1] +
          (-p0[1] + p2[1]) * t +
          (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 +
          (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3);
      out.push([x, y]);
    }
  }
  out.push(pts[pts.length - 1]);
  return out;
}

let cachedMasterMap: CityMap | null = null;

function buildMasterRegionalMap(): CityMap {
  const rng = makeRng(FIXED_MAP_SEED);
  const W = MAP_W;
  const H = MAP_H;
  const tiles = new Uint8Array(W * H).fill(T.Water);
  const grime = new Uint8Array(W * H).fill(0);
  const elevation = new Float32Array(W * H);
  const vectorRoadMask = new Uint8Array(W * H);
  const underRoadTile = new Uint8Array(W * H).fill(T.Grass);
  const roadCurves: RoadCurve[] = [];
  const roundabouts: RoadRoundabout[] = [];
  const gasStations: GasStation[] = [];
  const farmFields: FarmField[] = [];
  const houses: BuyableHouse[] = [];
  const billboards: Billboard[] = [];

  const inb = (x: number, y: number) => x >= 0 && y >= 0 && x < W && y < H;
  const set = (x: number, y: number, t: T) => {
    if (inb(x, y)) tiles[y * W + x] = t;
  };
  const setVectorTile = (x: number, y: number, t: T, forcedUnder?: T) => {
    if (!inb(x, y)) return;
    const idx = y * W + x;
    const cur = tiles[idx] as T;
    if (forcedUnder !== undefined) {
      underRoadTile[idx] = forcedUnder;
      vectorRoadMask[idx] = 1;
    } else if (!vectorRoadMask[idx]) {
      if (cur !== T.Road && cur !== T.Bridge && cur !== T.Median) {
        underRoadTile[idx] = cur;
        vectorRoadMask[idx] = 1;
      }
    }
    tiles[idx] = t;
  };
  const get = (x: number, y: number): T => (inb(x, y) ? (tiles[y * W + x] as T) : T.Water);
  const fill = (x0: number, y0: number, x1: number, y1: number, t: T) => {
    const ax0 = Math.max(0, Math.floor(x0));
    const ay0 = Math.max(0, Math.floor(y0));
    const ax1 = Math.min(W, Math.ceil(x1));
    const ay1 = Math.min(H, Math.ceil(y1));
    for (let y = ay0; y < ay1; y++) {
      const row = y * W;
      for (let x = ax0; x < ax1; x++) tiles[row + x] = t;
    }
  };
  const setGrimeRect = (x0: number, y0: number, x1: number, y1: number, val: number) => {
    const ax0 = Math.max(0, Math.floor(x0));
    const ay0 = Math.max(0, Math.floor(y0));
    const ax1 = Math.min(W, Math.ceil(x1));
    const ay1 = Math.min(H, Math.ceil(y1));
    for (let y = ay0; y < ay1; y++) {
      const row = y * W;
      for (let x = ax0; x < ax1; x++) {
        const n = noise2D(FIXED_MAP_SEED + 77, x, y) * 24;
        grime[row + x] = clampVal(Math.round(val + n), 0, 255);
      }
    }
  };

  // ============================================================================
  // 1. Escultura Geográfica ("Under the Radar Map"):
  //    - Oeste: Cabo NO, Ilha Suburbana (Porto Nacional), Grande Metrópole em
  //      grade (Palmas), Lagoa SO, Porto/Docas Diagonais Sul e Colinas da Baía
  //    - Centro: Planalto Norte com Fiordes Sinuosos, Estreito Central,
  //      Cidade Costeira Sul (Costa Dourada), Praia Dourada e Aeroporto Regional
  //    - Leste: Grande Continente Rural com Represa Central, Anel Rodoviário,
  //      4 Vilas/Municípios, Ilha Comprida e Ilha do Atol Sul
  // ============================================================================
  const paintEllipse = (
    cx: number,
    cy: number,
    rx: number,
    ry: number,
    t: T,
    opts: { angle?: number; noiseAmp?: number; noiseScale?: number; noiseSeed?: number } = {},
  ) => {
    const angle = opts.angle ?? 0;
    const noiseAmp = opts.noiseAmp ?? 0.16;
    const noiseScale = opts.noiseScale ?? 42;
    const noiseSeed = opts.noiseSeed ?? FIXED_MAP_SEED + 19;
    const ca = Math.cos(angle);
    const sa = Math.sin(angle);
    const pad = Math.ceil(Math.max(rx, ry) * (1 + Math.abs(noiseAmp) + 0.15)) + 4;
    const x0 = Math.max(8, Math.floor(cx - pad));
    const x1 = Math.min(W - 9, Math.ceil(cx + pad));
    const y0 = Math.max(8, Math.floor(cy - pad));
    const y1 = Math.min(H - 9, Math.ceil(cy + pad));
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const dx = x - cx;
        const dy = y - cy;
        const lx = (dx * ca + dy * sa) / rx;
        const ly = (-dx * sa + dy * ca) / ry;
        const n = noiseAmp !== 0 ? fbm2D(noiseSeed, x, y, noiseScale) * noiseAmp : 0;
        if (Math.hypot(lx, ly) + n <= 1.0) {
          tiles[y * W + x] = t;
        }
      }
    }
  };

  const paintRoundedRect = (
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    radius: number,
    t: T,
    noiseAmp = 0.08,
  ) => {
    const pad = Math.ceil(radius + 10);
    const ax0 = Math.max(8, Math.floor(x0 - pad));
    const ax1 = Math.min(W - 9, Math.ceil(x1 + pad));
    const ay0 = Math.max(8, Math.floor(y0 - pad));
    const ay1 = Math.min(H - 9, Math.ceil(y1 + pad));
    const ix0 = x0 + radius;
    const iy0 = y0 + radius;
    const ix1 = x1 - radius;
    const iy1 = y1 - radius;
    for (let y = ay0; y <= ay1; y++) {
      for (let x = ax0; x <= ax1; x++) {
        const cx = clampVal(x, ix0, ix1);
        const cy = clampVal(y, iy0, iy1);
        const d = Math.hypot(x - cx, y - cy) / Math.max(1, radius);
        const n = noiseAmp !== 0 ? fbm2D(FIXED_MAP_SEED + 37, x, y, 28) * noiseAmp : 0;
        if (d + n <= 1.0) tiles[y * W + x] = t;
      }
    }
  };

  const paintPolygon = (poly: readonly [number, number][], t: T) => {
    let minX = W;
    let maxX = 0;
    let minY = H;
    let maxY = 0;
    for (const [px, py] of poly) {
      if (px < minX) minX = px;
      if (px > maxX) maxX = px;
      if (py < minY) minY = py;
      if (py > maxY) maxY = py;
    }
    const ax0 = Math.max(8, Math.floor(minX - 2));
    const ax1 = Math.min(W - 9, Math.ceil(maxX + 2));
    const ay0 = Math.max(8, Math.floor(minY - 2));
    const ay1 = Math.min(H - 9, Math.ceil(maxY + 2));
    for (let y = ay0; y <= ay1; y++) {
      for (let x = ax0; x <= ax1; x++) {
        let inside = false;
        for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
          const xi = poly[i][0];
          const yi = poly[i][1];
          const xj = poly[j][0];
          const yj = poly[j][1];
          const intersect = yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi + 1e-9) + xi;
          if (intersect) inside = !inside;
        }
        if (inside) tiles[y * W + x] = t;
      }
    }
  };

  const paintCurveStrip = (
    ctrlPts: readonly [number, number][],
    halfWidth: number,
    t: T,
    noiseAmp = 0.16,
  ) => {
    const pts = sampleCatmullRom(ctrlPts, 0.45);
    const pad = Math.ceil(halfWidth * (1 + noiseAmp) + 4);
    for (const [px, py] of pts) {
      const cx = Math.round(px);
      const cy = Math.round(py);
      for (let dy = -pad; dy <= pad; dy++) {
        for (let dx = -pad; dx <= pad; dx++) {
          const tx = cx + dx;
          const ty = cy + dy;
          if (tx < 6 || ty < 6 || tx >= W - 6 || ty >= H - 6) continue;
          const d = Math.hypot(tx - px, ty - py) / Math.max(1, halfWidth);
          const n = noiseAmp !== 0 ? fbm2D(FIXED_MAP_SEED + 61, tx, ty, 24) * noiseAmp : 0;
          if (d + n <= 1.0) tiles[ty * W + tx] = t;
        }
      }
    }
  };

  // --- 1a. Massas Terrestres do Setor Oeste ---
  // Cabo Noroeste (mantém platô limpo em x=46..72, y=46..74 para testes de IA)
  paintEllipse(74, 86, 36, 48, T.Grass, { noiseAmp: 0.12, noiseScale: 26, noiseSeed: 211 });
  paintEllipse(88, 144, 36, 48, T.Grass, { noiseAmp: 0.14, noiseScale: 26, noiseSeed: 219 });

  // Ilha Suburbana Noroeste (Porto Nacional)
  paintEllipse(176, 130, 38, 48, T.Grass, { noiseAmp: 0.14, noiseScale: 28, noiseSeed: 223 });
  paintEllipse(174, 186, 32, 42, T.Grass, { noiseAmp: 0.14, noiseScale: 28, noiseSeed: 229 });

  // Grande Ilha da Metrópole Oeste (Palmas / Grade Densa)
  paintRoundedRect(54, 308, 248, 714, 14, T.Grass, 0.05);
  // Península do Estádio / Cívica Leste
  paintEllipse(260, 548, 32, 42, T.Grass, { noiseAmp: 0.1, noiseScale: 22, noiseSeed: 233 });
  // Península da Lagoa Sudoeste
  paintEllipse(94, 722, 46, 72, T.Grass, { noiseAmp: 0.14, noiseScale: 28, noiseSeed: 239 });
  // Distrito Portuário & Docas Sul
  paintRoundedRect(102, 708, 246, 904, 10, T.Grass, 0.05);
  // Colinas Sudeste da Baía Oeste
  paintEllipse(304, 758, 70, 152, T.Grass, { noiseAmp: 0.18, noiseScale: 38, noiseSeed: 241 });
  paintEllipse(276, 636, 42, 54, T.Grass, { noiseAmp: 0.16, noiseScale: 32, noiseSeed: 251 });

  // --- 1b. Massas Terrestres do Setor Central ---
  // Planalto Centro-Norte (Serras e Fiordes)
  paintEllipse(252, 196, 36, 86, T.Grass, { noiseAmp: 0.14, noiseScale: 30, noiseSeed: 273 });
  paintEllipse(324, 232, 104, 144, T.Grass, { noiseAmp: 0.18, noiseScale: 42, noiseSeed: 257 });
  paintEllipse(448, 248, 106, 160, T.Grass, { noiseAmp: 0.18, noiseScale: 42, noiseSeed: 263 });
  paintEllipse(392, 144, 92, 52, T.Grass, { noiseAmp: 0.16, noiseScale: 34, noiseSeed: 269 });
  paintEllipse(388, 362, 86, 54, T.Grass, { noiseAmp: 0.14, noiseScale: 30, noiseSeed: 271 });

  // Setor Centro-Sul (Costa Dourada & Aeroporto Regional)
  paintEllipse(466, 582, 76, 106, T.Grass, { noiseAmp: 0.16, noiseScale: 38, noiseSeed: 277 });
  paintEllipse(466, 724, 78, 94, T.Grass, { noiseAmp: 0.15, noiseScale: 36, noiseSeed: 281 });
  paintPolygon(
    [
      [518, 628],
      [556, 638],
      [614, 712],
      [576, 798],
      [516, 774],
    ],
    T.Grass,
  );

  // --- 1c. Continente Leste Rural & Ilhas Costeiras ---
  paintEllipse(736, 250, 186, 168, T.Grass, { noiseAmp: 0.2, noiseScale: 52, noiseSeed: 283 });
  paintEllipse(882, 268, 62, 72, T.Grass, { noiseAmp: 0.18, noiseScale: 36, noiseSeed: 293 });
  paintEllipse(656, 90, 28, 24, T.Grass, { noiseAmp: 0.14, noiseScale: 20, noiseSeed: 307 });
  paintEllipse(628, 430, 74, 128, T.Grass, { noiseAmp: 0.18, noiseScale: 44, noiseSeed: 311 });
  paintEllipse(676, 680, 62, 105, T.Grass, { noiseAmp: 0.16, noiseScale: 40, noiseSeed: 319 });
  paintEllipse(750, 560, 170, 224, T.Grass, { noiseAmp: 0.2, noiseScale: 52, noiseSeed: 313 });
  paintEllipse(722, 782, 118, 128, T.Grass, { noiseAmp: 0.18, noiseScale: 44, noiseSeed: 317 });

  // Ilha Comprida (Ilha-Barreira Sudeste) & Ilha do Atol Sul
  paintEllipse(924, 658, 17, 78, T.Grass, { angle: 0.14, noiseAmp: 0.12, noiseScale: 24, noiseSeed: 331 });
  paintEllipse(848, 862, 21, 16, T.Grass, { angle: 0.18, noiseAmp: 0.15, noiseScale: 20, noiseSeed: 337 });

  // --- 1d. Escultura de Estreitos, Fiordes, Canais, Baías e Lagos ---
  // Estreito NW entre Cabo Noroeste e Porto Nacional
  paintCurveStrip(
    [
      [126, 42],
      [130, 125],
      [134, 218],
    ],
    10,
    T.Water,
    0.16,
  );
  // Grande Baía Norte (separa Cabo NO e Porto Nacional da Metrópole Oeste)
  paintCurveStrip(
    [
      [34, 266],
      [110, 268],
      [190, 265],
      [272, 272],
    ],
    38,
    T.Water,
    0.14,
  );
  // Dois fiordes profundos no Planalto Centro-Norte
  paintCurveStrip(
    [
      [274, 86],
      [288, 164],
      [292, 214],
    ],
    11,
    T.Water,
    0.2,
  );
  paintCurveStrip(
    [
      [242, 294],
      [274, 330],
      [274, 372],
    ],
    12,
    T.Water,
    0.2,
  );
  // Baía Central (separa Metrópole Oeste / Estádio do Planalto Centro-Norte)
  paintCurveStrip(
    [
      [276, 278],
      [294, 355],
      [318, 435],
      [328, 515],
      [316, 595],
    ],
    24,
    T.Water,
    0.14,
  );
  // Canal estreito das Docas Sul (separa Porto Sul das Colinas Sudeste da Baía)
  paintCurveStrip(
    [
      [252, 714],
      [246, 785],
      [256, 855],
      [248, 932],
    ],
    9,
    T.Water,
    0.14,
  );
  // Estreito Sul (separa Colinas Oeste de Costa Dourada)
  paintCurveStrip(
    [
      [346, 555],
      [374, 650],
      [380, 745],
      [378, 845],
      [372, 938],
    ],
    16,
    T.Water,
    0.16,
  );
  // Estreito Central Leste-Oeste (separa Planalto Norte de Costa Dourada)
  paintCurveStrip(
    [
      [316, 444],
      [385, 452],
      [455, 438],
      [520, 446],
      [568, 442],
    ],
    19,
    T.Water,
    0.16,
  );
  // Rio / Cânion Leste (separa Setores Centrais & Aeroporto do Continente Leste)
  paintCurveStrip(
    [
      [564, 66],
      [562, 165],
      [564, 260],
      [566, 345],
      [556, 445],
      [560, 535],
    ],
    13,
    T.Water,
    0.16,
  );
  paintCurveStrip(
    [
      [560, 535],
      [596, 622],
      [628, 712],
      [624, 805],
      [622, 916],
    ],
    10,
    T.Water,
    0.14,
  );
  // Canal da Ilha Comprida (separa Taquaruçu da ilha barreira sudeste)
  paintCurveStrip(
    [
      [904, 540],
      [902, 650],
      [894, 765],
    ],
    8,
    T.Water,
    0.14,
  );
  // Enseada Sul rural, Lagoa do Cabo Norte e Lagoa do Parque Sudoeste
  paintEllipse(634, 842, 26, 36, T.Water, { noiseAmp: 0.18, noiseScale: 24, noiseSeed: 347 });
  paintEllipse(656, 88, 7, 5, T.Water, { noiseAmp: 0.2, noiseScale: 12, noiseSeed: 349 });
  paintEllipse(92, 724, 18, 25, T.Water, { noiseAmp: 0.22, noiseScale: 16, noiseSeed: 353 });
  paintEllipse(92, 724, 6, 7, T.Grass, { noiseAmp: 0.16, noiseScale: 10, noiseSeed: 359 });
  // Grande Represa / Lago Central do Continente Leste
  paintEllipse(738, 392, 48, 23, T.Water, { angle: 0.05, noiseAmp: 0.24, noiseScale: 24, noiseSeed: 367 });
  paintEllipse(698, 378, 21, 14, T.Water, { angle: -0.2, noiseAmp: 0.22, noiseScale: 20, noiseSeed: 373 });
  paintEllipse(778, 376, 22, 16, T.Water, { angle: 0.18, noiseAmp: 0.22, noiseScale: 20, noiseSeed: 379 });
  paintEllipse(740, 412, 16, 12, T.Water, { angle: 0.1, noiseAmp: 0.2, noiseScale: 18, noiseSeed: 383 });

  // Píeres portuários concretados (Norte da Metrópole, Quebra-mar do Estádio e Docas Gêmeas Sul)
  fill(92, 294, 114, 314, T.Lot);
  fill(182, 294, 206, 314, T.Lot);
  fill(106, 898, 120, 932, T.Lot);
  fill(134, 898, 148, 932, T.Lot);
  paintCurveStrip(
    [
      [246, 518],
      [272, 492],
      [298, 466],
    ],
    2.4,
    T.Lot,
    0,
  );

  // Praias costeiras: Praia Dourada Sul proeminente, Orla Oeste e bordas de areia
  paintEllipse(444, 798, 46, 20, T.Sand, { noiseAmp: 0.14, noiseScale: 24, noiseSeed: 389 });
  for (let y = 782; y <= 828; y++) {
    for (let x = 392; x <= 496; x++) {
      if (get(x, y) === T.Water) tiles[y * W + x] = T.Water;
    }
  }
  // Restaura mar puro ao redor da Praia Dourada (mantendo faixa firme T.Sand y=788..820)
  for (let y = 14; y < H - 14; y++) {
    for (let x = 14; x < W - 14; x++) {
      if (get(x, y) !== T.Grass) continue;
      const westBeach = x >= 52 && x <= 62 && y >= 352 && y <= 610;
      const nearWater =
        get(x - 2, y) === T.Water ||
        get(x + 2, y) === T.Water ||
        get(x, y - 2) === T.Water ||
        get(x, y + 2) === T.Water;
      const nearGoldenSouth = y >= 780 && y <= 826 && x >= 394 && x <= 492;
      if (westBeach || nearWater || nearGoldenSouth) {
        if (
          westBeach ||
          nearGoldenSouth ||
          get(x - 1, y) === T.Water ||
          get(x + 1, y) === T.Water ||
          get(x, y - 1) === T.Water ||
          get(x, y + 1) === T.Water
        ) {
          set(x, y, T.Sand);
        }
      }
    }
  }

  // Máscara de água natural ANTES das rodovias (define tabuleiros de ponte automaticamente)
  const isBaseWater = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) {
    if (tiles[i] === T.Water) isBaseWater[i] = 1;
  }

  // Serras e Maciços Rochosos posicionados entre os eixos viários (sem degraus em pistas)
  const paintSerra = (cx: number, cy: number, rx: number, ry: number, angle = 0) => {
    const ca = Math.cos(angle);
    const sa = Math.sin(angle);
    const pad = Math.max(rx, ry) + 12;
    for (let y = Math.floor(cy - pad); y <= Math.ceil(cy + pad); y++) {
      for (let x = Math.floor(cx - pad); x <= Math.ceil(cx + pad); x++) {
        if (!inb(x, y) || get(x, y) === T.Water) continue;
        const dx = x - cx;
        const dy = y - cy;
        const lx = (dx * ca + dy * sa) / rx;
        const ly = (-dx * sa + dy * ca) / ry;
        const d = Math.hypot(lx, ly) + fbm2D(FIXED_MAP_SEED + 31, x, y, 22) * 0.2;
        if (d <= 0.86) set(x, y, T.Serra);
      }
    }
  };
  paintSerra(505, 244, 24, 44, -0.08); // Pico do Planalto Centro-Norte
  paintSerra(636, 540, 22, 32, 0.12);  // Maciço Sudoeste da Represa
  paintSerra(816, 508, 24, 34, -0.1);  // Serra Leste / Mirante
  paintSerra(642, 234, 20, 28, 0.08);  // Chapada Noroeste Rural
  paintSerra(774, 778, 24, 26, -0.14); // Serra Sul Rural
  paintSerra(304, 748, 16, 26, 0.1);   // Morro da Baía Sul (Oeste)

  // ============================================================================
  // 2. Funções Construtoras Orgânicas (Curvas, Rotatórias, Pontes e Ruas)
  // ============================================================================
  const buildings: Building[] = [];
  const trees: Tree[] = [];
  const poles: StreetPole[] = [];
  const trash: TrashProp[] = [];
  const trafficLights: TrafficLight[] = [];
  const zones: Zone[] = [];
  const districts: District[] = [];
  const vehicleSpawns: Spawn[] = [];
  const playerSpawns: Spawn[] = [];
  const respawnPoints: Spawn[] = [];
  let nextPropId = 1;

  const mainAvX = 144;
  const mainAvY = 516;

  /** Carimba uma rodovia/avenida/estrada usando exclusivamente segmentos ortogonais no grid (curvas apenas nas ligações/esquinas). */
  const stampCurveRoad = (
    ctrlPts: readonly [number, number][],
    halfWidth: number,
    opts: { divided?: boolean; sidewalk?: boolean; dirt?: boolean } = {},
  ) => {
    if (ctrlPts.length < 2) return;
    const { divided = false, sidewalk = false, dirt = false } = opts;
    const hw = Math.max(1, Math.round(halfWidth));

    const stampOrthoTile = (tx: number, ty: number, isMedian: boolean, isSidewalk: boolean) => {
      if (!inb(tx, ty)) return;
      const idx = ty * W + tx;
      const overWater = isBaseWater[idx] === 1;
      if (isSidewalk) {
        if (overWater) return;
        const cur = tiles[idx] as T;
        if (cur === T.Grass || cur === T.Sand || cur === T.Lot || cur === T.Serra) {
          tiles[idx] = T.Sidewalk;
          vectorRoadMask[idx] = 0;
        }
        return;
      }
      if (dirt) {
        const cur = tiles[idx] as T;
        if (overWater) {
          tiles[idx] = T.Bridge;
          vectorRoadMask[idx] = 0;
        } else if (cur !== T.Road && cur !== T.Bridge && cur !== T.Median) {
          tiles[idx] = T.Dirt;
          vectorRoadMask[idx] = 0;
        }
        return;
      }
      if (isMedian) {
        tiles[idx] = T.Median;
      } else {
        tiles[idx] = overWater ? T.Bridge : T.Road;
      }
      vectorRoadMask[idx] = 0;
    };

    const carveOrthoSegment = (x0: number, y0: number, x1: number, y1: number) => {
      if (y0 === y1) {
        const ax0 = Math.min(x0, x1);
        const ax1 = Math.max(x0, x1);
        for (let x = ax0; x <= ax1; x++) {
          const nearEnd = x - ax0 <= hw + 1 || ax1 - x <= hw + 1;
          for (let d = -hw; d <= hw; d++) {
            const isMed = divided && !dirt && hw >= 3 && d === 0 && !nearEnd;
            stampOrthoTile(x, y0 + d, isMed, false);
          }
          if (sidewalk && !dirt) {
            stampOrthoTile(x, y0 - hw - 1, false, true);
            stampOrthoTile(x, y0 + hw + 1, false, true);
          }
        }
      } else if (x0 === x1) {
        const ay0 = Math.min(y0, y1);
        const ay1 = Math.max(y0, y1);
        for (let y = ay0; y <= ay1; y++) {
          const nearEnd = y - ay0 <= hw + 1 || ay1 - y <= hw + 1;
          for (let d = -hw; d <= hw; d++) {
            const isMed = divided && !dirt && hw >= 3 && d === 0 && !nearEnd;
            stampOrthoTile(x0 + d, y, isMed, false);
          }
          if (sidewalk && !dirt) {
            stampOrthoTile(x0 - hw - 1, y, false, true);
            stampOrthoTile(x0 + hw + 1, y, false, true);
          }
        }
      }
    };

    const carveOrthoPad = (cx: number, cy: number) => {
      for (let dy = -hw; dy <= hw; dy++) {
        for (let dx = -hw; dx <= hw; dx++) {
          stampOrthoTile(cx + dx, cy + dy, false, false);
        }
      }
      if (sidewalk && !dirt) {
        for (let d = -hw - 1; d <= hw + 1; d++) {
          stampOrthoTile(cx + d, cy - hw - 1, false, true);
          stampOrthoTile(cx + d, cy + hw + 1, false, true);
          stampOrthoTile(cx - hw - 1, cy + d, false, true);
          stampOrthoTile(cx + hw + 1, cy + d, false, true);
        }
      }
    };

    const isLandAt = (tx: number, ty: number) => inb(tx, ty) && !isBaseWater[ty * W + tx];

    const roundedPts = ctrlPts.map(([px, py]): [number, number] => [Math.round(px), Math.round(py)]);
    for (let i = 0; i < roundedPts.length - 1; i++) {
      const [x0, y0] = roundedPts[i];
      const [x1, y1] = roundedPts[i + 1];
      if (x0 === x1 || y0 === y1) {
        carveOrthoSegment(x0, y0, x1, y1);
      } else {
        const landA = isLandAt(x1, y0);
        const landB = isLandAt(x0, y1);
        const useHorizFirst = landA !== landB ? landA : Math.abs(x1 - x0) >= Math.abs(y1 - y0);
        const cornerX = useHorizFirst ? x1 : x0;
        const cornerY = useHorizFirst ? y0 : y1;
        carveOrthoSegment(x0, y0, cornerX, cornerY);
        carveOrthoSegment(cornerX, cornerY, x1, y1);
        carveOrthoPad(cornerX, cornerY);
      }
      carveOrthoPad(x0, y0);
      carveOrthoPad(x1, y1);
    }
  };

  /** Abre um entroncamento ortogonal limpo no grid em vez de anel circular vetorial. */
  const carveRoundabout = (cx: number, cy: number, _innerR = 2.6, outerR = 6.4, withSidewalk = false) => {
    const r = Math.max(3, Math.round(outerR * 0.65));
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        const tx = cx + dx;
        const ty = cy + dy;
        if (!inb(tx, ty) || isBaseWater[ty * W + tx]) continue;
        tiles[ty * W + tx] = T.Road;
        vectorRoadMask[ty * W + tx] = 0;
      }
    }
    if (withSidewalk) {
      const sw = r + 1;
      for (let d = -sw; d <= sw; d++) {
        for (const [tx, ty] of [
          [cx + d, cy - sw],
          [cx + d, cy + sw],
          [cx - sw, cy + d],
          [cx + sw, cy + d],
        ]) {
          if (!inb(tx, ty) || isBaseWater[ty * W + tx]) continue;
          const cur = tiles[ty * W + tx] as T;
          if (cur === T.Grass || cur === T.Lot || cur === T.Dirt || cur === T.Sand) {
            tiles[ty * W + tx] = T.Sidewalk;
            vectorRoadMask[ty * W + tx] = 0;
          }
        }
      }
    }
  };

  const carveDividedHighwayNS = (axisX: number, y0: number, y1: number, withSidewalk = false) => {
    const ay0 = Math.min(y0, y1);
    const ay1 = Math.max(y0, y1);
    for (let y = ay0; y <= ay1; y++) {
      const overWater =
        isBaseWater[y * W + axisX] === 1 ||
        isBaseWater[y * W + (axisX - 2)] === 1 ||
        isBaseWater[y * W + (axisX + 2)] === 1;
      if (overWater) {
        for (let dx = -3; dx <= 3; dx++) {
          set(axisX + dx, y, dx === 0 ? T.Median : T.Bridge);
          if (inb(axisX + dx, y)) vectorRoadMask[y * W + axisX + dx] = 0;
        }
      } else {
        for (let dx = -3; dx <= 3; dx++) {
          set(axisX + dx, y, dx === 0 ? T.Median : T.Road);
          if (inb(axisX + dx, y)) vectorRoadMask[y * W + axisX + dx] = 0;
        }
        if (withSidewalk) {
          if (get(axisX - 4, y) !== T.Road && get(axisX - 4, y) !== T.Bridge) set(axisX - 4, y, T.Sidewalk);
          if (get(axisX + 4, y) !== T.Road && get(axisX + 4, y) !== T.Bridge) set(axisX + 4, y, T.Sidewalk);
        }
      }
    }
  };

  const carveDividedHighwayEW = (axisY: number, x0: number, x1: number, withSidewalk = false) => {
    const ax0 = Math.min(x0, x1);
    const ax1 = Math.max(x0, x1);
    for (let x = ax0; x <= ax1; x++) {
      const overWater =
        isBaseWater[axisY * W + x] === 1 ||
        isBaseWater[(axisY - 2) * W + x] === 1 ||
        isBaseWater[(axisY + 2) * W + x] === 1;
      if (overWater) {
        for (let dy = -2; dy <= 2; dy++) {
          set(x, axisY + dy, T.Bridge);
          if (inb(x, axisY + dy)) vectorRoadMask[(axisY + dy) * W + x] = 0;
        }
      } else {
        for (let dy = -3; dy <= 3; dy++) {
          set(x, axisY + dy, dy === 0 ? T.Median : T.Road);
          if (inb(x, axisY + dy)) vectorRoadMask[(axisY + dy) * W + x] = 0;
        }
        if (withSidewalk) {
          if (get(x, axisY - 4) !== T.Road && get(x, axisY - 4) !== T.Bridge) set(x, axisY - 4, T.Sidewalk);
          if (get(x, axisY + 4) !== T.Road && get(x, axisY + 4) !== T.Bridge) set(x, axisY + 4, T.Sidewalk);
        }
      }
    }
  };

  const setOrthoRoadTile = (tx: number, ty: number) => {
    if (!inb(tx, ty)) return;
    const idx = ty * W + tx;
    const cur = tiles[idx] as T;
    if (vectorRoadMask[idx] && (cur === T.Sidewalk || cur === T.Grass || cur === T.Lot)) {
      vectorRoadMask[idx] = 0;
    }
    tiles[idx] = T.Road;
  };

  const openIntersection = (cx: number, cy: number, halfTiles: number, addSignal = false, phase = 0) => {
    for (let dy = -halfTiles; dy <= halfTiles; dy++) {
      for (let dx = -halfTiles; dx <= halfTiles; dx++) {
        if (inb(cx + dx, cy + dy) && !isBaseWater[(cy + dy) * W + (cx + dx)]) {
          setOrthoRoadTile(cx + dx, cy + dy);
        }
      }
    }
    if (addSignal) {
      trafficLights.push({
        x: (cx + 0.5) * TILE,
        y: (cy + 0.5) * TILE,
        halfW: (halfTiles + 0.5) * TILE,
        phaseOffset: phase,
      });
    }
  };

  const carveCurvedDirtRoad = (x0: number, y0: number, x1: number, y1: number, _bend = 14) => {
    stampCurveRoad(
      [
        [x0, y0],
        [x1, y1],
      ],
      1.35,
      { dirt: true },
    );
  };

  // ============================================================================
  // 3. Traçado Curvo das Rodovias Regionais, Pontes entre Ilhas e Anel Leste
  // ============================================================================
  // Ponte 1: Cabo Noroeste -> Baía Norte -> Ilha de Porto Nacional
  stampCurveRoad(
    [
      [66, 322],
      [68, 250],
      [72, 168],
      [82, 114],
      [128, 106],
      [174, 124],
    ],
    2.2,
  );
  // Alça sinuosa no Cabo Noroeste
  stampCurveRoad(
    [
      [82, 114],
      [108, 134],
      [96, 166],
      [72, 168],
    ],
    1.5,
  );

  // Ponte 2: Grande Ponte Expressa da Baía Norte (Palmas Central -> Porto Nacional)
  stampCurveRoad(
    [
      [144, 322],
      [146, 266],
      [156, 224],
      [174, 198],
      [174, 124],
    ],
    3.0,
    { divided: true },
  );

  // Rodovia TO-010 Norte (Porto Nacional -> Fiordes Norte -> Planalto -> Ponte 5 Cânion -> Continente Leste)
  stampCurveRoad(
    [
      [174, 124],
      [228, 110],
      [288, 138],
      [344, 116],
      [420, 120],
      [492, 132],
      [542, 164],
      [584, 168],
    ],
    3.0,
    { divided: true },
  );

  // Ponte 3: Grande Ponte Diagonal da Baía Central (Palmas -> Planalto Norte / Luzimangues)
  stampCurveRoad(
    [
      [200, 454],
      [244, 444],
      [286, 404],
      [326, 356],
      [372, 358],
      [414, 348],
      [442, 276],
      [420, 120],
    ],
    3.0,
    { divided: true },
  );

  // Estrada Serrana dos Fiordes Centro-Norte
  stampCurveRoad(
    [
      [228, 110],
      [244, 184],
      [256, 248],
      [312, 272],
      [356, 224],
      [344, 116],
    ],
    1.9,
  );

  // Ponte 7: Planalto Centro-Norte -> Continente Leste (Cânion Médio)
  stampCurveRoad(
    [
      [442, 276],
      [486, 340],
      [536, 336],
      [584, 344],
    ],
    2.2,
  );

  // Ponte 6: Estreito Central -> Setor Centro-Sul (Via Expressa Costeira)
  stampCurveRoad(
    [
      [414, 348],
      [424, 424],
      [442, 488],
      [468, 566],
      [468, 648],
    ],
    2.9,
    { divided: true },
  );

  // Ponte 8: Setor Centro-Sul -> Continente Leste / Represa Sul
  stampCurveRoad(
    [
      [468, 566],
      [520, 492],
      [584, 448],
    ],
    3.0,
    { divided: true },
  );

  // Ponte 4: Colinas da Baía Oeste -> Estreito Sul -> Costa Dourada
  stampCurveRoad(
    [
      [200, 704],
      [250, 676],
      [306, 650],
      [344, 692],
      [352, 756],
      [408, 728],
    ],
    2.2,
  );
  // Alça sinuosa das Colinas da Baía Oeste
  stampCurveRoad(
    [
      [250, 676],
      [268, 748],
      [296, 804],
      [288, 872],
      [326, 888],
      [344, 818],
      [352, 756],
    ],
    1.7,
    { sidewalk: true },
  );

  // Anel Viário Expresso do Setor Centro-Sul (Costa Dourada & Aeroporto)
  stampCurveRoad(
    [
      [520, 492],
      [518, 572],
      [526, 648],
      [526, 728],
      [496, 772],
      [442, 776],
      [408, 728],
    ],
    2.8,
    { divided: true },
  );

  // Anel Rodoviário do Grande Continente Leste (4 trechos suaves conectados nos trevos)
  stampCurveRoad(
    [
      [584, 168],
      [634, 164],
      [696, 114],
      [768, 116],
      [828, 158],
      [880, 240],
    ],
    3.1,
    { divided: true },
  );
  stampCurveRoad(
    [
      [880, 240],
      [886, 336],
      [872, 428],
      [886, 518],
      [866, 608],
      [842, 692],
      [832, 772],
    ],
    3.1,
    { divided: true },
  );
  stampCurveRoad(
    [
      [832, 772],
      [810, 836],
      [756, 862],
      [706, 884],
      [674, 828],
      [658, 742],
      [642, 656],
    ],
    3.1,
    { divided: true },
  );
  stampCurveRoad(
    [
      [642, 656],
      [608, 584],
      [580, 512],
      [584, 448],
      [584, 344],
      [584, 256],
      [584, 168],
    ],
    3.1,
    { divided: true },
  );

  // Estradas Secundárias Sinuosas do Interior Rural (Leste)
  stampCurveRoad(
    [
      [584, 286],
      [648, 316],
      [696, 338],
      [762, 322],
      [824, 332],
      [886, 336],
    ],
    1.9,
  );
  stampCurveRoad(
    [
      [696, 114],
      [698, 204],
      [754, 208],
      [828, 158],
    ],
    1.8,
  );
  stampCurveRoad(
    [
      [754, 208],
      [760, 272],
      [762, 322],
    ],
    1.7,
  );
  stampCurveRoad(
    [
      [584, 448],
      [648, 456],
      [712, 434],
      [788, 418],
      [872, 428],
    ],
    1.9,
  );
  stampCurveRoad(
    [
      [648, 456],
      [702, 536],
      [724, 608],
      [712, 712],
      [706, 836],
    ],
    1.9,
  );
  stampCurveRoad(
    [
      [724, 608],
      [794, 588],
      [866, 608],
    ],
    1.8,
  );
  stampCurveRoad(
    [
      [608, 584],
      [650, 618],
      [680, 698],
      [712, 712],
    ],
    1.7,
  );

  // Ponte 9 & Estrada da Ilha Comprida (Sudeste) + Ponte 10 (Ilha do Atol Sul)
  stampCurveRoad(
    [
      [866, 656],
      [894, 656],
      [924, 658],
    ],
    1.8,
  );
  stampCurveRoad(
    [
      [930, 598],
      [924, 658],
      [916, 716],
    ],
    1.6,
    { sidewalk: true },
  );
  stampCurveRoad(
    [
      [810, 836],
      [830, 848],
      [848, 862],
    ],
    1.7,
  );

  // Distritos rodoviários para detecção de tráfego rápido e HUD
  districts.push(
    { name: "Ponte & Via Norte (TO-010)", kind: "rodovia", grime: 0.14, x0: 140, y0: 100, x1: 586, y1: 185 },
    { name: "Ponte Diagonal da Baía", kind: "rodovia", grime: 0.08, x0: 215, y0: 342, x1: 446, y1: 468 },
    { name: "Ponte & Via Expressa Centro-Sul", kind: "rodovia", grime: 0.12, x0: 412, y0: 410, x1: 584, y1: 576 },
    { name: "Rodovia BR-153 Rural Oeste", kind: "rodovia", grime: 0.16, x0: 562, y0: 162, x1: 612, y1: 658 },
    { name: "Anel Rodoviário Norte", kind: "rodovia", grime: 0.16, x0: 584, y0: 102, x1: 888, y1: 244 },
    { name: "Rodovia Costeira Leste", kind: "rodovia", grime: 0.16, x0: 828, y0: 240, x1: 894, y1: 778 },
    { name: "Rodovia Sul Rural", kind: "rodovia", grime: 0.18, x0: 618, y0: 760, x1: 836, y1: 896 },
  );

  // ============================================================================
  // 4. Utilitários de Quadras, Prédios, Árvores Seguras e Mobiliário
  // ============================================================================
  const canPlaceBuilding = (bx: number, by: number, bw: number, bh: number): boolean => {
    if (bx < 22 || by < 22 || bx + bw >= W - 22 || by + bh >= H - 22) return false;
    for (let y = by - 1; y <= by + bh; y++) {
      for (let x = bx - 1; x <= bx + bw; x++) {
        const t = get(x, y);
        if (
          t === T.Road ||
          t === T.Bridge ||
          t === T.Median ||
          t === T.Water ||
          t === T.Building ||
          t === T.Serra ||
          t === T.Sand
        ) {
          return false;
        }
      }
    }
    return true;
  };

  const addBuilding = (
    bx: number,
    by: number,
    bw: number,
    bh: number,
    height: number,
    color: string,
    roof: string,
    style: BuildingStyle,
  ): Building | null => {
    if (!canPlaceBuilding(bx, by, bw, bh)) return null;
    fill(bx, by, bx + bw, by + bh, T.Building);
    const b: Building = {
      x: bx,
      y: by,
      w: bw,
      h: bh,
      height,
      color,
      roof,
      style,
      seed: rng.int(1, 999999),
    };
    buildings.push(b);
    return b;
  };

  const carveLocalStreetNS = (cx: number, y0: number, y1: number, dirt = false) => {
    for (let y = y0; y <= y1; y++) {
      for (let dx = -1; dx <= 1; dx++) {
        const cur = get(cx + dx, y);
        if (isBaseWater[y * W + (cx + dx)] || cur === T.Bridge || cur === T.Median) continue;
        if (dirt) set(cx + dx, y, T.Dirt);
        else setOrthoRoadTile(cx + dx, y);
      }
      if (!dirt) {
        if (get(cx - 2, y) === T.Grass || get(cx - 2, y) === T.Lot) set(cx - 2, y, T.Sidewalk);
        if (get(cx + 2, y) === T.Grass || get(cx + 2, y) === T.Lot) set(cx + 2, y, T.Sidewalk);
      }
    }
  };

  const carveLocalStreetEW = (cy: number, x0: number, x1: number, dirt = false) => {
    for (let x = x0; x <= x1; x++) {
      for (let dy = -1; dy <= 1; dy++) {
        const cur = get(x, cy + dy);
        if (isBaseWater[(cy + dy) * W + x] || cur === T.Bridge || cur === T.Median) continue;
        if (dirt) set(x, cy + dy, T.Dirt);
        else setOrthoRoadTile(x, cy + dy);
      }
      if (!dirt) {
        if (get(x, cy - 2) === T.Grass || get(x, cy - 2) === T.Lot) set(x, cy - 2, T.Sidewalk);
        if (get(x, cy + 2) === T.Grass || get(x, cy + 2) === T.Lot) set(x, cy + 2, T.Sidewalk);
      }
    }
  };

  const populateBlock = (
    bx0: number,
    by0: number,
    bx1: number,
    by1: number,
    kind: DistrictKind,
    grimeLevel: number,
  ) => {
    const w = bx1 - bx0;
    const h = by1 - by0;
    if (w < 5 || h < 5) return;

    // Respeita leito natural de água ou serra rochosa
    const cxTile = Math.floor((bx0 + bx1) * 0.5);
    const cyTile = Math.floor((by0 + by1) * 0.5);
    if (isBaseWater[cyTile * W + cxTile] || get(cxTile, cyTile) === T.Serra) return;

    if (kind !== "rural" && kind !== "mata") {
      const outerTile = kind === "periferia" ? T.Lot : T.Sidewalk;
      for (let y = by0; y < by1; y++) {
        for (let x = bx0; x < bx1; x++) {
          const cur = get(x, y);
          if (cur === T.Grass || cur === T.Lot || cur === T.Dirt) {
            set(x, y, outerTile);
          }
        }
      }
      if (w > 6 && h > 6 && kind !== "centro" && kind !== "comercio") {
        const innerTile = kind === "periferia" ? T.Dirt : T.Grass;
        for (let y = by0 + 1; y < by1 - 1; y++) {
          for (let x = bx0 + 1; x < bx1 - 1; x++) {
            const cur = get(x, y);
            if (cur === T.Sidewalk || cur === T.Lot) {
              set(x, y, innerTile);
            }
          }
        }
      }
    }
    setGrimeRect(bx0 - 2, by0 - 2, bx1 + 2, by1 + 2, Math.round(grimeLevel * 255));

    const ix0 = bx0 + 1;
    const iy0 = by0 + 1;
    const ix1 = bx1 - 1;
    const iy1 = by1 - 1;
    if (ix1 - ix0 < 4 || iy1 - iy0 < 4) return;

    if (kind === "centro") {
      const cols = ix1 - ix0 >= 14 ? 2 : 1;
      const rows = iy1 - iy0 >= 14 ? 2 : 1;
      const cw = Math.floor((ix1 - ix0) / cols);
      const ch = Math.floor((iy1 - iy0) / rows);
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const px = ix0 + c * cw + 1;
          const py = iy0 + r * ch + 1;
          const pw = Math.max(5, cw - 2);
          const ph = Math.max(5, ch - 2);
          addBuilding(
            px,
            py,
            pw,
            ph,
            rng.range(18, 34),
            rng.pick(TOWER_COLORS),
            rng.pick(TOWER_ROOFS),
            rng.chance(0.75) ? "tower" : "apartment",
          );
        }
      }
    } else if (kind === "nobre") {
      // Bairro Nobre: lotes amplos arborizados com mansões espaçosas e condomínios verticais de luxo
      const step = 9;
      for (let y = iy0; y + 5 <= iy1; y += step) {
        for (let x = ix0; x + 5 <= ix1; x += step) {
          const isCondo = rng.chance(0.28) && ix1 - x >= 7 && iy1 - y >= 7;
          const bw = isCondo ? 7 : Math.min(6, ix1 - x);
          const bh = isCondo ? 7 : Math.min(6, iy1 - y);
          addBuilding(
            x,
            y,
            bw,
            bh,
            isCondo ? rng.range(14, 24) : rng.range(4.8, 7.4),
            isCondo ? rng.pick(TOWER_COLORS) : rng.pick(NOBRE_WALLS),
            isCondo ? rng.pick(TOWER_ROOFS) : rng.pick(NOBRE_ROOFS),
            isCondo ? "apartment" : "house",
          );
          if (x + 7 < ix1 && y + 3 < iy1 && get(x + 7, y + 3) === T.Grass) {
            trees.push({
              x: (x + 7.5) * TILE,
              y: (y + 3.5) * TILE,
              kind: rng.pick(["ipe_amarelo", "ipe_roxo", "buriti"]),
              scale: rng.range(0.95, 1.25),
            });
          }
        }
      }
    } else if (kind === "comercio" || kind === "municipio") {
      const stepX = 8;
      const stepY = 8;
      for (let y = iy0; y + 5 <= iy1; y += stepY) {
        for (let x = ix0; x + 5 <= ix1; x += stepX) {
          const bw = Math.min(7, ix1 - x);
          const bh = Math.min(6, iy1 - y);
          const isApt = rng.chance(0.35);
          addBuilding(
            x,
            y,
            bw,
            bh,
            isApt ? rng.range(9, 15) : rng.range(4.5, 7.5),
            isApt ? rng.pick(APT_COLORS) : rng.pick(WALL_COLORS),
            rng.pick(ROOF_COLORS),
            isApt ? "apartment" : "shop",
          );
        }
      }
    } else if (kind === "industrial") {
      const bw = Math.min(13, ix1 - ix0);
      const bh = Math.min(9, iy1 - iy0);
      addBuilding(
        ix0 + 1,
        iy0 + 1,
        Math.max(5, bw - 1),
        Math.max(5, bh - 1),
        rng.range(6.5, 10.5),
        rng.pick(INDUSTRIAL_WALLS),
        rng.pick(INDUSTRIAL_ROOFS),
        "industrial",
      );
    } else if (kind === "periferia") {
      // Malha superdensa de casinhas de periferia/morro com vielas estreitas de terra
      for (let y = iy0; y + 4 <= iy1; y += 5) {
        for (let x = ix0; x + 4 <= ix1; x += 5) {
          if (rng.chance(0.1)) continue; // respiro / beco irregular orgânico
          addBuilding(
            x,
            y,
            4,
            4,
            rng.range(3.0, 5.2),
            rng.pick(PERIFERIA_WALLS),
            rng.pick(ROOF_COLORS),
            "house",
          );
        }
      }
    } else {
      // Residencial / Orla / Vila
      const step = kind === "vila" ? 9 : 8;
      for (let y = iy0; y + 5 <= iy1; y += step) {
        for (let x = ix0; x + 5 <= ix1; x += step) {
          const isApt = kind === "orla" && rng.chance(0.45);
          addBuilding(
            x,
            y,
            isApt ? 6 : 5,
            isApt ? 6 : 5,
            isApt ? rng.range(10, 18) : rng.range(3.8, 6.0),
            rng.pick(WALL_COLORS),
            rng.pick(ROOF_COLORS),
            isApt ? "apartment" : "house",
          );
          if (x + 6 < ix1 && y + 2 < iy1 && get(x + 6, y + 2) === T.Grass && rng.chance(0.55)) {
            trees.push({
              x: (x + 6.5) * TILE,
              y: (y + 2.5) * TILE,
              kind: rng.pick(["ipe_amarelo", "ipe_roxo", "cerrado"]),
              scale: rng.range(0.85, 1.15),
            });
          }
        }
      }
    }
  };

  /** Popula aglomerados orgânicos de casas em morros ou curvas onde não há quadra ortogonal. */
  const populateHillsideCluster = (
    cx: number,
    cy: number,
    rx: number,
    ry: number,
    kind: "nobre" | "periferia",
    grimeLevel: number,
  ) => {
    setGrimeRect(cx - rx - 3, cy - ry - 3, cx + rx + 3, cy + ry + 3, Math.round(grimeLevel * 255));
    const step = kind === "periferia" ? 6 : 10;
    for (let y = cy - ry; y <= cy + ry; y += step) {
      for (let x = cx - rx; x <= cx + rx; x += step) {
        const d = Math.hypot((x - cx) / rx, (y - cy) / ry) + noise2D(FIXED_MAP_SEED + 141, x, y) * 0.16;
        if (d > 0.92) continue;
        const jx = x + rng.int(-1, 1);
        const jy = y + rng.int(-1, 1);
        if (kind === "periferia") {
          for (let ly = jy - 1; ly <= jy + 4; ly++) {
            for (let lx = jx - 1; lx <= jx + 4; lx++) {
              if (get(lx, ly) === T.Grass) set(lx, ly, T.Dirt);
            }
          }
          addBuilding(
            jx,
            jy,
            4,
            4,
            rng.range(3.0, 5.2),
            rng.pick(PERIFERIA_WALLS),
            rng.pick(ROOF_COLORS),
            "house",
          );
        } else {
          addBuilding(
            jx,
            jy,
            6,
            5,
            rng.range(4.8, 7.2),
            rng.pick(NOBRE_WALLS),
            rng.pick(NOBRE_ROOFS),
            "house",
          );
        }
      }
    }
  };

  // ============================================================================
  // 5. GRANDE METRÓPOLE OESTE: PALMAS & DOCAS SUL (Malha Densa + Diagonais)
  // ============================================================================
  const palX0 = 64;
  const palX1 = 238;
  const palY0 = 320;
  const palY1 = 706;

  const palAvXs = [96, mainAvX, 200];
  const palAvYs = [380, mainAvY, 636, 704];

  for (const ax of palAvXs) carveDividedHighwayNS(ax, palY0, ax === mainAvX ? 886 : palY1, true);
  for (const ay of palAvYs) carveDividedHighwayEW(ay, palX0, ay === 704 ? 204 : palX1, true);

  const palStreetXs = [66, 80, 114, 128, 162, 180, 218, 234];
  const palStreetYs = [
    322, 340, 358, 400, 418, 436, 454, 474, 494, 536, 556, 576, 596, 616, 656, 678,
  ];

  for (const sx of palStreetXs) carveLocalStreetNS(sx, palY0, palY1);
  for (const sy of palStreetYs) carveLocalStreetEW(sy, palX0, palX1);

  // Avenida Perimetral da Orla Norte, Península do Estádio & Parque/Lagoa Sudoeste
  stampCurveRoad(
    [
      [66, 322],
      [144, 316],
      [234, 322],
      [246, 380],
      [242, 474],
      [234, 500],
      [280, 534],
      [278, 568],
      [234, 596],
    ],
    1.7,
    { sidewalk: true },
  );
  // Estádio / Monumento da Península Leste da Metrópole
  fill(244, 532, 270, 564, T.Plaza);
  addBuilding(248, 538, 16, 18, 14, "#e6ecf0", "#5a6874", "landmark");

  // Anel da Península da Lagoa Sudoeste
  stampCurveRoad(
    [
      [96, 656],
      [66, 696],
      [64, 754],
      [104, 792],
      [144, 798],
    ],
    1.7,
    { sidewalk: true },
  );

  // Distrito Portuário & Docas Sul (ruas ortogonais planas sem sobreposições)
  const dockXs = [114, 144, 174, 200, 224];
  const dockYs = [738, 768, 798, 832, 868, 892];
  for (const dx of dockXs) carveLocalStreetNS(dx, 704, dx <= 174 ? 892 : 812);
  for (const dy of dockYs) carveLocalStreetEW(dy, dy <= 800 ? 96 : 114, dy <= 800 ? 236 : 174);

  // Semáforos nas avenidas principais da Metrópole + Rotatórias regionais
  openIntersection(mainAvX, mainAvY, 4, true, 0);
  openIntersection(mainAvX, 380, 4, true, 4.5);
  openIntersection(mainAvX, 636, 4, true, 9.0);
  openIntersection(96, mainAvY, 4, true, 13.5);
  openIntersection(200, mainAvY, 4, true, 6.0);

  for (const ay of palAvYs) {
    for (const sx of palStreetXs) openIntersection(sx, ay, 3, false);
  }
  for (const ax of palAvXs) {
    for (const sy of palStreetYs) openIntersection(ax, sy, 3, false);
  }
  for (const dy of dockYs) {
    openIntersection(mainAvX, dy, 3, false);
    if (dy <= 800) openIntersection(174, dy, 3, false);
  }

  // Rotatórias circulares suaves nas principais junções arteriais e trevos (Portais de Entrada)
  carveRoundabout(144, 322, 2.4, 5.8, true);  // Portal Norte Palmas (Entrada da Ponte Expressa Norte)
  carveRoundabout(200, 454, 2.4, 5.8, true);  // Portal Leste Palmas (Entrada da Ponte Central)
  carveRoundabout(234, 596, 2.4, 5.8, true);  // Portal Sudeste Palmas (Entrada da Ponte Centro-Sul)
  carveRoundabout(96, 380, 2.2, 5.6, true);
  carveRoundabout(200, 380, 2.2, 5.6, true);
  carveRoundabout(96, 636, 2.2, 5.6, true);
  carveRoundabout(200, 636, 2.2, 5.6, true);
  carveRoundabout(mainAvX, 704, 2.4, 5.8, true); // Portal Sul Palmas (Entrada das Docas e Anel Sul)
  carveRoundabout(174, 124, 2.4, 5.8, false); // Trevo Porto Nacional
  carveRoundabout(344, 116, 2.4, 5.8, false); // Trevo Fiordes Norte
  carveRoundabout(414, 348, 2.5, 6.2, false); // Trevo Luzimangues / Planalto
  carveRoundabout(468, 566, 2.5, 6.2, false); // Trevo Ponte Centro-Sul
  carveRoundabout(584, 168, 2.6, 6.4, false); // Trevo Noroeste Continente Leste
  carveRoundabout(584, 448, 2.6, 6.4, false); // Trevo Ponte Leste / Represa
  carveRoundabout(832, 772, 2.5, 6.2, false); // Trevo Sudeste Continente Leste

  // Sub-bairros oficiais da Capital Oeste (Ricos, Centro, Populares e Industriais)
  districts.push(
    { name: "Centro Cívico · Metrópole", kind: "centro", grime: 0.03, x0: 124, y0: 454, x1: 184, y1: 560 },
    { name: "Jardins da Orla Oeste", kind: "nobre", grime: 0.02, x0: 54, y0: 320, x1: 94, y1: 494 },
    { name: "Península do Estádio · Palmas", kind: "nobre", grime: 0.03, x0: 218, y0: 502, x1: 286, y1: 594 },
    { name: "Orla Praia Oeste", kind: "orla", grime: 0.05, x0: 48, y0: 494, x1: 94, y1: 560 },
    { name: "Parque Central da Metrópole", kind: "mata", grime: 0.02, x0: 162, y0: 576, x1: 198, y1: 616 },
    { name: "Vila Sudoeste · Lagoa", kind: "periferia", grime: 0.78, x0: 64, y0: 638, x1: 140, y1: 710 },
    { name: "Baixada Portuária Sul", kind: "periferia", grime: 0.82, x0: 146, y0: 798, x1: 244, y1: 902 },
    { name: "Distrito Industrial · Porto Sul", kind: "industrial", grime: 0.56, x0: 102, y0: 708, x1: 238, y1: 798 },
    { name: "Morro da Baía · Periferia Leste", kind: "periferia", grime: 0.84, x0: 248, y0: 604, x1: 368, y1: 750 },
    { name: "Setor Comercial · Palmas", kind: "comercio", grime: 0.2, x0: 96, y0: 380, x1: 238, y1: 696 },
  );

  // 5a. Praça dos Girassóis (Marco Central Limpo de Palmas na Metrópole)
  fill(128, 494, 161, 535, T.Plaza);
  carveDividedHighwayNS(mainAvX, 490, 540, true);
  carveDividedHighwayEW(mainAvY, 124, 165, true);
  openIntersection(mainAvX, mainAvY, 4, true, 0);
  fill(149, 497, 160, 511, T.Plaza);
  setGrimeRect(128, 494, 161, 535, 0);
  addBuilding(151, 498, 7, 5, 16, "#f8f3e3", "#d4a017", "landmark"); // Palácio Araguaia
  zones.push({
    id: "praca_girassois",
    name: "Praça dos Girassóis",
    x: 128 * TILE,
    y: 494 * TILE,
    w: 33 * TILE,
    h: 41 * TILE,
  });
  for (let gx = 150; gx <= 159; gx += 3) {
    trees.push({ x: gx * TILE, y: 509.5 * TILE, kind: "girassol", scale: 1.0 });
  }
  playerSpawns.push(
    { x: 151 * TILE, y: 507 * TILE, rot: 0 },
    { x: 153 * TILE, y: 507 * TILE, rot: 0 },
    { x: 155 * TILE, y: 507 * TILE, rot: 0 },
    { x: 157 * TILE, y: 507 * TILE, rot: 0 },
  );
  respawnPoints.push({ x: 152 * TILE, y: 507 * TILE, rot: 0 });

  // 5b. Zonas essenciais de Missões & Serviços em Palmas
  fill(165, 539, 177, 553, T.Plaza);
  setGrimeRect(164, 538, 178, 554, 4);
  addBuilding(166, 540, 8, 6, 7.2, "#fdf2f8", "#be185d", "boutique");
  zones.push({ id: "boutique", name: "Moda Cerrado", x: 165 * TILE, y: 539 * TILE, w: 12 * TILE, h: 14 * TILE });

  fill(165, 421, 177, 433, T.Lot);
  addBuilding(167, 422, 8, 5, 6.2, "#f4a261", "#575d63", "industrial");
  zones.push({ id: "oficina", name: "Oficina do Seu Raimundo", x: 164 * TILE, y: 420 * TILE, w: 14 * TILE, h: 14 * TILE });

  fill(165, 477, 177, 491, T.Plaza);
  addBuilding(167, 479, 8, 5, 5.2, "#fff8eb", "#d62828", "posto");
  zones.push({ id: "posto", name: "Posto Cerrado", x: 164 * TILE, y: 476 * TILE, w: 14 * TILE, h: 16 * TILE });
  gasStations.push({ id: "posto", name: "Posto Cerrado", x: 171 * TILE, y: 489.5 * TILE, rot: 0 });

  fill(183, 559, 195, 573, T.Plaza);
  addBuilding(185, 561, 8, 6, 6.8, "#ffd166", "#b5523b", "feira");
  zones.push({ id: "feira", name: "Feira Coberta Central", x: 182 * TILE, y: 558 * TILE, w: 14 * TILE, h: 16 * TILE });

  fill(183, 539, 195, 553, T.Plaza);
  addBuilding(185, 540, 8, 6, 7.0, "#e0f2fe", "#0284c7", "shop");
  zones.push({ id: "concessionaria", name: "Concessionária Capim Motors", x: 183 * TILE, y: 539 * TILE, w: 12 * TILE, h: 14 * TILE });

  // Bares da Capital (Centro & Orla Graciosa)
  fill(165, 497, 177, 511, T.Plaza);
  setGrimeRect(164, 496, 178, 512, 4);
  addBuilding(167, 498, 8, 6, 5.8, "#7c2d12", "#b45309", "bar");
  zones.push({ id: "bar_centro", name: "Boteco do Cerrado", x: 165 * TILE, y: 497 * TILE, w: 12 * TILE, h: 14 * TILE });

  fill(69, 497, 77, 511, T.Plaza);
  setGrimeRect(68, 496, 78, 512, 4);
  addBuilding(70, 499, 6, 5, 5.4, "#0f766e", "#f59e0b", "bar");
  zones.push({ id: "bar_orla", name: "Bar da Orla Graciosa", x: 69 * TILE, y: 497 * TILE, w: 8 * TILE, h: 14 * TILE });

  fill(165, 559, 177, 573, T.Plaza);
  addBuilding(168, 561, 6, 5, 5.2, "#fef3c7", "#b45309", "house");
  zones.push({ id: "casa_centro", name: "Casa do Centro", x: 165 * TILE, y: 559 * TILE, w: 12 * TILE, h: 14 * TILE });
  houses.push({
    id: "casa_centro",
    name: "Casa do Centro",
    district: "Centro · Palmas",
    price: 850,
    doorX: 171 * TILE,
    doorY: 567.2 * TILE,
    garageX: 171 * TILE,
    garageY: 571.5 * TILE,
    garageRot: 0,
  });

  fill(183, 477, 195, 491, T.Plaza);
  addBuilding(185, 479, 8, 6, 13.5, "#f1f5f9", "#cbd5e1", "hospital");
  zones.push({ id: "hospital", name: "Hospital Geral de Palmas", x: 182 * TILE, y: 476 * TILE, w: 14 * TILE, h: 16 * TILE });
  respawnPoints.push({ x: 189 * TILE, y: 488 * TILE, rot: 0 });

  fill(149, 742, 170, 764, T.Lot);
  addBuilding(151, 744, 12, 8, 8.5, "#7d858c", "#4d5257", "industrial");
  zones.push({ id: "armazem", name: "Armazém do Porto Sul", x: 148 * TILE, y: 740 * TILE, w: 23 * TILE, h: 25 * TILE });

  // Parque Central da Metrópole ("Parque Cesamar" / Central Park em Manhattan)
  for (let y = 579; y <= 613; y++) {
    for (let x = 165; x <= 195; x++) {
      if (get(x, y) !== T.Road && get(x, y) !== T.Median && get(x, y) !== T.Sidewalk) {
        set(x, y, T.Grass);
      }
    }
  }
  setGrimeRect(164, 578, 196, 614, 4);
  carveCurvedDirtRoad(166, 596, 194, 594, 6);
  zones.push({ id: "parque_cesamar", name: "Parque Cesamar", x: 165 * TILE, y: 579 * TILE, w: 30 * TILE, h: 34 * TILE });

  // Morro da Baía / Sol Nascente (zona nomeada do morro periférico)
  zones.push({
    id: "morro_sol_nascente",
    name: "Morro da Baía Leste",
    x: 266 * TILE,
    y: 620 * TILE,
    w: 44 * TILE,
    h: 40 * TILE,
  });

  // Orla da Praia Oeste & Píer da Graciosa (Oeste de Palmas)
  fill(56, 502, 65, 528, T.Plaza);
  carveLocalStreetEW(516, 60, 68);
  addBuilding(58, 504, 5, 5, 4.8, "#fff4e0", "#e76f51", "shop");
  addBuilding(57, 520, 6, 5, 5.2, "#fef9c3", "#0284c7", "house");
  houses.push({
    id: "casa_orla",
    name: "Casa da Orla Graciosa",
    district: "Orla · Praia da Graciosa",
    price: 1200,
    doorX: 60 * TILE,
    doorY: 526.2 * TILE,
    garageX: 64 * TILE,
    garageY: 524 * TILE,
    garageRot: Math.PI / 2,
  });
  zones.push({
    id: "orla_graciosa",
    name: "Praia da Graciosa",
    x: 56 * TILE,
    y: 502 * TILE,
    w: 11 * TILE,
    h: 26 * TILE,
  });
  fill(40, 514, 60, 518, T.Bridge);
  zones.push({
    id: "ponte",
    name: "Píer da Graciosa",
    x: 40 * TILE,
    y: 513 * TILE,
    w: 20 * TILE,
    h: 6 * TILE,
  });

  // Popula todas as quadras de Palmas Oeste + Docas Sul
  const allPalXs = [palX0, ...palStreetXs, ...palAvXs, palX1].sort((a, b) => a - b);
  const allPalYs = [palY0, ...palStreetYs, ...palAvYs, palY1].sort((a, b) => a - b);
  for (let yi = 0; yi < allPalYs.length - 1; yi++) {
    for (let xi = 0; xi < allPalXs.length - 1; xi++) {
      const pad0X = palAvXs.includes(allPalXs[xi]) ? 5 : 3;
      const pad1X = palAvXs.includes(allPalXs[xi + 1]) ? 5 : 3;
      const pad0Y = palAvYs.includes(allPalYs[yi]) ? 5 : 3;
      const pad1Y = palAvYs.includes(allPalYs[yi + 1]) ? 5 : 3;
      const bx0 = allPalXs[xi] + pad0X;
      const bx1 = allPalXs[xi + 1] - pad1X;
      const by0 = allPalYs[yi] + pad0Y;
      const by1 = allPalYs[yi + 1] - pad1Y;
      if (bx1 - bx0 < 6 || by1 - by0 < 6) continue;
      const cxTile = (bx0 + bx1) * 0.5;
      const cyTile = (by0 + by1) * 0.5;
      const cxm = cxTile * TILE;
      const cym = cyTile * TILE;
      if (zones.some((z) => cxm >= z.x - 4 && cxm <= z.x + z.w + 4 && cym >= z.y - 4 && cym <= z.y + z.h + 4)) {
        continue;
      }
      const d = districts.find(
        (dist) =>
          dist.kind !== "rodovia" &&
          dist.kind !== "comercio" &&
          cxTile >= dist.x0 &&
          cxTile < dist.x1 &&
          cyTile >= dist.y0 &&
          cyTile < dist.y1,
      );
      let kind: DistrictKind = d?.kind ?? "residencial";
      if (!d && Math.abs(cxTile - mainAvX) < 36 && Math.abs(cyTile - mainAvY) < 72) {
        kind = "centro";
      } else if (!d && cyTile < 454 && cxTile >= 96 && cxTile <= 200) {
        kind = "comercio";
      }
      if (kind === "mata") continue;
      const g = d?.grime ?? (kind === "centro" ? 0.04 : 0.18);
      populateBlock(bx0, by0, bx1, by1, kind, g);
    }
  }

  // Galpões portuários e blocos populares nas Docas Sul
  populateBlock(118, 712, 138, 734, "industrial", 0.56);
  populateBlock(178, 712, 196, 734, "industrial", 0.56);
  populateBlock(204, 712, 222, 734, "industrial", 0.56);
  populateBlock(118, 742, 138, 764, "industrial", 0.56);
  populateBlock(178, 742, 196, 764, "industrial", 0.56);
  populateBlock(118, 772, 138, 794, "industrial", 0.56);
  populateBlock(118, 804, 138, 828, "periferia", 0.8);
  populateBlock(118, 838, 138, 864, "periferia", 0.8);
  populateBlock(118, 872, 138, 888, "industrial", 0.58);
  populateHillsideCluster(192, 856, 26, 22, "periferia", 0.82);
  populateHillsideCluster(292, 636, 24, 18, "periferia", 0.84);
  populateHillsideCluster(312, 828, 18, 22, "periferia", 0.78);

  // ============================================================================
  // 6. ILHA SUBURBANA NOROESTE: MUNICÍPIO DE PORTO NACIONAL
  // ============================================================================
  const ptoXs = [152, 174, 196];
  const ptoYs = [110, 136, 162, 186];
  for (const sx of ptoXs) carveLocalStreetNS(sx, 110, 186);
  for (const sy of ptoYs) carveLocalStreetEW(sy, 152, 198);
  openIntersection(174, 136, 3, false);
  openIntersection(174, 162, 3, false);
  openIntersection(174, 186, 3, false);

  districts.push(
    { name: "Orla Nobre · Porto Nacional", kind: "nobre", grime: 0.03, x0: 176, y0: 102, x1: 212, y1: 162 },
    { name: "Vila Operária · Porto Nacional", kind: "periferia", grime: 0.78, x0: 138, y0: 102, x1: 172, y1: 212 },
    { name: "Município de Porto Nacional", kind: "municipio", grime: 0.2, x0: 136, y0: 96, x1: 214, y1: 218 },
  );

  fill(178, 139, 194, 158, T.Plaza);
  addBuilding(180, 141, 8, 6, 11.5, "#fff3d6", "#a0442f", "landmark");
  fill(155, 139, 170, 158, T.Plaza);
  addBuilding(157, 141, 8, 5, 5.2, "#fff8eb", "#d62828", "posto");
  gasStations.push({ id: "posto_porto", name: "Posto Porto Nacional", x: 161 * TILE, y: 152.5 * TILE, rot: 0 });
  fill(155, 165, 170, 182, T.Lot);
  addBuilding(157, 167, 8, 6, 6.0, "#e9d8a6", "#575d63", "industrial");

  zones.push(
    { id: "porto_nacional", name: "Porto Nacional", x: 177 * TILE, y: 138 * TILE, w: 18 * TILE, h: 20 * TILE },
    { id: "posto_porto", name: "Posto Porto Nacional", x: 155 * TILE, y: 139 * TILE, w: 15 * TILE, h: 19 * TILE },
    { id: "oficina_porto", name: "Oficina de Porto Nacional", x: 155 * TILE, y: 165 * TILE, w: 15 * TILE, h: 17 * TILE },
  );
  respawnPoints.push({ x: 184 * TILE, y: 154 * TILE, rot: 0 });

  populateBlock(178, 114, 194, 133, "nobre", 0.03);
  fill(155, 115, 166, 132, T.Plaza);
  addBuilding(156, 117, 7, 6, 5.5, "#7f1d1d", "#92400e", "bar");
  zones.push({ id: "bar_porto", name: "Bar do Porto", x: 155 * TILE, y: 115 * TILE, w: 11 * TILE, h: 17 * TILE });
  fill(178, 165, 194, 182, T.Plaza);
  addBuilding(181, 167, 7, 5, 5.2, "#fde68a", "#0f766e", "house");
  houses.push({
    id: "casa_porto",
    name: "Casa de Porto Nacional",
    district: "Porto Nacional",
    price: 700,
    doorX: 184.5 * TILE,
    doorY: 173.5 * TILE,
    garageX: 184.5 * TILE,
    garageY: 178 * TILE,
    garageRot: 0,
  });

  // ============================================================================
  // 7. SETOR CENTRO-SUL: COSTA DOURADA (PRAIA SUL) & AEROPORTO REGIONAL
  // ============================================================================
  const sulXs = [408, 426, 444, 464, 484, 504];
  const sulYs = [648, 668, 688, 708, 728, 748, 768];
  for (const sx of sulXs) carveLocalStreetNS(sx, 648, 768);
  for (const sy of sulYs) carveLocalStreetEW(sy, 408, 504);

  // Estradas cênicas rurais norte da cidade Centro-Sul
  stampCurveRoad(
    [
      [442, 488],
      [412, 534],
      [438, 578],
      [492, 594],
      [518, 572],
    ],
    1.7,
  );
  for (const ay of [648, 728]) {
    for (const sx of sulXs) openIntersection(sx, ay, 3, false);
  }
  openIntersection(464, 708, 3, true, 5);
  openIntersection(444, 728, 3, true, 11);

  // Calçadão da Praia Dourada Sul & Píer Marítimo Centro-Sul
  fill(408, 774, 484, 788, T.Plaza);
  carveLocalStreetNS(416, 768, 792);
  fill(415, 793, 419, 845, T.Bridge);

  districts.push(
    { name: "Orla Nobre · Costa Dourada", kind: "nobre", grime: 0.03, x0: 406, y0: 748, x1: 506, y1: 790 },
    { name: "Morro Norte · Costa Dourada", kind: "periferia", grime: 0.76, x0: 404, y0: 584, x1: 516, y1: 646 },
    { name: "Cidade da Costa Dourada", kind: "comercio", grime: 0.2, x0: 396, y0: 646, x1: 520, y1: 782 },
  );
  zones.push({
    id: "cidade_sul",
    name: "Costa Dourada",
    x: 428 * TILE,
    y: 690 * TILE,
    w: 34 * TILE,
    h: 34 * TILE,
  });

  // Posto de Gasolina Costa Dourada (bloco 447..461, 651..665 — entrada norte)
  fill(447, 651, 461, 665, T.Plaza);
  addBuilding(450, 652, 8, 5, 5.2, "#fff8eb", "#d62828", "posto");
  zones.push({ id: "posto_sul", name: "Posto Costa Dourada", x: 447 * TILE, y: 651 * TILE, w: 14 * TILE, h: 14 * TILE });
  gasStations.push({ id: "posto_sul", name: "Posto Costa Dourada", x: 454 * TILE, y: 660.5 * TILE, rot: 0 });

  // Mansão Costa Dourada (bloco 447..461, 751..765 — Orla Nobre)
  fill(447, 751, 461, 765, T.Plaza);
  addBuilding(451, 753, 8, 6, 6.4, "#ffffff", "#334155", "house");
  houses.push({
    id: "casa_costa",
    name: "Mansão Costa Dourada",
    district: "Orla Nobre · Costa Dourada",
    price: 1600,
    doorX: 455 * TILE,
    doorY: 760.5 * TILE,
    garageX: 455 * TILE,
    garageY: 763.5 * TILE,
    garageRot: 0,
  });

  for (let yi = 0; yi < sulYs.length - 1; yi++) {
    for (let xi = 0; xi < sulXs.length - 1; xi++) {
      if ((yi === 0 || yi === 5) && xi === 2) continue;
      const bx0 = sulXs[xi] + 3;
      const bx1 = sulXs[xi + 1] - 3;
      const by0 = sulYs[yi] + 3;
      const by1 = sulYs[yi + 1] - 3;
      if (bx1 - bx0 < 6 || by1 - by0 < 6) continue;
      if (yi >= 4) {
        populateBlock(bx0, by0, bx1, by1, "nobre", 0.03);
      } else {
        const isCenter = xi >= 1 && xi <= 3 && yi >= 1 && yi <= 2;
        populateBlock(bx0, by0, bx1, by1, isCenter ? "centro" : "comercio", isCenter ? 0.06 : 0.22);
      }
    }
  }
  populateHillsideCluster(456, 618, 34, 18, "periferia", 0.76);

  // Aeroporto Regional (pistas em X asfaltadas contínuas, terminal e hangares)
  stampCurveRoad(
    [
      [526, 680],
      [546, 688],
      [548, 738],
      [526, 742],
    ],
    1.8,
    { sidewalk: true },
  );
  fill(529, 684, 550, 740, T.Plaza);
  // Duas grandes pistas de pouso convergentes (livres de obstáculos e prédios)
  stampCurveRoad(
    [
      [552, 650],
      [577, 682],
      [602, 714],
    ],
    4.0,
  );
  stampCurveRoad(
    [
      [560, 778],
      [581, 746],
      [602, 714],
    ],
    4.0,
  );
  stampCurveRoad(
    [
      [544, 712],
      [568, 712],
      [594, 714],
    ],
    2.2,
  );
  addBuilding(532, 688, 12, 12, 11.0, "#e2e8f0", "#475569", "landmark");
  addBuilding(533, 722, 11, 10, 8.2, "#94a3b8", "#334155", "industrial");
  districts.push({
    name: "Aeroporto Regional",
    kind: "comercio",
    grime: 0.05,
    x0: 526,
    y0: 642,
    x1: 614,
    y1: 786,
  });
  zones.push({
    id: "aeroporto",
    name: "Aeroporto Regional",
    x: 530 * TILE,
    y: 646 * TILE,
    w: 78 * TILE,
    h: 136 * TILE,
  });

  // ============================================================================
  // 8. PLANALTO NORTE & CONTINENTE LESTE: LUZIMANGUES, VILAS, MUNICÍPIOS E ILHAS
  // ============================================================================
  // 8a. Luzimangues (Península Sul do Planalto Centro-Norte, junto à Ponte Central)
  const luzXs = [348, 372, 396];
  const luzYs = [332, 356, 374];
  for (const sx of luzXs) carveLocalStreetNS(sx, 330, 376);
  for (const sy of luzYs) carveLocalStreetEW(sy, 344, 412);
  openIntersection(372, 356, 3, false);
  districts.push(
    { name: "Condomínio Beira-Lago · Luzimangues", kind: "nobre", grime: 0.04, x0: 374, y0: 332, x1: 404, y1: 356 },
    { name: "Vila Luzimangues (Periferia)", kind: "periferia", grime: 0.74, x0: 336, y0: 332, x1: 372, y1: 382 },
  );
  zones.push({ id: "luzimangues", name: "Distrito de Luzimangues", x: 350 * TILE, y: 336 * TILE, w: 28 * TILE, h: 24 * TILE });
  populateBlock(375, 335, 393, 353, "nobre", 0.04);
  populateBlock(351, 335, 369, 353, "periferia", 0.74);
  populateBlock(351, 359, 369, 371, "periferia", 0.74);
  fill(375, 358, 391, 372, T.Plaza);
  addBuilding(379, 359, 8, 5, 5.2, "#fff8eb", "#d62828", "posto");
  zones.push({ id: "posto_luzimangues", name: "Posto Luzimangues", x: 375 * TILE, y: 358 * TILE, w: 16 * TILE, h: 14 * TILE });
  gasStations.push({ id: "posto_luzimangues", name: "Posto Luzimangues", x: 383 * TILE, y: 367.5 * TILE, rot: 0 });

  // 8b. Posto Graal BR-153 (Planalto Centro-Norte junto ao entroncamento das rodovias)
  fill(430, 214, 456, 242, T.Road);
  openIntersection(442, 228, 3, false);
  fill(446, 216, 464, 240, T.Plaza);
  addBuilding(448, 218, 9, 6, 5.4, "#fff8eb", "#d62828", "posto");
  addBuilding(448, 228, 9, 6, 5.0, "#f4a261", "#8c3b2a", "shop");
  gasStations.push({ id: "posto_br153", name: "Posto Graal BR-153", x: 443.5 * TILE, y: 221 * TILE, rot: Math.PI / 2 });
  districts.push({ name: "Posto Graal · BR-153", kind: "rodovia", grime: 0.18, x0: 426, y0: 210, x1: 468, y1: 246 });
  zones.push({ id: "posto_br153", name: "Posto Rodoviário BR-153", x: 434 * TILE, y: 215 * TILE, w: 24 * TILE, h: 25 * TILE });

  // 8c. Povoado São José da Represa (Noroeste do Continente Leste)
  const jalXs = [584, 604, 624];
  const jalYs = [256, 286, 314];
  for (const sx of jalXs) if (sx !== 584) carveLocalStreetNS(sx, 256, 314);
  for (const sy of jalYs) carveLocalStreetEW(sy, 584, 624, sy === 314);
  openIntersection(584, 286, 3, false);
  districts.push({
    name: "São José da Represa",
    kind: "vila",
    grime: 0.24,
    x0: 576,
    y0: 250,
    x1: 632,
    y1: 322,
  });
  fill(590, 262, 601, 280, T.Plaza);
  addBuilding(591, 264, 7, 5, 6.5, "#f7ede2", "#b5523b", "landmark");
  zones.push({ id: "povoado_jalapao", name: "São José da Represa", x: 589 * TILE, y: 260 * TILE, w: 16 * TILE, h: 22 * TILE });
  populateBlock(607, 260, 621, 282, "vila", 0.2);
  populateBlock(590, 290, 601, 310, "periferia", 0.66);
  populateBlock(607, 290, 621, 310, "vila", 0.2);
  fill(590, 317, 604, 332, T.Plaza);
  addBuilding(593, 324, 8, 5, 5.2, "#fff8eb", "#d62828", "posto");
  zones.push({ id: "posto_jalapao", name: "Posto São José da Represa", x: 590 * TILE, y: 317 * TILE, w: 14 * TILE, h: 15 * TILE });
  gasStations.push({ id: "posto_jalapao", name: "Posto São José da Represa", x: 597 * TILE, y: 320.5 * TILE, rot: 0 });

  // 8d. Município de Paraíso do Cerrado (Costa Nordeste do Continente Leste)
  const parXs = [880, 900, 920];
  const parYs = [240, 266, 292, 314];
  for (const sx of parXs) if (sx !== 880) carveLocalStreetNS(sx, 240, 314);
  for (const sy of parYs) carveLocalStreetEW(sy, 864, 920);
  openIntersection(880, 266, 3, true, 7);
  openIntersection(900, 266, 3, false);
  carveRoundabout(880, 240, 2.5, 6.2, false); // Trevo Paraíso do Cerrado

  districts.push(
    { name: "Jardim dos Buritis · Paraíso", kind: "nobre", grime: 0.04, x0: 856, y0: 238, x1: 898, y1: 264 },
    { name: "Setor Serrano · Paraíso", kind: "periferia", grime: 0.76, x0: 902, y0: 292, x1: 936, y1: 326 },
    { name: "Município de Paraíso do Cerrado", kind: "municipio", grime: 0.22, x0: 854, y0: 234, x1: 938, y1: 328 },
  );
  fill(883, 270, 897, 288, T.Plaza);
  addBuilding(885, 272, 9, 6, 6.8, "#ffd166", "#a0442f", "feira");
  fill(862, 270, 876, 288, T.Plaza);
  addBuilding(864, 272, 8, 5, 5.2, "#fff8eb", "#d62828", "posto");
  gasStations.push({ id: "posto_paraiso", name: "Posto de Paraíso", x: 868 * TILE, y: 283.5 * TILE, rot: 0 });

  zones.push(
    { id: "paraiso", name: "Paraíso do Cerrado", x: 882 * TILE, y: 268 * TILE, w: 22 * TILE, h: 22 * TILE },
    { id: "feira_paraiso", name: "Feira de Paraíso", x: 883 * TILE, y: 270 * TILE, w: 14 * TILE, h: 18 * TILE },
    { id: "posto_paraiso", name: "Posto de Paraíso", x: 862 * TILE, y: 270 * TILE, w: 14 * TILE, h: 18 * TILE },
  );
  respawnPoints.push({ x: 890 * TILE, y: 286 * TILE, rot: 0 });
  populateBlock(862, 244, 876, 262, "nobre", 0.04);
  populateBlock(883, 244, 897, 262, "nobre", 0.04);
  populateBlock(903, 244, 917, 262, "municipio", 0.18);
  fill(903, 270, 917, 288, T.Plaza);
  addBuilding(905, 272, 8, 6, 5.6, "#78350f", "#d97706", "bar");
  zones.push({ id: "bar_paraiso", name: "Boteco Paraíso", x: 903 * TILE, y: 270 * TILE, w: 14 * TILE, h: 18 * TILE });
  populateBlock(862, 294, 876, 310, "industrial", 0.5);
  fill(883, 294, 897, 310, T.Plaza);
  addBuilding(886, 296, 7, 5, 5.0, "#ffedd5", "#9a3412", "house");
  houses.push({
    id: "casa_paraiso",
    name: "Casa de Paraíso",
    district: "Paraíso do Cerrado",
    price: 650,
    doorX: 889.5 * TILE,
    doorY: 302.5 * TILE,
    garageX: 889.5 * TILE,
    garageY: 306.5 * TILE,
    garageRot: 0,
  });
  populateBlock(903, 294, 917, 310, "periferia", 0.76);

  // 8e. Vila de Taquaruçu (Costa Sudeste) + Ponte 9 -> Ilha Comprida
  const taqXs = [844, 866, 886];
  const taqYs = [612, 636, 662, 688];
  for (const sx of taqXs) carveLocalStreetNS(sx, 612, 688);
  for (const sy of taqYs) carveLocalStreetEW(sy, 842, 888);
  stampCurveRoad(
    [
      [842, 692],
      [866, 662],
      [886, 636],
    ],
    1.5,
    { sidewalk: true },
  );
  openIntersection(866, 662, 3, false);

  districts.push(
    { name: "Encosta de Taquaruçu", kind: "periferia", grime: 0.7, x0: 840, y0: 664, x1: 866, y1: 696 },
    { name: "Vila de Taquaruçu", kind: "vila", grime: 0.08, x0: 838, y0: 604, x1: 896, y1: 698 },
    { name: "Ilha Comprida", kind: "nobre", grime: 0.04, x0: 912, y0: 586, x1: 944, y1: 728 },
  );
  fill(869, 639, 883, 658, T.Plaza);
  addBuilding(871, 641, 7, 5, 5.0, "#ffe5b4", "#b5523b", "shop");
  zones.push(
    { id: "taquarucu", name: "Vila de Taquaruçu", x: 868 * TILE, y: 638 * TILE, w: 16 * TILE, h: 20 * TILE },
    { id: "ilha_leste", name: "Ilha Comprida", x: 916 * TILE, y: 634 * TILE, w: 18 * TILE, h: 48 * TILE },
  );
  populateBlock(847, 615, 863, 633, "vila", 0.08);
  populateBlock(869, 615, 883, 633, "vila", 0.08);
  fill(847, 639, 863, 658, T.Plaza);
  addBuilding(850, 641, 8, 6, 5.4, "#451a03", "#15803d", "bar");
  zones.push({ id: "bar_taquarucu", name: "Bar da Serra", x: 847 * TILE, y: 639 * TILE, w: 16 * TILE, h: 19 * TILE });
  populateBlock(847, 665, 863, 684, "periferia", 0.7);
  fill(869, 665, 883, 684, T.Plaza);
  addBuilding(872, 667, 8, 5, 5.2, "#fff8eb", "#d62828", "posto");
  zones.push({ id: "posto_taquarucu", name: "Posto de Taquaruçu", x: 869 * TILE, y: 665 * TILE, w: 14 * TILE, h: 19 * TILE });
  gasStations.push({ id: "posto_taquarucu", name: "Posto de Taquaruçu", x: 876 * TILE, y: 676 * TILE, rot: 0 });
  populateHillsideCluster(926, 630, 8, 16, "nobre", 0.04);

  // 8f. Vila dos Pescadores (Enseada Sul do Continente Leste)
  const pesXs = [680, 706, 728];
  const pesYs = [832, 858, 884];
  for (const sx of pesXs) carveLocalStreetNS(sx, 832, 884);
  for (const sy of pesYs) carveLocalStreetEW(sy, 678, 728, sy === 858);
  openIntersection(706, 858, 3, false);
  carveRoundabout(706, 884, 2.4, 5.8, false); // Trevo Vila dos Pescadores
  // Píer da Enseada Sul avançando na baía rural
  fill(654, 856, 680, 860, T.Bridge);

  districts.push(
    { name: "Beco da Barra · Pescadores", kind: "periferia", grime: 0.74, x0: 676, y0: 860, x1: 734, y1: 894 },
    { name: "Vila dos Pescadores · Barra", kind: "vila", grime: 0.24, x0: 674, y0: 826, x1: 736, y1: 894 },
  );
  fill(683, 835, 702, 854, T.Plaza);
  addBuilding(685, 838, 7, 5, 4.6, "#a8dadc", "#8c3b2a", "shop");
  zones.push({
    id: "vila_pescadores",
    name: "Vila dos Pescadores",
    x: 682 * TILE,
    y: 834 * TILE,
    w: 20 * TILE,
    h: 20 * TILE,
  });
  populateBlock(709, 835, 725, 854, "vila", 0.22);
  populateBlock(683, 861, 702, 880, "periferia", 0.74);
  populateBlock(709, 861, 725, 880, "periferia", 0.74);

  // ============================================================================
  // 9. MIRANTE DA SERRA LESTE
  // ============================================================================
  fill(832, 554, 850, 574, T.Plaza);
  carveCurvedDirtRoad(842, 564, 882, 542, -6);
  addBuilding(836, 558, 6, 5, 4.2, "#f2e8cf", "#a0442f", "shop");
  zones.push({
    id: "mirante_lajeado",
    name: "Mirante da Serra Leste",
    x: 830 * TILE,
    y: 552 * TILE,
    w: 22 * TILE,
    h: 22 * TILE,
  });

  // ============================================================================
  // 10. ZONAS RURAIS, FAZENDAS COM LAVOURAS & RESERVAS FLORESTAIS
  // ============================================================================
  const buildFarm = (
    id: string,
    name: string,
    fx0: number,
    fy0: number,
    fx1: number,
    fy1: number,
    roadConnX: number,
    roadConnY: number,
    bend = 10,
  ) => {
    districts.push({ name, kind: "rural", grime: 0.28, x0: fx0, y0: fy0, x1: fx1, y1: fy1 });
    const hqX = Math.floor((fx0 + fx1) * 0.5);
    const hqY = Math.floor((fy0 + fy1) * 0.5);
    const radX = (fx1 - fx0) * 0.48;
    const radY = (fy1 - fy0) * 0.48;

    for (let y = fy0 + 4; y < fy1 - 4; y++) {
      for (let x = fx0 + 4; x < fx1 - 4; x++) {
        if (Math.abs(x - hqX) < 16 && Math.abs(y - hqY) < 14) continue;
        if (Math.hypot((x - hqX) / radX, (y - hqY) / radY) + noise2D(FIXED_MAP_SEED + 173, x, y) * 0.14 > 1.0) {
          continue;
        }
        if (get(x, y) !== T.Grass) continue;
        const stripe = Math.floor((y - fy0 + Math.sin(x * 0.05) * 2) / 3) % 3;
        set(x, y, stripe === 0 ? T.Lot : stripe === 1 ? T.Grass : T.Dirt);
        if (stripe === 1 && x % 5 === 0 && y % 3 === 0 && rng.chance(0.45)) {
          trees.push({ x: (x + 0.5) * TILE, y: (y + 0.5) * TILE, kind: "girassol", scale: 1.05 });
        }
      }
    }

    fill(hqX - 13, hqY - 10, hqX + 13, hqY + 10, T.Dirt);
    addBuilding(hqX - 10, hqY - 7, 7, 5, 4.8, rng.pick(RURAL_WALLS), "#a0442f", "house");
    addBuilding(hqX + 1, hqY - 7, 9, 6, 7.2, "#b5523b", "#575d63", "industrial");
    addBuilding(hqX - 10, hqY + 2, 6, 5, 4.4, rng.pick(RURAL_WALLS), "#8c3b2a", "house");

    carveCurvedDirtRoad(hqX, hqY + 6, roadConnX, roadConnY, bend);

    vehicleSpawns.push(
      { x: (hqX - 2) * TILE, y: (hqY + 5) * TILE, rot: 0 },
      { x: (hqX + 5) * TILE, y: (hqY + 5) * TILE, rot: Math.PI },
    );

    zones.push({
      id,
      name,
      x: (hqX - 13) * TILE,
      y: (hqY - 10) * TILE,
      w: 26 * TILE,
      h: 20 * TILE,
    });

    fill(hqX + 6, hqY + 1, hqX + 13, hqY + 9, T.Dirt);
    const plots: FarmPlotSpot[] = [];
    const basePx = (hqX + 6.8) * TILE;
    const basePy = (hqY + 3.0) * TILE;
    for (let row = 0; row < 2; row++) {
      for (let col = 0; col < 4; col++) {
        plots.push({
          id: `${id}_p${row * 4 + col}`,
          x: basePx + col * 3.2,
          y: basePy + row * 3.4,
          illicit: false,
        });
      }
    }
    farmFields.push({
      id,
      name,
      x: basePx + 4.8,
      y: basePy + 1.7,
      illicit: false,
      plots,
    });
  };

  buildFarm("fazenda_boi_dourado", "Fazenda Boi Dourado", 344, 174, 416, 246, 442, 230, -10);
  buildFarm("fazenda_santa_luzia", "Fazenda Santa Luzia", 706, 218, 796, 304, 754, 208, -12);
  buildFarm("sitio_buritizal", "Sítio Buritizal", 718, 444, 794, 520, 712, 434, 10);
  buildFarm("estancia_rio_verde", "Estância Rio Verde", 726, 616, 816, 698, 724, 608, 12);

  // Clareiras escondidas na mata para plantio ilícito (Etapa 5)
  const addIllicitClearing = (id: string, name: string, tx: number, ty: number) => {
    fill(tx - 3, ty - 3, tx + 4, ty + 4, T.Dirt);
    const plots: FarmPlotSpot[] = [];
    const bx = (tx - 0.8) * TILE;
    const by = (ty - 0.4) * TILE;
    for (let row = 0; row < 2; row++) {
      for (let col = 0; col < 3; col++) {
        plots.push({
          id: `${id}_p${row * 3 + col}`,
          x: bx + col * 3.2,
          y: by + row * 3.4,
          illicit: true,
        });
      }
    }
    farmFields.push({ id, name, x: bx + 3.2, y: by + 1.7, illicit: true, plots });
  };
  addIllicitClearing("clareira_norte", "Clareira do Planalto", 474, 182);
  addIllicitClearing("clareira_sul", "Clareira de Taquaruçu", 794, 746);

  // Estradas vicinais rurais adicionais (atalhos pela Represa e trilhas agrícolas)
  carveCurvedDirtRoad(660, 142, 696, 204, 10);
  carveCurvedDirtRoad(796, 260, 864, 290, -10);
  carveCurvedDirtRoad(790, 418, 826, 332, 14);
  carveCurvedDirtRoad(648, 456, 668, 378, -8);

  // Reservas Florestais Densas ("mata") distribuídas pelos 3 setores
  const forestReserves: Array<{ name: string; cx: number; cy: number; rx: number; ry: number; dense: number }> = [
    { name: "Floresta do Planalto Norte", cx: 472, cy: 184, rx: 38, ry: 40, dense: 0.72 },
    { name: "Floresta dos Fiordes", cx: 342, cy: 174, rx: 28, ry: 32, dense: 0.68 },
    { name: "Mata da Represa Norte", cx: 740, cy: 158, rx: 48, ry: 36, dense: 0.7 },
    { name: "Reserva Serra Sudoeste", cx: 646, cy: 528, rx: 42, ry: 52, dense: 0.74 },
    { name: "Reserva Serra do Lajeado", cx: 818, cy: 512, rx: 40, ry: 48, dense: 0.78 },
    { name: "Bosque de Taquaruçu", cx: 794, cy: 746, rx: 38, ry: 42, dense: 0.72 },
    { name: "Mata do Vale Centro-Sul", cx: 468, cy: 528, rx: 34, ry: 36, dense: 0.68 },
  ];
  for (const fr of forestReserves) {
    districts.push({
      name: fr.name,
      kind: "mata",
      grime: 0.05,
      x0: Math.round(fr.cx - fr.rx),
      y0: Math.round(fr.cy - fr.ry),
      x1: Math.round(fr.cx + fr.rx),
      y1: Math.round(fr.cy + fr.ry),
    });
  }

  districts.push(
    { name: "Planalto Centro-Norte", kind: "rural", grime: 0.14, x0: 298, y0: 96, x1: 552, y1: 416 },
    { name: "Campinas do Lago Norte", kind: "rural", grime: 0.14, x0: 576, y0: 84, x1: 936, y1: 360 },
    { name: "Sertão da Represa Central", kind: "rural", grime: 0.16, x0: 572, y0: 360, x1: 898, y1: 612 },
    { name: "Várzea Sul Rural", kind: "rural", grime: 0.18, x0: 622, y0: 612, x1: 842, y1: 896 },
  );

  // ============================================================================
  // 11. Distância da Água + Flora Regional Densa (Matas, Campos e Capões)
  // ============================================================================
  const waterDist = new Float32Array(W * H);
  const INF = 1e6;
  for (let i = 0; i < W * H; i++) {
    waterDist[i] = isBaseWater[i] ? 0 : INF;
  }
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      let d = waterDist[i];
      if (d === 0) continue;
      if (x > 0) d = Math.min(d, waterDist[i - 1] + 1);
      if (y > 0) d = Math.min(d, waterDist[i - W] + 1);
      if (x > 0 && y > 0) d = Math.min(d, waterDist[i - W - 1] + 1.414);
      if (x + 1 < W && y > 0) d = Math.min(d, waterDist[i - W + 1] + 1.414);
      waterDist[i] = d;
    }
  }
  for (let y = H - 1; y >= 0; y--) {
    for (let x = W - 1; x >= 0; x--) {
      const i = y * W + x;
      let d = waterDist[i];
      if (d === 0) continue;
      if (x + 1 < W) d = Math.min(d, waterDist[i + 1] + 1);
      if (y + 1 < H) d = Math.min(d, waterDist[i + W] + 1);
      if (x + 1 < W && y + 1 < H) d = Math.min(d, waterDist[i + W + 1] + 1.414);
      if (x > 0 && y + 1 < H) d = Math.min(d, waterDist[i + W - 1] + 1.414);
      waterDist[i] = d;
    }
  }

  const nearImportantPoint = (wx: number, wy: number): boolean => {
    for (const sp of playerSpawns) {
      if (Math.hypot(wx - sp.x, wy - sp.y) < 5.5) return true;
    }
    for (const rp of respawnPoints) {
      if (Math.hypot(wx - rp.x, wy - rp.y) < 5.5) return true;
    }
    for (const z of zones) {
      const cx = z.x + z.w * 0.5;
      const cy = z.y + z.h * 0.5;
      if (Math.hypot(wx - cx, wy - cy) < 7.5) return true;
    }
    return false;
  };

  /** Adiciona árvore sólida garantindo distância segura de vias, pistas aéreas, terra e serviços. */
  const addTreeSafe = (tx: number, ty: number, kind: TreeKind, scale: number, allowMedian = false) => {
    if (!inb(tx, ty)) return;
    // Mantém pistas do Aeroporto Regional e área limpa de teste no Cabo NO desimpedidas
    if (tx >= 524 && tx <= 618 && ty >= 640 && ty <= 788) return;
    if (tx >= 45 && tx <= 75 && ty >= 45 && ty <= 75) return;

    const t = get(tx, ty);
    const isFloraSoft = kind === "capim" || kind === "girassol";
    if (isFloraSoft) {
      if (t !== T.Grass && t !== T.Sand && t !== T.Lot) return;
      trees.push({ x: (tx + 0.5) * TILE, y: (ty + 0.5) * TILE, kind, scale });
      return;
    }
    if (t === T.Median) {
      if (!allowMedian) return;
      trees.push({ x: (tx + 0.5) * TILE, y: (ty + 0.5) * TILE, kind, scale });
      return;
    }
    if (t !== T.Grass && t !== T.Sand) return;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const nt = get(tx + dx, ty + dy);
        if (
          nt === T.Road ||
          nt === T.Bridge ||
          nt === T.Dirt ||
          nt === T.Sidewalk ||
          nt === T.Building ||
          nt === T.Water
        ) {
          return;
        }
      }
    }
    const wx = (tx + 0.5) * TILE;
    const wy = (ty + 0.5) * TILE;
    if (nearImportantPoint(wx, wy)) return;
    trees.push({ x: wx, y: wy, kind, scale });
  };

  // Árvores ornamentais nos canteiros centrais das avenidas principais da Metrópole Oeste
  for (let y = palY0 + 6; y <= palY1 - 6; y += 9) {
    if (get(mainAvX, y) === T.Median && get(mainAvX, y - 2) === T.Median && get(mainAvX, y + 2) === T.Median) {
      addTreeSafe(mainAvX, y, y % 18 === 0 ? "ipe_amarelo" : "buriti", 0.95, true);
    }
  }
  for (let x = palX0 + 6; x <= palX1 - 6; x += 9) {
    if (get(x, mainAvY) === T.Median && get(x - 2, mainAvY) === T.Median && get(x + 2, mainAvY) === T.Median) {
      addTreeSafe(x, mainAvY, "ipe_roxo", 0.95, true);
    }
  }

  // Parque Central da Metrópole ("Parque Cesamar") + Parque da Lagoa Sudoeste
  for (let y = 581; y <= 611; y += 3) {
    for (let x = 167; x <= 193; x += 3) {
      const jx = x + rng.int(-1, 1);
      const jy = y + rng.int(-1, 1);
      if (rng.chance(0.55)) {
        addTreeSafe(jx, jy, rng.pick(["ipe_amarelo", "ipe_roxo", "buriti", "cerrado"]), rng.range(0.9, 1.25));
      } else {
        addTreeSafe(jx, jy, rng.chance(0.35) ? "girassol" : "capim", rng.range(0.95, 1.3));
      }
    }
  }

  // Reservas Florestais Densas ("mata") nos 3 setores
  for (const fr of forestReserves) {
    for (let y = Math.floor(fr.cy - fr.ry); y <= Math.ceil(fr.cy + fr.ry); y += 3) {
      for (let x = Math.floor(fr.cx - fr.rx); x <= Math.ceil(fr.cx + fr.rx); x += 3) {
        const d = Math.hypot((x - fr.cx) / fr.rx, (y - fr.cy) / fr.ry) + noise2D(FIXED_MAP_SEED + 211, x, y) * 0.2;
        if (d > 0.95) continue;
        const jx = x + rng.int(-1, 1);
        const jy = y + rng.int(-1, 1);
        if (rng.chance(fr.dense * 0.72)) {
          const kind = rng.pick(["cerrado", "cerrado", "ipe_amarelo", "ipe_roxo", "buriti"] as const);
          addTreeSafe(jx, jy, kind, rng.range(0.9, 1.38));
        } else if (rng.chance(0.5)) {
          addTreeSafe(jx, jy, rng.chance(0.18) ? "girassol" : "capim", rng.range(0.9, 1.3));
        }
      }
    }
  }

  // Lavouras decorativas extras no Continente Rural Leste (mosaico agrícola como na imagem)
  const extraFields: Array<[number, number, number, number]> = [
    [666, 128, 728, 192],
    [762, 134, 822, 198],
    [770, 232, 838, 310],
    [608, 328, 668, 398],
    [654, 622, 706, 686],
    [736, 716, 804, 756],
  ];
  for (const [fx0, fy0, fx1, fy1] of extraFields) {
    for (let y = fy0; y <= fy1; y++) {
      for (let x = fx0; x <= fx1; x++) {
        if (get(x, y) !== T.Grass) continue;
        const n = fbm2D(FIXED_MAP_SEED + 313, x, y, 24);
        if (n > 0.28) continue;
        const stripe = Math.floor((y + x * 0.35 + Math.sin(x * 0.08) * 2) / 3) % 3;
        if (stripe === 0) set(x, y, T.Lot);
      }
    }
  }

  // Cerrado natural, matas ciliares contínuas ao redor da Represa/Costas e campinas gramadas
  for (let ty = 26; ty < H - 26; ty += 4) {
    for (let tx = 26; tx < W - 26; tx += 4) {
      const jx = tx + rng.int(-1, 1);
      const jy = ty + rng.int(-1, 1);
      if (!inb(jx, jy)) continue;
      const t = get(jx, jy);
      if (t !== T.Grass && t !== T.Sand) continue;

      const wd = waterDist[jy * W + jx];
      if (wd >= 2.5 && wd <= 10.5 && rng.chance(0.32)) {
        addTreeSafe(jx, jy, rng.chance(0.75) ? "buriti" : "cerrado", rng.range(0.9, 1.3));
        continue;
      }
      if (t === T.Sand && rng.chance(0.28)) {
        addTreeSafe(jx, jy, "capim", rng.range(0.9, 1.35));
        continue;
      }
      if (t === T.Grass) {
        const grove = fbm2D(FIXED_MAP_SEED + 251, jx, jy, 44);
        const roll = rng.next();
        if (grove > 0.12 && roll < 0.54) {
          const kind: TreeKind = rng.chance(0.24)
            ? rng.chance(0.55) ? "ipe_amarelo" : "ipe_roxo"
            : rng.chance(0.2) ? "buriti" : "cerrado";
          addTreeSafe(jx, jy, kind, rng.range(0.85, 1.3));
        } else if (roll < 0.13) {
          addTreeSafe(jx, jy, rng.chance(0.22) ? "ipe_amarelo" : "cerrado", rng.range(0.85, 1.25));
        } else if (roll < 0.36) {
          addTreeSafe(jx, jy, grove < -0.25 && rng.chance(0.22) ? "girassol" : "capim", rng.range(0.85, 1.3));
        }
      }
    }
  }

  // Inicializa grime base por distrito (ordem reversa para sub-bairros específicos prevalecerem)
  for (let i = districts.length - 1; i >= 0; i--) {
    const d = districts[i];
    if (d.kind === "rodovia" || d.kind === "rural") continue;
    setGrimeRect(d.x0, d.y0, d.x1, d.y1, Math.round(d.grime * 255));
  }

  // ============================================================================
  // 12. Postes de Concreto + Contraste de Props Urbanos (Rico vs Pobre)
  // ============================================================================
  const poleGrid = new Map<string, StreetPole[]>();
  const addPoleSafe = (px: number, pz: number, lampX: number, lampZ: number, yaw: number): boolean => {
    const cx = Math.floor(px / 14);
    const cz = Math.floor(pz / 14);
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        const list = poleGrid.get(`${cx + dx},${cz + dz}`);
        if (!list) continue;
        for (const ex of list) {
          if (Math.hypot(ex.x - px, ex.z - pz) < 11.5) return false;
        }
      }
    }
    const p: StreetPole = { x: px, z: pz, lampX, lampZ, yaw };
    poles.push(p);
    const key = `${cx},${cz}`;
    let bucket = poleGrid.get(key);
    if (!bucket) poleGrid.set(key, (bucket = []));
    bucket.push(p);
    return true;
  };

  const placeStreetFurniture = (x0: number, y0: number, x1: number, y1: number, poleStep: number) => {
    for (let ty = y0; ty <= y1; ty++) {
      for (let tx = x0; tx <= x1; tx++) {
        const cur = get(tx, ty);
        if (cur !== T.Sidewalk && cur !== T.Lot) continue;
        const g = grime[ty * W + tx] / 255;

        if (g > 0.55 && tx % 5 === 0 && ty % 5 === 0 && rng.chance(0.45)) {
          const kind: TrashKind = rng.pick(["saco_lixo", "entulho", "caixa", "papel", "cacamba"]);
          const px = (tx + 0.5) * TILE;
          const pz = (ty + 0.5) * TILE;
          if (!nearImportantPoint(px, pz)) {
            trash.push({
              id: nextPropId++,
              x: px + rng.range(-0.4, 0.4),
              y: pz + rng.range(-0.4, 0.4),
              kind,
              rot: rng.range(0, Math.PI * 2),
              scale: rng.range(0.88, 1.16),
            });
          }
        }

        if (cur !== T.Sidewalk) continue;
        const roadE = get(tx + 1, ty) === T.Road;
        const roadW = get(tx - 1, ty) === T.Road;
        const roadN = get(tx, ty - 1) === T.Road;
        const roadS = get(tx, ty + 1) === T.Road;

        let px = 0;
        let pz = 0;
        let lampX = 0;
        let lampZ = 0;
        let yaw = 0;
        if ((roadE || roadW) && ty % poleStep === 0) {
          if (get(tx, ty - 2) === T.Road || get(tx, ty + 2) === T.Road) continue;
          px = (tx + (roadE ? 0.7 : 0.3)) * TILE;
          pz = (ty + 0.5) * TILE;
          yaw = roadE ? 0 : Math.PI;
          lampX = px + (roadE ? 1.05 : -1.05);
          lampZ = pz;
        } else if ((roadN || roadS) && tx % poleStep === 0) {
          if (get(tx - 2, ty) === T.Road || get(tx + 2, ty) === T.Road) continue;
          px = (tx + 0.5) * TILE;
          pz = (ty + (roadS ? 0.7 : 0.3)) * TILE;
          yaw = roadS ? Math.PI / 2 : -Math.PI / 2;
          lampX = px;
          lampZ = pz + (roadS ? 1.05 : -1.05);
        } else {
          continue;
        }

        if (!addPoleSafe(px, pz, lampX, lampZ, yaw)) continue;

        if (g < 0.14 && rng.chance(0.4)) {
          trash.push({ id: nextPropId++, x: px, y: pz + 1.1, kind: "lixeira", rot: 0, scale: 1 });
        } else if (rng.chance(0.24)) {
          trash.push({ id: nextPropId++, x: px, y: pz - 1.1, kind: "hidrante", rot: 0, scale: 1 });
        }
        if (g > 0.35 && rng.chance(g * 0.7)) {
          const kind: TrashKind = rng.pick(["saco_lixo", "caixa", "papel", "entulho", "cacamba"]);
          trash.push({
            id: nextPropId++,
            x: px + (roadE ? -0.45 : roadW ? 0.45 : 0),
            y: pz + rng.range(-1.6, 1.6),
            kind,
            rot: rng.range(0, Math.PI * 2),
            scale: rng.range(0.88, 1.15),
          });
        }
      }
    }
  };

  placeStreetFurniture(50, 314, 290, 906, 9);   // Metrópole Oeste + Docas Sul
  placeStreetFurniture(246, 600, 368, 900, 11); // Colinas Sudeste da Baía
  placeStreetFurniture(136, 98, 214, 218, 10);  // Porto Nacional
  placeStreetFurniture(336, 326, 418, 384, 10); // Luzimangues
  placeStreetFurniture(396, 480, 554, 794, 9);  // Costa Dourada Centro-Sul
  placeStreetFurniture(576, 250, 632, 320, 11); // São José da Represa
  placeStreetFurniture(854, 234, 938, 328, 10); // Paraíso do Cerrado
  placeStreetFurniture(838, 586, 944, 730, 11); // Taquaruçu & Ilha Comprida
  placeStreetFurniture(674, 826, 736, 896, 11); // Vila dos Pescadores

  // Iluminação das grandes pontes da Baía Norte & Baía Central
  for (let y = 228; y <= 300; y += 12) {
    if (get(146, y) === T.Bridge) {
      const px = 148 * TILE;
      const pz = (y + 0.5) * TILE;
      addPoleSafe(px, pz, px - 1.05, pz, Math.PI);
    }
  }

  // ============================================================================
  // 13. Vagas de Lanchas (Orla Oeste, Baía Norte, Praia Dourada, Represa e Cove)
  // ============================================================================
  const boatSpawns: Spawn[] = [];
  const tryAddBoat = (tx: number, ty: number, rot: number) => {
    for (let dy = -2; dy <= 2; dy++) {
      for (let dx = -2; dx <= 2; dx++) {
        if (get(tx + dx, ty + dy) !== T.Water) return;
      }
    }
    boatSpawns.push({ x: (tx + 0.5) * TILE, y: (ty + 0.5) * TILE, rot });
  };

  tryAddBoat(46, 508, -Math.PI / 2); // Píer Oeste da Graciosa (mar aberto norte)
  tryAddBoat(46, 523, Math.PI / 2);  // Píer Oeste da Graciosa (mar aberto sul)
  tryAddBoat(104, 286, 0);           // Píer Norte Oeste da Metrópole
  tryAddBoat(194, 286, 0);           // Píer Norte Leste da Metrópole
  tryAddBoat(292, 548, -Math.PI / 2);// Península do Estádio · Baía Central
  tryAddBoat(409, 832, Math.PI);     // Píer Praia Dourada Sul
  tryAddBoat(424, 832, 0);           // Píer Praia Dourada Sul (leste)
  tryAddBoat(646, 858, -Math.PI / 2);// Enseada Vila dos Pescadores
  tryAddBoat(738, 376, 0);           // Represa Central do Leste
  tryAddBoat(904, 628, -Math.PI / 2);// Canal da Ilha Comprida

  // ============================================================================
  // 14. RELEVO 3D DO MAPA ("Estado do Capim Dourado")
  //     Transformada de distância costeira/serrana, morros e chapadas suaves,
  //     nivelamento de praças/aeroporto/postos e vias suavizadas sem degraus.
  // ============================================================================
  const computeChamfer = (init: Float32Array): Float32Array => {
    const SQ2 = 1.4142;
    for (let y = 0; y < H; y++) {
      const row = y * W;
      const rowU = row - W;
      for (let x = 0; x < W; x++) {
        const i = row + x;
        let d = init[i];
        if (d === 0) continue;
        if (x > 0 && init[i - 1] + 1 < d) d = init[i - 1] + 1;
        if (y > 0) {
          if (init[rowU + x] + 1 < d) d = init[rowU + x] + 1;
          if (x > 0 && init[rowU + x - 1] + SQ2 < d) d = init[rowU + x - 1] + SQ2;
          if (x + 1 < W && init[rowU + x + 1] + SQ2 < d) d = init[rowU + x + 1] + SQ2;
        }
        init[i] = d;
      }
    }
    for (let y = H - 1; y >= 0; y--) {
      const row = y * W;
      const rowD = row + W;
      for (let x = W - 1; x >= 0; x--) {
        const i = row + x;
        let d = init[i];
        if (d === 0) continue;
        if (x + 1 < W && init[i + 1] + 1 < d) d = init[i + 1] + 1;
        if (y + 1 < H) {
          if (init[rowD + x] + 1 < d) d = init[rowD + x] + 1;
          if (x + 1 < W && init[rowD + x + 1] + SQ2 < d) d = init[rowD + x + 1] + SQ2;
          if (x > 0 && init[rowD + x - 1] + SQ2 < d) d = init[rowD + x - 1] + SQ2;
        }
        init[i] = d;
      }
    }
    return init;
  };

  const smoothstep = (e0: number, e1: number, x: number): number => {
    const t = clampVal((x - e0) / (e1 - e0), 0, 1);
    return t * t * (3 - 2 * t);
  };

  // Estágio A: Transformadas de distância (Chamfer 2 passes)
  const distToWater = new Float32Array(W * H);
  const waterDepth = new Float32Array(W * H);
  const serraDist = new Float32Array(W * H);
  const bridgeDist = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) {
    const t = tiles[i] as T;
    distToWater[i] = t === T.Water ? 0 : 64;
    waterDepth[i] = t === T.Water ? 16 : 0;
    serraDist[i] = t === T.Serra ? 32 : 0;
    bridgeDist[i] = t === T.Bridge ? 0 : 16;
  }
  computeChamfer(distToWater);
  computeChamfer(waterDepth);
  computeChamfer(serraDist);
  computeChamfer(bridgeDist);

  // Estágio B: Ondulação base + morros regionais + picos de serra
  for (let y = 0; y < H; y++) {
    const row = y * W;
    for (let x = 0; x < W; x++) {
      const i = row + x;
      const t = tiles[i] as T;
      if (t === T.Water) continue;
      const coast = smoothstep(0, 28, distToWater[i]);
      const macro = (fbm2D(FIXED_MAP_SEED + 401, x, y, 88) * 0.5 + 0.5) * 3.8;
      const detail = (fbm2D(FIXED_MAP_SEED + 509, x, y, 34) * 0.5 + 0.5) * 1.3;
      let h = 0.28 + coast * (1.2 + macro + detail);
      if (t === T.Sand) {
        h = 0.22 + (h - 0.22) * smoothstep(1, 10, distToWater[i]) * 0.45;
      }
      elevation[i] = h;
    }
  }

  const addDome = (cx: number, cy: number, rx: number, ry: number, peakH: number, power = 1.5) => {
    const y0 = Math.max(0, Math.floor(cy - ry));
    const y1 = Math.min(H - 1, Math.ceil(cy + ry));
    const x0 = Math.max(0, Math.floor(cx - rx));
    const x1 = Math.min(W - 1, Math.ceil(cx + rx));
    for (let y = y0; y <= y1; y++) {
      const row = y * W;
      for (let x = x0; x <= x1; x++) {
        const idx = row + x;
        const t = tiles[idx] as T;
        if (t === T.Water || t === T.Bridge) continue;
        const u = Math.hypot((x - cx) / rx, (y - cy) / ry);
        if (u >= 1) continue;
        const w = Math.pow(0.5 + 0.5 * Math.cos(u * Math.PI), power);
        const coastScale = smoothstep(0, 26, distToWater[idx]);
        elevation[idx] += peakH * w * coastScale;
      }
    }
  };

  // Colinas urbanas suaves em Palmas
  addDome(148, 415, 76, 72, 4.2, 1.5);
  addDome(212, 540, 58, 86, 3.6, 1.5);
  addDome(96, 675, 44, 50, 3.8, 1.5);

  // Morro da Baía & Colinas Sudeste
  addDome(304, 748, 66, 124, 13.5, 1.4);
  addDome(282, 642, 46, 52, 8.8, 1.5);
  addDome(312, 835, 42, 54, 8.2, 1.5);

  // Porto Nacional & Cabo Noroeste
  addDome(176, 155, 50, 66, 5.8, 1.5);
  addDome(86, 132, 46, 60, 5.2, 1.5);

  // Planalto Centro-Norte & Fiordes
  addDome(420, 235, 140, 140, 10.5, 1.4);
  addDome(335, 225, 74, 96, 6.8, 1.5);
  addDome(505, 244, 56, 78, 9.5, 1.4);

  // Costa Dourada & Morro Norte
  addDome(456, 610, 66, 60, 9.5, 1.4);
  addDome(468, 530, 58, 50, 6.5, 1.5);

  // Continente Leste Rural, Mirante & Serras
  addDome(745, 220, 150, 114, 8.5, 1.4);
  addDome(638, 535, 76, 94, 11.5, 1.4);
  addDome(818, 515, 88, 108, 15.5, 1.35);
  addDome(838, 556, 64, 64, 8.5, 1.4);
  addDome(774, 770, 76, 78, 11.0, 1.4);
  addDome(916, 308, 38, 42, 7.5, 1.5);
  addDome(852, 678, 34, 40, 7.0, 1.5);
  addDome(924, 658, 20, 76, 3.2, 1.5);
  addDome(848, 862, 22, 16, 2.8, 1.5);

  // Picos rochosos de T.Serra
  for (let y = 0; y < H; y++) {
    const row = y * W;
    for (let x = 0; x < W; x++) {
      const i = row + x;
      if (serraDist[i] > 0) {
        const ridgeNoise = 0.8 + 0.4 * (fbm2D(FIXED_MAP_SEED + 733, x, y, 16) * 0.5 + 0.5);
        const peak = Math.min(16, Math.pow(serraDist[i], 0.85) * 1.28) * ridgeNoise;
        elevation[i] += peak;
      }
    }
  }

  // Estágio C: Nivelamento suave com transição em pluma para locais funcionais
  const flattenRect = (x0: number, y0: number, x1: number, y1: number, feather: number, fixedTargetH?: number) => {
    const ix0 = Math.max(0, Math.floor(x0));
    const iy0 = Math.max(0, Math.floor(y0));
    const ix1 = Math.min(W - 1, Math.ceil(x1));
    const iy1 = Math.min(H - 1, Math.ceil(y1));
    let targetH = fixedTargetH;
    if (targetH === undefined) {
      let sum = 0;
      let count = 0;
      for (let y = iy0; y <= iy1; y++) {
        const row = y * W;
        for (let x = ix0; x <= ix1; x++) {
          if (tiles[row + x] !== T.Water) {
            sum += elevation[row + x];
            count++;
          }
        }
      }
      targetH = count > 0 ? sum / count : 1.0;
    }
    const ay0 = Math.max(0, Math.floor(iy0 - feather));
    const ay1 = Math.min(H - 1, Math.ceil(iy1 + feather));
    const ax0 = Math.max(0, Math.floor(ix0 - feather));
    const ax1 = Math.min(W - 1, Math.ceil(ix1 + feather));
    for (let y = ay0; y <= ay1; y++) {
      const row = y * W;
      const dy = y < iy0 ? iy0 - y : y > iy1 ? y - iy1 : 0;
      for (let x = ax0; x <= ax1; x++) {
        const idx = row + x;
        const t = tiles[idx] as T;
        if (t === T.Water || t === T.Bridge) continue;
        const dx = x < ix0 ? ix0 - x : x > ix1 ? x - ix1 : 0;
        const d = Math.hypot(dx, dy);
        if (d >= feather) continue;
        const factor = 1 - smoothstep(0, feather, d);
        elevation[idx] = elevation[idx] * (1 - factor) + targetH * factor;
      }
    }
  };

  const flattenCircle = (cx: number, cy: number, rInner: number, feather: number, fixedTargetH?: number) => {
    const rTotal = rInner + feather;
    const ay0 = Math.max(0, Math.floor(cy - rTotal));
    const ay1 = Math.min(H - 1, Math.ceil(cy + rTotal));
    const ax0 = Math.max(0, Math.floor(cx - rTotal));
    const ax1 = Math.min(W - 1, Math.ceil(cx + rTotal));
    let targetH = fixedTargetH;
    if (targetH === undefined) {
      let sum = 0;
      let count = 0;
      const rIn0y = Math.max(0, Math.floor(cy - rInner));
      const rIn1y = Math.min(H - 1, Math.ceil(cy + rInner));
      const rIn0x = Math.max(0, Math.floor(cx - rInner));
      const rIn1x = Math.min(W - 1, Math.ceil(cx + rInner));
      for (let y = rIn0y; y <= rIn1y; y++) {
        const row = y * W;
        for (let x = rIn0x; x <= rIn1x; x++) {
          if (Math.hypot(x - cx, y - cy) <= rInner && tiles[row + x] !== T.Water) {
            sum += elevation[row + x];
            count++;
          }
        }
      }
      targetH = count > 0 ? sum / count : 1.0;
    }
    for (let y = ay0; y <= ay1; y++) {
      const row = y * W;
      for (let x = ax0; x <= ax1; x++) {
        const idx = row + x;
        const t = tiles[idx] as T;
        if (t === T.Water || t === T.Bridge) continue;
        const dist = Math.hypot(x - cx, y - cy);
        if (dist >= rTotal) continue;
        const dOut = Math.max(0, dist - rInner);
        const factor = 1 - smoothstep(0, feather, dOut);
        elevation[idx] = elevation[idx] * (1 - factor) + targetH * factor;
      }
    }
  };

  flattenRect(524, 640, 616, 788, 12, 3.2); // Aeroporto Regional
  flattenRect(132, 492, 166, 526, 9, 2.8);  // Praça dos Girassóis
  flattenRect(224, 516, 274, 572, 8);       // Península do Estádio
  flattenRect(162, 418, 180, 438, 6);       // Oficina do Seu Raimundo
  flattenRect(830, 552, 852, 576, 8);       // Mirante da Serra Leste
  flattenRect(46, 46, 72, 74, 6);           // Platô de teste no Cabo Noroeste
  for (const gs of gasStations) flattenCircle(gs.x / TILE, gs.y / TILE, 6, 8);
  for (const ff of farmFields) flattenCircle(ff.x / TILE, ff.y / TILE, 10, 6);
  for (const h of houses) flattenCircle(h.doorX / TILE, h.doorY / TILE, 5, 4);

  // Estágio D: Fixação de água/pontes, rampas de ponte, suavização viária iterativa e limites
  const BRIDGE_Y = 0.38;
  for (let i = 0; i < W * H; i++) {
    const t = tiles[i] as T;
    if (t === T.Water) {
      elevation[i] = -Math.min(0.65, 0.06 + waterDepth[i] * 0.08);
    } else if (t === T.Bridge) {
      elevation[i] = BRIDGE_Y;
    } else if (bridgeDist[i] > 0 && bridgeDist[i] < 12) {
      const w = 1 - smoothstep(0, 12, bridgeDist[i]);
      elevation[i] = elevation[i] * (1 - w) + BRIDGE_Y * w;
    }
  }

  const isRoadOrUrbanTile = (t: T) =>
    t === T.Road || t === T.Sidewalk || t === T.Dirt || t === T.Plaza || t === T.Median;
  const isUrbanSlopeTile = (t: T) =>
    isRoadOrUrbanTile(t) || t === T.Bridge || t === T.Building;

  const tmpElev = new Float32Array(W * H);
  const runRelaxPass = (urbanOnlyBlend?: number) => {
    tmpElev.set(elevation);
    for (let y = 1; y < H - 1; y++) {
      const row = y * W;
      for (let x = 1; x < W - 1; x++) {
        const i = row + x;
        const t = tiles[i] as T;
        if (t === T.Water) {
          tmpElev[i] = -Math.min(0.65, 0.06 + waterDepth[i] * 0.08);
          continue;
        }
        if (t === T.Bridge) {
          tmpElev[i] = BRIDGE_Y;
          continue;
        }
        const isRoadOrUrban = isRoadOrUrbanTile(t);
        if (urbanOnlyBlend !== undefined && !isRoadOrUrban) continue;

        let blend = urbanOnlyBlend ?? 0.45;
        if (urbanOnlyBlend === undefined) {
          if (t === T.Serra) blend = 0.25;
          else if (isRoadOrUrban) blend = 0.85;
          else if (t === T.Building) blend = 0.65;
        }

        let sum = 0;
        let cnt = 0;
        const nIdx0 = i - 1;
        const nIdx1 = i + 1;
        const nIdx2 = i - W;
        const nIdx3 = i + W;
        if (tiles[nIdx0] !== T.Water) { sum += elevation[nIdx0]; cnt++; }
        if (tiles[nIdx1] !== T.Water) { sum += elevation[nIdx1]; cnt++; }
        if (tiles[nIdx2] !== T.Water) { sum += elevation[nIdx2]; cnt++; }
        if (tiles[nIdx3] !== T.Water) { sum += elevation[nIdx3]; cnt++; }
        if (cnt > 0) {
          tmpElev[i] = elevation[i] * (1 - blend) + (sum / cnt) * blend;
        }
      }
    }
    elevation.set(tmpElev);
  };

  for (let pass = 0; pass < 6; pass++) {
    runRelaxPass();
  }

  // Suavização por teto de inclinação (garante que vias e encostas nunca tenham degraus íngremes)
  const relaxPair = (a: number, b: number) => {
    const ta = tiles[a] as T;
    const tb = tiles[b] as T;
    if (ta === T.Water || tb === T.Water || ta === T.Serra || tb === T.Serra) return;
    const limit = isUrbanSlopeTile(ta) || isUrbanSlopeTile(tb) ? 0.46 : 0.78;
    const diff = elevation[a] - elevation[b];
    if (Math.abs(diff) <= limit) return;
    const excess = (Math.abs(diff) - limit) * (diff > 0 ? 1 : -1);
    if (ta === T.Bridge) {
      elevation[b] += excess * 0.9;
    } else if (tb === T.Bridge) {
      elevation[a] -= excess * 0.9;
    } else {
      elevation[a] -= excess * 0.5;
      elevation[b] += excess * 0.5;
    }
  };

  for (let pass = 0; pass < 8; pass++) {
    if (pass % 2 === 0) {
      for (let y = 1; y < H - 1; y++) {
        const row = y * W;
        for (let x = 1; x < W - 1; x++) {
          const i = row + x;
          relaxPair(i, i + 1);
          relaxPair(i, i + W);
        }
      }
    } else {
      for (let y = H - 2; y >= 1; y--) {
        const row = y * W;
        for (let x = W - 2; x >= 1; x--) {
          const i = row + x;
          relaxPair(i, i - 1);
          relaxPair(i, i - W);
        }
      }
    }
  }

  for (let pass = 0; pass < 2; pass++) {
    runRelaxPass();
  }

  // Reaplicação final para garantir Aeroporto, Praça dos Girassóis e Mirante nivelados
  flattenRect(528, 646, 610, 782, 6, 3.2);
  flattenRect(136, 496, 162, 522, 5, 2.8);
  flattenRect(832, 554, 850, 574, 5);
  runRelaxPass(0.55);
  flattenRect(528, 646, 610, 782, 3, 3.2);
  flattenRect(136, 496, 162, 522, 3, 2.8);

  // Clamps de segurança finais
  for (let i = 0; i < W * H; i++) {
    const t = tiles[i] as T;
    if (t === T.Water) {
      elevation[i] = Math.min(-0.06, elevation[i]);
    } else if (t === T.Bridge) {
      elevation[i] = BRIDGE_Y;
    } else {
      elevation[i] = Math.max(0.20, elevation[i]);
    }
  }

  // ============================================================================
  // 15. Obstáculos Sólidos + Grade Espacial O(1)
  // ============================================================================
  // Garante zero árvores sobre vias, pontes, água, terra, edifícios, pistas de posto ou lavouras
  for (let i = trees.length - 1; i >= 0; i--) {
    const tr = trees[i];
    const t = get(Math.floor(tr.x / TILE), Math.floor(tr.y / TILE));
    const nearPump = gasStations.some((gs) => Math.hypot(tr.x - gs.x, tr.y - gs.y) < 9.5);
    const nearFarm = farmFields.some((ff) => Math.hypot(tr.x - ff.x, tr.y - ff.y) < 12.5);
    const nearHouse = houses.some((h) => Math.hypot(tr.x - h.doorX, tr.y - h.doorY) < 8 || Math.hypot(tr.x - h.garageX, tr.y - h.garageY) < 6);
    if (
      nearPump ||
      nearFarm ||
      nearHouse ||
      t === T.Road ||
      t === T.Bridge ||
      t === T.Dirt ||
      t === T.Water ||
      t === T.Building ||
      t === T.Serra
    ) {
      trees.splice(i, 1);
    }
  }
  const obstacles: Obstacle[] = [];
  for (const tr of trees) {
    if (tr.kind === "capim" || tr.kind === "girassol") continue;
    obstacles.push({
      x: tr.x,
      y: tr.y,
      r: (tr.kind === "buriti" ? 0.34 : 0.42) * tr.scale,
      kind: "tree",
    });
  }
  for (const p of poles) {
    obstacles.push({ x: p.x, y: p.z, r: 0.24, kind: "pole" });
  }
  for (const tp of trash) {
    if (tp.kind === "cacamba") obstacles.push({ x: tp.x, y: tp.y, r: 0.62, kind: "prop" });
    else if (tp.kind === "lixeira") obstacles.push({ x: tp.x, y: tp.y, r: 0.24, kind: "prop" });
  }

  // Outdoors temáticos espalhados nas rodovias e avenidas principais (Etapa 8)
  for (let ci = 0; ci < roadCurves.length && billboards.length < 36; ci++) {
    const curve = roadCurves[ci];
    if (curve.kind !== "highway" && curve.kind !== "avenue") continue;
    const pts = curve.points;
    if (pts.length < 6) continue;
    const sideOffset = curve.halfWidth + 5.8;
    for (let pi = 4; pi < pts.length - 4; pi += 10) {
      if (billboards.length >= 36) break;
      const [px, py] = pts[pi];
      const [nx, ny] = pts[Math.min(pts.length - 1, pi + 2)];
      const [qx, qy] = pts[Math.max(0, pi - 2)];
      const txv = nx - qx;
      const tyv = ny - qy;
      const len = Math.hypot(txv, tyv);
      if (len < 0.1) continue;
      const ux = txv / len;
      const uy = tyv / len;
      const side = (billboards.length % 2 === 0 ? 1 : -1);
      const bx = px + -uy * side * sideOffset;
      const by = py + ux * side * sideOffset;

      let valid = true;
      for (const [ox, oy] of [[0, 0], [-2.5, 0], [2.5, 0], [0, -2.5], [0, 2.5]] as const) {
        const t = get(Math.floor((bx + ox) / TILE), Math.floor((by + oy) / TILE));
        if (t !== T.Grass && t !== T.Dirt && t !== T.Lot && t !== T.Plaza) {
          valid = false;
          break;
        }
      }
      if (!valid) continue;
      if (gasStations.some((g) => Math.hypot(g.x - bx, g.y - by) < 18)) continue;
      if (farmFields.some((f) => Math.hypot(f.x - bx, f.y - by) < 20)) continue;
      if (houses.some((h) => Math.hypot(h.doorX - bx, h.doorY - by) < 16)) continue;
      if (billboards.some((b) => Math.hypot(b.x - bx, b.y - by) < 95)) continue;

      const roadAngle = Math.atan2(uy, ux);
      const rot = roadAngle + (side > 0 ? Math.PI * 0.5 : -Math.PI * 0.5);
      billboards.push({ x: bx, y: by, rot, theme: billboards.length % 6 });
      obstacles.push({ x: bx, y: by, r: 0.45, kind: "pole" });
    }
  }

  const gridCols = Math.ceil((W * TILE) / OBSTACLE_CELL);
  const gridRows = Math.ceil((H * TILE) / OBSTACLE_CELL);
  const obstacleGrid: Obstacle[][] = Array.from({ length: gridCols * gridRows }, () => []);
  for (const obs of obstacles) {
    const cx = Math.max(0, Math.min(gridCols - 1, Math.floor(obs.x / OBSTACLE_CELL)));
    const cy = Math.max(0, Math.min(gridRows - 1, Math.floor(obs.y / OBSTACLE_CELL)));
    obstacleGrid[cy * gridCols + cx].push(obs);
  }

  const mapPartial: CityMap = {
    seed: FIXED_MAP_SEED,
    width: W,
    height: H,
    tiles,
    grime,
    elevation,
    roadCurves,
    roundabouts,
    vectorRoadMask,
    underRoadTile,
    buildings,
    trees,
    poles,
    trash,
    trafficLights,
    boatSpawns,
    obstacles,
    obstacleGrid,
    zones,
    districts,
    gasStations,
    farmFields,
    houses,
    billboards,
    vehicleSpawns,
    playerSpawns,
    respawnPoints,
    mainAvX,
    mainAvY,
  };

  // ============================================================================
  // 16. Vagas de Veículos na Metrópole Oeste, Costa Dourada, Aeroporto, Vilas e Anel
  // ============================================================================
  const candidateSpawns: Spawn[] = [
    { x: (mainAvX - 2) * TILE, y: 504 * TILE, rot: Math.PI / 2 },
    { x: (mainAvX + 2) * TILE, y: 504 * TILE, rot: -Math.PI / 2 },
    { x: (mainAvX - 2) * TILE, y: 528 * TILE, rot: Math.PI / 2 },
    { x: (mainAvX + 2) * TILE, y: 528 * TILE, rot: -Math.PI / 2 },
    { x: 134 * TILE, y: (mainAvY - 2) * TILE, rot: Math.PI },
    { x: 134 * TILE, y: (mainAvY + 2) * TILE, rot: 0 },
    { x: 162 * TILE, y: (mainAvY + 2) * TILE, rot: 0 },
    { x: (mainAvX + 2) * TILE, y: 484 * TILE, rot: -Math.PI / 2 }, // Reta longa livre (> 200m!) na Av. Central
    { x: 444 * TILE, y: 230 * TILE, rot: -Math.PI / 2 },            // Posto Graal BR-153
    { x: 542 * TILE, y: 712 * TILE, rot: 0 },                       // Pátio do Aeroporto Regional
    { x: 464 * TILE, y: 708 * TILE, rot: Math.PI / 2 },             // Costa Dourada Centro-Sul
  ];

  const addAvenueSpawnsNS = (ax: number, y0: number, y1: number, step: number) => {
    for (let y = y0; y <= y1; y += step) {
      if (get(ax - 2, y) === T.Road && get(ax, y) === T.Median) {
        candidateSpawns.push({ x: (ax - 2 + 0.5) * TILE, y: (y + 0.5) * TILE, rot: Math.PI / 2 });
      }
      if (get(ax + 2, y) === T.Road && get(ax, y) === T.Median) {
        candidateSpawns.push({ x: (ax + 2 + 0.5) * TILE, y: (y + 0.5) * TILE, rot: -Math.PI / 2 });
      }
    }
  };
  const addStreetSpawnsNS = (sx: number, y0: number, y1: number, step: number) => {
    for (let y = y0; y <= y1; y += step) {
      if (get(sx, y) === T.Road && get(sx, y - 3) === T.Road && get(sx, y + 3) === T.Road) {
        candidateSpawns.push({ x: (sx - 0.5) * TILE, y: (y + 0.5) * TILE, rot: Math.PI / 2 });
      }
    }
  };

  for (const ax of palAvXs) addAvenueSpawnsNS(ax, palY0 + 10, palY1 - 10, 22);
  for (const sx of palStreetXs) addStreetSpawnsNS(sx, palY0 + 8, palY1 - 8, 28);
  for (const sx of ptoXs) addStreetSpawnsNS(sx, 114, 182, 20);
  for (const sx of sulXs) addStreetSpawnsNS(sx, 654, 762, 22);
  for (const sx of parXs) addStreetSpawnsNS(sx, 246, 308, 20);
  for (const sx of taqXs) addStreetSpawnsNS(sx, 618, 682, 20);
  for (const sx of pesXs) addStreetSpawnsNS(sx, 836, 878, 18);
  addAvenueSpawnsNS(mainAvX, 712, 874, 24);

  for (const sp of candidateSpawns) {
    const tx = Math.floor(sp.x / TILE);
    const ty = Math.floor(sp.y / TILE);
    const t = get(tx, ty);
    if (t !== T.Road && t !== T.Dirt && t !== T.Plaza && t !== T.Lot) continue;
    let solidNear = false;
    for (const [ox, oy] of [[-1.5, 0], [1.5, 0], [0, -1.5], [0, 1.5]] as const) {
      if (isSolidTile(tileAt(mapPartial, sp.x + ox, sp.y + oy))) {
        solidNear = true;
        break;
      }
    }
    if (solidNear) continue;
    if (obstaclesNear(mapPartial, sp.x, sp.y, 2.2).length > 0) continue;
    if (vehicleSpawns.some((v) => Math.hypot(v.x - sp.x, v.y - sp.y) < 8)) continue;
    vehicleSpawns.push(sp);
  }

  return mapPartial;
}

export function generateCity(seed = FIXED_MAP_SEED): CityMap {
  if (!cachedMasterMap) {
    cachedMasterMap = buildMasterRegionalMap();
  }
  const base = cachedMasterMap;
  return {
    ...base,
    seed: seed || FIXED_MAP_SEED,
    tiles: base.tiles.slice(),
    obstacles: base.obstacles.slice(),
  };
}

// ----------------------------------------------------------------------------
// Consultas usadas pela física, renderização 3D e pelo HUD

/** Elevação do terreno em metros (interpolação bilinear entre centros de tiles). */
export function elevationAt(map: CityMap, wx: number, wy: number): number {
  const elev = map.elevation;
  if (!elev || elev.length === 0) return 0;
  const W = map.width;
  const H = map.height;
  const fx = clampVal(wx / TILE - 0.5, 0, W - 1.0001);
  const fy = clampVal(wy / TILE - 0.5, 0, H - 1.0001);
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const x1 = Math.min(W - 1, x0 + 1);
  const y1 = Math.min(H - 1, y0 + 1);
  const tx = fx - x0;
  const ty = fy - y0;
  const h00 = elev[y0 * W + x0];
  const h10 = elev[y0 * W + x1];
  const h01 = elev[y1 * W + x0];
  const h11 = elev[y1 * W + x1];
  const hx0 = h00 + (h10 - h00) * tx;
  const hx1 = h01 + (h11 - h01) * tx;
  return hx0 + (hx1 - hx0) * ty;
}

/** Componentes horizontais (nx, nz) da normal unitária 3D do terreno em (wx, wy). */
export function terrainSlopeAt(map: CityMap, wx: number, wy: number): { nx: number; nz: number } {
  const eps = TILE * 0.5;
  const dhdx = (elevationAt(map, wx + eps, wy) - elevationAt(map, wx - eps, wy)) / (2 * eps);
  const dhdz = (elevationAt(map, wx, wy + eps) - elevationAt(map, wx, wy - eps)) / (2 * eps);
  const invLen = 1 / Math.hypot(dhdx, 1, dhdz);
  return { nx: -dhdx * invLen, nz: -dhdz * invLen };
}

export function obstaclesNear(map: CityMap, wx: number, wy: number, range: number): Obstacle[] {
  const gridCols = Math.ceil((map.width * TILE) / OBSTACLE_CELL);
  const gridRows = Math.ceil((map.height * TILE) / OBSTACLE_CELL);
  const r = Math.max(0, range);
  const pad = r + 1.0;
  const c0 = Math.max(0, Math.floor((wx - pad) / OBSTACLE_CELL));
  const c1 = Math.min(gridCols - 1, Math.floor((wx + pad) / OBSTACLE_CELL));
  const r0 = Math.max(0, Math.floor((wy - pad) / OBSTACLE_CELL));
  const r1 = Math.min(gridRows - 1, Math.floor((wy + pad) / OBSTACLE_CELL));
  const out: Obstacle[] = [];
  for (let ry = r0; ry <= r1; ry++) {
    const rowOff = ry * gridCols;
    for (let cx = c0; cx <= c1; cx++) {
      const cell = map.obstacleGrid[rowOff + cx];
      if (!cell || cell.length === 0) continue;
      for (let i = 0; i < cell.length; i++) {
        const obs = cell[i];
        const lim = r + obs.r;
        const dx = obs.x - wx;
        const dy = obs.y - wy;
        if (dx * dx + dy * dy <= lim * lim) out.push(obs);
      }
    }
  }
  return out;
}

/** Verifica rapidamente (sem alocar arrays) se há poste ou objeto metálico próximo. */
export function hasMetalObstacleNear(map: CityMap, wx: number, wy: number, range: number): boolean {
  const gridCols = Math.ceil((map.width * TILE) / OBSTACLE_CELL);
  const gridRows = Math.ceil((map.height * TILE) / OBSTACLE_CELL);
  const r = Math.max(0, range);
  const pad = r + 1.0;
  const c0 = Math.max(0, Math.floor((wx - pad) / OBSTACLE_CELL));
  const c1 = Math.min(gridCols - 1, Math.floor((wx + pad) / OBSTACLE_CELL));
  const r0 = Math.max(0, Math.floor((wy - pad) / OBSTACLE_CELL));
  const r1 = Math.min(gridRows - 1, Math.floor((wy + pad) / OBSTACLE_CELL));
  for (let ry = r0; ry <= r1; ry++) {
    const rowOff = ry * gridCols;
    for (let cx = c0; cx <= c1; cx++) {
      const cell = map.obstacleGrid[rowOff + cx];
      if (!cell || cell.length === 0) continue;
      for (let i = 0; i < cell.length; i++) {
        const obs = cell[i];
        if (obs.kind !== "pole" && obs.kind !== "prop") continue;
        const lim = r + obs.r;
        const dx = obs.x - wx;
        const dy = obs.y - wy;
        if (dx * dx + dy * dy <= lim * lim) return true;
      }
    }
  }
  return false;
}

export const tileAt = (map: CityMap, wx: number, wy: number): T => {
  const tx = Math.floor(wx / TILE), ty = Math.floor(wy / TILE);
  if (tx < 0 || ty < 0 || tx >= map.width || ty >= map.height) return T.Water;
  return map.tiles[ty * map.width + tx] as T;
};

/** Bloqueia movimento (pessoas e veículos). */
export const isSolidTile = (t: T) => t === T.Building || t === T.Water || t === T.Serra;
/** Bloqueia paredes reais e escarpas (permite água para nado/afundamento). */
export const isWallTile = (t: T) => t === T.Building || t === T.Serra;
/** Bloqueia tiros. */
export const isBulletSolid = (t: T) => t === T.Building || t === T.Serra;

export function locate(map: CityMap, wx: number, wy: number): string {
  for (const z of map.zones) {
    if (wx >= z.x && wy >= z.y && wx < z.x + z.w && wy < z.y + z.h && z.id !== "praca_girassois") {
      return z.name;
    }
  }
  const tx = wx / TILE;
  const ty = wy / TILE;
  for (const d of map.districts) {
    if (tx >= d.x0 && ty >= d.y0 && tx < d.x1 && ty < d.y1) return d.name;
  }
  const t = tileAt(map, wx, wy);
  if (t === T.Water) {
    if (tx >= 660 && tx <= 810 && ty >= 355 && ty <= 430) return "Represa Central Rural";
    if (tx >= 240 && tx <= 355 && ty >= 230 && ty <= 600) return "Baía Central";
    if (tx >= 540 && tx <= 645 && ty >= 150 && ty <= 720) return "Estreito do Cânion Leste";
    return "Oceano";
  }
  if (t === T.Serra) return "Serra Regional";
  if (t === T.Sand) return tx >= 390 && tx <= 496 && ty >= 775 ? "Praia Dourada Sul" : "Praia Costeira";
  if (t === T.Bridge) return "Ponte Rodoviária";
  if (t === T.Dirt) return "Estrada Vicinal Rural";
  if (t === T.Road) {
    if (Math.abs(tx - map.mainAvX) < 16 && ty >= 320 && ty <= 710) return "Av. Central da Metrópole";
    if (Math.abs(ty - map.mainAvY) < 10 && tx >= 64 && tx <= 240) return "Avenida JK Oeste";
    return "Rodovia Estadual";
  }
  return "Interior do Capim Dourado";
}

function slugifySectorName(raw: string): string {
  return raw
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

/**
 * Retorna chaves candidatas de som ambiente (da mais específica à mais genérica)
 * para a posição/setor atual do jogador, incluindo variação noturna e fallback.
 */
export function getAmbientSectorCandidates(
  map: CityMap,
  wx: number,
  wy: number,
  interiorId?: string | null,
  nightFactor = 0,
): string[] {
  const base: string[] = [];
  const pushUnique = (k: string) => {
    const clean = slugifySectorName(k);
    if (clean && !base.includes(clean)) base.push(clean);
  };

  if (interiorId) {
    if (interiorId === "oficina") {
      pushUnique("oficina");
      pushUnique("interior");
      pushUnique("industrial");
    } else if (interiorId === "boutique") {
      pushUnique("boutique");
      pushUnique("loja");
      pushUnique("interior");
      pushUnique("comercio");
    } else if (interiorId === "concessionaria") {
      pushUnique("concessionaria");
      pushUnique("loja");
      pushUnique("interior");
      pushUnique("comercio");
    } else if (interiorId === "armas") {
      pushUnique("loja_armas");
      pushUnique("armas");
      pushUnique("loja");
      pushUnique("interior");
    } else if (interiorId === "mercado") {
      pushUnique("feira");
      pushUnique("mercado");
      pushUnique("comercio");
      pushUnique("interior");
    } else if (interiorId.startsWith("casa_")) {
      pushUnique(interiorId);
      pushUnique("casa");
      pushUnique("interior");
      pushUnique("residencial");
    } else if (interiorId.startsWith("bar_")) {
      pushUnique(interiorId);
      pushUnique("bar");
      pushUnique("boteco");
      pushUnique("interior");
    } else {
      pushUnique(interiorId);
      pushUnique("interior");
    }
  } else {
    for (const z of map.zones) {
      if (wx >= z.x && wy >= z.y && wx < z.x + z.w && wy < z.y + z.h) {
        pushUnique(z.id);
        pushUnique(z.name);
        if (z.id === "feira") pushUnique("comercio");
        else if (z.id === "oficina") pushUnique("industrial");
        else if (z.id === "armazem") {
          pushUnique("porto");
          pushUnique("industrial");
        } else if (z.id === "orla_graciosa") {
          pushUnique("praia");
          pushUnique("orla");
        } else if (z.id === "parque_cesamar") {
          pushUnique("parque");
          pushUnique("mata");
        } else if (z.id === "praca_girassois") {
          pushUnique("praca");
          pushUnique("centro");
        }
      }
    }

    const t = tileAt(map, wx, wy);
    if (t === T.Water) {
      pushUnique("agua");
      pushUnique("oceano");
      pushUnique("mar");
    } else if (t === T.Sand) {
      pushUnique("praia");
      pushUnique("orla");
    } else if (t === T.Serra) {
      pushUnique("serra");
      pushUnique("mata");
    }

    const tx = wx / TILE;
    const ty = wy / TILE;
    let matchedDistrict = false;
    for (const d of map.districts) {
      if (tx >= d.x0 && ty >= d.y0 && tx < d.x1 && ty < d.y1) {
        matchedDistrict = true;
        pushUnique(d.name);
        pushUnique(d.kind);
        if (d.kind === "centro") pushUnique("cidade");
        else if (d.kind === "orla") pushUnique("praia");
        else if (d.kind === "periferia") {
          pushUnique("quebrada");
          pushUnique("favela");
        } else if (d.kind === "industrial") pushUnique("porto");
        else if (d.kind === "mata") {
          pushUnique("floresta");
          pushUnique("cerrado");
        } else if (d.kind === "rural") {
          pushUnique("fazenda");
          pushUnique("campo");
          pushUnique("sertao");
        } else if (d.kind === "oceano") {
          pushUnique("agua");
          pushUnique("mar");
        }
        break;
      }
    }

    if (!matchedDistrict) {
      if (t === T.Road || t === T.Bridge) {
        pushUnique("rodovia");
        pushUnique("estrada");
      } else if (t === T.Dirt) {
        pushUnique("rural");
        pushUnique("fazenda");
        pushUnique("estrada");
      } else {
        pushUnique("rural");
        pushUnique("cerrado");
      }
    }
  }

  const out: string[] = [];
  const pushOut = (k: string) => {
    if (k && !out.includes(k)) out.push(k);
  };
  const isNight = nightFactor >= 0.55;
  for (const k of base) {
    if (isNight) pushOut(`${k}_noite`);
    pushOut(k);
  }
  if (isNight) pushOut("noite");
  pushOut("geral");
  pushOut("padrao");
  return out;
}

export function findZone(map: CityMap, id: string): Zone | undefined {
  return map.zones.find((z) => z.id === id);
}

/** Ponto caminhável na entrada da loja de roupas Moda Cerrado. */
export function getBoutiquePoint(map: CityMap): { x: number; y: number } | null {
  const zone = findZone(map, "boutique");
  if (!zone) return null;
  const b = map.buildings.find((bld) => {
    if (bld.style !== "boutique") return false;
    const bx = (bld.x + bld.w / 2) * TILE;
    const by = (bld.y + bld.h / 2) * TILE;
    return bx >= zone.x && bx <= zone.x + zone.w && by >= zone.y && by <= zone.y + zone.h;
  });
  const x = zone.x + zone.w / 2;
  const y = b
    ? Math.min(zone.y + zone.h - 2, (b.y + b.h) * TILE + 2.2)
    : zone.y + zone.h * 0.75;
  return { x, y };
}

export type ServicePointId =
  | "boutique"
  | "oficina"
  | "armas"
  | "comida_feira"
  | "comida_orla"
  | "posto_gasolina"
  | "mercado_agricola"
  | "lab_clandestino"
  | "contato_ilicito"
  | "concessionaria"
  | "bar"
  | "casa";

export interface ServicePoint {
  id: ServicePointId;
  interiorId?: string;
  name: string;
  x: number;
  y: number;
  radius: number;
  color: string;
}

function findZoneServiceCoord(map: CityMap, zoneId: string): { x: number; y: number } | null {
  const z = findZone(map, zoneId);
  if (!z) return null;
  const cx = z.x + z.w / 2;
  const cy = z.y + z.h / 2;
  if (!isSolidTile(tileAt(map, cx, cy))) return { x: cx, y: cy };
  for (let r = 2; r <= 24; r += 2) {
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * Math.PI * 2;
      const px = cx + Math.cos(a) * r;
      const py = cy + Math.sin(a) * r;
      if (!isSolidTile(tileAt(map, px, py))) return { x: px, y: py };
    }
  }
  return { x: cx, y: cy };
}

/** Pontos principais de serviço na Capital (mantém os 5 IDs canônicos). */
export function getServicePoints(map: CityMap): ServicePoint[] {
  const list: ServicePoint[] = [];
  const bout = getBoutiquePoint(map);
  if (bout) {
    list.push({ id: "boutique", name: "Moda Cerrado", x: bout.x, y: bout.y, radius: 4.5, color: "#d946ef" });
  }
  const oficina = findZoneServiceCoord(map, "oficina");
  if (oficina) {
    list.push({ id: "oficina", name: "Oficina do Seu Raimundo", x: oficina.x, y: oficina.y, radius: 7.5, color: "#f97316" });
  }
  const posto = findZoneServiceCoord(map, "posto");
  if (posto) {
    list.push({ id: "armas", name: "Banca Tática / Loja", x: 171 * TILE, y: 484.8 * TILE, radius: 4.2, color: "#ef4444" });
  }
  const feira = findZoneServiceCoord(map, "feira");
  if (feira) {
    list.push({ id: "mercado_agricola", name: "Feira & Mercado Rural", x: 189 * TILE, y: 569.5 * TILE, radius: 5.5, color: "#84cc16" });
  }
  list.push({ id: "concessionaria", name: "Concessionária Capim Motors", x: 189 * TILE, y: 548 * TILE, radius: 5.0, color: "#0ea5e9" });
  const orla = findZoneServiceCoord(map, "orla_graciosa");
  if (orla) {
    list.push({ id: "comida_orla", name: "Quiosque da Orla (R$ 25)", x: orla.x, y: orla.y, radius: 5.2, color: "#14b8a6" });
  }
  list.push(
    { id: "bar", interiorId: "bar_centro", name: "Boteco do Cerrado", x: 171 * TILE, y: 506.5 * TILE, radius: 4.8, color: "#f59e0b" },
    { id: "bar", interiorId: "bar_orla", name: "Bar da Orla Graciosa", x: 73 * TILE, y: 506.5 * TILE, radius: 4.8, color: "#f59e0b" },
  );
  return list;
}

/** Todos os pontos de serviço da região (Capital + Municípios + Vilas + Posto BR-153). */
export function getAllServicePoints(map: CityMap): ServicePoint[] {
  const list = getServicePoints(map);
  const extras: Array<[string, ServicePointId, string, number, string]> = [
    ["oficina_porto", "oficina", "Oficina de Porto Nacional", 7.5, "#f97316"],
    ["taquarucu", "comida_orla", "Quiosque da Serra (R$ 25)", 5.2, "#14b8a6"],
    ["vila_pescadores", "comida_orla", "Peixaria da Barra (R$ 25)", 5.2, "#14b8a6"],
  ];
  for (const [zoneId, id, name, radius, color] of extras) {
    const pt = findZoneServiceCoord(map, zoneId);
    if (pt) list.push({ id, name, x: pt.x, y: pt.y, radius, color });
  }
  list.push(
    { id: "bar", interiorId: "bar_porto", name: "Bar do Porto", x: 159.5 * TILE, y: 125.5 * TILE, radius: 4.8, color: "#f59e0b" },
    { id: "bar", interiorId: "bar_paraiso", name: "Boteco Paraíso", x: 909 * TILE, y: 280.5 * TILE, radius: 4.8, color: "#f59e0b" },
    { id: "bar", interiorId: "bar_taquarucu", name: "Bar da Serra", x: 854 * TILE, y: 649.5 * TILE, radius: 4.8, color: "#f59e0b" },
    { id: "mercado_agricola", name: "Feira & Mercado de Paraíso", x: 889.5 * TILE, y: 281 * TILE, radius: 5.5, color: "#84cc16" },
    { id: "armas", name: "Conveniência & Armas (Porto Nacional)", x: 161 * TILE, y: 147 * TILE, radius: 4.2, color: "#ef4444" },
    { id: "armas", name: "Conveniência & Armas (Paraíso)", x: 868 * TILE, y: 278 * TILE, radius: 4.2, color: "#ef4444" },
    { id: "armas", name: "Conveniência & Armas (Posto Graal)", x: 452 * TILE, y: 235 * TILE, radius: 4.5, color: "#ef4444" },
    { id: "lab_clandestino", name: "Bancada Clandestina (Porto Sul)", x: 154 * TILE, y: 757 * TILE, radius: 5.0, color: "#a855f7" },
    { id: "contato_ilicito", name: "Contato Clandestino (Docas Sul)", x: 166 * TILE, y: 756 * TILE, radius: 4.8, color: "#dc2626" },
    { id: "contato_ilicito", name: "Contato Clandestino (Taquaruçu)", x: 849 * TILE, y: 686.5 * TILE, radius: 4.8, color: "#dc2626" },
  );
  for (const gs of map.gasStations ?? []) {
    list.push({
      id: "posto_gasolina",
      name: gs.name,
      x: gs.x,
      y: gs.y,
      radius: 5.5,
      color: "#facc15",
    });
  }
  return list;
}
