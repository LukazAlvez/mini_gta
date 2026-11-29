import * as THREE from "three";
import type { VehicleDef } from "@cc/shared";
import { applyCloudShadowShader } from "../cloudShadows";
import type { WheelRimStyle } from "./wheels";

export interface VehicleWheelRig {
  steerPivot: THREE.Group;
  spinGroup: THREE.Group;
  radius: number;
  width?: number;
  baseRimStyle?: WheelRimStyle;
  dual?: boolean;
  steerable: boolean;
  rearSteer?: boolean;
}

export interface VehicleVisual {
  group: THREE.Group;
  modelRoot: THREE.Group;
  bodyMeshes: THREE.Mesh[];
  origColors: THREE.Color[];
  /** materiais exclusivos desta instância que podem ser descartados com segurança */
  ownedMaterials: THREE.Material[];
  wheels?: VehicleWheelRig[];
  trailerPivot?: THREE.Group;
  trailerWheels?: { spinGroup: THREE.Group; radius: number }[];
  forkCarriage?: THREE.Group;
  amberBar?: { leftMesh: THREE.Mesh; rightMesh: THREE.Mesh };
  towBoomTip?: THREE.Vector3;
  tuningGroup?: THREE.Group;
  tuningPartsMap?: Map<string, THREE.Group>;
  tuningOwnedMats?: THREE.Material[];
  tuningOwnedGeos?: THREE.BufferGeometry[];
  neonLight?: THREE.PointLight;
  appliedTuningKey?: string;
  installAnim?: { partGroup: THREE.Object3D; timer: number; duration: number };
  cockpit?: {
    seatEyeLocal: THREE.Vector3;
    passengerEyeLocal?: THREE.Vector3;
    rearLeftEyeLocal?: THREE.Vector3;
    rearRightEyeLocal?: THREE.Vector3;
    updateCockpit?: (steer: number, speedKmh: number, gear: string, rpmRatio: number, wrecked: boolean) => void;
  };
  wrecked: boolean;
  kind: "car" | "moto" | "boat";
  def: VehicleDef;
  usingGlb: boolean;
}

export type VehicleBuilder = (def: VehicleDef, color: string, variant: number) => VehicleVisual;

export const wheelMat = new THREE.MeshStandardMaterial({ color: 0x18181a, roughness: 0.92 });
export const rimMat = new THREE.MeshStandardMaterial({ color: 0xc4c9ce, roughness: 0.35, metalness: 0.65 });
export const glassMat = new THREE.MeshStandardMaterial({
  color: 0x1a2c3b,
  roughness: 0.14,
  metalness: 0.35,
});
export const bumperMat = new THREE.MeshStandardMaterial({ color: 0x222226, roughness: 0.85 });
export const interiorMat = new THREE.MeshStandardMaterial({ color: 0x36363b, roughness: 0.9 });
export const chromeMat = new THREE.MeshStandardMaterial({ color: 0xd9dee3, roughness: 0.25, metalness: 0.8 });
export const plateMat = new THREE.MeshStandardMaterial({ color: 0xf4f5f7, roughness: 0.5 });
export const plateBlueMat = new THREE.MeshStandardMaterial({ color: 0x1446a0, roughness: 0.5 });
export const blinkerMat = new THREE.MeshStandardMaterial({
  color: 0xf39c12,
  emissive: 0xd35400,
  emissiveIntensity: 0.3,
});
export const headlightMat = new THREE.MeshStandardMaterial({
  color: 0xfff6c7,
  emissive: 0xffe484,
  emissiveIntensity: 0.6,
});
export const taillightMat = new THREE.MeshStandardMaterial({
  color: 0xc0392b,
  emissive: 0x991a10,
  emissiveIntensity: 0.5,
});

const origRoughnessMap = new WeakMap<THREE.Material, number>();
const activeStackMaterials = new Set<THREE.MeshStandardMaterial>();
let currentNightFactor = 0;

/** Registra um material de sprite-stack para atualizar luzes noturnas e evitar vazamento ao descartar. */
export function registerStackMaterial(mat: THREE.MeshStandardMaterial) {
  mat.userData.isSpriteStack = true;
  mat.userData.wrecked = false;
  mat.emissiveIntensity = 0.35 + currentNightFactor * 2.2;
  activeStackMaterials.add(mat);
}

