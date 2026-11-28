import * as THREE from "three";
import type { VehicleDef } from "@cc/shared";
import {
  disposeOwnedMaterials,
  registerStackMaterial,
  setVehicleWrecked,
  type VehicleVisual,
  type VehicleWheelRig,
} from "./parts";
import {
  buildVoxelVolumeGeometry,
  createVoxelEmissiveMaterial,
} from "../voxelEngine";
import { createRoundedWheel, type VehicleWheelSpec } from "./wheels";
import { applyCloudShadowShader } from "../cloudShadows";

export type ColorInput = number | string;

export interface VehiclePalette {
  body: number;
  bodyLight: number;
  bodyMid: number;
  bodyDark: number;
  bodyOutline: number;
  tire: number;
  tireDark: number;
  rim: number;
  rimDark: number;
  bumper: number;
  bumperLight: number;
  bumperDark: number;
  glass: number;
  glassLight: number;
  glassDark: number;
  chrome: number;
  chromeDark: number;
  interior: number;
  seat: number;
  headlight: number;
  headlightGlow: number;
  blinker: number;
  taillight: number;
  taillightGlow: number;
  plateWhite: number;
  plateBlue: number;
}

export interface SpriteStackBlueprint {
  key: string;
  frameW: number;
  frameH: number;
  slices: number;
  worldLen: number;
  worldWid: number;
  worldHeight: number;
  subSlices?: number;
  yBase?: number;
  wheels?: VehicleWheelSpec[];
  drawSlice: (
    g: SlicePainter,
    slice: number,
    totalSlices: number,
    pal: VehiclePalette,
    variant: number,
  ) => void;
  postBuild?: (vis: VehicleVisual, pal: VehiclePalette, variant: number) => void;
}

export interface SpriteStackMeta {
  image: string;
  emissiveImage?: string;
  slices: number;
  frameWidth: number;
  frameHeight: number;
  subSlices?: number;
  worldScaleX?: number;
  worldScaleZ?: number;
  worldHeight?: number;
}

export interface LoadedSpriteStack {
  url: string;
  meta: SpriteStackMeta;
  colorTex: THREE.Texture;
  emissiveTex: THREE.Texture | null;
}

interface CachedStackAsset {
  solidGeo: THREE.BufferGeometry;
  emissiveGeo: THREE.BufferGeometry | null;
  colorData: Uint8ClampedArray<ArrayBuffer>;
  emissiveData: Uint8ClampedArray<ArrayBuffer>;
  frameW: number;
  frameH: number;
  slices: number;
}

const stackCache = new Map<string, CachedStackAsset>();
const paletteCache = new Map<string, VehiclePalette>();

let shadowTexture: THREE.DataTexture | null = null;
let shadowMaterial: THREE.MeshBasicMaterial | null = null;
const shadowUnitGeo = new THREE.PlaneGeometry(1, 1);
shadowUnitGeo.rotateX(-Math.PI / 2);

function parseColorRgb(color: ColorInput): [number, number, number] {
  if (typeof color === "number") {
    return [(color >> 16) & 0xff, (color >> 8) & 0xff, color & 0xff];
  }
  const clean = color.trim().replace(/^#/, "");
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16);
    const g = parseInt(clean[1] + clean[1], 16);
    const b = parseInt(clean[2] + clean[2], 16);
    if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) return [r, g, b];
  } else if (clean.length >= 6) {
    const n = parseInt(clean.slice(0, 6), 16);
    if (!Number.isNaN(n)) return [(n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff];
  }
  return [204, 204, 204];
}

function rgbToInt(r: number, g: number, b: number): number {
  const cr = Math.max(0, Math.min(255, Math.round(r)));
  const cg = Math.max(0, Math.min(255, Math.round(g)));
  const cb = Math.max(0, Math.min(255, Math.round(b)));
  return (cr << 16) | (cg << 8) | cb;
}

