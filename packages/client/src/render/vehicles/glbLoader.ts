import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import type { VehicleDef } from "@cc/shared";

export interface GlbModelConfig {
  url: string;
  yaw?: number;
  scale?: number;
}

export type GlbManifest = Record<string, string | GlbModelConfig>;

/**
 * Carregador assíncrono de modelos 3D externos (.glb / .gltf).
 * Lê `/models/manifest.json` (opcional) e `def.modelUrl`, normalizando escala,
 * orientação (+X) e apoio no chão (Y = 0) automaticamente.
 */
export class VehicleGlbLibrary {
  private loader = new GLTFLoader();
  private manifest: GlbManifest = {};
  private templates = new Map<string, THREE.Group>();
  private pending = new Map<string, Promise<THREE.Group | null>>();
  private listeners: Array<(url: string, template: THREE.Group) => void> = [];

  onReady(cb: (url: string, template: THREE.Group) => void) {
    this.listeners.push(cb);
  }

  resolveConfig(def: VehicleDef): GlbModelConfig | null {
    const entry = this.manifest[def.id] ?? this.manifest[def.model];
    if (entry) {
      if (typeof entry === "string") {
        return { url: entry, yaw: def.modelYawOffset, scale: def.modelScale };
      }
      return {
        url: entry.url,
        yaw: entry.yaw ?? def.modelYawOffset,
        scale: entry.scale ?? def.modelScale,
      };
    }
    if (def.modelUrl) {
      return { url: def.modelUrl, yaw: def.modelYawOffset, scale: def.modelScale };
    }
    return null;
  }

  async init(defs: Iterable<VehicleDef>) {
    try {
      const res = await fetch("/models/manifest.json");
      if (res.ok) {
        const json = (await res.json()) as GlbManifest;
        if (json && typeof json === "object") this.manifest = json;
      }
    } catch {
      // Sem manifest externo: usa apenas modelUrl dos JSONs ou modelos em código
    }
    for (const def of defs) {
      const cfg = this.resolveConfig(def);
      if (cfg) void this.load(cfg.url);
    }
  }

  load(url: string): Promise<THREE.Group | null> {
    const cached = this.templates.get(url);
    if (cached) return Promise.resolve(cached);
    const inflight = this.pending.get(url);
    if (inflight) return inflight;

    const task = (async () => {
      try {
        const gltf = await this.loader.loadAsync(url);
        this.templates.set(url, gltf.scene);
        for (const cb of this.listeners) cb(url, gltf.scene);
        return gltf.scene;
      } catch {
        return null;
      } finally {
        this.pending.delete(url);
      }
    })();

    this.pending.set(url, task);
    return task;
  }

  getFor(def: VehicleDef): { template: THREE.Group; cfg: GlbModelConfig } | null {
    const cfg = this.resolveConfig(def);
    if (!cfg) return null;
    const template = this.templates.get(cfg.url);
    if (!template) {
      void this.load(cfg.url);
      return null;
    }
    return { template, cfg };
  }

  instantiate(template: THREE.Group, def: VehicleDef, cfg: GlbModelConfig) {
    const root = new THREE.Group();
    const clone = template.clone(true);
    const bodyMeshes: THREE.Mesh[] = [];
    const origColors: THREE.Color[] = [];
    const ownedMaterials: THREE.Material[] = [];

    const cloneMat = (mat: THREE.Material): THREE.Material => {
      const cloned = mat.clone();
      ownedMaterials.push(cloned);
      const col = (cloned as { color?: THREE.Color }).color;
      origColors.push(col instanceof THREE.Color ? col.clone() : new THREE.Color(0xffffff));
      return cloned;
    };

    clone.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.castShadow = true;
        obj.receiveShadow = true;
        obj.material = Array.isArray(obj.material)
          ? obj.material.map(cloneMat)
          : cloneMat(obj.material);
        bodyMeshes.push(obj);
      }
    });

    // Ajusta orientação (+X) e normaliza o tamanho pelo comprimento do veículo
    clone.rotation.y = cfg.yaw ?? 0;
    clone.updateMatrixWorld(true);
    const box1 = new THREE.Box3().setFromObject(clone);
    const size1 = new THREE.Vector3();
    box1.getSize(size1);
    const targetLen = def.length * (cfg.scale ?? 1);
    if (size1.x > 0.001) {
      clone.scale.multiplyScalar(targetLen / size1.x);
      clone.updateMatrixWorld(true);
    }

    const box2 = new THREE.Box3().setFromObject(clone);
    const center = new THREE.Vector3();
    box2.getCenter(center);
    clone.position.x -= center.x;
    clone.position.z -= center.z;
    clone.position.y -= box2.min.y;

    root.add(clone);
    return { root, bodyMeshes, origColors, ownedMaterials };
  }
}
