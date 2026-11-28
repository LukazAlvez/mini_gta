import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { T, TILE, elevationAt, tileAt, type CityMap, type RoadCurve } from "@cc/shared";
import { applyCloudShadowShader } from "./cloudShadows";
import { texturePack } from "./texturePack";

export interface VectorRoadMeshes {
  group: THREE.Group;
  setWeather(rainWetness: number): void;
}

function drawTiledImage(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  w: number,
  h: number,
  cols: number,
  rows: number,
) {
  const tw = w / cols;
  const th = h / rows;
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      ctx.drawImage(img, x * tw, y * th, tw, th);
    }
  }
}

function makeRoadCanvasTex(
  w: number,
  h: number,
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
  opts: { repeatX?: boolean; repeatY?: boolean } = {},
  redraws?: Array<() => void>,
): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;
  draw(ctx, w, h);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = opts.repeatX ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tex.wrapT = opts.repeatY ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 16;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  if (redraws) {
    redraws.push(() => {
      ctx.clearRect(0, 0, w, h);
      draw(ctx, w, h);
      tex.needsUpdate = true;
    });
  }
  return tex;
}

function paintAsphaltBase(ctx: CanvasRenderingContext2D, w: number, h: number, base = "#2a2e35", cols = 3, rows = 3) {
  const customAsphalt = texturePack.get("chao_asfalto")?.image;
  if (customAsphalt) {
    drawTiledImage(ctx, customAsphalt, w, h, cols, rows);
    ctx.fillStyle = "rgba(10, 12, 16, 0.22)";
    ctx.fillRect(w * 0.16, 0, w * 0.14, h);
    ctx.fillRect(w * 0.70, 0, w * 0.14, h);
    return;
  }

  ctx.fillStyle = base;
  ctx.fillRect(0, 0, w, h);
  // Marcas longitudinais sutis de rolagem dos pneus e textura de brita determinística
  ctx.fillStyle = "rgba(14, 16, 20, 0.28)";
  ctx.fillRect(w * 0.16, 0, w * 0.14, h);
  ctx.fillRect(w * 0.70, 0, w * 0.14, h);
  const count = Math.round((w * h) / 400);
  for (let i = 0; i < count; i++) {
    const x = ((i * 73 + 19) % 1021) * (w / 1024);
    const y = ((i * 137 + 43) % 1021) * (h / 1024);
    ctx.fillStyle = i % 3 === 0 ? "rgba(255,255,255,0.05)" : "rgba(0,0,0,0.08)";
    ctx.fillRect(x, y, 2, 2);
  }
}

function makeHighwayDividedTexture(redraws?: Array<() => void>): THREE.CanvasTexture {
  return makeRoadCanvasTex(
    1024,
    1024,
    (ctx, w, h) => {
      paintAsphaltBase(ctx, w, h, "#292d34", 4, 3);
      // Faixas externas contínuas brancas de acostamento
      ctx.fillStyle = "rgba(232, 236, 242, 0.92)";
      ctx.fillRect(Math.round(w * 0.055), 0, 16, h);
      ctx.fillRect(Math.round(w * 0.945) - 16, 0, 16, h);

      // Faixas amarelas contínuas margeando o canteiro central
      ctx.fillStyle = "#eab93e";
      ctx.fillRect(Math.round(w * 0.405), 0, 14, h);
      ctx.fillRect(Math.round(w * 0.595) - 14, 0, 14, h);

      // Faixas tracejadas dividindo as 2 faixas de cada pista
      ctx.fillStyle = "rgba(238, 241, 245, 0.88)";
      for (let y = 32; y < h; y += 192) {
        ctx.fillRect(Math.round(w * 0.225), y, 12, 96);
        ctx.fillRect(Math.round(w * 0.775) - 12, y, 12, 96);
      }
    },
    { repeatY: true },
    redraws,
  );
}

function makeTwoWayRoadTexture(withShoulder: boolean, redraws?: Array<() => void>): THREE.CanvasTexture {
  return makeRoadCanvasTex(
    1024,
    1024,
    (ctx, w, h) => {
      paintAsphaltBase(ctx, w, h, "#2b2f37", 3, 3);
      if (withShoulder) {
        ctx.fillStyle = "rgba(232, 236, 242, 0.9)";
        ctx.fillRect(Math.round(w * 0.065), 0, 16, h);
        ctx.fillRect(Math.round(w * 0.935) - 16, 0, 16, h);
      } else {
        ctx.fillStyle = "rgba(18, 20, 24, 0.45)";
        ctx.fillRect(0, 0, Math.round(w * 0.05), h);
        ctx.fillRect(Math.round(w * 0.95), 0, Math.round(w * 0.05), h);
      }
      // Faixa central amarela tracejada dupla/simples
      ctx.fillStyle = "#eab93e";
      for (let y = 28; y < h; y += 170) {
        ctx.fillRect(Math.round(w * 0.5) - 10, y, 20, 88);
      }
    },
    { repeatY: true },
    redraws,
  );
}

function makeRoundaboutAsphaltTexture(redraws?: Array<() => void>): THREE.CanvasTexture {
  return makeRoadCanvasTex(
    512,
    512,
    (ctx, w, h) => {
      paintAsphaltBase(ctx, w, h, "#2a2e35", 2, 2);
      // Borda interna junto à ilha + borda externa
      ctx.fillStyle = "#eab93e";
      ctx.fillRect(12, 0, 10, h);
      ctx.fillStyle = "rgba(232, 236, 242, 0.88)";
      ctx.fillRect(w - 22, 0, 10, h);
      ctx.fillStyle = "rgba(236, 240, 245, 0.85)";
      for (let y = 24; y < h; y += 128) {
        ctx.fillRect(Math.round(w * 0.5) - 6, y, 12, 60);
      }
    },
    { repeatY: true },
    redraws,
  );
}