/** Retorna quantos materiais de sprite-stack estão ativos na cena (útil para testes). */
export function getActiveStackMaterialCount(): number {
  return activeStackMaterials.size;
}

export function setVehicleLightsNight(nightFactor: number) {
  currentNightFactor = nightFactor;
  headlightMat.emissiveIntensity = 0.5 + nightFactor * 2.8;
  taillightMat.emissiveIntensity = 0.4 + nightFactor * 1.8;
  for (const mat of activeStackMaterials) {
    mat.emissiveIntensity = mat.userData.wrecked ? 0 : 0.35 + nightFactor * 2.2;
  }
}

export function createBodyMat(color: string): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.45, metalness: 0.2 });
  applyCloudShadowShader(mat);
  return mat;
}

export function addBox(
  parent: THREE.Group,
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  mat: THREE.Material,
): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  parent.add(m);
  return m;
}

export function addCyl(
  parent: THREE.Group,
  rt: number,
  rb: number,
  h: number,
  seg: number,
  x: number,
  y: number,
  z: number,
  mat: THREE.Material,
): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), mat);
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  parent.add(m);
  return m;
}

export function addWheel(parent: THREE.Group, x: number, y: number, z: number, r: number, width: number) {
  const w = new THREE.Mesh(new THREE.CylinderGeometry(r, r, width, 16), wheelMat);
  w.rotation.x = Math.PI / 2;
  w.position.set(x, y, z);
  w.castShadow = true;
  parent.add(w);

  const rim = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.6, r * 0.6, width + 0.02, 12), rimMat);
  rim.rotation.x = Math.PI / 2;
  rim.position.set(x, y, z);
  parent.add(rim);

  const hub = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.22, r * 0.22, width + 0.04, 8), bumperMat);
  hub.rotation.x = Math.PI / 2;
  hub.position.set(x, y, z);
  parent.add(hub);
}

/** Adiciona placa brasileira dianteira/traseira com faixa azul superior. */
export function addPlates(parent: THREE.Group, frontX: number, rearX: number, yFront: number, yRear: number) {
  for (const [px, py] of [[frontX, yFront], [rearX, yRear]] as const) {
    addBox(parent, 0.03, 0.14, 0.42, px, py, 0, plateMat);
    addBox(parent, 0.035, 0.04, 0.42, px, py + 0.05, 0, plateBlueMat);
  }
}

export function setVehicleWrecked(vis: VehicleVisual, wrecked: boolean) {
  if (vis.wrecked === wrecked) return;
  vis.wrecked = wrecked;
  let ci = 0;
  for (const m of vis.bodyMeshes) {
    const mats = Array.isArray(m.material) ? m.material : [m.material];
    for (const mat of mats) {
      const orig = vis.origColors[ci++];
      const std = mat as THREE.MeshStandardMaterial;
      if (std.userData?.isSpriteStack) {
        std.userData.wrecked = wrecked;
        if (wrecked) {
          if (!origRoughnessMap.has(mat) && typeof std.roughness === "number") {
            origRoughnessMap.set(mat, std.roughness);
          }
          std.color.setHex(0x322b26);
          std.roughness = 0.95;
          std.emissiveIntensity = 0;
        } else {
          if (orig) std.color.copy(orig);
          else std.color.setHex(0xffffff);
          std.roughness = origRoughnessMap.get(mat) ?? 0.72;
          std.emissiveIntensity = 0.35 + currentNightFactor * 2.2;
        }
        continue;
      }
      if (std.color instanceof THREE.Color) {
        if (wrecked) {
          if (!origRoughnessMap.has(mat) && typeof std.roughness === "number") {
            origRoughnessMap.set(mat, std.roughness);
          }
          std.color.setHex(0x272320);
          if (typeof std.roughness === "number") std.roughness = 0.95;
        } else if (orig) {
          std.color.copy(orig);
          if (typeof std.roughness === "number") {
            std.roughness = origRoughnessMap.get(mat) ?? 0.45;
          }
        }
      }
    }
  }
}