function shadeColor(rgb: [number, number, number], factor: number): number {
  if (factor >= 0) {
    return rgbToInt(
      rgb[0] + (255 - rgb[0]) * factor,
      rgb[1] + (255 - rgb[1]) * factor,
      rgb[2] + (255 - rgb[2]) * factor,
    );
  }
  const k = Math.max(0, 1 + factor);
  return rgbToInt(rgb[0] * k, rgb[1] * k, rgb[2] * k);
}

/** Constrói paleta de pixel-art com realces, sombras e contorno a partir da cor do veículo. */
export function buildVehiclePalette(hex: string): VehiclePalette {
  const cached = paletteCache.get(hex);
  if (cached) return cached;

  const base = parseColorRgb(hex);
  const pal: VehiclePalette = {
    body: rgbToInt(base[0], base[1], base[2]),
    bodyLight: shadeColor(base, 0.18),
    bodyMid: shadeColor(base, -0.1),
    bodyDark: shadeColor(base, -0.28),
    bodyOutline: shadeColor(base, -0.46),
    tire: 0x1e2024,
    tireDark: 0x111215,
    rim: 0xcbd1d8,
    rimDark: 0x89919b,
    bumper: 0x26272c,
    bumperLight: 0x3b3d44,
    bumperDark: 0x17181b,
    glass: 0x264157,
    glassLight: 0x6ea8c9,
    glassDark: 0x172735,
    chrome: 0xe3e8ee,
    chromeDark: 0x9aa3ad,
    interior: 0x33353b,
    seat: 0x4b4640,
    headlight: 0xfff5c0,
    headlightGlow: 0xffe484,
    blinker: 0xf39c12,
    taillight: 0xd93025,
    taillightGlow: 0xb52016,
    plateWhite: 0xf4f5f7,
    plateBlue: 0x1446a0,
  };
  paletteCache.set(hex, pal);
  return pal;
}

