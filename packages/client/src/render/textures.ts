import * as THREE from "three";
import { MAP_H, MAP_W, T, TILE, type BuildingStyle, type CityMap, type TreeKind } from "@cc/shared";

export function createCanvasTex(
  w: number,
  h: number,
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;
  ctx.imageSmoothingEnabled = false;
  draw(ctx, w, h);
  const tex = new THREE.CanvasTexture(canvas);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createSmoothCanvasTex(
  w: number,
  h: number,
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;
  draw(ctx, w, h);
  const tex = new THREE.CanvasTexture(canvas);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

const hash2 = (x: number, y: number) => (((x * 374761393 + y * 668265263) ^ 0x5bf03635) >>> 0) % 256;

function smoothNoise2(tx: number, ty: number, scale: number): number {
  const sx = tx / scale;
  const sy = ty / scale;
  const ix = Math.floor(sx);
  const iy = Math.floor(sy);
  const fx = sx - ix;
  const fy = sy - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy) / 255;
  const b = hash2(ix + 1, iy) / 255;
  const c = hash2(ix, iy + 1) / 255;
  const d = hash2(ix + 1, iy + 1) / 255;
  return (a * (1 - ux) + b * ux) * (1 - uy) + (c * (1 - ux) + d * ux) * uy;
}

function shadeAbgr(abgr: number, mul256: number): number {
  if (mul256 === 256) return abgr;
  const r = Math.min(255, Math.max(0, ((abgr & 0xff) * mul256) >> 8));
  const g = Math.min(255, Math.max(0, (((abgr >> 8) & 0xff) * mul256) >> 8));
  const b = Math.min(255, Math.max(0, (((abgr >> 16) & 0xff) * mul256) >> 8));
  return (0xff000000 | (b << 16) | (g << 8) | r) >>> 0;
}

function hexToAbgr(hex: string): number {
  const v = parseInt(hex.slice(1), 16);
  const r = (v >> 16) & 255;
  const g = (v >> 8) & 255;
  const b = v & 255;
  return (0xff000000 | (b << 16) | (g << 8) | r) >>> 0;
}

const BASE_TILE_ABGR: Record<T, [number, number, number]> = {
  [T.Grass]: [hexToAbgr("#6f8a3d"), hexToAbgr("#7b9644"), hexToAbgr("#637c34")],
  [T.Dirt]: [hexToAbgr("#b25634"), hexToAbgr("#a04b2b"), hexToAbgr("#c16440")],
  [T.Road]: [hexToAbgr("#2d3036"), hexToAbgr("#292c31"), hexToAbgr("#33373d")],
  [T.Sidewalk]: [hexToAbgr("#cfc6b2"), hexToAbgr("#c6bd9f"), hexToAbgr("#d7ceb9")],
  [T.Building]: [hexToAbgr("#332a22"), hexToAbgr("#332a22"), hexToAbgr("#2d251e")],
  [T.Water]: [hexToAbgr("#1d708c"), hexToAbgr("#19637d"), hexToAbgr("#227d9b")],
  [T.Sand]: [hexToAbgr("#ecd08a"), hexToAbgr("#e4c57a"), hexToAbgr("#f2da9a")],
  [T.Plaza]: [hexToAbgr("#dfd1b4"), hexToAbgr("#d6c7a8"), hexToAbgr("#e6d9be")],
  [T.Median]: [hexToAbgr("#5c8234"), hexToAbgr("#69903c"), hexToAbgr("#50742c")],
  [T.Bridge]: [hexToAbgr("#98968f"), hexToAbgr("#8d8b84"), hexToAbgr("#a3a19a")],
  [T.Serra]: [hexToAbgr("#8a4a32"), hexToAbgr("#753b26"), hexToAbgr("#606e32")],
  [T.Lot]: [hexToAbgr("#8b8347"), hexToAbgr("#7e7840"), hexToAbgr("#9e683e")],
};

const COL_CAPIM = hexToAbgr("#d9b44a");
const COL_GRASS_RICH = hexToAbgr("#5a8e36");
const COL_GRASS_RICH_HI = hexToAbgr("#6aa043");
const COL_GRASS_MEADOW = hexToAbgr("#7d9942");
const COL_GRASS_DRY = hexToAbgr("#8e9143");
const COL_GRASS_MUD = hexToAbgr("#965b38");
const COL_HUMUS_1 = hexToAbgr("#4f6127");
const COL_HUMUS_2 = hexToAbgr("#454f22");
const COL_HUMUS_3 = hexToAbgr("#4f3e24");
const COL_PETAL_GOLD = hexToAbgr("#f5c83b");
const COL_PETAL_PURPLE = hexToAbgr("#c463e3");
const COL_FLOWER_GOLD = hexToAbgr("#f7dc52");
const COL_FLOWER_WHITE = hexToAbgr("#f5f0e1");
const COL_FLOWER_LILAC = hexToAbgr("#d48be8");
const COL_FLOWER_CORAL = hexToAbgr("#eb7e6a");
const COL_SAND_WET = hexToAbgr("#cca962");
const COL_SERRA_ROCK = hexToAbgr("#6f675e");
const COL_SERRA_MOSS = hexToAbgr("#53632c");
const COL_DIRT_RUT = hexToAbgr("#8c3d20");
const COL_SHORE = hexToAbgr("#3ba3b8");
const COL_FOAM = hexToAbgr("#a8edf2");
const COL_SHALLOW = hexToAbgr("#2b8dac");
const COL_WAVE_HI = hexToAbgr("#4fb7ca");
const COL_WAVE_DEEP = hexToAbgr("#145b73");
const COL_SW_CLEAN = hexToAbgr("#e5dfd0");
const COL_SW_CLEAN_ALT = hexToAbgr("#dad2c0");
const COL_SW_CLEAN_LINE = hexToAbgr("#bfb6a2");
const COL_SW_DIRTY_LINE = hexToAbgr("#8d826e");
const COL_SW_MID_LINE = hexToAbgr("#a89f8b");
const COL_SW_STAIN = hexToAbgr("#5a4d3c");
const COL_SW_MUD = hexToAbgr("#944e30");
const COL_SW_POOR = hexToAbgr("#b5aa96");
const COL_PLAZA_CLEAN = hexToAbgr("#efe7d4");
const COL_PLAZA_CLEAN_ALT = hexToAbgr("#dfd5be");
const COL_PLAZA_CLEAN_LINE = hexToAbgr("#c8b99a");
const COL_PLAZA_MID_LINE = hexToAbgr("#c8b896");
const COL_MEDIAN_CURB = hexToAbgr("#c6beaa");
const COL_BRIDGE_EDGE = hexToAbgr("#6c6a64");
const COL_BRIDGE_YELLOW = hexToAbgr("#f2c94c");
const COL_ROAD_CLEAN = hexToAbgr("#292d35");
const COL_ROAD_TIRE = hexToAbgr("#23272e");
const COL_ROAD_OIL = hexToAbgr("#1d2026");
const COL_ROAD_CRACK = hexToAbgr("#191b1f");
const COL_ROAD_PATCH = hexToAbgr("#212429");
const COL_ROAD_GUTTER = hexToAbgr("#574b3a");
const COL_ROAD_MUD_GUTTER = hexToAbgr("#78452b");
const COL_ROAD_CURB_HI = hexToAbgr("#9ca0a6");
const COL_ROAD_YELLOW = hexToAbgr("#eab93e");
const COL_ROAD_YELLOW_DIM = hexToAbgr("#c9a446");
const COL_ROAD_SHOULDER = hexToAbgr("#e2e6ec");
const COL_ROAD_CROSSWALK = hexToAbgr("#eaedf2");
const COL_ROAD_GRATE = hexToAbgr("#16181d");
const COL_LITTER_WHITE = hexToAbgr("#ebe3cf");
const COL_LITTER_BLUE = hexToAbgr("#85b3d1");
const COL_LITTER_RUST = hexToAbgr("#c7744a");

/**
 * Renderiza um chunk do terreno diretamente em buffer binário Uint32Array (ImageData),
 * com relevo sombreado (hillshading), manchas orgânicas de cerrado/flores/húmus florestal,
 * faixas de pedestre, meios-fios e contraste visual entre bairros nobres e periferias.
 */
export function buildGroundChunkTexture(
  map: CityMap,
  tx0: number,
  ty0: number,
  tw: number,
  th: number,
): THREE.CanvasTexture {
  const S = 8;
  const W = map.width;
  const H = map.height;
  const imgW = tw * S;
  const imgH = th * S;

  const canvas = document.createElement("canvas");
  canvas.width = imgW;
  canvas.height = imgH;
  const ctx = canvas.getContext("2d")!;
  const imgData = ctx.createImageData(imgW, imgH);
  const buf = new Uint32Array(imgData.data.buffer);

  const vMask = map.vectorRoadMask;
  const vUnder = map.underRoadTile;
  const at = (tx: number, ty: number): T => {
    if (tx < 0 || ty < 0 || tx >= W || ty >= H) return T.Water;
    const idx = ty * W + tx;
    if (vMask && vMask[idx]) return vUnder[idx] as T;
    return map.tiles[idx] as T;
  };
  const grimeAt = (tx: number, ty: number): number =>
    tx < 0 || ty < 0 || tx >= W || ty >= H ? 0 : (map.grime?.[ty * W + tx] ?? 0) / 255;

  // Pré-indexa cobertura arbórea e pétalas caídas no chunk para criar húmus florestal denso
  const treeCover = new Uint8Array(tw * th);
  const treePetal = new Uint8Array(tw * th);
  for (let i = 0; i < map.trees.length; i++) {
    const tr = map.trees[i];
    if (tr.kind === "capim" || tr.kind === "girassol") continue;
    const ttx = Math.floor(tr.x / TILE);
    const tty = Math.floor(tr.y / TILE);
    if (ttx < tx0 - 2 || ttx >= tx0 + tw + 2 || tty < ty0 - 2 || tty >= ty0 + th + 2) continue;
    const rad = tr.scale > 1.15 ? 2 : 1;
    const petalCode = tr.kind === "ipe_amarelo" ? 1 : tr.kind === "ipe_roxo" ? 2 : 0;
    for (let dy = -rad; dy <= rad; dy++) {
      const ly = tty + dy - ty0;
      if (ly < 0 || ly >= th) continue;
      for (let dx = -rad; dx <= rad; dx++) {
        const lx = ttx + dx - tx0;
        if (lx < 0 || lx >= tw) continue;
        const d2 = dx * dx + dy * dy;
        if (d2 > 4) continue;
        const lv = d2 === 0 ? 3 : d2 <= 2 ? 2 : 1;
        const idx = ly * tw + lx;
        if (lv > treeCover[idx]) treeCover[idx] = lv;
        if (petalCode > 0 && d2 <= 2 && treePetal[idx] === 0) treePetal[idx] = petalCode;
      }
    }
  }

  // Pré-filtra distritos que interceptam este chunk (0=padrão, 1=nobre/centro/orla, 2=periferia, 3=rural/mata)
  const chunkDistricts = map.districts.filter(
    (d) => d.x1 > tx0 && d.x0 < tx0 + tw && d.y1 > ty0 && d.y0 < ty0 + th,
  );
  const districtTierAt = (tx: number, ty: number): number => {
    let bestArea = Infinity;
    let bestTier = 0;
    for (let i = 0; i < chunkDistricts.length; i++) {
      const d = chunkDistricts[i];
      if (d.kind === "oceano") continue;
      if (tx >= d.x0 && tx < d.x1 && ty >= d.y0 && ty < d.y1) {
        const area = (d.x1 - d.x0) * (d.y1 - d.y0);
        if (area < bestArea) {
          bestArea = area;
          if (d.kind === "nobre" || d.kind === "centro" || d.kind === "orla") bestTier = 1;
          else if (d.kind === "periferia") bestTier = 2;
          else if (d.kind === "rural" || d.kind === "mata") bestTier = 3;
          else bestTier = 0;
        }
      }
    }
    return bestTier;
  };

  const elevArr = map.elevation;
  const elevAtTile = (tx: number, ty: number): number => {
    if (!elevArr) return 0;
    const cx = Math.max(0, Math.min(W - 1, tx));
    const cy = Math.max(0, Math.min(H - 1, ty));
    return elevArr[cy * W + cx] ?? 0;
  };

  const fillRectPx = (x0: number, y0: number, rw: number, rh: number, col: number) => {
    const ax1 = Math.min(imgW, x0 + rw);
    const ay1 = Math.min(imgH, y0 + rh);
    const ax0 = Math.max(0, x0);
    const ay0 = Math.max(0, y0);
    for (let y = ay0; y < ay1; y++) {
      let idx = y * imgW + ax0;
      for (let x = ax0; x < ax1; x++) buf[idx++] = col;
    }
  };

  for (let ly = 0; ly < th; ly++) {
    const ty = ty0 + ly;
    const py = ly * S;
    for (let lx = 0; lx < tw; lx++) {
      const tx = tx0 + lx;
      const px = lx * S;
      const t = at(tx, ty);
      const g = grimeAt(tx, ty);
      const tier = districtTierAt(tx, ty);
      const isRich = tier === 1 || g < 0.14;
      const isPoor = tier === 2 || g > 0.45;
      const pal = BASE_TILE_ABGR[t] ?? BASE_TILE_ABGR[T.Grass];

      fillRectPx(px, py, S, S, pal[0]);

      for (let i = 0; i < 3; i++) {
        const h = hash2(tx * 13 + i, ty * 17 + i);
        if (h < 85) {
          fillRectPx(px + (h % (S - 1)), py + ((h >> 3) % S), 2, 1, pal[1]);
        } else if (h > 205) {
          fillRectPx(px + ((h >> 1) % S), py + ((h >> 4) % (S - 1)), 1, 2, pal[2]);
        }
      }

      const hBase = hash2(tx * 29, ty * 31);
      const tc = treeCover[ly * tw + lx];
      const tp = treePetal[ly * tw + lx];

      if (t === T.Grass) {
        if (isRich && tc === 0) {
          // Gramado urbano bem cuidado
          fillRectPx(px, py, S, S, hBase > 145 ? COL_GRASS_RICH_HI : COL_GRASS_RICH);
          if (hBase < 70) fillRectPx(px + (hBase % 4), py + 2, 2, 1, pal[1]);
        } else {
          // Manchas orgânicas de pasto, cerrado dourado e flores silvestres
          const n = smoothNoise2(tx, ty, 13) * 0.65 + smoothNoise2(tx + 41, ty + 23, 5) * 0.35;
          if (n > 0.64) {
            fillRectPx(px, py, S, S, COL_GRASS_MEADOW);
            if (hBase > 165) fillRectPx(px + 1, py + 2, 2, 1, pal[1]);
          } else if (n < 0.34) {
            fillRectPx(px, py, S, S, COL_GRASS_DRY);
          }
          if (isPoor && hBase < 82) {
            fillRectPx(px + (hBase % 4), py + ((hBase >> 2) % 4), 3, 2, COL_GRASS_MUD);
          }
        }

        // Húmus florestal denso e pétalas sob copas de árvores
        if (tc > 0) {
          const humus = tc >= 3 ? COL_HUMUS_3 : tc === 2 ? COL_HUMUS_2 : COL_HUMUS_1;
          fillRectPx(px + 1, py + 1, S - 2, S - 2, humus);
          if (tc >= 2) {
            fillRectPx(px, py, S, S, humus);
            if (hBase < 95) fillRectPx(px + (hBase % 4) + 1, py + ((hBase >> 3) % 4) + 1, 2, 1, COL_HUMUS_3);
          }
          if (tp === 1 && hBase > 120) {
            fillRectPx(px + (hBase % 4) + 1, py + ((hBase >> 2) % 4) + 1, 1, 1, COL_PETAL_GOLD);
          } else if (tp === 2 && hBase > 120) {
            fillRectPx(px + (hBase % 4) + 1, py + ((hBase >> 2) % 4) + 1, 1, 1, COL_PETAL_PURPLE);
          }
        } else if (!isRich && hBase > 218) {
          // Pequenas flores silvestres no campo/cerrado
          const fc =
            hBase > 246 ? COL_FLOWER_WHITE : hBase > 236 ? COL_FLOWER_GOLD : hBase > 226 ? COL_FLOWER_LILAC : COL_FLOWER_CORAL;
          fillRectPx(px + (hBase % 4) + 1, py + ((hBase >> 3) % 4) + 1, 1, 1, fc);
        }

        if (hash2(tx, ty) > 224 && tc < 2) {
          fillRectPx(px + 2, py + 3, 2, 2, COL_CAPIM);
        }
      } else if (t === T.Dirt) {
        if (hBase < 90) fillRectPx(px, py + (hBase % 4), S, 1, COL_DIRT_RUT);
        if (tc > 0) fillRectPx(px + 1, py + 1, 3, 3, COL_HUMUS_3);
      } else if (t === T.Sand) {
        const nearWater =
          at(tx - 1, ty) === T.Water ||
          at(tx + 1, ty) === T.Water ||
          at(tx, ty - 1) === T.Water ||
          at(tx, ty + 1) === T.Water;
        if (nearWater) fillRectPx(px, py, S, S, COL_SAND_WET);
      } else if (t === T.Serra) {
        if (hBase > 140) fillRectPx(px + 1, py + (hBase % 4), 4, 2, COL_SERRA_ROCK);
        if (tc > 0 || hBase < 65) fillRectPx(px + (hBase % 3), py + 2, 2, 2, COL_SERRA_MOSS);
      } else if (t === T.Water) {
        const l = at(tx - 1, ty);
        const r = at(tx + 1, ty);
        const u = at(tx, ty - 1);
        const d = at(tx, ty + 1);
        const nearLand = l !== T.Water || r !== T.Water || u !== T.Water || d !== T.Water;
        const nearShallow =
          !nearLand &&
          (at(tx - 2, ty) !== T.Water ||
            at(tx + 2, ty) !== T.Water ||
            at(tx, ty - 2) !== T.Water ||
            at(tx, ty + 2) !== T.Water);

        if (nearLand) {
          fillRectPx(px, py, S, S, COL_SHORE);
          const wobble = (tx + ty) % 3;
          if (l !== T.Water) fillRectPx(px, py + wobble, 2, 2, COL_FOAM);
          if (r !== T.Water) fillRectPx(px + S - 2, py + wobble, 2, 2, COL_FOAM);
          if (u !== T.Water) fillRectPx(px + wobble, py, 2, 2, COL_FOAM);
          if (d !== T.Water) fillRectPx(px + wobble, py + S - 2, 2, 2, COL_FOAM);
        } else if (nearShallow) {
          fillRectPx(px, py, S, S, COL_SHALLOW);
          if (hBase > 170) fillRectPx(px + 1, py + 2, 3, 1, COL_WAVE_HI);
        } else if (hBase > 194) {
          fillRectPx(px + 1, py + 2, 4, 1, COL_SHALLOW);
        } else if (hBase < 38) {
          fillRectPx(px + 1, py + 3, 3, 1, COL_WAVE_DEEP);
        }
      } else if (t === T.Sidewalk) {
        let lineCol = COL_SW_MID_LINE;
        if (isRich) {
          fillRectPx(px, py, S, S, (tx + ty) % 2 === 0 ? COL_SW_CLEAN : COL_SW_CLEAN_ALT);
          lineCol = COL_SW_CLEAN_LINE;
        } else if (isPoor) {
          fillRectPx(px, py, S, S, COL_SW_POOR);
          lineCol = COL_SW_DIRTY_LINE;
        }
        fillRectPx(px, py, S, 1, lineCol);
        fillRectPx(px, py, 1, S, lineCol);
        if (at(tx + 1, ty) === T.Road) fillRectPx(px + S - 1, py, 1, S, isRich ? COL_ROAD_CURB_HI : lineCol);
        if (at(tx, ty + 1) === T.Road) fillRectPx(px, py + S - 1, S, 1, isRich ? COL_ROAD_CURB_HI : lineCol);
        if (at(tx - 1, ty) === T.Road && isRich) fillRectPx(px, py, 1, S, COL_ROAD_CURB_HI);
        if (at(tx, ty - 1) === T.Road && isRich) fillRectPx(px, py, S, 1, COL_ROAD_CURB_HI);

        if (isPoor) {
          // Terra vermelha invadindo beiradas e manchas de umidade na periferia
          if ((at(tx - 1, ty) === T.Dirt || at(tx + 1, ty) === T.Dirt || hBase > 188) && hBase < 225) {
            fillRectPx(px + (hBase % 3), py + ((hBase >> 2) % 4), 3, 2, COL_SW_MUD);
          }
          if (hBase < 140) {
            fillRectPx(px + (hBase % 4) + 1, py + ((hBase >> 3) % 4) + 1, 2, 1, COL_SW_STAIN);
          }
        }
      } else if (t === T.Plaza) {
        if (isRich) {
          fillRectPx(px, py, S, S, (tx + ty) % 2 === 0 ? COL_PLAZA_CLEAN : COL_PLAZA_CLEAN_ALT);
          fillRectPx(px + 2, py + 2, 2, 2, COL_PLAZA_CLEAN_LINE);
        }
        const lc = isRich ? COL_PLAZA_CLEAN_LINE : COL_PLAZA_MID_LINE;
        fillRectPx(px, py, S, 1, lc);
        fillRectPx(px, py, 1, S, lc);
      } else if (t === T.Median) {
        if (isRich) fillRectPx(px, py, S, S, COL_GRASS_RICH);
        if (at(tx - 1, ty) === T.Road) fillRectPx(px, py, 1, S, COL_MEDIAN_CURB);
        if (at(tx + 1, ty) === T.Road) fillRectPx(px + S - 1, py, 1, S, COL_MEDIAN_CURB);
        if (at(tx, ty - 1) === T.Road) fillRectPx(px, py, S, 1, COL_MEDIAN_CURB);
        if (at(tx, ty + 1) === T.Road) fillRectPx(px, py + S - 1, S, 1, COL_MEDIAN_CURB);
      } else if (t === T.Bridge) {
        if (at(tx, ty - 1) === T.Water) fillRectPx(px, py, S, 1, COL_BRIDGE_EDGE);
        if (at(tx, ty + 1) === T.Water) fillRectPx(px, py + S - 1, S, 1, COL_BRIDGE_EDGE);
        if (at(tx - 1, ty) === T.Water) fillRectPx(px, py, 1, S, COL_BRIDGE_EDGE);
        if (at(tx + 1, ty) === T.Water) fillRectPx(px + S - 1, py, 1, S, COL_BRIDGE_EDGE);
        const isEW = at(tx - 1, ty) === T.Bridge || at(tx + 1, ty) === T.Bridge;
        if (isEW && at(tx, ty - 1) === T.Bridge && at(tx, ty + 1) === T.Bridge && tx % 2 === 0) {
          fillRectPx(px + 1, py + 2, S - 2, 1, COL_BRIDGE_YELLOW);
        } else if (!isEW && at(tx - 1, ty) === T.Bridge && at(tx + 1, ty) === T.Bridge && ty % 2 === 0) {
          fillRectPx(px + 2, py + 1, 1, S - 2, COL_BRIDGE_YELLOW);
        }
      } else if (t === T.Road) {
        const l = at(tx - 1, ty);
        const r = at(tx + 1, ty);
        const u = at(tx, ty - 1);
        const d = at(tx, ty + 1);

        if (isRich) {
          fillRectPx(px, py, S, S, COL_ROAD_CLEAN);
          if (l === T.Road && r === T.Road) fillRectPx(px, py + 2, S, 2, COL_ROAD_TIRE);
          else if (u === T.Road && d === T.Road) fillRectPx(px + 2, py, 2, S, COL_ROAD_TIRE);
          // Boca-de-lobo discreta junto à calçada
          if ((l === T.Sidewalk || r === T.Sidewalk) && ty % 16 === 0) {
            fillRectPx(px + (l === T.Sidewalk ? 0 : S - 1), py + 2, 1, 2, COL_ROAD_GRATE);
          }
        } else if (g >= 0.24 || isPoor) {
          if (hBase < 110) fillRectPx(px + (hBase % 4), py + ((hBase >> 3) % 4), 2, 2, COL_ROAD_OIL);
          if (isPoor && hBase > 130 && hBase < 165) fillRectPx(px + 1, py + 1, 4, 3, COL_ROAD_PATCH);
          if ((g > 0.4 || isPoor) && hBase > 165) fillRectPx(px + 1, py + (hBase % 4) + 1, 3, 1, COL_ROAD_CRACK);
          const gutterCol = isPoor ? COL_ROAD_MUD_GUTTER : COL_ROAD_GUTTER;
          if (l === T.Sidewalk || l === T.Dirt || l === T.Lot) fillRectPx(px, py, 1, S, gutterCol);
          if (r === T.Sidewalk || r === T.Dirt || r === T.Lot) fillRectPx(px + S - 1, py, 1, S, gutterCol);
          if (u === T.Sidewalk || u === T.Dirt || u === T.Lot) fillRectPx(px, py, S, 1, gutterCol);
          if (d === T.Sidewalk || d === T.Dirt || d === T.Lot) fillRectPx(px, py + S - 1, S, 1, gutterCol);
          if (g > 0.5 && hBase > 195 && (l === T.Sidewalk || r === T.Sidewalk)) {
            const lc = hBase > 230 ? COL_LITTER_WHITE : hBase > 212 ? COL_LITTER_BLUE : COL_LITTER_RUST;
            fillRectPx(px + (l === T.Sidewalk ? 1 : S - 2), py + 2, 1, 1, lc);
          }
        }

        // Acostamento branco em rodovias rurais (onde a pista faz borda com grama/areia)
        if (l === T.Grass || l === T.Sand) fillRectPx(px, py, 1, S, COL_ROAD_SHOULDER);
        if (r === T.Grass || r === T.Sand) fillRectPx(px + S - 1, py, 1, S, COL_ROAD_SHOULDER);
        if (u === T.Grass || u === T.Sand) fillRectPx(px, py, S, 1, COL_ROAD_SHOULDER);
        if (d === T.Grass || d === T.Sand) fillRectPx(px, py + S - 1, S, 1, COL_ROAD_SHOULDER);

        // Faixas de pedestre (zebra) nas aproximações urbanas com calçada
        const isSw = (tile: T) => tile === T.Sidewalk || tile === T.Plaza;
        const cwEW =
          l === T.Road &&
          r === T.Road &&
          ((isSw(u) && at(tx + 1, ty - 1) === T.Road) ||
            (isSw(d) && at(tx + 1, ty + 1) === T.Road) ||
            (isSw(u) && at(tx - 1, ty - 1) === T.Road) ||
            (isSw(d) && at(tx - 1, ty + 1) === T.Road));
        const cwNS =
          u === T.Road &&
          d === T.Road &&
          ((isSw(l) && at(tx - 1, ty + 1) === T.Road) ||
            (isSw(r) && at(tx + 1, ty + 1) === T.Road) ||
            (isSw(l) && at(tx - 1, ty - 1) === T.Road) ||
            (isSw(r) && at(tx + 1, ty - 1) === T.Road));
        if (cwEW && !isPoor) {
          fillRectPx(px + 1, py + 1, S - 2, 1, COL_ROAD_CROSSWALK);
          fillRectPx(px + 1, py + 3, S - 2, 1, COL_ROAD_CROSSWALK);
          fillRectPx(px + 1, py + 5, S - 2, 1, COL_ROAD_CROSSWALK);
        } else if (cwNS && !isPoor) {
          fillRectPx(px + 1, py + 1, 1, S - 2, COL_ROAD_CROSSWALK);
          fillRectPx(px + 3, py + 1, 1, S - 2, COL_ROAD_CROSSWALK);
          fillRectPx(px + 5, py + 1, 1, S - 2, COL_ROAD_CROSSWALK);
        }

        // Faixas amarelas junto ao canteiro ou no eixo de ruas/rodovias
        const yel = g > 0.55 ? COL_ROAD_YELLOW_DIM : COL_ROAD_YELLOW;
        if (l === T.Median) fillRectPx(px, py, 1, S, yel);
        if (r === T.Median) fillRectPx(px + S - 1, py, 1, S, yel);
        if (u === T.Median) fillRectPx(px, py, S, 1, yel);
        if (d === T.Median) fillRectPx(px, py + S - 1, S, 1, yel);
        if (l === T.Road && r === T.Road && at(tx - 2, ty) !== T.Road && at(tx + 2, ty) !== T.Road && ty % 2 === 0) {
          fillRectPx(px + 2, py + 1, 1, S - 2, yel);
        }
        if (u === T.Road && d === T.Road && at(tx, ty - 2) !== T.Road && at(tx, ty + 2) !== T.Road && tx % 2 === 0) {
          fillRectPx(px + 1, py + 2, S - 2, 1, yel);
        }
      }

      // Sombreamento topográfico sutil (hillshading NW) a partir de map.elevation
      if (elevArr && t !== T.Water && t !== T.Bridge) {
        const gx = (elevAtTile(tx + 1, ty) - elevAtTile(tx - 1, ty)) / (2 * TILE);
        const gz = (elevAtTile(tx, ty + 1) - elevAtTile(tx, ty - 1)) / (2 * TILE);
        const slopeDot = -gx * 0.65 - gz * 0.65;
        if (Math.abs(slopeDot) > 0.015) {
          const mul = Math.max(216, Math.min(296, Math.round((1 + slopeDot * 0.36) * 256)));
          for (let y = py; y < py + S; y++) {
            let idx = y * imgW + px;
            for (let x = 0; x < S; x++) {
              buf[idx] = shadeAbgr(buf[idx], mul);
              idx++;
            }
          }
        }
      }
    }
  }

  ctx.putImageData(imgData, 0, 0);

  // Suaviza e arredonda cantos ortogonais de calçada×asfalto no chão para combinar com os fillets 3D
  ctx.imageSmoothingEnabled = true;
  ctx.fillStyle = "#2b2f37";
  const isRd = (t: T) => t === T.Road || t === T.Bridge;
  for (let ly = 0; ly < th; ly++) {
    const ty = ty0 + ly;
    const py = ly * S;
    for (let lx = 0; lx < tw; lx++) {
      const tx = tx0 + lx;
      const t = at(tx, ty);
      if (t !== T.Sidewalk && t !== T.Plaza) continue;
      const px = lx * S;
      const l = at(tx - 1, ty);
      const r = at(tx + 1, ty);
      const u = at(tx, ty - 1);
      const d = at(tx, ty + 1);
      if (isRd(l) && isRd(u) && isRd(at(tx - 1, ty - 1))) {
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(px + S, py);
        ctx.arc(px + S, py + S, S, -Math.PI / 2, Math.PI, true);
        ctx.closePath();
        ctx.fill();
      }
      if (isRd(r) && isRd(u) && isRd(at(tx + 1, ty - 1))) {
        ctx.beginPath();
        ctx.moveTo(px + S, py);
        ctx.lineTo(px + S, py + S);
        ctx.arc(px, py + S, S, 0, -Math.PI / 2, true);
        ctx.closePath();
        ctx.fill();
      }
      if (isRd(r) && isRd(d) && isRd(at(tx + 1, ty + 1))) {
        ctx.beginPath();
        ctx.moveTo(px + S, py + S);
        ctx.lineTo(px, py + S);
        ctx.arc(px, py, S, Math.PI / 2, 0, true);
        ctx.closePath();
        ctx.fill();
      }
      if (isRd(l) && isRd(d) && isRd(at(tx - 1, ty + 1))) {
        ctx.beginPath();
        ctx.moveTo(px, py + S);
        ctx.lineTo(px, py);
        ctx.arc(px + S, py, S, Math.PI, Math.PI / 2, true);
        ctx.closePath();
        ctx.fill();
      }
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 16;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function buildGroundTexture(map: CityMap): THREE.CanvasTexture {
  return buildGroundChunkTexture(map, 0, 0, map.width, map.height);
}

const facadeCache = new Map<string, THREE.CanvasTexture>();

export function getFacadeTexture(style: BuildingStyle, wallColor: string): THREE.CanvasTexture {
  const key = `${style}:${wallColor}`;
  const cached = facadeCache.get(key);
  if (cached) return cached;

  const tex = createCanvasTex(64, 64, (ctx) => {
    ctx.fillStyle = wallColor;
    ctx.fillRect(0, 0, 64, 64);

    // Sombra de rodapé e beiral
    ctx.fillStyle = "rgba(0,0,0,0.18)";
    ctx.fillRect(0, 58, 64, 6);
    ctx.fillStyle = "rgba(255,255,255,0.14)";
    ctx.fillRect(0, 0, 64, 3);

    const drawWindow = (x: number, y: number, w: number, h: number, frame = "#59432f", glass = "#364f63") => {
      ctx.fillStyle = frame;
      ctx.fillRect(x, y, w, h);
      ctx.fillStyle = glass;
      ctx.fillRect(x + 1, y + 1, w - 2, h - 2);
      ctx.fillStyle = "#8ecae6";
      ctx.fillRect(x + 2, y + 2, 2, Math.max(2, h - 5));
    };

    if (style === "house") {
      drawWindow(8, 22, 14, 14);
      drawWindow(42, 22, 14, 14);
      // Porta de madeira
      ctx.fillStyle = "#6e4226";
      ctx.fillRect(26, 30, 12, 28);
      ctx.fillStyle = "#f2c94c";
      ctx.fillRect(35, 44, 2, 2);
    } else if (style === "apartment") {
      for (let row = 0; row < 3; row++) {
        for (let col = 0; col < 3; col++) {
          drawWindow(6 + col * 19, 8 + row * 17, 13, 11, "#6b7075", "#2d4052");
          // Ar-condicionado / parapeito
          ctx.fillStyle = "#cfd2d6";
          ctx.fillRect(6 + col * 19, 19 + row * 17, 13, 2);
        }
      }
    } else if (style === "tower") {
      // Torre corporativa limpa do Centro com pele de vidro
      ctx.fillStyle = "rgba(255,255,255,0.2)";
      ctx.fillRect(0, 0, 64, 4);
      for (let row = 0; row < 4; row++) {
        const y = 6 + row * 14;
        ctx.fillStyle = "#b0bec5";
        ctx.fillRect(2, y + 11, 60, 2);
        for (let col = 0; col < 4; col++) {
          drawWindow(5 + col * 14, y, 11, 10, "#455a64", "#3b6e8c");
        }
      }
    } else if (style === "industrial") {
      // Galpão metálico corrugado com portão de carga e marcas de uso
      for (let x = 0; x < 64; x += 4) {
        ctx.fillStyle = x % 8 === 0 ? "rgba(0,0,0,0.12)" : "rgba(255,255,255,0.08)";
        ctx.fillRect(x, 0, 2, 64);
      }
      ctx.fillStyle = "rgba(72, 52, 34, 0.35)";
      ctx.fillRect(0, 50, 64, 14);
      for (let col = 0; col < 4; col++) {
        drawWindow(6 + col * 14, 8, 10, 6, "#37474f", "#546e7a");
      }
      // Portão de rolo industrial
      ctx.fillStyle = "#2b3036";
      ctx.fillRect(14, 24, 36, 38);
      for (let y = 26; y < 60; y += 4) {
        ctx.fillStyle = "#484f57";
        ctx.fillRect(16, y, 32, 2);
      }
      ctx.fillStyle = "#e09f3e";
      ctx.fillRect(14, 22, 36, 2);
    } else if (style === "shop") {
      // Toldo listado (comércio brasileiro)
      for (let x = 0; x < 64; x += 8) {
        ctx.fillStyle = (x / 8) % 2 === 0 ? "#d62828" : "#fff4d9";
        ctx.fillRect(x, 24, 8, 8);
      }
      ctx.fillStyle = "rgba(0,0,0,0.22)";
      ctx.fillRect(0, 32, 64, 3);
      // Vitrine / porta de aço
      drawWindow(6, 37, 24, 21, "#3d3d3d", "#486581");
      drawWindow(36, 37, 20, 21, "#3d3d3d", "#263238");
      // Placa superior
      ctx.fillStyle = "#2b2d42";
      ctx.fillRect(8, 8, 48, 11);
      ctx.fillStyle = "#f9c80e";
      ctx.fillRect(11, 12, 28, 3);
    } else if (style === "hospital") {
      for (let col = 0; col < 3; col++) {
        drawWindow(6 + col * 19, 34, 13, 14, "#90a4ae", "#4fc3f7");
      }
      // Cruz vermelha
      ctx.fillStyle = "#d62828";
      ctx.fillRect(28, 6, 8, 22);
      ctx.fillRect(21, 13, 22, 8);
    } else if (style === "posto") {
      // Faixa verde e amarela Posto Cerrado
      ctx.fillStyle = "#2e7d32";
      ctx.fillRect(0, 0, 64, 18);
      ctx.fillStyle = "#f9c80e";
      ctx.fillRect(0, 14, 64, 4);
      drawWindow(10, 28, 20, 18, "#455a64", "#80deea");
      drawWindow(38, 28, 16, 28, "#455a64", "#37474f");
    } else if (style === "landmark") {
      // Colunata do Palácio Araguaia
      ctx.fillStyle = "#e0b238";
      ctx.fillRect(0, 0, 64, 5);
      for (let x = 2; x < 64; x += 12) {
        ctx.fillStyle = "#e5dfd2";
        ctx.fillRect(x, 6, 4, 52);
        if (x + 6 < 62) drawWindow(x + 5, 16, 6, 26, "#8c7a5b", "#3d5a73");
      }
    } else if (style === "feira") {
      for (let x = 0; x < 64; x += 16) {
        ctx.fillStyle = (x / 16) % 2 === 0 ? wallColor : "#fff8e7";
        ctx.fillRect(x, 0, 16, 20);
      }
      ctx.fillStyle = "#4d2c19";
      ctx.fillRect(4, 24, 56, 36);
      ctx.fillStyle = "#f4a261";
      ctx.fillRect(6, 40, 52, 8);
    } else if (style === "boutique") {
      // Fachada da loja de roupas Moda Cerrado (toldo roxo e dourado + vitrines iluminadas)
      ctx.fillStyle = "#4a148c";
      ctx.fillRect(6, 5, 52, 13);
      ctx.fillStyle = "#f9c80e";
      ctx.fillRect(10, 9, 44, 5);
      for (let x = 0; x < 64; x += 8) {
        ctx.fillStyle = (x / 8) % 2 === 0 ? "#7b1fa2" : "#f9c80e";
        ctx.fillRect(x, 22, 8, 9);
      }
      ctx.fillStyle = "rgba(0,0,0,0.25)";
      ctx.fillRect(0, 31, 64, 3);
      drawWindow(6, 36, 22, 22, "#4a148c", "#2c1b47");
      drawWindow(36, 36, 22, 22, "#4a148c", "#2c1b47");
      // Silhuetas de manequim na vitrine + porta central
      ctx.fillStyle = "#f3e5f5";
      ctx.fillRect(15, 42, 4, 10);
      ctx.fillRect(45, 42, 4, 10);
      ctx.fillStyle = "#f9c80e";
      ctx.fillRect(15, 46, 4, 4);
      ctx.fillRect(45, 46, 4, 4);
      ctx.fillStyle = "#311b92";
      ctx.fillRect(29, 36, 6, 24);
    } else if (style === "bar") {
      // Fachada acolhedora de Bar / Boteco brasileiro com tijolinho, toldo e letreiro neon
      ctx.fillStyle = "rgba(0,0,0,0.22)";
      ctx.fillRect(0, 34, 64, 24);
      for (let row = 0; row < 4; row++) {
        for (let col = 0; col < 8; col++) {
          ctx.fillStyle = (row + col) % 2 === 0 ? "rgba(180,83,9,0.28)" : "rgba(120,53,15,0.28)";
          ctx.fillRect(col * 8, 36 + row * 6, 7, 5);
        }
      }
      // Placa superior BAR / SINUCA
      ctx.fillStyle = "#18181b";
      ctx.fillRect(8, 5, 48, 13);
      ctx.fillStyle = "#f59e0b";
      ctx.fillRect(10, 7, 44, 9);
      ctx.fillStyle = "#14532d";
      ctx.fillRect(12, 9, 40, 5);
      // Toldo listrado âmbar e verde escuro
      for (let x = 0; x < 64; x += 8) {
        ctx.fillStyle = (x / 8) % 2 === 0 ? "#d97706" : "#14532d";
        ctx.fillRect(x, 21, 8, 9);
      }
      ctx.fillStyle = "rgba(0,0,0,0.28)";
      ctx.fillRect(0, 30, 64, 3);
      // Janelas aconchegantes e porta de madeira dupla
      drawWindow(6, 36, 17, 16, "#451a03", "#78350f");
      drawWindow(41, 36, 17, 16, "#451a03", "#78350f");
      ctx.fillStyle = "#451a03";
      ctx.fillRect(26, 34, 12, 26);
      ctx.fillStyle = "#f59e0b";
      ctx.fillRect(28, 38, 3, 8);
      ctx.fillRect(33, 38, 3, 8);
    }
  });
  facadeCache.set(key, tex);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

const facadeEmissiveCache = new Map<string, THREE.CanvasTexture>();

export function getFacadeEmissiveTexture(style: BuildingStyle, wallColor: string): THREE.CanvasTexture {
  const key = `${style}:${wallColor}`;
  const cached = facadeEmissiveCache.get(key);
  if (cached) return cached;

  let seedHash = 0;
  for (let i = 0; i < key.length; i++) {
    seedHash = ((seedHash * 31) + key.charCodeAt(i)) | 0;
  }
  const winLit = (idx: number, threshold = 0.62) => ((((seedHash ^ (idx * 2654435761)) >>> 0) % 100) / 100) < threshold;

  const tex = createCanvasTex(64, 64, (ctx) => {
    ctx.fillStyle = "#000000";
    ctx.fillRect(0, 0, 64, 64);

    const glowWin = (x: number, y: number, w: number, h: number, col: string) => {
      ctx.fillStyle = col;
      ctx.fillRect(x + 1, y + 1, Math.max(1, w - 2), Math.max(1, h - 2));
    };

    if (style === "house") {
      if (winLit(1, 0.72)) glowWin(8, 22, 14, 14, "#ffbf5e");
      if (winLit(2, 0.65)) glowWin(42, 22, 14, 14, "#ffcf7d");
    } else if (style === "apartment") {
      for (let row = 0; row < 3; row++) {
        for (let col = 0; col < 3; col++) {
          const i = row * 3 + col;
          if (!winLit(i, 0.58)) continue;
          const tint = i % 3 === 0 ? "#ffe6ad" : i % 3 === 1 ? "#ffd078" : "#ffc263";
          glowWin(6 + col * 19, 8 + row * 17, 13, 11, tint);
        }
      }
    } else if (style === "tower") {
      for (let row = 0; row < 4; row++) {
        const y = 6 + row * 14;
        for (let col = 0; col < 4; col++) {
          const i = row * 4 + col;
          if (!winLit(i, 0.68)) continue;
          const tint = (row + col) % 3 === 0 ? "#dff0ff" : (row + col) % 3 === 1 ? "#ffe8ba" : "#c7e4ff";
          glowWin(5 + col * 14, y, 11, 10, tint);
        }
      }
    } else if (style === "industrial") {
      for (let col = 0; col < 4; col++) {
        if (winLit(col, 0.6)) glowWin(6 + col * 14, 8, 10, 6, "#ffbe6b");
      }
    } else if (style === "shop") {
      ctx.fillStyle = "#ffe07d";
      ctx.fillRect(11, 12, 28, 3);
      glowWin(6, 37, 24, 21, "#ffe59c");
      if (winLit(5, 0.45)) glowWin(36, 37, 20, 21, "#ffca78");
    } else if (style === "hospital") {
      ctx.fillStyle = "#ff4238";
      ctx.fillRect(28, 6, 8, 22);
      ctx.fillRect(21, 13, 22, 8);
      for (let col = 0; col < 3; col++) {
        glowWin(6 + col * 19, 34, 13, 14, "#cbeeff");
      }
    } else if (style === "posto") {
      ctx.fillStyle = "#52d160";
      ctx.fillRect(0, 10, 64, 4);
      ctx.fillStyle = "#ffe066";
      ctx.fillRect(0, 14, 64, 4);
      glowWin(10, 28, 20, 18, "#fff2bd");
      glowWin(38, 28, 16, 28, "#bfe9f0");
    } else if (style === "landmark") {
      ctx.fillStyle = "#d9ad4a";
      ctx.fillRect(0, 1, 64, 3);
      for (let x = 2; x < 64; x += 12) {
        if (x + 6 < 62) glowWin(x + 5, 16, 6, 26, "#ffdf8e");
        ctx.fillStyle = "#6e5628";
        ctx.fillRect(x, 42, 4, 16);
      }
    } else if (style === "feira") {
      ctx.fillStyle = "#ffd37a";
      ctx.fillRect(6, 28, 52, 26);
    } else if (style === "boutique") {
      ctx.fillStyle = "#f9c80e";
      ctx.fillRect(10, 9, 44, 5);
      glowWin(6, 36, 22, 22, "#e08bf0");
      glowWin(36, 36, 22, 22, "#f9d66b");
    } else if (style === "bar") {
      ctx.fillStyle = "#fbbf24";
      ctx.fillRect(10, 7, 44, 9);
      ctx.fillStyle = "#22c55e";
      ctx.fillRect(14, 9, 36, 5);
      glowWin(6, 36, 17, 16, "#ffb74d");
      glowWin(41, 36, 17, 16, "#ffb74d");
      ctx.fillStyle = "#fbbf24";
      ctx.fillRect(28, 38, 3, 8);
      ctx.fillRect(33, 38, 3, 8);
    }
  });
  facadeEmissiveCache.set(key, tex);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

let lightPoolCache: THREE.CanvasTexture | null = null;

export function getLightPoolTexture(): THREE.CanvasTexture {
  if (lightPoolCache) return lightPoolCache;
  lightPoolCache = createSmoothCanvasTex(64, 64, (ctx) => {
    const grad = ctx.createRadialGradient(32, 32, 0, 32, 32, 31);
    grad.addColorStop(0.0, "rgba(255, 245, 220, 1.0)");
    grad.addColorStop(0.22, "rgba(255, 212, 140, 0.72)");
    grad.addColorStop(0.52, "rgba(255, 182, 92, 0.28)");
    grad.addColorStop(0.8, "rgba(255, 160, 64, 0.07)");
    grad.addColorStop(1.0, "rgba(0, 0, 0, 0.0)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 64, 64);
  });
  return lightPoolCache;
}

let lampHaloCache: THREE.CanvasTexture | null = null;

export function getLampHaloTexture(): THREE.CanvasTexture {
  if (lampHaloCache) return lampHaloCache;
  lampHaloCache = createSmoothCanvasTex(64, 64, (ctx) => {
    const grad = ctx.createRadialGradient(32, 32, 0, 32, 32, 30);
    grad.addColorStop(0.0, "rgba(255, 252, 232, 1.0)");
    grad.addColorStop(0.18, "rgba(255, 226, 150, 0.8)");
    grad.addColorStop(0.45, "rgba(255, 184, 78, 0.25)");
    grad.addColorStop(1.0, "rgba(0, 0, 0, 0.0)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 64, 64);
  });
  return lampHaloCache;
}

let headlightBeamCache: THREE.CanvasTexture | null = null;

export function getHeadlightBeamTexture(): THREE.CanvasTexture {
  if (headlightBeamCache) return headlightBeamCache;

  const smooth01 = (e0: number, e1: number, x: number) => {
    const t = Math.max(0, Math.min(1, (x - e0) / Math.max(1e-5, e1 - e0)));
    return t * t * (3 - 2 * t);
  };

  headlightBeamCache = createSmoothCanvasTex(128, 64, (ctx, w, h) => {
    const img = ctx.createImageData(w, h);
    const d = img.data;
    const halfH = (h - 1) * 0.5;

    for (let py = 0; py < h; py++) {
      const v = (py - halfH) / halfH; // -1..+1 lateral
      for (let px = 0; px < w; px++) {
        const u = px / (w - 1); // 0 = farol, 1 = ponta dianteira
        const halfW = 0.08 + u * 0.82;
        const nv = Math.abs(v) / halfW;
        if (nv >= 1) continue;

        const lat = Math.exp(-2.8 * nv * nv) * (1 - smooth01(0.42, 1.0, nv));
        const startFade = smooth01(0.0, 0.018, u);
        const endFade = Math.pow(1 - u, 1.65);
        const alpha = Math.max(0, Math.min(1, lat * startFade * endFade * 0.94));
        if (alpha <= 0.002) continue;

        const core = 1 - Math.min(1, u * 1.15);
        const o = (py * w + px) * 4;
        d[o] = 255;
        d[o + 1] = Math.round(234 + core * 18);
        d[o + 2] = Math.round(182 + core * 50);
        d[o + 3] = Math.round(alpha * 255);
      }
    }
    ctx.putImageData(img, 0, 0);
  });
  return headlightBeamCache;
}

let groundLitterCache: THREE.CanvasTexture | null = null;

export function getGroundLitterTexture(): THREE.CanvasTexture {
  if (groundLitterCache) return groundLitterCache;
  groundLitterCache = createCanvasTex(32, 32, (ctx) => {
    const scr = (x: number, y: number, w: number, h: number, c: string) => {
      ctx.fillStyle = c;
      ctx.fillRect(x, y, w, h);
    };
    // Manchinhas e papéis amassados no chão
    scr(4, 6, 7, 5, "#dcd5c4");
    scr(5, 7, 5, 2, "#8f8a80");
    scr(17, 4, 5, 4, "#f4efe4");
    scr(18, 5, 2, 2, "#4a6fa5");
    scr(9, 18, 8, 5, "#cbbba0");
    scr(11, 19, 4, 3, "#a87948");
    scr(22, 16, 4, 6, "#e6dfc9");
    scr(23, 18, 2, 2, "#c95b42");
    scr(14, 25, 6, 3, "#789bb3");
    scr(3, 22, 3, 3, "#f2e9d8");
    scr(24, 9, 4, 3, "#d6b05e");
  });
  return groundLitterCache;
}

const treeCache = new Map<TreeKind, THREE.CanvasTexture>();

export function getTreeTexture(kind: TreeKind): THREE.CanvasTexture {
  const cached = treeCache.get(kind);
  if (cached) return cached;

  const tex = createCanvasTex(32, 48, (ctx) => {
    const px = (x: number, y: number, w: number, h: number, c: string) => {
      ctx.fillStyle = c;
      ctx.fillRect(x, y, w, h);
    };
    const dot = (cx: number, cy: number, r: number, c: string) => {
      ctx.fillStyle = c;
      for (let y = -r; y <= r; y++) {
        for (let x = -r; x <= r; x++) {
          if (x * x + y * y <= r * r) ctx.fillRect(cx + x, cy + y, 1, 1);
        }
      }
    };

    if (kind === "ipe_amarelo" || kind === "ipe_roxo") {
      const dark = kind === "ipe_amarelo" ? "#c48a00" : "#5e1675";
      const mid = kind === "ipe_amarelo" ? "#f4b400" : "#9c27b0";
      const light = kind === "ipe_amarelo" ? "#ffe45e" : "#dc82f0";
      px(14, 24, 4, 24, "#5c3d28");
      px(11, 20, 3, 6, "#5c3d28");
      px(18, 19, 3, 6, "#5c3d28");
      dot(16, 15, 11, dark);
      dot(11, 16, 7, mid);
      dot(21, 15, 7, mid);
      dot(16, 10, 8, mid);
      dot(14, 9, 5, light);
      dot(20, 12, 4, light);
    } else if (kind === "cerrado") {
      // Tronco retorcido típico do cerrado
      px(14, 26, 4, 22, "#6a4a33");
      px(12, 22, 3, 6, "#6a4a33");
      px(17, 21, 3, 5, "#6a4a33");
      dot(16, 17, 10, "#436324");
      dot(10, 18, 6, "#5c8233");
      dot(21, 16, 6, "#5c8233");
      dot(15, 12, 6, "#7aa346");
    } else if (kind === "buriti") {
      // Palmeira alta com leque no topo
      px(15, 14, 3, 34, "#7d6346");
      px(14, 38, 5, 10, "#634c33");
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        for (let d = 2; d <= 12; d++) {
          const fx = Math.round(16 + Math.cos(a) * d);
          const fy = Math.round(13 + Math.sin(a) * d * 0.75 + d * 0.12);
          px(fx - 1, fy - 1, 2, 2, d > 8 ? "#69ab4e" : "#3a7a2d");
        }
      }
      dot(16, 12, 3, "#2a5e21");
    } else if (kind === "girassol") {
      px(15, 28, 2, 20, "#457a29");
      px(9, 32, 2, 16, "#457a29");
      px(21, 32, 2, 16, "#457a29");
      for (const [cx, cy] of [[16, 22], [10, 28], [22, 28]]) {
        dot(cx, cy, 4, "#f9c80e");
        dot(cx, cy, 2, "#4d2b12");
      }
    } else {
      // Capim dourado em touceira
      const blades = [-9, -6, -3, 0, 3, 6, 9];
      blades.forEach((b, i) => {
        const h = 14 + (i % 3) * 4;
        for (let k = 0; k < h; k++) {
          const x = Math.round(16 + (b * k) / h);
          const y = 47 - k;
          px(x, y, 2, 1, k > h - 5 ? "#ffe373" : k > 6 ? "#d9a726" : "#8f7529");
        }
      });
    }
  });
  treeCache.set(kind, tex);
  return tex;
}

const charSheetCache = new Map<string, THREE.CanvasTexture>();

export function getCharacterSheet(shirtColor: string, hostile: boolean): THREE.CanvasTexture {
  const key = `${shirtColor}:${hostile ? 1 : 0}`;
  const cached = charSheetCache.get(key);
  if (cached) return cached;

  const skin = hostile ? "#c68b59" : "#d89b6c";
  const hair = hostile ? "#222222" : "#2c1d11";
  const pants = hostile ? "#24272b" : "#274166";
  const outline = "#16100c";

  const tex = createCanvasTex(64, 128, (ctx) => {
    const px = (ox: number, oy: number, x: number, y: number, w: number, h: number, c: string) => {
      ctx.fillStyle = c;
      ctx.fillRect(ox + x, oy + y, w, h);
    };

    for (let row = 0; row < 4; row++) {
      for (let col = 0; col < 4; col++) {
        const ox = col * 16;
        const oy = row * 32;

        if (col === 3) {
          // Morto: caído de lado na base do quadro
          px(ox, oy, 1, 24, 14, 7, outline);
          px(ox, oy, 2, 25, 4, 5, skin);
          px(ox, oy, 6, 25, 5, 5, shirtColor);
          px(ox, oy, 11, 25, 3, 5, pants);
          continue;
        }

        const bob = col === 1 ? -1 : col === 2 ? 1 : 0;
        const legL = col === 1 ? 1 : col === 2 ? -1 : 0;
        const legR = -legL;

        // Contorno principal do corpo
        px(ox, oy, 4, 4 + bob, 8, 8, outline);
        px(ox, oy, 3, 12 + bob, 10, 10, outline);

        // Cabeça
        px(ox, oy, 5, 5 + bob, 6, 6, skin);
        px(ox, oy, 5, 4 + bob, 6, 3, hair);
        if (hostile) {
          // Bandana vermelha de capanga
          px(ox, oy, 5, 6 + bob, 6, 2, "#b3261e");
        }
        if (row === 0) {
          // Frente: olhos
          px(ox, oy, 6, 8 + bob, 1, 1, "#1a1a1a");
          px(ox, oy, 9, 8 + bob, 1, 1, "#1a1a1a");
        } else if (row === 1) {
          // Costas: cabelo cobre nuca
          px(ox, oy, 5, 6 + bob, 6, 4, hair);
        } else if (row === 2) {
          // Direita
          px(ox, oy, 9, 8 + bob, 1, 1, "#1a1a1a");
        } else {
          // Esquerda
          px(ox, oy, 6, 8 + bob, 1, 1, "#1a1a1a");
        }

        // Camisa e braços
        px(ox, oy, 4, 12 + bob, 8, 9, shirtColor);
        if (row === 2) px(ox, oy, 11, 15 + bob, 4, 2, "#2f3337");
        if (row === 3) px(ox, oy, 1, 15 + bob, 4, 2, "#2f3337");
        if (row === 0) px(ox, oy, 7, 16 + bob, 2, 3, "#2f3337");

        // Calça e botas
        px(ox, oy, 4, 21 + legL, 3, 9, pants);
        px(ox, oy, 9, 21 + legR, 3, 9, pants);
        px(ox, oy, 4, 29 + legL, 3, 2, "#1c1714");
        px(ox, oy, 9, 29 + legR, 3, 2, "#1c1714");
      }
    }
  });
  charSheetCache.set(key, tex);
  return tex;
}

export function setCharSpriteFrame(tex: THREE.Texture, dirRow: number, animCol: number) {
  tex.repeat.set(1 / 4, 1 / 4);
  tex.offset.set(animCol / 4, 1 - (dirRow + 1) / 4);
}

const nameTagCache = new Map<string, THREE.CanvasTexture>();

export function getNameTagTexture(name: string, color: string, hostile: boolean): THREE.CanvasTexture {
  const key = `${name}:${color}:${hostile ? 1 : 0}`;
  const cached = nameTagCache.get(key);
  if (cached) return cached;

  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 48;
  const ctx = canvas.getContext("2d")!;
  ctx.font = "bold 24px Rubik, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const textW = Math.min(230, Math.ceil(ctx.measureText(name).width) + 22);
  ctx.fillStyle = hostile ? "rgba(90, 12, 12, 0.72)" : "rgba(15, 10, 6, 0.72)";
  ctx.fillRect(128 - textW / 2, 8, textW, 32);
  ctx.strokeStyle = hostile ? "#e74c3c" : color;
  ctx.lineWidth = 2;
  ctx.strokeRect(128 - textW / 2, 8, textW, 32);
  ctx.fillStyle = "#ffffff";
  ctx.fillText(name, 128, 25, 218);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  nameTagCache.set(key, tex);
  return tex;
}