function makePlainAsphaltTexture(redraws?: Array<() => void>): THREE.CanvasTexture {
  return makeRoadCanvasTex(
    512,
    512,
    (ctx, w, h) => {
      paintAsphaltBase(ctx, w, h, "#2d3036", 2, 2);
    },
    { repeatX: true, repeatY: true },
    redraws,
  );
}

function makeDirtRoadTexture(redraws?: Array<() => void>): THREE.CanvasTexture {
  return makeRoadCanvasTex(
    512,
    512,
    (ctx, w, h) => {
      ctx.clearRect(0, 0, w, h);
      const grad = ctx.createLinearGradient(0, 0, w, 0);
      grad.addColorStop(0.0, "rgba(156, 78, 46, 0)");
      grad.addColorStop(0.16, "rgba(166, 82, 48, 0.95)");
      grad.addColorStop(0.5, "rgba(176, 88, 52, 1.0)");
      grad.addColorStop(0.84, "rgba(166, 82, 48, 0.95)");
      grad.addColorStop(1.0, "rgba(156, 78, 46, 0)");
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);

      const customDirt = texturePack.get("chao_terra")?.image;
      if (customDirt) {
        ctx.save();
        ctx.globalCompositeOperation = "source-atop";
        drawTiledImage(ctx, customDirt, w, h, 2, 3);
        ctx.fillStyle = "rgba(68, 30, 14, 0.24)";
        ctx.fillRect(w * 0.30, 0, w * 0.10, h);
        ctx.fillRect(w * 0.60, 0, w * 0.10, h);
        ctx.restore();
        return;
      }

      // Trilhos sutis de pneus no barro vermelho
      ctx.fillStyle = "rgba(116, 52, 28, 0.36)";
      ctx.fillRect(w * 0.30, 0, w * 0.10, h);
      ctx.fillRect(w * 0.60, 0, w * 0.10, h);
      for (let i = 0; i < 480; i++) {
        const x = w * 0.2 + ((i * 53) % Math.round(w * 0.6));
        const y = (i * 89) % h;
        ctx.fillStyle = i % 2 === 0 ? "rgba(205, 118, 76, 0.25)" : "rgba(110, 50, 26, 0.25)";
        ctx.fillRect(x, y, 3, 4);
      }
    },
    { repeatY: true },
    redraws,
  );
}

function makeSidewalkTexture(redraws?: Array<() => void>): THREE.CanvasTexture {
  return makeRoadCanvasTex(
    512,
    512,
    (ctx, w, h) => {
      const customSw = texturePack.get("chao_calcada")?.image;
      if (customSw) {
        drawTiledImage(ctx, customSw, w, h, 1, 5);
      } else {
        ctx.fillStyle = "#cfc6b2";
        ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = "#b8ae99";
        for (let y = 0; y < h; y += 64) ctx.fillRect(0, y, w, 3);
        for (let x = 0; x < w; x += 128) ctx.fillRect(x, 0, 3, h);
      }
      ctx.fillStyle = "rgba(224, 216, 198, 0.85)";
      ctx.fillRect(0, 0, 20, h);
      ctx.fillRect(w - 20, 0, 20, h);
    },
    { repeatY: true },
    redraws,
  );
}

function makeMedianGrassTexture(redraws?: Array<() => void>): THREE.CanvasTexture {
  return makeRoadCanvasTex(
    256,
    512,
    (ctx, w, h) => {
      const customGrass = texturePack.get("chao_grama")?.image;
      if (customGrass) {
        drawTiledImage(ctx, customGrass, w, h, 1, 4);
      } else {
        ctx.fillStyle = "#5d8435";
        ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = "#6c963e";
        for (let i = 0; i < 320; i++) {
          ctx.fillRect(36 + ((i * 29) % (w - 72)), (i * 47) % h, 5, 3);
        }
      }
      ctx.fillStyle = "#c9c1ad";
      ctx.fillRect(0, 0, 28, h);
      ctx.fillRect(w - 28, 0, 28, h);
    },
    { repeatY: true },
    redraws,
  );
}

interface TriBuilder {
  pos: number[];
  norm: number[];
  uv: number[];
}

function createTriBuilder(): TriBuilder {
  return { pos: [], norm: [], uv: [] };
}

function pushTri(
  b: TriBuilder,
  p0: [number, number, number],
  p1: [number, number, number],
  p2: [number, number, number],
  uv0: [number, number],
  uv1: [number, number],
  uv2: [number, number],
  mode: "ground" | "vertical" = "ground",
) {
  let a = p0;
  let bPt = p1;
  let c = p2;
  let ua = uv0;
  let ub = uv1;
  let uc = uv2;

  let ux = bPt[0] - a[0];
  let uy = bPt[1] - a[1];
  let uz = bPt[2] - a[2];
  let vx = c[0] - a[0];
  let vy = c[1] - a[1];
  let vz = c[2] - a[2];
  let nx = uy * vz - uz * vy;
  let ny = uz * vx - ux * vz;
  let nz = ux * vy - uy * vx;

  // Garante winding CCW visto de cima (+Y) em todas as malhas de piso para nunca sofrer backface culling
  if (mode === "ground" && ny < 0) {
    bPt = p2;
    c = p1;
    ub = uv2;
    uc = uv1;
    nx = -nx;
    ny = -ny;
    nz = -nz;
  }

  const len = Math.hypot(nx, ny, nz);
  if (len > 1e-6) {
    nx /= len;
    ny /= len;
    nz /= len;
  } else {
    nx = 0;
    ny = 1;
    nz = 0;
  }

  b.pos.push(a[0], a[1], a[2], bPt[0], bPt[1], bPt[2], c[0], c[1], c[2]);
  b.norm.push(nx, ny, nz, nx, ny, nz, nx, ny, nz);
  b.uv.push(ua[0], ua[1], ub[0], ub[1], uc[0], uc[1]);
}

