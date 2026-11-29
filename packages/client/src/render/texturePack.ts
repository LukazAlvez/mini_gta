import * as THREE from "three";
import type { BuildingStyle } from "@cc/shared";

export type GroundSlotId =
  | "chao_grama"
  | "chao_terra"
  | "chao_areia"
  | "chao_pedra"
  | "chao_calcada"
  | "chao_praca"
  | "chao_asfalto"
  | "chao_agua";

export type RoofSlotId =
  | "telhado_barro"
  | "telhado_zinco"
  | "telhado_laje"
  | "muro_concreto";

export type FacadeSlotId =
  | "fachada_casa"
  | "fachada_predio"
  | "fachada_torre"
  | "fachada_comercio"
  | "fachada_galpao"
  | "fachada_posto"
  | "fachada_hospital"
  | "fachada_feira"
  | "fachada_boutique"
  | "fachada_palacio";

export type TextureSlotId = GroundSlotId | RoofSlotId | FacadeSlotId;

export interface TextureSlotMeta {
  id: TextureSlotId;
  group: "ground" | "roof" | "facade";
  aliases: string[];
  tileMeters: number;
  label: string;
}

export const TEXTURE_SLOTS: readonly TextureSlotMeta[] = [
  { id: "chao_grama", group: "ground", aliases: ["grama"], tileMeters: 4, label: "Grama / Pasto" },
  { id: "chao_terra", group: "ground", aliases: ["terra"], tileMeters: 4, label: "Terra Vermelha / Barro" },
  { id: "chao_areia", group: "ground", aliases: ["areia"], tileMeters: 4, label: "Areia de Praia" },
  { id: "chao_pedra", group: "ground", aliases: ["pedra", "serra"], tileMeters: 6, label: "Rocha / Serra" },
  { id: "chao_calcada", group: "ground", aliases: ["calcada"], tileMeters: 2, label: "Calçada" },
  { id: "chao_praca", group: "ground", aliases: ["praca"], tileMeters: 2, label: "Praça / Pedra Portuguesa" },
  { id: "chao_asfalto", group: "ground", aliases: ["asfalto"], tileMeters: 4, label: "Asfalto Base" },
  { id: "chao_agua", group: "ground", aliases: ["agua"], tileMeters: 8, label: "Água / Lago" },

  { id: "telhado_barro", group: "roof", aliases: ["telha_barro", "telhado_casa"], tileMeters: 3, label: "Telha de Barro" },
  { id: "telhado_zinco", group: "roof", aliases: ["telha_zinco", "telhado_metal"], tileMeters: 3, label: "Telha de Zinco" },
  { id: "telhado_laje", group: "roof", aliases: ["laje", "telhado_predio"], tileMeters: 4, label: "Laje de Concreto" },
  { id: "muro_concreto", group: "roof", aliases: ["concreto", "muro_arrimo"], tileMeters: 3, label: "Muro / Alicerce" },

  { id: "fachada_casa", group: "facade", aliases: ["casa"], tileMeters: 8, label: "Fachada Casa" },
  { id: "fachada_predio", group: "facade", aliases: ["predio"], tileMeters: 10, label: "Fachada Prédio" },
  { id: "fachada_torre", group: "facade", aliases: ["torre"], tileMeters: 10, label: "Fachada Torre Espelhada" },
  { id: "fachada_comercio", group: "facade", aliases: ["comercio", "loja"], tileMeters: 8, label: "Fachada Comércio" },
  { id: "fachada_galpao", group: "facade", aliases: ["galpao"], tileMeters: 10, label: "Fachada Galpão" },
  { id: "fachada_posto", group: "facade", aliases: ["posto"], tileMeters: 8, label: "Fachada Posto" },
  { id: "fachada_hospital", group: "facade", aliases: ["hospital"], tileMeters: 10, label: "Fachada Hospital" },
  { id: "fachada_feira", group: "facade", aliases: ["feira"], tileMeters: 10, label: "Fachada Feira" },
  { id: "fachada_boutique", group: "facade", aliases: ["boutique"], tileMeters: 8, label: "Fachada Boutique" },
  { id: "fachada_palacio", group: "facade", aliases: ["palacio"], tileMeters: 12, label: "Fachada Palácio" },
];

