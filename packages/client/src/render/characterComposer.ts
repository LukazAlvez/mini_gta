import * as THREE from "three";
import {
  appearanceKey,
  clamp,
  DEFAULT_APPEARANCE,
  sanitizeAppearance,
  SKIN_RAMPS,
  type CharacterAppearance,
  type ColorRamp4,
  type Rgb,
} from "@cc/shared";
import type { SpriteDir } from "./spriteSheet";

const FRAME_W = 64;
const FRAME_H = 64;
const COLS = 6;
const ROWS = 4;
const SHEET_W = FRAME_W * COLS; // 384
const SHEET_H = FRAME_H * ROWS; // 256
const MAX_CACHE_ENTRIES = 96;

const enum PixelRegion {
  Empty = 0,
  Outline = 1,
  Eye = 2,
  Skin = 3,
  Hair = 4,
  Top = 5,
  TopAccent = 6,
  Bottom = 7,
  Shoe = 8,
  Other = 9,
}

export interface PixelSheetBuffer {
  width: number;
  height: number;
  data: Uint8ClampedArray<ArrayBuffer>;
}

const OUTLINE_RGB: Rgb = [14, 10, 12];

function parseHexRgb(hex: string): Rgb {
  const clean = hex.trim().replace(/^#/, "");
  if (clean.length === 6) {
    const n = parseInt(clean, 16);
    if (!Number.isNaN(n)) return [(n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff];
  }
  return [220, 220, 220];
}

function mixRgb(a: Rgb, b: Rgb, t: number): Rgb {
  return [
    Math.round(a[0] + (b[0] - a[0]) * t),
    Math.round(a[1] + (b[1] - a[1]) * t),
    Math.round(a[2] + (b[2] - a[2]) * t),
  ];
}

function shadeRgb(a: Rgb, factor: number): Rgb {
  if (factor >= 0) return mixRgb(a, [255, 255, 255], factor);
  const k = Math.max(0, 1 + factor);
  return [Math.round(a[0] * k), Math.round(a[1] * k), Math.round(a[2] * k)];
}

/** Cria uma rampa de 4 tons [sombra escura, sombra, cor base, brilho] preservando dobras em cores escuras ou claras. */
export function makeColorRamp(hex: string): ColorRamp4 {
  const base = parseHexRgb(hex);
  const lum = (0.299 * base[0] + 0.587 * base[1] + 0.114 * base[2]) / 255;
  if (lum < 0.2) {
    const lifted: Rgb = mixRgb(base, [76, 80, 90], 0.24);
    const hi: Rgb = mixRgb(lifted, [255, 255, 255], 0.18);
    return [shadeRgb(lifted, -0.58), shadeRgb(lifted, -0.3), lifted, hi];
  }
  return [
    shadeRgb(base, -0.5),
    shadeRgb(base, -0.24),
    base,
    mixRgb(base, [255, 255, 255], lum > 0.85 ? 0.1 : 0.22),
  ];
}

function sampleRamp(ramp: ColorRamp4, lumNorm: number): Rgb {
  const t = clamp(lumNorm, 0, 1);
  if (t <= 0.34) return mixRgb(ramp[0], ramp[1], t / 0.34);
  if (t <= 0.68) return mixRgb(ramp[1], ramp[2], (t - 0.34) / 0.34);
  return mixRgb(ramp[2], ramp[3], (t - 0.68) / 0.32);
}

function lum01(r: number, g: number, b: number): number {
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}

function isWarmSkin(r: number, g: number, b: number): boolean {
  return r > g + 10 && g > b + 6 && r >= 108;
}

function createFramePainter(
  buf: Uint8ClampedArray<ArrayBuffer>,
  sheetW: number,
  cellX: number,
  cellY: number,
) {
  const inCell = (x: number, y: number) => x >= 0 && x < FRAME_W && y >= 0 && y < FRAME_H;
  const idxOf = (x: number, y: number) => ((cellY + y) * sheetW + cellX + x) * 4;

  const getA = (x: number, y: number) => (inCell(x, y) ? buf[idxOf(x, y) + 3] : 0);

  const set = (x: number, y: number, rgb: Rgb, a = 255) => {
    const ix = Math.round(x);
    const iy = Math.round(y);
    if (!inCell(ix, iy)) return;
    const idx = idxOf(ix, iy);
    buf[idx] = rgb[0];
    buf[idx + 1] = rgb[1];
    buf[idx + 2] = rgb[2];
    buf[idx + 3] = a;
  };

  const setIfEmpty = (x: number, y: number, rgb: Rgb) => {
    const ix = Math.round(x);
    const iy = Math.round(y);
    if (!inCell(ix, iy) || getA(ix, iy) >= 128) return;
    set(ix, iy, rgb, 255);
  };

  const outlineAdd = (x0: number, y0: number, x1: number, y1: number) => {
    const toOutline: Array<[number, number]> = [];
    for (let y = Math.max(0, y0); y <= Math.min(FRAME_H - 1, y1); y++) {
      for (let x = Math.max(0, x0); x <= Math.min(FRAME_W - 1, x1); x++) {
        if (getA(x, y) >= 128) continue;
        if (
          getA(x - 1, y) >= 128 ||
          getA(x + 1, y) >= 128 ||
          getA(x, y - 1) >= 128 ||
          getA(x, y + 1) >= 128
        ) {
          toOutline.push([x, y]);
        }
      }
    }
    for (const [ox, oy] of toOutline) set(ox, oy, OUTLINE_RGB);
  };

  const ellipse = (
    cx: number,
    cy: number,
    rx: number,
    ry: number,
    pick: (x: number, y: number, nx: number, ny: number) => Rgb,
    onlyEmpty = false,
  ) => {
    const x0 = Math.max(0, Math.floor(cx - rx));
    const x1 = Math.min(FRAME_W - 1, Math.ceil(cx + rx));
    const y0 = Math.max(0, Math.floor(cy - ry));
    const y1 = Math.min(FRAME_H - 1, Math.ceil(cy + ry));
    const irx = 1 / Math.max(0.5, rx);
    const iry = 1 / Math.max(0.5, ry);
    for (let y = y0; y <= y1; y++) {
      const ny = (y - cy) * iry;
      for (let x = x0; x <= x1; x++) {
        const nx = (x - cx) * irx;
        if (nx * nx + ny * ny > 1) continue;
        if (onlyEmpty && getA(x, y) >= 128) continue;
        set(x, y, pick(x, y, nx, ny));
      }
    }
  };

  return { inCell, idxOf, getA, set, setIfEmpty, outlineAdd, ellipse };
}

/**
 * Compõe um spritesheet completo 384x256 (6x4 de 64x64) a partir do molde base (`player.png` ou `player_armless.png`).
 * Função pura sobre `Uint8ClampedArray`, compatível com WebGL e testes unitários em Node.
 */
export function composeCharacterPixels(
  base: PixelSheetBuffer,
  appearance: CharacterAppearance,
): PixelSheetBuffer {
  const a = sanitizeAppearance(appearance);
  const w = base.width;
  const h = base.height;
  const out = new Uint8ClampedArray(base.data);
  const skinRamp = SKIN_RAMPS[a.skin];
  const hairRamp = makeColorRamp(a.hairColor);
  const topRamp = makeColorRamp(a.topColor);
  const accentRamp = makeColorRamp(a.topAccent);
  const bottomRamp = makeColorRamp(a.bottomColor);
  const shoeRamp = makeColorRamp(a.shoeColor);
  const accRamp = makeColorRamp(a.accessoryColor);

  const cols = Math.floor(w / FRAME_W);
  const rows = Math.floor(h / FRAME_H);

  for (let row = 0; row < rows; row++) {
    const cellY = row * FRAME_H;
    for (let col = 0; col < cols; col++) {
      const cellX = col * FRAME_W;
      const g = createFramePainter(out, w, cellX, cellY);

      // 1. Medir yTop, yBot e centro horizontal da cabeça do quadro
      let yTop = FRAME_H;
      let yBot = 0;
      for (let y = 0; y < FRAME_H; y++) {
        for (let x = 0; x < FRAME_W; x++) {
          if (out[g.idxOf(x, y) + 3] >= 128) {
            if (y < yTop) yTop = y;
            if (y > yBot) yBot = y;
          }
        }
      }
      if (yTop >= FRAME_H) continue;

      let cxSum = 0;
      let cxCount = 0;
      for (let y = yTop + 2; y <= Math.min(FRAME_H - 1, yTop + 16); y++) {
        for (let x = 0; x < FRAME_W; x++) {
          if (out[g.idxOf(x, y) + 3] >= 128) {
            cxSum += x;
            cxCount++;
          }
        }
      }
      const cx = cxCount > 0 ? Math.round(cxSum / cxCount) : 31;

      // 2. Pré-detectar pixels dos olhos (esclera + pupila adjacente) para preservar expressão intacta
      const isEye = new Uint8Array(FRAME_W * FRAME_H);
      if (row !== 1) {
        const eyeY0 = Math.max(0, yTop + 9);
        const eyeY1 = Math.min(FRAME_H - 1, yTop + 16);
        for (let y = eyeY0; y <= eyeY1; y++) {
          for (let x = 0; x < FRAME_W; x++) {
            const idx = g.idxOf(x, y);
            if (out[idx + 3] < 128) continue;
            const r = out[idx];
            const gr = out[idx + 1];
            const b = out[idx + 2];
            const max = Math.max(r, gr, b);
            const sat = max ? (max - Math.min(r, gr, b)) / max : 0;
            if (r > 180 && gr > 180 && b > 180 && sat < 0.28) {
              isEye[y * FRAME_W + x] = 1;
              for (let dx = -1; dx <= 1; dx++) {
                const nx = x + dx;
                if (nx < 0 || nx >= FRAME_W) continue;
                const nIdx = g.idxOf(nx, y);
                if (out[nIdx + 3] >= 128 && Math.max(out[nIdx], out[nIdx + 1], out[nIdx + 2]) < 90) {
                  isEye[y * FRAME_W + nx] = 1;
                }
              }
            }
          }
        }
      }

      // 3. Classificar cada pixel opaco em regiões anatômicas e aplicar recolorização por rampa
      const regions = new Uint8Array(FRAME_W * FRAME_H);
      const lums = new Float32Array(FRAME_W * FRAME_H);

      for (let y = 0; y < FRAME_H; y++) {
        const ry = y - yTop;
        for (let x = 0; x < FRAME_W; x++) {
          const idx = g.idxOf(x, y);
          if (out[idx + 3] < 128) {
            out[idx + 3] = 0;
            continue;
          }
          out[idx + 3] = 255;

          const r = out[idx];
          const gr = out[idx + 1];
          const b = out[idx + 2];
          const max = Math.max(r, gr, b);
          const min = Math.min(r, gr, b);
          const sat = max ? (max - min) / max : 0;
          const lum = lum01(r, gr, b);
          const cellKey = y * FRAME_W + x;
          lums[cellKey] = lum;

          let reg = PixelRegion.Other;
          const inHairBand =
            row === 1
              ? ry <= 19
              : row === 0
                ? ry <= 8 || (ry <= 11 && Math.abs(x - cx) >= 6)
                : ry <= 10 || (ry <= 14 && (row === 2 ? x <= cx - 2 : x >= cx + 2));
          if (isEye[cellKey]) {
            reg = PixelRegion.Eye;
          } else if (max <= 28 && sat <= 0.42) {
            reg = PixelRegion.Outline;
          } else if (
            inHairBand &&
            !isWarmSkin(r, gr, b) &&
            !(row === 1 && ry >= 16 && r > 125 && gr > 80) &&
            !(ry >= 8 && max > 155)
          ) {
            reg = PixelRegion.Hair;
          } else if (isWarmSkin(r, gr, b)) {
            reg = PixelRegion.Skin;
          } else if (gr > r + 10 && gr > b + 10 && ry >= 18 && ry <= 36) {
            reg = PixelRegion.TopAccent;
          } else if (y >= 52) {
            reg = PixelRegion.Shoe;
          } else if (y >= 34 && r < 118 && b - r >= 14) {
            reg = PixelRegion.Bottom;
          } else if (ry >= 18 && y <= 44 && (r >= 112 || sat <= 0.25)) {
            reg = PixelRegion.Top;
          } else if (y >= 34 && max < 95 && Math.abs(x - cx) <= 10) {
            reg = PixelRegion.Bottom;
          }

          regions[cellKey] = reg;

          // Aplicar paleta inicial
          if (reg === PixelRegion.Skin) {
            g.set(x, y, sampleRamp(skinRamp, (lum - 0.3) / 0.52));
          } else if (reg === PixelRegion.Hair) {
            g.set(x, y, sampleRamp(hairRamp, (lum - 0.1) / 0.3));
          } else if (reg === PixelRegion.Top) {
            g.set(x, y, sampleRamp(topRamp, (lum - 0.56) / 0.4));
          } else if (reg === PixelRegion.TopAccent) {
            g.set(x, y, sampleRamp(accentRamp, (lum - 0.3) / 0.5));
          } else if (reg === PixelRegion.Bottom) {
            g.set(x, y, sampleRamp(bottomRamp, (lum - 0.2) / 0.36));
          } else if (reg === PixelRegion.Shoe) {
            if (!(r > 195 && gr > 195 && b > 195 && sat < 0.18)) {
              g.set(x, y, sampleRamp(shoeRamp, (lum - 0.16) / 0.5));
            }
          }
        }
      }

      // 4. Estilo da parte de cima (camiseta / regata / camisa / jaqueta)
      if (a.topStyle === "regata") {
        for (let y = Math.max(0, yTop + 20); y <= Math.min(FRAME_H - 1, yTop + 34); y++) {
          const ry = y - yTop;
          for (let x = 0; x < FRAME_W; x++) {
            const reg = regions[y * FRAME_W + x];
            if (reg !== PixelRegion.Top && reg !== PixelRegion.TopAccent) continue;
            const dx = x - cx;
            const isBare =
              row <= 1
                ? Math.abs(dx) >= 6 || (ry <= 23 && Math.abs(dx) <= 2)
                : row === 2
                  ? ry >= 24 && dx >= -5 && dx <= 0
                  : ry >= 24 && dx >= 0 && dx <= 5;
            if (isBare) {
              const t = dx > 0 ? 0.48 : 0.7;
              g.set(x, y, sampleRamp(skinRamp, t));
              regions[y * FRAME_W + x] = PixelRegion.Skin;
            }
          }
        }
      } else if (a.topStyle === "camisa") {
        if (row === 0) {
          // Gola aberta + vista central com botões
          const colY = yTop + 21;
          for (let i = 0; i < 3; i++) {
            g.set(cx - 2 + i, colY + i, accentRamp[1]);
            g.set(cx + 2 - i, colY + i, accentRamp[2]);
          }
          for (let y = colY + 3; y <= Math.min(FRAME_H - 1, yTop + 36); y++) {
            if (regions[y * FRAME_W + cx] === PixelRegion.Top) {
              g.set(cx, y, y % 3 === 0 ? accentRamp[0] : topRamp[1]);
            }
          }
        } else if (row === 1) {
          for (let x = cx - 4; x <= cx + 4; x++) {
            const y = yTop + 21;
            if (g.inCell(x, y) && regions[y * FRAME_W + x] !== PixelRegion.Empty) {
              g.set(x, y, accentRamp[2]);
            }
          }
        }
      } else if (a.topStyle === "jaqueta") {
        // Estender mangas pelos braços mantendo mãos livres (ry >= 37)
        for (let y = Math.max(0, yTop + 24); y <= Math.min(FRAME_H - 1, yTop + 36); y++) {
          for (let x = 0; x < FRAME_W; x++) {
            const reg = regions[y * FRAME_W + x];
            if (reg === PixelRegion.Skin && (row > 0 || y >= yTop + 25)) {
              const sleeveShade = y <= yTop + 30 ? topRamp[2] : topRamp[1];
              g.set(x, y, sleeveShade);
              regions[y * FRAME_W + x] = PixelRegion.Top;
            }
          }
        }
        // Camiseta interna contrastante e zíper frontal na frente
        if (row === 0) {
          for (let y = yTop + 21; y <= Math.min(FRAME_H - 1, yTop + 37); y++) {
            for (let dx = -1; dx <= 1; dx++) {
              const x = cx + dx;
              if (regions[y * FRAME_W + x] === PixelRegion.Top || regions[y * FRAME_W + x] === PixelRegion.TopAccent) {
                g.set(x, y, dx === 0 ? accentRamp[3] : accentRamp[2]);
              }
            }
            for (const lx of [cx - 2, cx + 2]) {
              if (regions[y * FRAME_W + lx] === PixelRegion.Top) g.set(lx, y, topRamp[0]);
            }
          }
        }
      }

      // 5. Estilo da parte de baixo (bermuda / calça / saia)
      if (a.bottomStyle === "calca") {
        for (let y = Math.max(46, yTop + 42); y <= Math.min(54, yBot); y++) {
          for (let x = 0; x < FRAME_W; x++) {
            const reg = regions[y * FRAME_W + x];
            const isLegPixel =
              reg === PixelRegion.Skin ||
              (reg === PixelRegion.Other && y >= 47 && y <= 51 && Math.abs(x - cx) <= 8);
            if (!isLegPixel) continue;
            // Verificar se é canela abaixo da bermuda (não mão pendurada nas laterais)
            let underShorts = Math.abs(x - cx) <= 8;
            if (!underShorts) {
              for (let py = y - 1; py >= Math.max(0, y - 6); py--) {
                if (regions[py * FRAME_W + x] === PixelRegion.Bottom) {
                  underShorts = true;
                  break;
                }
              }
            }
            if (underShorts) {
              const norm = clamp((lums[y * FRAME_W + x] - 0.25) / 0.52, 0, 1);
              g.set(x, y, sampleRamp(bottomRamp, norm));
              regions[y * FRAME_W + x] = PixelRegion.Bottom;
            }
          }
        }
      } else if (a.bottomStyle === "saia") {
        const y0 = Math.max(0, yTop + 36);
        const y1 = Math.min(FRAME_H - 2, yTop + 46);
        for (let y = y0; y <= y1; y++) {
          let leftB = FRAME_W;
          let rightB = -1;
          for (let x = 0; x < FRAME_W; x++) {
            if (regions[y * FRAME_W + x] === PixelRegion.Bottom) {
              if (x < leftB) leftB = x;
              if (x > rightB) rightB = x;
            }
          }
          if (rightB > leftB && rightB - leftB <= 16) {
            const isHem = y === y1;
            for (let x = leftB; x <= rightB; x++) {
              if (regions[y * FRAME_W + x] !== PixelRegion.Empty && regions[y * FRAME_W + x] !== PixelRegion.Outline) {
                continue;
              }
              if (isHem) {
                g.set(x, y + 1, OUTLINE_RGB);
              }
              const pleat = (x - cx) % 3 === 0 ? 1 : 2;
              g.set(x, y, isHem ? bottomRamp[0] : bottomRamp[pleat]);
              regions[y * FRAME_W + x] = PixelRegion.Bottom;
            }
          }
        }
      }

      // 6. Estilo de calçado (tênis / chinelo / bota)
      if (a.shoeStyle === "chinelo") {
        for (let y = Math.max(52, yBot - 6); y <= yBot; y++) {
          for (let x = 0; x < FRAME_W; x++) {
            if (regions[y * FRAME_W + x] !== PixelRegion.Shoe) continue;
            if (y <= yBot - 3) {
              g.set(x, y, sampleRamp(skinRamp, 0.65));
            } else if (y === yBot - 2) {
              g.set(x, y, shoeRamp[3]);
            } else {
              g.set(x, y, shoeRamp[1]);
            }
          }
        }
      } else if (a.shoeStyle === "bota") {
        const bootTop = Math.max(48, yBot - 7);
        for (let y = bootTop; y <= yBot; y++) {
          for (let x = 0; x < FRAME_W; x++) {
            const reg = regions[y * FRAME_W + x];
            if (reg === PixelRegion.Shoe) {
              g.set(x, y, y >= yBot - 1 ? shoeRamp[0] : shoeRamp[2]);
            } else if ((reg === PixelRegion.Skin || reg === PixelRegion.Bottom) && Math.abs(x - cx) <= 9) {
              g.set(x, y, shoeRamp[1]);
            }
          }
        }
      }

      // 7. Estilo de cabelo (curto / careca / crespo / longo / coque / topete)
      if (a.hairStyle === "careca") {
        for (let y = Math.max(0, yTop); y <= Math.min(FRAME_H - 1, yTop + 19); y++) {
          for (let x = 0; x < FRAME_W; x++) {
            if (regions[y * FRAME_W + x] !== PixelRegion.Hair) continue;
            const norm = y <= yTop + 4 && Math.abs(x - (cx - 1)) <= 2 ? 0.92 : 0.62;
            g.set(x, y, sampleRamp(skinRamp, norm));
            regions[y * FRAME_W + x] = PixelRegion.Skin;
          }
        }
      } else if (a.hairStyle === "crespo") {
        const ax = row === 2 ? cx - 1 : row === 3 ? cx + 1 : cx;
        g.ellipse(ax, yTop + 4, 9.5, 6.2, (x, y, _nx, ny) => {
          const tex = ((x * 7 + y * 13) & 3) === 0 ? 3 : ny < -0.25 ? 2 : 1;
          return hairRamp[tex];
        }, true);
        // Preencher parte interna de cabelo também se row === 1
        if (row === 1) {
          g.ellipse(ax, yTop + 7, 8, 5, (x, y) => hairRamp[((x + y) & 1) ? 2 : 1], false);
        }
        g.outlineAdd(ax - 11, yTop - 3, ax + 11, yTop + 12);
      } else if (a.hairStyle === "longo") {
        const hxTop = yTop + 7;
        const hxBot = Math.min(FRAME_H - 2, yTop + 26);
        if (row === 0) {
          for (let y = hxTop; y <= hxBot; y++) {
            const taper = y > yTop + 20 ? 1 : 0;
            for (const side of [-1, 1]) {
              const bx = cx + side * (7 - taper);
              for (let dx = 0; dx <= 2; dx++) {
                const px = bx + side * dx;
                if (!g.inCell(px, y)) continue;
                const reg = regions[y * FRAME_W + px];
                if (reg === PixelRegion.Empty || reg === PixelRegion.Outline || (y > yTop + 14 && reg === PixelRegion.Hair)) {
                  const tone = (dx + y) % 4 === 0 ? hairRamp[3] : dx === 1 ? hairRamp[2] : hairRamp[1];
                  g.set(px, y, tone);
                }
              }
            }
          }
          g.outlineAdd(cx - 12, hxTop - 1, cx + 12, hxBot + 1);
        } else if (row === 1) {
          for (let y = hxTop; y <= hxBot; y++) {
            const halfW = y < yTop + 22 ? 8 : 7;
            for (let x = cx - halfW; x <= cx + halfW; x++) {
              const reg = regions[y * FRAME_W + x];
              if (y <= yTop + 22 || reg === PixelRegion.Empty || reg === PixelRegion.Outline) {
                const strand = Math.abs(x - cx) % 3 === 0 ? hairRamp[3] : (y + x) % 2 === 0 ? hairRamp[2] : hairRamp[1];
                g.set(x, y, strand);
              }
            }
          }
          g.outlineAdd(cx - 10, hxTop - 1, cx + 10, hxBot + 1);
        } else {
          const backSign = row === 2 ? -1 : 1;
          for (let y = hxTop; y <= hxBot; y++) {
            for (let d = 1; d <= 8; d++) {
              const px = cx + backSign * d;
              if (!g.inCell(px, y)) continue;
              const reg = regions[y * FRAME_W + px];
              if (reg === PixelRegion.Empty || reg === PixelRegion.Outline || (d >= 4 && reg === PixelRegion.Hair)) {
                g.set(px, y, (y + d) % 3 === 0 ? hairRamp[3] : d % 2 === 0 ? hairRamp[2] : hairRamp[1]);
              }
            }
          }
          g.outlineAdd(cx - 11, hxTop - 1, cx + 11, hxBot + 1);
        }
      } else if (a.hairStyle === "coque") {
        const bx = row === 2 ? cx - 6 : row === 3 ? cx + 6 : cx;
        const by = row <= 1 ? yTop - 1 : yTop + 1;
        g.ellipse(bx, by, 3.6, 3.2, (_x, _y, _nx, ny) => (ny < 0 ? hairRamp[3] : hairRamp[2]), false);
        for (let dx = -2; dx <= 2; dx++) {
          g.set(bx + dx, by + 2, accentRamp[2]);
        }
        g.outlineAdd(bx - 5, by - 5, bx + 5, by + 4);
      } else if (a.hairStyle === "topete") {
        // Laterais baixas + topete alto frontal
        for (let y = yTop + 5; y <= yTop + 10; y++) {
          for (let x = cx - 9; x <= cx + 9; x++) {
            if (!g.inCell(x, y)) continue;
            if (regions[y * FRAME_W + x] === PixelRegion.Hair && Math.abs(x - cx) >= 6) {
              g.set(x, y, sampleRamp(skinRamp, 0.55));
            }
          }
        }
        const tx = row === 2 ? cx + 3 : row === 3 ? cx - 3 : cx;
        g.ellipse(tx, yTop, 4.2, 3.2, (_x, _y, _nx, ny) => (ny < 0 ? hairRamp[3] : hairRamp[2]), false);
        g.outlineAdd(tx - 6, yTop - 4, tx + 6, yTop + 4);
      }

      // 8. Acessórios (boné / óculos / chapéu / bandana)
      if (a.accessory === "bone") {
        const capX = cx;
        const capY = yTop + 3;
        g.ellipse(capX, capY, 7.8, 4.4, (_x, _y, _nx, ny) => (ny < -0.2 ? accRamp[3] : accRamp[2]), false);
        if (row === 0) {
          for (let x = cx - 6; x <= cx + 6; x++) {
            g.set(x, yTop + 7, accRamp[1]);
            g.set(x, yTop + 8, accRamp[0]);
          }
        } else if (row === 1) {
          for (let x = cx - 2; x <= cx + 2; x++) g.set(x, yTop + 7, accRamp[0]);
        } else {
          const dir = row === 2 ? 1 : -1;
          for (let d = 3; d <= 10; d++) {
            g.set(cx + dir * d, yTop + 6, accRamp[1]);
            if (d <= 9) g.set(cx + dir * d, yTop + 7, accRamp[0]);
          }
        }
        g.outlineAdd(cx - 12, yTop - 3, cx + 12, yTop + 10);
      } else if (a.accessory === "oculos") {
        const gy = yTop + 11;
        if (row === 0) {
          for (let x = cx - 6; x <= cx + 6; x++) {
            const isBridge = Math.abs(x - cx) <= 1;
            if (isBridge) {
              g.set(x, gy, OUTLINE_RGB);
              continue;
            }
            g.set(x, gy, OUTLINE_RGB);
            g.set(x, gy + 1, x === cx - 5 || x === cx + 2 ? [255, 255, 255] : accRamp[1]);
            g.set(x, gy + 2, x === cx - 4 || x === cx + 3 ? [230, 244, 255] : accRamp[0]);
            g.set(x, gy + 3, OUTLINE_RGB);
          }
        } else if (row === 2 || row === 3) {
          const dir = row === 2 ? 1 : -1;
          for (let d = -2; d <= 6; d++) {
            const x = cx + dir * d;
            if (d < 2) {
              g.set(x, gy + 1, OUTLINE_RGB);
            } else {
              g.set(x, gy, OUTLINE_RGB);
              g.set(x, gy + 1, d === 4 ? [240, 250, 255] : accRamp[1]);
              g.set(x, gy + 2, accRamp[0]);
              g.set(x, gy + 3, OUTLINE_RGB);
            }
          }
        }
      } else if (a.accessory === "chapeu") {
        const rxBrim = row <= 1 ? 11.2 : 9.6;
        g.ellipse(cx, yTop + 4, rxBrim, 2.2, (_x, _y, _nx, ny) => (ny < 0 ? accRamp[2] : accRamp[1]), false);
        g.ellipse(cx, yTop + 1, 6.2, 3.6, (_x, _y, _nx, ny) => (ny < -0.2 ? accRamp[3] : accRamp[2]), false);
        for (let x = cx - 6; x <= cx + 6; x++) {
          g.set(x, yTop + 3, accRamp[0]);
        }
        g.outlineAdd(cx - 13, yTop - 4, cx + 13, yTop + 8);
      } else if (a.accessory === "bandana") {
        for (let y = yTop + 5; y <= yTop + 7; y++) {
          for (let x = cx - 7; x <= cx + 7; x++) {
            if (g.getA(x, y) >= 128 && regions[y * FRAME_W + x] !== PixelRegion.Outline) {
              g.set(x, y, y === yTop + 5 ? accRamp[2] : accRamp[1]);
            }
          }
        }
        if (row === 1) {
          g.set(cx, yTop + 6, accRamp[3]);
          for (let d = 1; d <= 3; d++) {
            g.set(cx - d, yTop + 6 + d, accRamp[1]);
            g.set(cx + d, yTop + 6 + d, accRamp[1]);
          }
        } else if (row === 2 || row === 3) {
          const back = row === 2 ? -1 : 1;
          for (let d = 6; d <= 10; d++) {
            g.set(cx + back * d, yTop + 6 + (d - 6 >= 2 ? 1 : 0), accRamp[1]);
            if (d >= 7) g.set(cx + back * d, yTop + 8, accRamp[0]);
          }
        }
        g.outlineAdd(cx - 12, yTop + 4, cx + 12, yTop + 11);
      }
    }
  }

  return { width: w, height: h, data: out };
}

/**
 * Remapeia pele da mão e manga da camisa nos overlays de arma (1x4 de 64x64)
 * preservando metal da arma e coronha de madeira.
 */
export function composeWeaponPixels(
  base: PixelSheetBuffer,
  appearance: CharacterAppearance,
): PixelSheetBuffer {
  const a = sanitizeAppearance(appearance);
  const out = new Uint8ClampedArray(base.data);
  const skinRamp = SKIN_RAMPS[a.skin];
  const topRamp = makeColorRamp(a.topColor);
  const accentRamp = makeColorRamp(a.topAccent);
  const sleeveless = a.topStyle === "regata";

  for (let i = 0; i < out.length; i += 4) {
    if (out[i + 3] < 128) {
      out[i + 3] = 0;
      continue;
    }
    out[i + 3] = 255;

    const r = out[i];
    const g = out[i + 1];
    const b = out[i + 2];
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const sat = max ? (max - min) / max : 0;
    const lum = lum01(r, g, b);

    let mapped: Rgb | null = null;
    if (r > g + 10 && g > b + 8 && r >= 130) {
      mapped = sampleRamp(skinRamp, (lum - 0.34) / 0.5);
    } else if (g > r + 10 && g > b + 10) {
      mapped = sampleRamp(sleeveless ? skinRamp : accentRamp, (lum - 0.3) / 0.5);
    } else if (r > 185 && g > 185 && b > 185 && sat < 0.25) {
      mapped = sampleRamp(sleeveless ? skinRamp : topRamp, (lum - 0.65) / 0.35);
    }

    if (mapped) {
      out[i] = mapped[0];
      out[i + 1] = mapped[1];
      out[i + 2] = mapped[2];
    }
  }

  return { width: base.width, height: base.height, data: out };
}

function makePixelDataTexture(buf: PixelSheetBuffer): THREE.DataTexture {
  const tex = new THREE.DataTexture(buf.data, buf.width, buf.height, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.flipY = true;
  tex.needsUpdate = true;
  return tex;
}

export interface ComposedCharacterTextures {
  withArms: THREE.DataTexture;
  armless: THREE.DataTexture;
}

/**
 * Gerenciador browser-side de spritesheets modulares em cache com LRU e prévia ao vivo.
 * Carrega os PNGs base (`/sprites/player.png`, `/sprites/player_armless.png` e armas) uma única vez.
 */
export class CharacterSpriteComposer {
  private pixelSources = new Map<string, PixelSheetBuffer>();
  private loadingSources = new Map<string, Promise<PixelSheetBuffer | null>>();
  private listeners: Array<() => void> = [];

  private charCache = new Map<string, ComposedCharacterTextures>();
  private weaponCache = new Map<string, THREE.DataTexture>();

  onReady(cb: () => void) {
    this.listeners.push(cb);
  }

  isReady(): boolean {
    return (
      this.pixelSources.has("/sprites/player.png") &&
      this.pixelSources.has("/sprites/player_armless.png")
    );
  }

  preload(urls: Iterable<string>) {
    for (const url of urls) void this.loadPngPixels(url);
  }

  private loadPngPixels(url: string): Promise<PixelSheetBuffer | null> {
    const cached = this.pixelSources.get(url);
    if (cached) return Promise.resolve(cached);
    const inflight = this.loadingSources.get(url);
    if (inflight) return inflight;

    const task = new Promise<PixelSheetBuffer | null>((resolve) => {
      const img = new Image();
      img.onload = () => {
        try {
          const canvas = document.createElement("canvas");
          canvas.width = img.width;
          canvas.height = img.height;
          const ctx = canvas.getContext("2d");
          if (!ctx) return resolve(null);
          ctx.drawImage(img, 0, 0);
          const imgData = ctx.getImageData(0, 0, img.width, img.height);
          const data = new Uint8ClampedArray(imgData.data.buffer.slice(0));
          const buf: PixelSheetBuffer = { width: img.width, height: img.height, data };
          this.pixelSources.set(url, buf);
          for (const cb of this.listeners) cb();
          resolve(buf);
        } catch {
          resolve(null);
        } finally {
          this.loadingSources.delete(url);
        }
      };
      img.onerror = () => {
        this.loadingSources.delete(url);
        resolve(null);
      };
      img.src = url;
    });

    this.loadingSources.set(url, task);
    return task;
  }

  getCharacterTextures(raw?: CharacterAppearance | null): ComposedCharacterTextures | null {
    const baseArms = this.pixelSources.get("/sprites/player.png");
    const baseArmless = this.pixelSources.get("/sprites/player_armless.png");
    if (!baseArms || !baseArmless) {
      this.preload(["/sprites/player.png", "/sprites/player_armless.png"]);
      return null;
    }

    const app = raw ? sanitizeAppearance(raw) : DEFAULT_APPEARANCE;
    const key = appearanceKey(app);
    const hit = this.charCache.get(key);
    if (hit) {
      // Atualizar posição LRU
      this.charCache.delete(key);
      this.charCache.set(key, hit);
      return hit;
    }

    const withArms = makePixelDataTexture(composeCharacterPixels(baseArms, app));
    const armless = makePixelDataTexture(composeCharacterPixels(baseArmless, app));
    const entry: ComposedCharacterTextures = { withArms, armless };
    this.charCache.set(key, entry);

    while (this.charCache.size > MAX_CACHE_ENTRIES) {
      const oldestKey = this.charCache.keys().next().value;
      if (!oldestKey) break;
      const oldest = this.charCache.get(oldestKey);
      this.charCache.delete(oldestKey);
      oldest?.withArms.dispose();
      oldest?.armless.dispose();
    }
    return entry;
  }

  getWeaponTexture(weaponImageUrl: string, raw?: CharacterAppearance | null): THREE.DataTexture | null {
    const base = this.pixelSources.get(weaponImageUrl);
    if (!base) {
      void this.loadPngPixels(weaponImageUrl);
      return null;
    }

    const app = raw ? sanitizeAppearance(raw) : DEFAULT_APPEARANCE;
    const key = `${weaponImageUrl}|${app.skin}|${app.topStyle}|${app.topColor}|${app.topAccent}`;
    const hit = this.weaponCache.get(key);
    if (hit) {
      this.weaponCache.delete(key);
      this.weaponCache.set(key, hit);
      return hit;
    }

    const tex = makePixelDataTexture(composeWeaponPixels(base, app));
    this.weaponCache.set(key, tex);
    while (this.weaponCache.size > MAX_CACHE_ENTRIES) {
      const oldestKey = this.weaponCache.keys().next().value;
      if (!oldestKey) break;
      const oldest = this.weaponCache.get(oldestKey);
      this.weaponCache.delete(oldestKey);
      oldest?.dispose();
    }
    return tex;
  }

  /** Renderiza um quadro ampliado nítido em um `<canvas>` para a interface de customização. */
  renderPreviewFrame(
    targetCanvas: HTMLCanvasElement,
    appearance: CharacterAppearance,
    dir: SpriteDir,
    col: number,
  ) {
    const ctx = targetCanvas.getContext("2d");
    if (!ctx) return;
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, targetCanvas.width, targetCanvas.height);

    const base = this.pixelSources.get("/sprites/player.png");
    if (!base) {
      void this.loadPngPixels("/sprites/player.png");
      return;
    }

    const composed = composeCharacterPixels(base, appearance);
    const rowMap: Record<SpriteDir, number> = { south: 0, north: 1, east: 2, west: 3 };
    const row = rowMap[dir] ?? 0;
    const safeCol = ((col % COLS) + COLS) % COLS;

    const frameCanvas = document.createElement("canvas");
    frameCanvas.width = FRAME_W;
    frameCanvas.height = FRAME_H;
    const fctx = frameCanvas.getContext("2d");
    if (!fctx) return;

    const frameImg = fctx.createImageData(FRAME_W, FRAME_H);
    const sx0 = safeCol * FRAME_W;
    const sy0 = row * FRAME_H;
    for (let y = 0; y < FRAME_H; y++) {
      const srcOff = ((sy0 + y) * SHEET_W + sx0) * 4;
      const dstOff = y * FRAME_W * 4;
      frameImg.data.set(composed.data.subarray(srcOff, srcOff + FRAME_W * 4), dstOff);
    }
    fctx.putImageData(frameImg, 0, 0);
    ctx.drawImage(frameCanvas, 0, 0, targetCanvas.width, targetCanvas.height);
  }
}