function pushQuad(
  b: TriBuilder,
  a: [number, number, number],
  bPt: [number, number, number],
  c: [number, number, number],
  d: [number, number, number],
  uva: [number, number],
  uvb: [number, number],
  uvc: [number, number],
  uvd: [number, number],
  mode: "ground" | "vertical" = "ground",
) {
  pushTri(b, a, c, bPt, uva, uvc, uvb, mode);
  pushTri(b, bPt, c, d, uvb, uvc, uvd, mode);
}

function builderToGeometry(b: TriBuilder): THREE.BufferGeometry | null {
  if (b.pos.length === 0) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(b.pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(b.norm, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(b.uv, 2));
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}

function computeCurveFrames(points: readonly [number, number][]) {
  const n = points.length;
  const tangents: [number, number][] = new Array(n);
  const cumDist = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const pPrev = points[Math.max(0, i - 1)];
    const pNext = points[Math.min(n - 1, i + 1)];
    let tx = pNext[0] - pPrev[0];
    let tz = pNext[1] - pPrev[1];
    const len = Math.hypot(tx, tz) || 1;
    tx /= len;
    tz /= len;
    tangents[i] = [tx, tz];
    if (i > 0) {
      cumDist[i] = cumDist[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
    }
  }
  return { tangents, cumDist };
}

interface CurveBox {
  idx: number;
  halfWidth: number;
  points: readonly [number, number][];
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

interface RoadSpatialIndex {
  isOrthoRoadTile(x: number, z: number): boolean;
  isOtherPavedRoad(x: number, z: number, excludeIdx: number, pad?: number): boolean;
  isNearCurveOrRoundabout(x: number, z: number, pad: number): boolean;
}

function pointToSegDistSq(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number,
): number {
  const vx = bx - ax;
  const vz = bz - az;
  const wx = px - ax;
  const wz = pz - az;
  const lenSq = vx * vx + vz * vz;
  const t = lenSq > 1e-6 ? Math.max(0, Math.min(1, (wx * vx + wz * vz) / lenSq)) : 0;
  const dx = wx - vx * t;
  const dz = wz - vz * t;
  return dx * dx + dz * dz;
}

function createRoadSpatialIndex(map: CityMap): RoadSpatialIndex {
  const W = map.width;
  const H = map.height;
  const vMask = map.vectorRoadMask;
  const curves = map.roadCurves ?? [];
  const roundabouts = map.roundabouts ?? [];

  const boxes: CurveBox[] = [];
  for (let i = 0; i < curves.length; i++) {
    const rc = curves[i];
    if (rc.kind === "dirt" || rc.points.length < 2) continue;
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (const [x, z] of rc.points) {
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (z < minZ) minZ = z;
      if (z > maxZ) maxZ = z;
    }
    boxes.push({ idx: i, halfWidth: rc.halfWidth, points: rc.points, minX, maxX, minZ, maxZ });
  }

  const isOrthoRoadTile = (x: number, z: number): boolean => {
    const tx = Math.floor(x / TILE);
    const tz = Math.floor(z / TILE);
    if (tx < 0 || tz < 0 || tx >= W || tz >= H) return false;
    const idx = tz * W + tx;
    const t = map.tiles[idx] as T;
    return (t === T.Road || t === T.Bridge) && (!vMask || vMask[idx] === 0);
  };

  const hitsPavedCurve = (x: number, z: number, excludeIdx: number, pad: number): boolean => {
    for (let b = 0; b < boxes.length; b++) {
      const box = boxes[b];
      if (box.idx === excludeIdx) continue;
      const reach = box.halfWidth + pad;
      if (x < box.minX - reach || x > box.maxX + reach || z < box.minZ - reach || z > box.maxZ + reach) {
        continue;
      }
      const reachSq = reach * reach;
      const pts = box.points;
      for (let i = 1; i < pts.length; i++) {
        if (pointToSegDistSq(x, z, pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1]) <= reachSq) {
          return true;
        }
      }
    }
    return false;
  };

  const hitsRoundabout = (x: number, z: number, pad: number): boolean => {
    for (let i = 0; i < roundabouts.length; i++) {
      const rb = roundabouts[i];
      const r = rb.outerR + pad;
      const dx = x - rb.x;
      const dz = z - rb.y;
      if (dx * dx + dz * dz <= r * r) return true;
    }
    return false;
  };

  return {
    isOrthoRoadTile,
    isOtherPavedRoad(x, z, excludeIdx, pad = 0.4) {
      if (isOrthoRoadTile(x, z)) return true;
      if (hitsRoundabout(x, z, pad)) return true;
      return hitsPavedCurve(x, z, excludeIdx, pad);
    },
    isNearCurveOrRoundabout(x, z, pad) {
      return hitsRoundabout(x, z, pad) || hitsPavedCurve(x, z, -1, pad);
    },
  };
}

function addRibbonCurve(
  b: TriBuilder,
  map: CityMap,
  points: readonly [number, number][],
  halfWidth: number,
  lift: number,
  tileLen: number,
  opts: {
    skirtDepth?: number;
    skipWater?: boolean;
    skipSegment?: (x: number, z: number) => boolean;
    addEndcaps?: boolean;
    startConnected?: boolean;
    endConnected?: boolean;
    junctionBuilder?: TriBuilder;
    spatial?: RoadSpatialIndex;
  } = {},
) {
  if (points.length < 2) return;
  const skirtDepth = opts.skirtDepth ?? 0.28;
  const { tangents, cumDist } = computeCurveFrames(points);
  const skirtOff = halfWidth + 0.55;
  const latFracs = [-skirtOff, -halfWidth, -halfWidth * 0.5, 0, halfWidth * 0.5, halfWidth, skirtOff];
  const uCoords = [0, 0, 0.25, 0.5, 0.75, 1, 1];

  const makeRing = (i: number): [number, number, number][] => {
    const [cx, cz] = points[i];
    const [tx, tz] = tangents[i];
    const nx = -tz;
    const nz = tx;
    const ring: [number, number, number][] = [];
    for (let k = 0; k < latFracs.length; k++) {
      const off = latFracs[k];
      const vx = cx + nx * off;
      const vz = cz + nz * off;
      const e = elevationAt(map, vx, vz);
      const isSkirt = k === 0 || k === latFracs.length - 1;
      const d = isSkirt ? Math.min(skirtDepth, lift) : 0;
      ring.push([vx, isSkirt ? e - d : e + lift, vz]);
    }
    return ring;
  };

  let prevRing: [number, number, number][] | null = null;
  let prevV = 0;

  for (let i = 0; i < points.length; i++) {
    const [cx, cz] = points[i];
    const waterHere = opts.skipWater && tileAt(map, cx, cz) === T.Water;
    const skippedHere = opts.skipSegment ? opts.skipSegment(cx, cz) : false;
    if (waterHere || skippedHere) {
      prevRing = null;
      continue;
    }

    const ring = makeRing(i);
    const v = cumDist[i] / tileLen;
    if (prevRing) {
      for (let k = 0; k < ring.length - 1; k++) {
        pushQuad(
          b,
          prevRing[k],
          prevRing[k + 1],
          ring[k],
          ring[k + 1],
          [uCoords[k], prevV],
          [uCoords[k + 1], prevV],
          [uCoords[k], v],
          [uCoords[k + 1], v],
        );
      }
    }
    prevRing = ring;
    prevV = v;
  }
}

function addSidewalkEdgeStrips(
  b: TriBuilder,
  map: CityMap,
  rc: RoadCurve,
  curveIdx: number,
  spatial: RoadSpatialIndex,
  lift = 0.036,
) {
  const { points, halfWidth } = rc;
  if (points.length < 2) return;
  const { tangents, cumDist } = computeCurveFrames(points);
  const swOffsets = [halfWidth - 0.12, halfWidth + 0.14, halfWidth + 2.32, halfWidth + 2.75];
  const uCoords = [0, 0.06, 0.94, 1.0];

  const isSampleBlocked = (cx: number, cz: number, outX: number, outZ: number): boolean => {
    const tCenter = tileAt(map, cx, cz);
    if (tCenter === T.Water || tCenter === T.Bridge) return true;
    for (const off of [halfWidth - 0.12, halfWidth + 0.15, halfWidth + 0.75, halfWidth + 1.5, halfWidth + 2.32]) {
      const px = cx + outX * off;
      const pz = cz + outZ * off;
      const t = tileAt(map, px, pz);
      if (t === T.Water || t === T.Bridge) return true;
      if (spatial.isOtherPavedRoad(px, pz, curveIdx, 0.35)) return true;
    }
    return false;
  };

  for (const side of [-1, 1] as const) {
    let prevRing: [number, number, number][] | null = null;
    let prevV = 0;

    for (let i = 0; i < points.length; i++) {
      const [cx, cz] = points[i];
      const [tx, tz] = tangents[i];
      const outX = -tz * side;
      const outZ = tx * side;

      let blocked = isSampleBlocked(cx, cz, outX, outZ);
      if (!blocked && i > 0) {
        const mx = (cx + points[i - 1][0]) * 0.5;
        const mz = (cz + points[i - 1][1]) * 0.5;
        blocked = isSampleBlocked(mx, mz, outX, outZ);
      }

      if (blocked) {
        prevRing = null;
        continue;
      }

      const ring: [number, number, number][] = [];
      for (let k = 0; k < swOffsets.length; k++) {
        const vx = cx + outX * swOffsets[k];
        const vz = cz + outZ * swOffsets[k];
        const e = elevationAt(map, vx, vz);
        ring.push([vx, e + lift, vz]);
      }

      const v = cumDist[i] / 10;
      if (prevRing) {
        for (let k = 0; k < ring.length - 1; k++) {
          const pA = prevRing[k];
          const pB = ring[k];
          const pC = prevRing[k + 1];
          const pD = ring[k + 1];
          const midX = (pA[0] + pB[0] + pC[0] + pD[0]) * 0.25;
          const midZ = (pA[2] + pB[2] + pC[2] + pD[2]) * 0.25;
          const tMid = tileAt(map, midX, midZ);
          if (tMid === T.Water || tMid === T.Bridge) continue;
          if (spatial.isOtherPavedRoad(midX, midZ, curveIdx, 0.28)) continue;

          const uA: [number, number] = [uCoords[k], prevV];
          const uB: [number, number] = [uCoords[k + 1], prevV];
          const uC: [number, number] = [uCoords[k], v];
          const uD: [number, number] = [uCoords[k + 1], v];
          pushQuad(b, pA, pB, pC, pD, uA, uC, uB, uD, "ground");
        }
      }
      prevRing = ring;
      prevV = v;
    }
  }
}

function addMedianCurve(
  b: TriBuilder,
  map: CityMap,
  rc: RoadCurve,
  curveIdx: number,
  spatial: RoadSpatialIndex,
  insideRoundabout: (x: number, z: number) => boolean,
) {
  const { points } = rc;
  if (points.length < 2) return;
  const { tangents, cumDist } = computeCurveFrames(points);
  const topHW = 0.85;
  const curbHW = 1.08;
  const offs = [-curbHW, -topHW, 0, topHW, curbHW];
  const us = [0, 0.14, 0.5, 0.86, 1.0];

  let prevRing: [number, number, number][] | null = null;
  let prevV = 0;

  for (let i = 0; i < points.length; i++) {
    const [cx, cz] = points[i];
    if (
      tileAt(map, cx, cz) === T.Water ||
      tileAt(map, cx, cz) === T.Bridge ||
      insideRoundabout(cx, cz) ||
      spatial.isOtherPavedRoad(cx, cz, curveIdx, 1.3)
    ) {
      prevRing = null;
      continue;
    }
    const [tx, tz] = tangents[i];
    const nx = -tz;
    const nz = tx;
    const ring: [number, number, number][] = [];
    for (let k = 0; k < offs.length; k++) {
      const vx = cx + nx * offs[k];
      const vz = cz + nz * offs[k];
      const e = elevationAt(map, vx, vz);
      const isOuter = k === 0 || k === offs.length - 1;
      ring.push([vx, e + (isOuter ? 0.05 : 0.16), vz]);
    }
    const v = cumDist[i] / 10;
    if (prevRing) {
      for (let k = 0; k < ring.length - 1; k++) {
        pushQuad(
          b,
          prevRing[k],
          prevRing[k + 1],
          ring[k],
          ring[k + 1],
          [us[k], prevV],
          [us[k + 1], prevV],
          [us[k], v],
          [us[k + 1], v],
        );
      }
    }
    prevRing = ring;
    prevV = v;
  }
}

function addCurvedBridgeRails(b: TriBuilder, map: CityMap, rc: RoadCurve) {
  const { points } = rc;
  if (points.length < 2) return;
  const { tangents } = computeCurveFrames(points);
  const railCenterOff = rc.halfWidth - 0.16;
  const halfThick = 0.13;
  const railH = 0.86;

  for (const side of [-1, 1]) {
    let prevIn: [number, number, number] | null = null;
    let prevOut: [number, number, number] | null = null;
    for (let i = 0; i < points.length; i++) {
      const [cx, cz] = points[i];
      if (tileAt(map, cx, cz) !== T.Bridge) {
        prevIn = null;
        prevOut = null;
        continue;
      }
      const [tx, tz] = tangents[i];
      const nx = -tz * side;
      const nz = tx * side;
      const inOff = railCenterOff - halfThick;
      const outOff = railCenterOff + halfThick;
      const ix = cx + nx * inOff;
      const iz = cz + nz * inOff;
      const ox = cx + nx * outOff;
      const oz = cz + nz * outOff;
      const ey = elevationAt(map, (ix + ox) * 0.5, (iz + oz) * 0.5);
      const curIn: [number, number, number] = [ix, ey + railH, iz];
      const curOut: [number, number, number] = [ox, ey + railH, oz];

      if (prevIn && prevOut) {
        const bPrevIn: [number, number, number] = [prevIn[0], ey - 0.05, prevIn[2]];
        const bPrevOut: [number, number, number] = [prevOut[0], ey - 0.05, prevOut[2]];
        const bCurIn: [number, number, number] = [curIn[0], ey - 0.05, curIn[2]];
        const bCurOut: [number, number, number] = [curOut[0], ey - 0.05, curOut[2]];

        // Topo da mureta
        pushQuad(b, prevIn, prevOut, curIn, curOut, [0, 0], [1, 0], [0, 1], [1, 1], "ground");
        // Face interna e face externa
        pushQuad(b, bPrevIn, prevIn, bCurIn, curIn, [0, 0], [0, 1], [1, 0], [1, 1], "vertical");
        pushQuad(b, prevOut, bPrevOut, curOut, bCurOut, [0, 0], [0, 1], [1, 0], [1, 1], "vertical");
      }
      prevIn = curIn;
      prevOut = curOut;
    }
  }
}

function addCircularRing(
  b: TriBuilder,
  map: CityMap,
  cx: number,
  cz: number,
  innerR: number,
  outerR: number,
  lift: number,
  tileLen: number,
  opts: {
    outerSkirtDepth?: number;
    innerDrop?: number;
    skipAt?: (x: number, z: number) => boolean;
  } = {},
) {
  const segs = 64;
  const skirtR = outerR + (opts.outerSkirtDepth != null ? 0.5 : 0);
  const skirtDepth = opts.outerSkirtDepth ?? 0;
  const innerDrop = opts.innerDrop ?? 0;
  const midR = (innerR + outerR) * 0.5;
  const circ = 2 * Math.PI * midR;
  const vRepeat = Math.max(1, Math.round(circ / tileLen));

  const arcBlocked = (a0: number, a1: number): boolean => {
    if (!opts.skipAt) return false;
    const aMid = (a0 + a1) * 0.5;
    for (const a of [a0, aMid, a1]) {
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      for (const r of [innerR, innerR + 0.35, midR, outerR - 0.1]) {
        if (opts.skipAt(cx + ca * r, cz + sa * r)) return true;
      }
    }
    return false;
  };

  for (let i = 0; i < segs; i++) {
    const a0 = (i / segs) * Math.PI * 2;
    const a1 = ((i + 1) / segs) * Math.PI * 2;
    if (arcBlocked(a0, a1)) continue;

    const c0 = Math.cos(a0);
    const s0 = Math.sin(a0);
    const c1 = Math.cos(a1);
    const s1 = Math.sin(a1);
    const v0 = (i / segs) * vRepeat;
    const v1 = ((i + 1) / segs) * vRepeat;

    const pt = (r: number, c: number, s: number, dy: number): [number, number, number] => {
      const x = cx + c * r;
      const z = cz + s * r;
      return [x, elevationAt(map, x, z) + dy, z];
    };

    const pIn0 = pt(innerR, c0, s0, lift - innerDrop);
    const pIn1 = pt(innerR, c1, s1, lift - innerDrop);
    const pMid0 = pt(midR, c0, s0, lift);
    const pMid1 = pt(midR, c1, s1, lift);
    const pOut0 = pt(outerR, c0, s0, lift);
    const pOut1 = pt(outerR, c1, s1, lift);

    pushQuad(b, pIn0, pMid0, pIn1, pMid1, [0, v0], [0.5, v0], [0, v1], [0.5, v1], "ground");
    pushQuad(b, pMid0, pOut0, pMid1, pOut1, [0.5, v0], [1, v0], [0.5, v1], [1, v1], "ground");
  }
}

function addCircularDisc(b: TriBuilder, map: CityMap, cx: number, cz: number, radius: number, lift: number) {
  const segs = 48;
  const centerY = elevationAt(map, cx, cz) + lift;
  const center: [number, number, number] = [cx, centerY, cz];

  for (let i = 0; i < segs; i++) {
    const a0 = (i / segs) * Math.PI * 2;
    const a1 = ((i + 1) / segs) * Math.PI * 2;
    const x0 = cx + Math.cos(a0) * radius;
    const z0 = cz + Math.sin(a0) * radius;
    const x1 = cx + Math.cos(a1) * radius;
    const z1 = cz + Math.sin(a1) * radius;
    const y0 = elevationAt(map, x0, z0) + lift;
    const y1 = elevationAt(map, x1, z1) + lift;
    pushTri(b, center, [x1, y1, z1], [x0, y0, z0], [0.5, 0.5], [0.5, 0.15], [0.3, 0.15]);

    // Chanfro lateral de meio-fio descendo até o leito da rotatória
    const ox0 = cx + Math.cos(a0) * (radius + 0.35);
    const oz0 = cz + Math.sin(a0) * (radius + 0.35);
    const ox1 = cx + Math.cos(a1) * (radius + 0.35);
    const oz1 = cz + Math.sin(a1) * (radius + 0.35);
    const oy0 = elevationAt(map, ox0, oz0) + 0.08;
    const oy1 = elevationAt(map, ox1, oz1) + 0.08;
    pushQuad(b, [x0, y0, z0], [ox0, oy0, oz0], [x1, y1, z1], [ox1, oy1, oz1], [0.85, 0], [1, 0], [0.85, 1], [1, 1]);
  }
}

function addOrthogonalCornerFillets(
  asphalt: TriBuilder,
  curb: TriBuilder,
  map: CityMap,
  spatial: RoadSpatialIndex,
) {
  const W = map.width;
  const H = map.height;
  const isMask = map.vectorRoadMask;
  const at = (tx: number, ty: number): T =>
    tx < 0 || ty < 0 || tx >= W || ty >= H ? T.Water : (map.tiles[ty * W + tx] as T);
  const isRd = (t: T) => t === T.Road || t === T.Bridge;
  const hasCurveMaskAround = (tx: number, ty: number): boolean => {
    if (!isMask) return false;
    for (let dy = -1; dy <= 1; dy++) {
      const row = (ty + dy) * W;
      for (let dx = -1; dx <= 1; dx++) {
        if (isMask[row + tx + dx]) return true;
      }
    }
    return false;
  };

  const corners: Array<{
    cond: (l: T, r: T, u: T, d: T, ul: T, ur: T, dl: T, dr: T) => boolean;
    vxOff: [number, number];
    cOff: [number, number];
    aStart: number;
    aEnd: number;
  }> = [
    {
      cond: (l, _r, u, _d, ul) => isRd(l) && isRd(u) && isRd(ul),
      vxOff: [0, 0],
      cOff: [1, 1],
      aStart: Math.PI,
      aEnd: Math.PI * 1.5,
    },
    {
      cond: (_l, r, u, _d, _ul, ur) => isRd(r) && isRd(u) && isRd(ur),
      vxOff: [1, 0],
      cOff: [0, 1],
      aStart: Math.PI * 1.5,
      aEnd: Math.PI * 2,
    },
    {
      cond: (_l, r, _u, d, _ul, _ur, _dl, dr) => isRd(r) && isRd(d) && isRd(dr),
      vxOff: [1, 1],
      cOff: [0, 0],
      aStart: 0,
      aEnd: Math.PI * 0.5,
    },
    {
      cond: (l, _r, _u, d, _ul, _ur, dl) => isRd(l) && isRd(d) && isRd(dl),
      vxOff: [0, 1],
      cOff: [1, 0],
      aStart: Math.PI * 0.5,
      aEnd: Math.PI,
    },
  ];

  const R = TILE;
  const segs = 8;
  const curbW = 0.24;

  for (let ty = 2; ty < H - 2; ty++) {
    for (let tx = 2; tx < W - 2; tx++) {
      const idx = ty * W + tx;
      if (hasCurveMaskAround(tx, ty)) continue;
      const t = map.tiles[idx] as T;
      const isUrbanCorner = t === T.Sidewalk || t === T.Plaza;
      const isRuralCorner = t === T.Grass || t === T.Sand || t === T.Lot;
      if (!isUrbanCorner && !isRuralCorner) continue;
      if (spatial.isNearCurveOrRoundabout((tx + 0.5) * TILE, (ty + 0.5) * TILE, 3.6)) continue;

      const l = at(tx - 1, ty);
      const r = at(tx + 1, ty);
      const u = at(tx, ty - 1);
      const d = at(tx, ty + 1);
      if (!isRd(l) && !isRd(r) && !isRd(u) && !isRd(d)) continue;

      const ul = at(tx - 1, ty - 1);
      const ur = at(tx + 1, ty - 1);
      const dl = at(tx - 1, ty + 1);
      const dr = at(tx + 1, ty + 1);

      for (const c of corners) {
        if (!c.cond(l, r, u, d, ul, ur, dl, dr)) continue;
        const vx = (tx + c.vxOff[0]) * TILE;
        const vz = (ty + c.vxOff[1]) * TILE;
        const cx = (tx + c.cOff[0]) * TILE;
        const cz = (ty + c.cOff[1]) * TILE;
        const vy = elevationAt(map, vx, vz) + 0.032;
        const vPt: [number, number, number] = [vx, vy, vz];

        for (let s = 0; s < segs; s++) {
          const a0 = c.aStart + (s / segs) * (c.aEnd - c.aStart);
          const a1 = c.aStart + ((s + 1) / segs) * (c.aEnd - c.aStart);
          const ax0 = cx + Math.cos(a0) * R;
          const az0 = cz + Math.sin(a0) * R;
          const ax1 = cx + Math.cos(a1) * R;
          const az1 = cz + Math.sin(a1) * R;
          const ay0 = elevationAt(map, ax0, az0) + 0.032;
          const ay1 = elevationAt(map, ax1, az1) + 0.032;
          pushTri(asphalt, vPt, [ax1, ay1, az1], [ax0, ay0, az0], [0.25, 0.5], [0.25, 0.7], [0.35, 0.7], "ground");

          if (isUrbanCorner) {
            // Borda curva de meio-fio separando calçada urbana do asfalto arredondado
            const bx0 = cx + Math.cos(a0) * (R - curbW);
            const bz0 = cz + Math.sin(a0) * (R - curbW);
            const bx1 = cx + Math.cos(a1) * (R - curbW);
            const bz1 = cz + Math.sin(a1) * (R - curbW);
            pushQuad(
              curb,
              [bx0, ay0 + 0.014, bz0],
              [ax0, ay0 + 0.014, az0],
              [bx1, ay1 + 0.014, bz1],
              [ax1, ay1 + 0.014, az1],
              [0.1, 0],
              [0.9, 0],
              [0.1, 1],
              [0.9, 1],
              "ground",
            );
          }
        }
      }
    }
  }
}

/**
 * Constrói malhas 3D vetoriais contínuas para rodovias curvas, avenidas, estradas rurais,
 * rotatórias circulares, juntas niveladas de cruzamento, muretas e esquinas arredondadas.
 */
export function buildVectorRoadMeshes(map: CityMap): VectorRoadMeshes {
  const group = new THREE.Group();

  const bSidewalk = createTriBuilder();
  const bHighway = createTriBuilder();
  const bTwoWayShoulder = createTriBuilder();
  const bTwoWayStreet = createTriBuilder();
  const bDirt = createTriBuilder();
  const bMedian = createTriBuilder();
  const bRoundabout = createTriBuilder();
  const bRails = createTriBuilder();
  const bFilletAsphalt = createTriBuilder();
  const bFilletCurb = createTriBuilder();

  const spatial = createRoadSpatialIndex(map);
  const roundabouts = map.roundabouts ?? [];
  const insideRoundabout = (x: number, z: number): boolean => {
    for (let i = 0; i < roundabouts.length; i++) {
      const rb = roundabouts[i];
      if (Math.hypot(x - rb.x, z - rb.y) < rb.outerR + 1.4) return true;
    }
    return false;
  };

  const curves = map.roadCurves ?? [];
  const isEndpointConnected = (pts: readonly [number, number][], curveIdx: number, endIdx: number, dirSign: number) => {
    if (pts.length < 2) return false;
    const p = pts[endIdx];
    const pOther = pts[endIdx === 0 ? 1 : pts.length - 2];
    let tx = (p[0] - pOther[0]) * (endIdx === 0 ? -1 : 1);
    let tz = (p[1] - pOther[1]) * (endIdx === 0 ? -1 : 1);
    const len = Math.hypot(tx, tz) || 1;
    tx = (tx / len) * dirSign;
    tz = (tz / len) * dirSign;
    for (const d of [0, 1.8, 3.4]) {
      if (spatial.isOtherPavedRoad(p[0] + tx * d, p[1] + tz * d, curveIdx, 0.5)) {
        return true;
      }
    }
    return false;
  };

  for (let i = 0; i < curves.length; i++) {
    const rc = curves[i];
    const lift = 0.044 + (i % 12) * 0.0014;

    if (rc.sidewalk && rc.kind !== "dirt") {
      addSidewalkEdgeStrips(bSidewalk, map, rc, i, spatial, 0.036);
    }

    if (rc.kind === "dirt") {
      addRibbonCurve(bDirt, map, rc.points, rc.halfWidth + 0.45, 0.036 + (i % 8) * 0.0012, 10, {
        skirtDepth: 0.035,
        skipWater: true,
      });
      continue;
    }

    const startConnected = isEndpointConnected(rc.points, i, 0, -1);
    const endConnected = isEndpointConnected(rc.points, i, rc.points.length - 1, 1);

    if (rc.kind === "highway" && rc.divided) {
      addRibbonCurve(bHighway, map, rc.points, rc.halfWidth, lift, 14, {
        skirtDepth: lift,
        startConnected,
        endConnected,
        spatial,
      });
      addMedianCurve(bMedian, map, rc, i, spatial, insideRoundabout);
      addCurvedBridgeRails(bRails, map, rc);
    } else if (!rc.sidewalk) {
      addRibbonCurve(bTwoWayShoulder, map, rc.points, rc.halfWidth, lift, 12, {
        skirtDepth: lift,
        startConnected,
        endConnected,
        spatial,
      });
      addCurvedBridgeRails(bRails, map, rc);
    } else {
      addRibbonCurve(bTwoWayStreet, map, rc.points, rc.halfWidth, lift, 12, {
        skirtDepth: lift,
        startConnected,
        endConnected,
        spatial,
      });
      addCurvedBridgeRails(bRails, map, rc);
    }
  }

  for (const rb of roundabouts) {
    addCircularRing(bRoundabout, map, rb.x, rb.y, Math.max(0.5, rb.innerR - 0.25), rb.outerR, 0.064, 12, {
      outerSkirtDepth: 0,
    });
    addCircularDisc(bMedian, map, rb.x, rb.y, rb.innerR, 0.15);
  }

  addOrthogonalCornerFillets(bFilletAsphalt, bFilletCurb, map, spatial);

  const asphaltMats: THREE.MeshStandardMaterial[] = [];
  const redraws: Array<() => void> = [];

  const addMesh = (
    name: string,
    b: TriBuilder,
    mat: THREE.MeshStandardMaterial,
    opts: { castShadow?: boolean; renderOrder?: number } = {},
  ) => {
    const geo = builderToGeometry(b);
    if (!geo) return;
    applyCloudShadowShader(mat);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = name;
    mesh.receiveShadow = true;
    mesh.castShadow = !!opts.castShadow;
    if (opts.renderOrder != null) mesh.renderOrder = opts.renderOrder;
    group.add(mesh);
  };

  const makeAsphaltMat = (tex: THREE.CanvasTexture, factor = -3) => {
    const m = new THREE.MeshStandardMaterial({
      map: tex,
      roughness: 0.88,
      metalness: 0.04,
      polygonOffset: true,
      polygonOffsetFactor: factor,
      polygonOffsetUnits: factor,
    });
    asphaltMats.push(m);
    return m;
  };

  addMesh("filletAsphalt", bFilletAsphalt, makeAsphaltMat(makePlainAsphaltTexture(redraws), -1), { renderOrder: 0 });
  addMesh(
    "sidewalk",
    bSidewalk,
    new THREE.MeshStandardMaterial({
      map: makeSidewalkTexture(redraws),
      roughness: 0.92,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    }),
    { renderOrder: 1 },
  );
  addMesh(
    "filletCurb",
    bFilletCurb,
    new THREE.MeshStandardMaterial({
      color: 0xcfc6b2,
      roughness: 0.9,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    }),
    { renderOrder: 1 },
  );
  addMesh(
    "dirt",
    bDirt,
    new THREE.MeshStandardMaterial({
      map: makeDirtRoadTexture(redraws),
      transparent: true,
      alphaTest: 0.02,
      roughness: 0.96,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    }),
    { renderOrder: 1 },
  );

  addMesh("highway", bHighway, makeAsphaltMat(makeHighwayDividedTexture(redraws), -3), { renderOrder: 2 });
  addMesh("twoWayShoulder", bTwoWayShoulder, makeAsphaltMat(makeTwoWayRoadTexture(true, redraws), -3), { renderOrder: 2 });
  addMesh("twoWayStreet", bTwoWayStreet, makeAsphaltMat(makeTwoWayRoadTexture(false, redraws), -3), { renderOrder: 2 });

  addMesh("roundabout", bRoundabout, makeAsphaltMat(makeRoundaboutAsphaltTexture(redraws), -4), { renderOrder: 4 });

  addMesh(
    "median",
    bMedian,
    new THREE.MeshStandardMaterial({
      map: makeMedianGrassTexture(redraws),
      roughness: 0.88,
      polygonOffset: true,
      polygonOffsetFactor: -5,
      polygonOffsetUnits: -5,
    }),
    { castShadow: true, renderOrder: 5 },
  );

  addMesh(
    "rails",
    bRails,
    new THREE.MeshStandardMaterial({ color: 0xc2beb4, roughness: 0.84, side: THREE.DoubleSide }),
    { castShadow: true, renderOrder: 6 },
  );

  texturePack.onChange(() => {
    for (const fn of redraws) fn();
  });

  // Keep reference intact if helper is used directly
  void mergeGeometries;

  return {
    group,
    setWeather(rainWetness: number) {
      const wet = Math.max(0, Math.min(1, rainWetness));
      const rough = 0.88 - wet * 0.48;
      const metal = 0.04 + wet * 0.16;
      for (const m of asphaltMats) {
        m.roughness = rough;
        m.metalness = metal;
      }
    },
  };
}