/** Cria DataTexture pixel-art consistente com UVs de PNG (flipY = true, NearestFilter). */
export function createPixelDataTexture(data: Uint8ClampedArray<ArrayBuffer>, w: number, h: number): THREE.DataTexture {
  const tex = new THREE.DataTexture(data, w, h, THREE.RGBAFormat, THREE.UnsignedByteType);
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

/** Pincel de pixel-art para uma fatia `s` dentro do atlas horizontal `(frameW * slices) x frameH`. */
export class SlicePainter {
  private readonly texW: number;
  private readonly xOff: number;

  constructor(
    private readonly colorData: Uint8ClampedArray<ArrayBuffer>,
    private readonly emissiveData: Uint8ClampedArray<ArrayBuffer>,
    public readonly frameW: number,
    public readonly frameH: number,
    slices: number,
    sliceIndex: number,
  ) {
    this.texW = frameW * slices;
    this.xOff = sliceIndex * frameW;
  }

  px(x: number, y: number, color: ColorInput) {
    const ix = Math.round(x);
    const iy = Math.round(y);
    if (ix < 0 || ix >= this.frameW || iy < 0 || iy >= this.frameH) return;
    const [r, g, b] = parseColorRgb(color);
    const idx = (iy * this.texW + this.xOff + ix) * 4;
    this.colorData[idx] = r;
    this.colorData[idx + 1] = g;
    this.colorData[idx + 2] = b;
    this.colorData[idx + 3] = 255;

    // Sobrescrita não-emissiva limpa brilho residual na mesma coordenada
    this.emissiveData[idx] = 0;
    this.emissiveData[idx + 1] = 0;
    this.emissiveData[idx + 2] = 0;
    this.emissiveData[idx + 3] = 0;
  }

  clearPx(x: number, y: number) {
    const ix = Math.round(x);
    const iy = Math.round(y);
    if (ix < 0 || ix >= this.frameW || iy < 0 || iy >= this.frameH) return;
    const idx = (iy * this.texW + this.xOff + ix) * 4;
    this.colorData[idx] = 0;
    this.colorData[idx + 1] = 0;
    this.colorData[idx + 2] = 0;
    this.colorData[idx + 3] = 0;
    this.emissiveData[idx] = 0;
    this.emissiveData[idx + 1] = 0;
    this.emissiveData[idx + 2] = 0;
    this.emissiveData[idx + 3] = 0;
  }

  rect(x: number, y: number, w: number, h: number, color: ColorInput) {
    const x0 = Math.round(x);
    const y0 = Math.round(y);
    const x1 = x0 + Math.round(w);
    const y1 = y0 + Math.round(h);
    for (let iy = y0; iy < y1; iy++) {
      for (let ix = x0; ix < x1; ix++) {
        this.px(ix, iy, color);
      }
    }
  }

  symRect(x: number, w: number, offsetFromCenter: number, thickness: number, color: ColorInput) {
    if (thickness <= 0) return;
    const topBase = Math.floor(this.frameH / 2);
    const botBase = Math.ceil(this.frameH / 2);
    const topY = topBase - offsetFromCenter - thickness;
    const botY = botBase + offsetFromCenter;
    this.rect(x, topY, w, thickness, color);
    this.rect(x, botY, w, thickness, color);
  }

  roundedRect(x: number, y: number, w: number, h: number, cut: number, color: ColorInput) {
    const x0 = Math.round(x);
    const y0 = Math.round(y);
    const iw = Math.round(w);
    const ih = Math.round(h);
    if (iw <= 0 || ih <= 0) return;
    for (let iy = y0; iy < y0 + ih; iy++) {
      const dy = Math.min(iy - y0, y0 + ih - 1 - iy);
      for (let ix = x0; ix < x0 + iw; ix++) {
        const dx = Math.min(ix - x0, x0 + iw - 1 - ix);
        if (dx + dy < cut) continue;
        this.px(ix, iy, color);
      }
    }
  }

  borderedRoundedRect(
    x: number,
    y: number,
    w: number,
    h: number,
    cut: number,
    fillColor: ColorInput,
    borderColor: ColorInput,
  ) {
    this.roundedRect(x, y, w, h, cut, borderColor);
    if (w > 2 && h > 2) {
      this.roundedRect(x + 1, y + 1, w - 2, h - 2, Math.max(0, cut - 1), fillColor);
    }
  }

  ellipse(cx: number, cy: number, rx: number, ry: number, color: ColorInput) {
    const xMin = Math.floor(cx - rx);
    const xMax = Math.ceil(cx + rx);
    const yMin = Math.floor(cy - ry);
    const yMax = Math.ceil(cy + ry);
    const invRx = 1 / Math.max(0.5, rx);
    const invRy = 1 / Math.max(0.5, ry);
    for (let iy = yMin; iy <= yMax; iy++) {
      const ny = (iy - cy) * invRy;
      for (let ix = xMin; ix <= xMax; ix++) {
        const nx = (ix - cx) * invRx;
        if (nx * nx + ny * ny <= 1.0) {
          this.px(ix, iy, color);
        }
      }
    }
  }

  borderedEllipse(cx: number, cy: number, rx: number, ry: number, fillColor: ColorInput, borderColor: ColorInput) {
    this.ellipse(cx, cy, rx, ry, borderColor);
    if (rx > 1 && ry > 1) {
      this.ellipse(cx, cy, rx - 1, ry - 1, fillColor);
    }
  }

  emissiveRect(x: number, y: number, w: number, h: number, color: ColorInput, glowColor: ColorInput = color) {
    const x0 = Math.round(x);
    const y0 = Math.round(y);
    const x1 = x0 + Math.round(w);
    const y1 = y0 + Math.round(h);
    const [cr, cg, cb] = parseColorRgb(color);
    const [gr, gg, gb] = parseColorRgb(glowColor);
    for (let iy = y0; iy < y1; iy++) {
      if (iy < 0 || iy >= this.frameH) continue;
      for (let ix = x0; ix < x1; ix++) {
        if (ix < 0 || ix >= this.frameW) continue;
        const idx = (iy * this.texW + this.xOff + ix) * 4;
        this.colorData[idx] = cr;
        this.colorData[idx + 1] = cg;
        this.colorData[idx + 2] = cb;
        this.colorData[idx + 3] = 255;
        this.emissiveData[idx] = gr;
        this.emissiveData[idx + 1] = gg;
        this.emissiveData[idx + 2] = gb;
        this.emissiveData[idx + 3] = 255;
      }
    }
  }

  emissiveSymRect(
    x: number,
    w: number,
    offsetFromCenter: number,
    thickness: number,
    color: ColorInput,
    glowColor: ColorInput = color,
  ) {
    if (thickness <= 0) return;
    const topBase = Math.floor(this.frameH / 2);
    const botBase = Math.ceil(this.frameH / 2);
    const topY = topBase - offsetFromCenter - thickness;
    const botY = botBase + offsetFromCenter;
    this.emissiveRect(x, topY, w, thickness, color, glowColor);
    this.emissiveRect(x, botY, w, thickness, color, glowColor);
  }
}

/** Gera malha única mesclada com todas as camadas horizontais (+X = frente, +Y = cima). */
export function buildStackGeometry(
  worldLen: number,
  worldWid: number,
  worldHeight: number,
  slices: number,
  frameW: number,
  subSlices = 3,
  yBase = 0.03,
): THREE.BufferGeometry {
  const safeSlices = Math.max(1, Math.floor(slices));
  const safeSub = Math.max(1, Math.floor(subSlices));
  const totalQuads = safeSlices * safeSub;

  const positions = new Float32Array(totalQuads * 4 * 3);
  const normals = new Float32Array(totalQuads * 4 * 3);
  const uvs = new Float32Array(totalQuads * 4 * 2);
  const colors = new Float32Array(totalQuads * 4 * 3);
  const indices = new Uint16Array(totalQuads * 6);

  const halfL = worldLen * 0.5;
  const halfW = worldWid * 0.5;
  const inset = 0.05 / Math.max(1, frameW);

  for (let q = 0; q < totalQuads; q++) {
    const slice = Math.floor(q / safeSub);
    const u0 = (slice + inset) / safeSlices;
    const u1 = (slice + 1 - inset) / safeSlices;
    const t = totalQuads > 1 ? q / (totalQuads - 1) : 1;
    const y = yBase + t * worldHeight;
    const shade = 0.76 + 0.28 * Math.pow(t, 0.75);

    const vBase = q * 4;
    const pOff = vBase * 3;
    // v0: rear-left (-L/2, y, -W/2) -> UV (u0, 1)
    positions[pOff] = -halfL;
    positions[pOff + 1] = y;
    positions[pOff + 2] = -halfW;
    // v1: front-left (+L/2, y, -W/2) -> UV (u1, 1)
    positions[pOff + 3] = halfL;
    positions[pOff + 4] = y;
    positions[pOff + 5] = -halfW;
    // v2: rear-right (-L/2, y, +W/2) -> UV (u0, 0)
    positions[pOff + 6] = -halfL;
    positions[pOff + 7] = y;
    positions[pOff + 8] = halfW;
    // v3: front-right (+L/2, y, +W/2) -> UV (u1, 0)
    positions[pOff + 9] = halfL;
    positions[pOff + 10] = y;
    positions[pOff + 11] = halfW;

    for (let k = 0; k < 4; k++) {
      const nOff = pOff + k * 3;
      normals[nOff] = 0;
      normals[nOff + 1] = 1;
      normals[nOff + 2] = 0;
      colors[nOff] = shade;
      colors[nOff + 1] = shade;
      colors[nOff + 2] = shade;
    }

    const uvOff = vBase * 2;
    uvs[uvOff] = u0;
    uvs[uvOff + 1] = 1;
    uvs[uvOff + 2] = u1;
    uvs[uvOff + 3] = 1;
    uvs[uvOff + 4] = u0;
    uvs[uvOff + 5] = 0;
    uvs[uvOff + 6] = u1;
    uvs[uvOff + 7] = 0;

    const iOff = q * 6;
    indices[iOff] = vBase;
    indices[iOff + 1] = vBase + 2;
    indices[iOff + 2] = vBase + 1;
    indices[iOff + 3] = vBase + 1;
    indices[iOff + 4] = vBase + 2;
    indices[iOff + 5] = vBase + 3;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geo.setAttribute("normal", new THREE.BufferAttribute(normals, 3));
  geo.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  geo.setIndex(new THREE.BufferAttribute(indices, 1));
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  return geo;
}

function getContactShadowMaterial(): THREE.MeshBasicMaterial {
  if (shadowMaterial) return shadowMaterial;
  const w = 32;
  const h = 16;
  const data = new Uint8ClampedArray(w * h * 4);
  for (let py = 0; py < h; py++) {
    const ny = (py + 0.5 - h * 0.5) / (h * 0.44);
    for (let px = 0; px < w; px++) {
      const nx = (px + 0.5 - w * 0.5) / (w * 0.46);
      const d = Math.hypot(nx, ny);
      const a = d >= 1 ? 0 : Math.pow(1 - d, 1.55) * 255;
      const idx = (py * w + px) * 4;
      data[idx] = 8;
      data[idx + 1] = 8;
      data[idx + 2] = 10;
      data[idx + 3] = Math.round(a);
    }
  }
  shadowTexture = new THREE.DataTexture(data, w, h, THREE.RGBAFormat, THREE.UnsignedByteType);
  shadowTexture.magFilter = THREE.LinearFilter;
  shadowTexture.minFilter = THREE.LinearFilter;
  shadowTexture.generateMipmaps = false;
  shadowTexture.needsUpdate = true;

  shadowMaterial = new THREE.MeshBasicMaterial({
    map: shadowTexture,
    transparent: true,
    opacity: 0.44,
    depthWrite: false,
  });
  return shadowMaterial;
}

function createContactShadowMesh(def: VehicleDef): THREE.Mesh {
  const m = new THREE.Mesh(shadowUnitGeo, getContactShadowMaterial());
  m.scale.set(def.length * 1.08, 1, def.width * 1.12);
  m.position.y = 0.022;
  m.castShadow = false;
  m.receiveShadow = false;
  return m;
}

function carveWheelArches(
  colorData: Uint8ClampedArray,
  emissiveData: Uint8ClampedArray,
  blueprint: SpriteStackBlueprint,
) {
  const specs = blueprint.wheels;
  if (!specs || specs.length === 0) return;

  const { frameW, frameH, slices, worldLen, worldWid, worldHeight, yBase = 0.03 } = blueprint;
  const texW = frameW * slices;
  const vx = worldLen / Math.max(1, frameW);
  const vy = worldHeight / Math.max(1, slices);
  const vz = worldWid / Math.max(1, frameH);
  const halfL = worldLen * 0.5;
  const halfW = worldWid * 0.5;

  for (const spec of specs) {
    if (spec.sideOffset <= 0 || spec.carveArch === false) continue;
    const radius = spec.radiusPx * vx;
    const archR = radius + Math.max(0.045, vx * 0.6);
    const axW = -halfL + spec.axleX * vx;
    const ayW = radius;
    const tireHalfW = (spec.widthPx * vz) * 0.5;
    const innerWallZ = Math.max(0.18, spec.sideOffset * vz - tireHalfW - 0.03);

    for (let iy = 0; iy < slices; iy++) {
      const py = yBase + (iy + 0.5) * vy;
      if (py - ayW >= archR) continue;
      const xOff = iy * frameW;
      for (let ix = 0; ix < frameW; ix++) {
        const px = -halfL + (ix + 0.5) * vx;
        if (Math.hypot(px - axW, py - ayW) >= archR) continue;
        for (let iz = 0; iz < frameH; iz++) {
          const absZ = Math.abs(-halfW + (iz + 0.5) * vz);
          const idx = (iz * texW + xOff + ix) * 4;
          if (absZ >= innerWallZ) {
            colorData[idx] = 0;
            colorData[idx + 1] = 0;
            colorData[idx + 2] = 0;
            colorData[idx + 3] = 0;
            emissiveData[idx] = 0;
            emissiveData[idx + 1] = 0;
            emissiveData[idx + 2] = 0;
            emissiveData[idx + 3] = 0;
          } else if (
            absZ >= innerWallZ - vz * 1.35 &&
            colorData[idx + 3] >= 128 &&
            emissiveData[idx + 3] < 128
          ) {
            colorData[idx] = 22;
            colorData[idx + 1] = 24;
            colorData[idx + 2] = 28;
          }
        }
      }
    }
  }
}

function getOrBuildStackAsset(
  color: string,
  variant: number,
  blueprint: SpriteStackBlueprint,
): CachedStackAsset {
  const cacheKey = `${blueprint.key}:${color}:${variant}`;
  const hit = stackCache.get(cacheKey);
  if (hit) return hit;

  const { frameW, frameH, slices, worldLen, worldWid, worldHeight, yBase = 0.03 } = blueprint;
  const texW = frameW * slices;
  const colorData = new Uint8ClampedArray(texW * frameH * 4);
  const emissiveData = new Uint8ClampedArray(texW * frameH * 4);
  const pal = buildVehiclePalette(color);

  for (let s = 0; s < slices; s++) {
    const painter = new SlicePainter(colorData, emissiveData, frameW, frameH, slices, s);
    blueprint.drawSlice(painter, s, slices, pal, variant);
  }

  // Sombreamento vertical sutil por camada (chassi mais escuro embaixo, brilho leve no topo)
  for (let iy = 0; iy < slices; iy++) {
    const tY = slices > 1 ? iy / (slices - 1) : 0.5;
    const shadeMul = iy <= 2 ? 0.88 : 0.94 + tY * 0.11;
    const xOff = iy * frameW;
    for (let iz = 0; iz < frameH; iz++) {
      for (let ix = 0; ix < frameW; ix++) {
        const idx = (iz * texW + xOff + ix) * 4;
        if (colorData[idx + 3] >= 128 && emissiveData[idx + 3] < 128) {
          colorData[idx] = Math.min(255, Math.round(colorData[idx] * shadeMul));
          colorData[idx + 1] = Math.min(255, Math.round(colorData[idx + 1] * shadeMul));
          colorData[idx + 2] = Math.min(255, Math.round(colorData[idx + 2] * shadeMul));
        }
      }
    }
  }

  carveWheelArches(colorData, emissiveData, blueprint);

  const { solid, emissive } = buildVoxelVolumeGeometry(
    colorData,
    emissiveData,
    frameW,
    frameH,
    slices,
    worldLen,
    worldWid,
    worldHeight,
    yBase,
  );

  const asset: CachedStackAsset = {
    solidGeo: solid,
    emissiveGeo: emissive,
    colorData,
    emissiveData,
    frameW,
    frameH,
    slices,
  };
  stackCache.set(cacheKey, asset);
  return asset;
}

/** Constrói um veículo renderizado por volumes 3D em Voxel com luzes noturnas e sombra no chão. */
export function buildSpriteStackVehicle(
  def: VehicleDef,
  color: string,
  variant: number,
  blueprint: SpriteStackBlueprint,
): VehicleVisual {
  const group = new THREE.Group();
  const modelRoot = new THREE.Group();
  group.add(modelRoot);

  const asset = getOrBuildStackAsset(color, variant, blueprint);

  const solidMat = new THREE.MeshStandardMaterial({
    roughness: 0.44,
    metalness: 0.24,
    vertexColors: true,
  });
  applyCloudShadowShader(solidMat);
  const solidMesh = new THREE.Mesh(asset.solidGeo, solidMat);
  solidMesh.castShadow = true;
  solidMesh.receiveShadow = true;

  const bodyMeshes: THREE.Mesh[] = [solidMesh];
  const origColors: THREE.Color[] = [new THREE.Color(0xffffff)];
  const ownedMaterials: THREE.Material[] = [solidMat];

  if (def.kind !== "boat") {
    modelRoot.add(createContactShadowMesh(def));
  }
  modelRoot.add(solidMesh);

  if (asset.emissiveGeo) {
    const emMat = createVoxelEmissiveMaterial(0.35);
    registerStackMaterial(emMat);
    const emMesh = new THREE.Mesh(asset.emissiveGeo, emMat);
    emMesh.castShadow = false;
    emMesh.receiveShadow = false;
    modelRoot.add(emMesh);
    bodyMeshes.push(emMesh);
    origColors.push(new THREE.Color(0xffffff));
    ownedMaterials.push(emMat);
  }

  modelRoot.userData.stackDebug = {
    frameW: asset.frameW,
    frameH: asset.frameH,
    slices: asset.slices,
    colorData: asset.colorData,
    emissiveData: asset.emissiveData,
  };

  const wheels: VehicleWheelRig[] = [];
  if (blueprint.wheels && blueprint.wheels.length > 0) {
    const vx = blueprint.worldLen / Math.max(1, blueprint.frameW);
    const vz = blueprint.worldWid / Math.max(1, blueprint.frameH);
    for (const spec of blueprint.wheels) {
      const wx = -blueprint.worldLen * 0.5 + spec.axleX * vx;
      const radius = spec.radiusPx * vx;
      const width = spec.widthPx * vz;
      const sides = spec.sideOffset > 0 ? [-1, 1] : [0];
      for (const side of sides) {
        const steerPivot = new THREE.Group();
        steerPivot.position.set(wx, radius, side * spec.sideOffset * vz);
        const rimStyle = spec.rimStyle ?? "steel";
        const isDual = !!spec.dual;
        steerPivot.userData.rimStyle = rimStyle;
        const spinGroup = createRoundedWheel(radius, width, rimStyle, isDual);
        steerPivot.add(spinGroup);
        modelRoot.add(steerPivot);
        wheels.push({
          steerPivot,
          spinGroup,
          radius,
          width,
          baseRimStyle: rimStyle,
          dual: isDual,
          steerable: !!spec.steerable,
          rearSteer: !!spec.rearSteer,
        });
      }
    }
  }

  const vis: VehicleVisual = {
    group,
    modelRoot,
    bodyMeshes,
    origColors,
    ownedMaterials,
    wheels,
    wrecked: false,
    kind: def.kind,
    def,
    usingGlb: false,
  };
  if (blueprint.postBuild) {
    blueprint.postBuild(vis, buildVehiclePalette(color), variant);
  }
  return vis;
}

/** Carregador opcional de sprite stacks externos (PNG + JSON via `spriteStackUrl` ou `/sprites/vehicles/manifest.json`). */
export class VehicleStackLibrary {
  private loader = new THREE.TextureLoader();
  private manifest: Record<string, string> = {};
  private cache = new Map<string, LoadedSpriteStack>();
  private pending = new Map<string, Promise<LoadedSpriteStack | null>>();
  private listeners: Array<(url: string, stack: LoadedSpriteStack) => void> = [];

  onReady(cb: (url: string, stack: LoadedSpriteStack) => void) {
    this.listeners.push(cb);
  }

  resolveUrl(def: VehicleDef): string | null {
    return this.manifest[def.id] ?? this.manifest[def.model] ?? def.spriteStackUrl ?? null;
  }

  async init(defs: Iterable<VehicleDef>) {
    try {
      const res = await fetch("/sprites/vehicles/manifest.json");
      if (res.ok) {
        const json = (await res.json()) as Record<string, string>;
        if (json && typeof json === "object") this.manifest = json;
      }
    } catch {
      // Sem manifest externo: usa sprite stacks procedurais em código ou spriteStackUrl dos JSONs
    }
    for (const def of defs) {
      const url = this.resolveUrl(def);
      if (url) void this.load(url);
    }
  }

  private configurePixelTexture(tex: THREE.Texture): THREE.Texture {
    tex.magFilter = THREE.NearestFilter;
    tex.minFilter = THREE.NearestFilter;
    tex.generateMipmaps = false;
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.flipY = true;
    tex.needsUpdate = true;
    return tex;
  }

  load(url: string): Promise<LoadedSpriteStack | null> {
    const hit = this.cache.get(url);
    if (hit) return Promise.resolve(hit);
    const inflight = this.pending.get(url);
    if (inflight) return inflight;

    const task = (async () => {
      try {
        const res = await fetch(url);
        if (!res.ok) return null;
        const meta = (await res.json()) as SpriteStackMeta;
        const colorTex = this.configurePixelTexture(await this.loader.loadAsync(meta.image));
        let emissiveTex: THREE.Texture | null = null;
        if (meta.emissiveImage) {
          emissiveTex = this.configurePixelTexture(await this.loader.loadAsync(meta.emissiveImage));
        }
        const loaded: LoadedSpriteStack = { url, meta, colorTex, emissiveTex };
        this.cache.set(url, loaded);
        for (const cb of this.listeners) cb(url, loaded);
        return loaded;
      } catch {
        return null;
      } finally {
        this.pending.delete(url);
      }
    })();

    this.pending.set(url, task);
    return task;
  }

  getFor(def: VehicleDef): LoadedSpriteStack | null {
    const url = this.resolveUrl(def);
    if (!url) return null;
    const hit = this.cache.get(url);
    if (!hit) {
      void this.load(url);
      return null;
    }
    return hit;
  }
}

/** Aplica um sprite stack externo carregado ao veículo, preservando o grupo e estado destruído. */
export function applySpriteStackToVehicle(vis: VehicleVisual, loaded: LoadedSpriteStack) {
  if (vis.usingGlb || vis.modelRoot.userData.externalStackUrl === loaded.url) return;

  const wasWrecked = vis.wrecked;
  vis.group.remove(vis.modelRoot);
  disposeOwnedMaterials(vis);

  const modelRoot = new THREE.Group();
  modelRoot.userData.externalStackUrl = loaded.url;

  const { meta } = loaded;
  const worldLen = vis.def.length * (meta.worldScaleX ?? 1.04);
  const worldWid = vis.def.width * (meta.worldScaleZ ?? 1.18);
  const worldHeight = meta.worldHeight ?? vis.def.height;
  const geo = buildStackGeometry(
    worldLen,
    worldWid,
    worldHeight,
    meta.slices,
    meta.frameWidth,
    meta.subSlices ?? 3,
  );

  const mat = new THREE.MeshStandardMaterial({
    map: loaded.colorTex,
    emissiveMap: loaded.emissiveTex ?? undefined,
    emissive: new THREE.Color(loaded.emissiveTex ? 0xffffff : 0x000000),
    emissiveIntensity: 0.35,
    alphaTest: 0.5,
    side: THREE.DoubleSide,
    roughness: 0.72,
    metalness: 0.08,
    vertexColors: true,
  });
  if (loaded.emissiveTex) registerStackMaterial(mat);
  else {
    mat.userData.isSpriteStack = true;
    mat.userData.wrecked = false;
  }

  const stackMesh = new THREE.Mesh(geo, mat);
  stackMesh.castShadow = true;
  stackMesh.receiveShadow = false;
  if (vis.def.kind !== "boat") {
    modelRoot.add(createContactShadowMesh(vis.def));
  }
  modelRoot.add(stackMesh);

  vis.modelRoot = modelRoot;
  vis.bodyMeshes = [stackMesh];
  vis.origColors = [new THREE.Color(0xffffff)];
  vis.ownedMaterials = [mat];
  vis.wheels = [];
  vis.wrecked = false;
  vis.group.add(modelRoot);

  if (wasWrecked) setVehicleWrecked(vis, true);
}