export const STYLE_TO_FACADE_SLOT: Record<BuildingStyle, FacadeSlotId> = {
  house: "fachada_casa",
  apartment: "fachada_predio",
  tower: "fachada_torre",
  shop: "fachada_comercio",
  industrial: "fachada_galpao",
  posto: "fachada_posto",
  hospital: "fachada_hospital",
  feira: "fachada_feira",
  boutique: "fachada_boutique",
  landmark: "fachada_palacio",
  bar: "fachada_comercio",
};

const ALIAS_TO_SLOT = new Map<string, TextureSlotId>();
for (const slot of TEXTURE_SLOTS) {
  ALIAS_TO_SLOT.set(slot.id, slot.id);
  for (const a of slot.aliases) ALIAS_TO_SLOT.set(a, slot.id);
}

function makeSolidDataTex(r: number, g: number, b: number, a: number, srgb: boolean): THREE.DataTexture {
  const tex = new THREE.DataTexture(new Uint8Array([r, g, b, a]), 1, 1, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export const WHITE_1X1_TEX = makeSolidDataTex(255, 255, 255, 255, true);
export const FLAT_BUMP_1X1_TEX = makeSolidDataTex(128, 128, 128, 255, false);

export interface LoadedTextureAsset {
  id: TextureSlotId;
  url: string;
  image: HTMLImageElement;
  tex: THREE.Texture;
  bumpTex: THREE.Texture;
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = "async";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Falha ao carregar imagem: ${url}`));
    img.src = url;
  });
}

function makeThreeTextureFromImage(img: HTMLImageElement): THREE.Texture {
  const tex = new THREE.Texture(img);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 16;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function buildBumpTextureFromImage(img: HTMLImageElement): THREE.CanvasTexture {
  const size = 256;
  const cv = document.createElement("canvas");
  cv.width = size;
  cv.height = size;
  const ctx = cv.getContext("2d")!;
  ctx.drawImage(img, 0, 0, size, size);
  const imgData = ctx.getImageData(0, 0, size, size);
  const d = imgData.data;
  for (let i = 0; i < d.length; i += 4) {
    const lum = Math.round(d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114);
    d[i] = lum;
    d[i + 1] = lum;
    d[i + 2] = lum;
    d[i + 3] = 255;
  }
  ctx.putImageData(imgData, 0, 0);
  const bump = new THREE.CanvasTexture(cv);
  bump.wrapS = THREE.RepeatWrapping;
  bump.wrapT = THREE.RepeatWrapping;
  bump.magFilter = THREE.LinearFilter;
  bump.minFilter = THREE.LinearMipmapLinearFilter;
  bump.generateMipmaps = true;
  bump.colorSpace = THREE.NoColorSpace;
  bump.needsUpdate = true;
  return bump;
}

function buildFacadeColorTexture(img: HTMLImageElement, style: BuildingStyle, wallColor: string): THREE.CanvasTexture {
  const size = 512;
  const cv = document.createElement("canvas");
  cv.width = size;
  cv.height = size;
  const ctx = cv.getContext("2d")!;
  ctx.drawImage(img, 0, 0, size, size);
  // Em casas e prédios residenciais comuns aplica leve variação cromática sem apagar janelas/portas
  if (style === "house" || style === "apartment") {
    ctx.save();
    ctx.globalAlpha = 0.22;
    ctx.globalCompositeOperation = "color";
    ctx.fillStyle = wallColor;
    ctx.fillRect(0, 0, size, size);
    ctx.restore();
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 16;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function buildAutoFacadeEmissiveTexture(
  img: HTMLImageElement,
  glowImg: HTMLImageElement | undefined,
  style: BuildingStyle,
): THREE.CanvasTexture {
  const size = 256;
  const cv = document.createElement("canvas");
  cv.width = size;
  cv.height = size;
  const ctx = cv.getContext("2d")!;
  if (glowImg) {
    ctx.drawImage(glowImg, 0, 0, size, size);
  } else {
    ctx.drawImage(img, 0, 0, size, size);
    const id = ctx.getImageData(0, 0, size, size);
    const d = id.data;
    const coolTint = style === "tower" || style === "hospital" || style === "posto";
    for (let y = 0; y < size; y++) {
      const ny = y / size;
      const inBand = ny > 0.08 && ny < 0.92;
      for (let x = 0; x < size; x++) {
        const i = (y * size + x) * 4;
        if (!inBand) {
          d[i] = 0;
          d[i + 1] = 0;
          d[i + 2] = 0;
          d[i + 3] = 255;
          continue;
        }
        const r = d[i];
        const g = d[i + 1];
        const b = d[i + 2];
        const lum = r * 0.299 + g * 0.587 + b * 0.114;
        const isBlueGlass = b - r > 16 && b >= g - 4 && lum > 35 && lum < 195;
        const isDarkWindow = lum < 44 && Math.max(r, g, b) - Math.min(r, g, b) < 28;
        if (isBlueGlass || isDarkWindow) {
          const glow = isBlueGlass ? 0.8 : 0.42;
          d[i] = Math.round((coolTint ? 195 : 255) * glow);
          d[i + 1] = Math.round((coolTint ? 232 : 210) * glow);
          d[i + 2] = Math.round((coolTint ? 255 : 132) * glow);
        } else {
          d[i] = 0;
          d[i + 1] = 0;
          d[i + 2] = 0;
        }
        d[i + 3] = 255;
      }
    }
    ctx.putImageData(id, 0, 0);
  }

  const tex = new THREE.CanvasTexture(cv);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

class TexturePackManager {
  private assets = new Map<TextureSlotId, LoadedTextureAsset>();
  private glowImages = new Map<FacadeSlotId, HTMLImageElement>();
  private facadeComposites = new Map<string, { map: THREE.CanvasTexture; emissiveMap: THREE.CanvasTexture }>();
  private listeners = new Set<() => void>();
  private cacheEpoch = 0;
  private loadingPromise: Promise<number> | null = null;

  readonly groundUniforms = {
    uTexGrass: { value: WHITE_1X1_TEX as THREE.Texture },
    uTexDirt: { value: WHITE_1X1_TEX as THREE.Texture },
    uTexSand: { value: WHITE_1X1_TEX as THREE.Texture },
    uTexRock: { value: WHITE_1X1_TEX as THREE.Texture },
    uTexSidewalk: { value: WHITE_1X1_TEX as THREE.Texture },
    uTexPlaza: { value: WHITE_1X1_TEX as THREE.Texture },
    uTexAsphalt: { value: WHITE_1X1_TEX as THREE.Texture },
    uTexWater: { value: WHITE_1X1_TEX as THREE.Texture },
    uGroundActiveA: { value: new THREE.Vector4(0, 0, 0, 0) },
    uGroundActiveB: { value: new THREE.Vector4(0, 0, 0, 0) },
  };

  onChange(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  get(id: TextureSlotId): LoadedTextureAsset | undefined {
    return this.assets.get(id);
  }

  getActiveCount(): number {
    return this.assets.size;
  }

  getFacadeMaps(
    style: BuildingStyle,
    wallColor: string,
  ): { map: THREE.CanvasTexture; bumpMap: THREE.Texture; emissiveMap: THREE.CanvasTexture } | null {
    const slotId = STYLE_TO_FACADE_SLOT[style];
    const asset = this.assets.get(slotId);
    if (!asset) return null;

    const glowImg = this.glowImages.get(slotId);
    const key = `${slotId}:${style === "house" || style === "apartment" ? wallColor : "raw"}`;
    let comp = this.facadeComposites.get(key);
    if (!comp) {
      comp = {
        map: buildFacadeColorTexture(asset.image, style, wallColor),
        emissiveMap: buildAutoFacadeEmissiveTexture(asset.image, glowImg, style),
      };
      this.facadeComposites.set(key, comp);
    }
    return {
      map: comp.map,
      bumpMap: asset.bumpTex,
      emissiveMap: comp.emissiveMap,
    };
  }

  refresh(): Promise<number> {
    if (this.loadingPromise) return this.loadingPromise;
    this.loadingPromise = this.doRefresh().finally(() => {
      this.loadingPromise = null;
    });
    return this.loadingPromise;
  }

  private async doRefresh(): Promise<number> {
    this.cacheEpoch++;
    let listed: Array<{ name: string; url: string }> = [];
    try {
      const res = await fetch("/api/textures", { cache: "no-store" });
      if (!res.ok) return this.assets.size;
      const data = (await res.json()) as { files?: unknown };
      if (Array.isArray(data.files)) {
        listed = data.files.filter(
          (f): f is { name: string; url: string } =>
            !!f && typeof (f as { name?: unknown }).name === "string" && typeof (f as { url?: unknown }).url === "string",
        );
      }
    } catch {
      return this.assets.size;
    }

    const baseTargets = new Map<TextureSlotId, string>();
    const glowTargets = new Map<FacadeSlotId, string>();

    for (const file of listed) {
      const stem = file.name.replace(/\.[a-z0-9]+$/i, "").trim().toLowerCase();
      if (stem.endsWith("_luz")) {
        const baseKey = stem.slice(0, -4);
        const mapped = ALIAS_TO_SLOT.get(baseKey);
        if (mapped && mapped.startsWith("fachada_") && !glowTargets.has(mapped as FacadeSlotId)) {
          glowTargets.set(mapped as FacadeSlotId, file.url);
        }
        continue;
      }
      const mapped = ALIAS_TO_SLOT.get(stem);
      if (mapped && !baseTargets.has(mapped)) {
        baseTargets.set(mapped, file.url);
      }
    }

    for (const old of this.assets.values()) {
      old.tex.dispose();
      old.bumpTex.dispose();
    }
    this.assets.clear();
    this.glowImages.clear();
    for (const c of this.facadeComposites.values()) {
      c.map.dispose();
      c.emissiveMap.dispose();
    }
    this.facadeComposites.clear();

    const tasks: Array<Promise<void>> = [];
    for (const [id, url] of baseTargets) {
      tasks.push(
        loadImage(`${url}?v=${this.cacheEpoch}`)
          .then((image) => {
            this.assets.set(id, {
              id,
              url,
              image,
              tex: makeThreeTextureFromImage(image),
              bumpTex: buildBumpTextureFromImage(image),
            });
          })
          .catch(() => {}),
      );
    }
    for (const [id, url] of glowTargets) {
      tasks.push(
        loadImage(`${url}?v=${this.cacheEpoch}`)
          .then((image) => {
            this.glowImages.set(id, image);
          })
          .catch(() => {}),
      );
    }

    await Promise.all(tasks);
    this.syncGroundUniforms();
    for (const fn of this.listeners) fn();
    return this.assets.size;
  }

  private syncGroundUniforms() {
    const pick = (id: GroundSlotId): [THREE.Texture, number] => {
      const a = this.assets.get(id);
      return a ? [a.tex, 1] : [WHITE_1X1_TEX, 0];
    };
    const [tGrass, aGrass] = pick("chao_grama");
    const [tDirt, aDirt] = pick("chao_terra");
    const [tSand, aSand] = pick("chao_areia");
    const [tRock, aRock] = pick("chao_pedra");
    const [tSidewalk, aSidewalk] = pick("chao_calcada");
    const [tPlaza, aPlaza] = pick("chao_praca");
    const [tAsphalt, aAsphalt] = pick("chao_asfalto");
    const [tWater, aWater] = pick("chao_agua");

    this.groundUniforms.uTexGrass.value = tGrass;
    this.groundUniforms.uTexDirt.value = tDirt;
    this.groundUniforms.uTexSand.value = tSand;
    this.groundUniforms.uTexRock.value = tRock;
    this.groundUniforms.uTexSidewalk.value = tSidewalk;
    this.groundUniforms.uTexPlaza.value = tPlaza;
    this.groundUniforms.uTexAsphalt.value = tAsphalt;
    this.groundUniforms.uTexWater.value = tWater;
    this.groundUniforms.uGroundActiveA.value.set(aGrass, aDirt, aSand, aRock);
    this.groundUniforms.uGroundActiveB.value.set(aSidewalk, aPlaza, aAsphalt, aWater);
  }
}

export const texturePack = new TexturePackManager();