export function disposeOwnedMaterials(vis: VehicleVisual) {
  for (const mat of vis.ownedMaterials) {
    if (mat instanceof THREE.MeshStandardMaterial) {
      activeStackMaterials.delete(mat);
    }
    mat.dispose();
  }
  vis.ownedMaterials.length = 0;

  if (vis.tuningOwnedGeos) {
    for (const geo of vis.tuningOwnedGeos) geo.dispose();
    vis.tuningOwnedGeos.length = 0;
  }
  if (vis.tuningOwnedMats) {
    for (const mat of vis.tuningOwnedMats) mat.dispose();
    vis.tuningOwnedMats.length = 0;
  }
  if (vis.neonLight) {
    vis.group.remove(vis.neonLight);
    vis.neonLight.dispose();
    vis.neonLight = undefined;
  }
  vis.appliedTuningKey = undefined;
  vis.installAnim = undefined;
}

export interface CarDetailTrimOptions {
  mirrors?: { x: number; y: number; z: number; armLen?: number };
  exhaust?: { x: number; y: number; z: number; dual?: boolean; vertical?: boolean };
  antenna?: { x: number; y: number; z: number; h?: number };
  wipers?: { x: number; y: number; zWidth?: number };
  roofHorns?: { x: number; y: number; zSep?: number };
  spareTire?: { x: number; y: number; z: number; r?: number };
}

/** Acopla peças 3D esculpidas (retrovisores, escapes cromados, antena, limpadores e buzinas) sem criar novos materiais. */
export function addCarDetailTrim(vis: VehicleVisual, opts: CarDetailTrimOptions) {
  const root = vis.modelRoot;

  if (opts.mirrors) {
    const { x, y, z, armLen = 0.14 } = opts.mirrors;
    for (const side of [-1, 1] as const) {
      addBox(root, 0.05, 0.04, armLen, x, y, side * (z - armLen * 0.45), bumperMat);
      addBox(root, 0.09, 0.08, 0.11, x - 0.02, y + 0.01, side * z, bumperMat);
    }
  }

  if (opts.exhaust) {
    const { x, y, z, dual = false, vertical = false } = opts.exhaust;
    const sides = dual ? [-1, 1] : [1];
    for (const side of sides) {
      const pipe = new THREE.Mesh(
        new THREE.CylinderGeometry(vertical ? 0.05 : 0.04, vertical ? 0.055 : 0.045, vertical ? 0.95 : 0.24, 10),
        chromeMat,
      );
      if (vertical) {
        pipe.position.set(x, y + 0.48, side * z);
      } else {
        pipe.rotation.z = Math.PI / 2;
        pipe.position.set(x, y, side * z);
      }
      pipe.castShadow = true;
      root.add(pipe);
    }
  }

  if (opts.antenna) {
    const { x, y, z, h = 0.42 } = opts.antenna;
    addCyl(root, 0.02, 0.028, 0.04, 8, x, y + 0.02, z, bumperMat);
    const whip = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.014, h, 6), chromeMat);
    whip.rotation.z = 0.18;
    whip.position.set(x - 0.04, y + h * 0.5, z);
    root.add(whip);
  }

  if (opts.wipers) {
    const { x, y, zWidth = 0.36 } = opts.wipers;
    for (const side of [-1, 1] as const) {
      const blade = addBox(root, 0.025, 0.025, zWidth, x, y, side * (zWidth * 0.58), bumperMat);
      blade.rotation.y = 0.18;
    }
  }

  if (opts.roofHorns) {
    const { x, y, zSep = 0.34 } = opts.roofHorns;
    for (const side of [-1, 1] as const) {
      const horn = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.016, 0.26, 8), chromeMat);
      horn.rotation.z = -Math.PI / 2;
      horn.position.set(x, y, side * zSep);
      root.add(horn);
    }
  }

  if (opts.spareTire) {
    const { x, y, z, r = 0.32 } = opts.spareTire;
    const tire = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.18, 16), wheelMat);
    tire.rotation.z = Math.PI / 2;
    tire.position.set(x, y, z);
    tire.castShadow = true;
    root.add(tire);
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.55, r * 0.55, 0.19, 12), rimMat);
    hub.rotation.z = Math.PI / 2;
    hub.position.set(x, y, z);
    root.add(hub);
  }
}
