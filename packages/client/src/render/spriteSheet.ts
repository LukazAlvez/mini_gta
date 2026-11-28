import * as THREE from "three";

export type SpriteDir = "south" | "north" | "east" | "west";

export interface SpriteSheetMeta {
  image: string;
  cols: number;
  rows: number;
  frameWidth: number;
  frameHeight: number;
  worldWidth?: number;
  worldHeight?: number;
  directions: Record<SpriteDir, number>;
  animations: {
    idle: number[];
    walk: number[];
    run?: number[];
    moto?: number[];
    walkFps?: number;
    runFps?: number;
    dead?: number;
  };
}

export interface LoadedSpriteSheet {
  meta: SpriteSheetMeta;
  texture: THREE.Texture;
}

export function applySpriteFrame(
  tex: THREE.Texture,
  meta: SpriteSheetMeta,
  dir: SpriteDir,
  col: number,
) {
  const row = meta.directions[dir] ?? 0;
  tex.repeat.set(1 / meta.cols, 1 / meta.rows);
  tex.offset.set(col / meta.cols, 1 - (row + 1) / meta.rows);
}

/**
 * Carregador assíncrono de spritesheets externas (PNG + JSON).
 * Permite trocar ou adicionar personagens sem mexer no código.
 */
export class SpriteLibrary {
  private cache = new Map<string, LoadedSpriteSheet>();
  private pending = new Map<string, Promise<LoadedSpriteSheet | null>>();
  private listeners: Array<(url: string, sheet: LoadedSpriteSheet) => void> = [];
  private loader = new THREE.TextureLoader();

  onReady(cb: (url: string, sheet: LoadedSpriteSheet) => void) {
    this.listeners.push(cb);
  }

  get(url: string): LoadedSpriteSheet | null {
    return this.cache.get(url) ?? null;
  }

  load(url: string): Promise<LoadedSpriteSheet | null> {
    const hit = this.cache.get(url);
    if (hit) return Promise.resolve(hit);
    const inflight = this.pending.get(url);
    if (inflight) return inflight;

    const task = (async () => {
      try {
        const res = await fetch(url);
        if (!res.ok) return null;
        const meta = (await res.json()) as SpriteSheetMeta;
        const texture = await this.loader.loadAsync(meta.image);
        texture.magFilter = THREE.NearestFilter;
        texture.minFilter = THREE.NearestFilter;
        texture.generateMipmaps = false;
        texture.colorSpace = THREE.SRGBColorSpace;
        texture.wrapS = THREE.ClampToEdgeWrapping;
        texture.wrapT = THREE.ClampToEdgeWrapping;
        texture.needsUpdate = true;
        const sheet: LoadedSpriteSheet = { meta, texture };
        this.cache.set(url, sheet);
        for (const cb of this.listeners) cb(url, sheet);
        return sheet;
      } catch {
        return null;
      } finally {
        this.pending.delete(url);
      }
    })();

    this.pending.set(url, task);
    return task;
  }
}
