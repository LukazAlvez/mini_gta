import * as THREE from "three";
import { VoxelGrid, createVoxelEmissiveMaterial } from "./voxelEngine";

export type WeaponGripKind =
  | "pistol"
  | "rifle"
  | "heavy"
  | "rpg"
  | "melee_knife"
  | "melee_sword"
  | "melee_bat"
  | "chainsaw"
  | "bottle";

export interface VoxelWeaponAsset {
  id: string;
  solidGeo: THREE.BufferGeometry;
  emissiveGeo: THREE.BufferGeometry | null;
  gripKind: WeaponGripKind;
  twoHanded: boolean;
  /** Offset local relativo à empunhadura (0,0,0) onde a mão auxiliar apoia. */
  offHandOffset: [number, number, number];
  /** Inclinação base (rad) ao segurar em repouso/ataque. */
  basePitch: number;
  baseRoll: number;
  muzzleX: number;
}

const cache = new Map<string, VoxelWeaponAsset>();
let sharedSolidMat: THREE.MeshStandardMaterial | null = null;
let sharedEmissiveMat: THREE.MeshStandardMaterial | null = null;

export function getVoxelWeaponSolidMaterial(): THREE.MeshStandardMaterial {
  if (!sharedSolidMat) {
    sharedSolidMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.56,
      metalness: 0.28,
    });
  }
  return sharedSolidMat;
}

export function getVoxelWeaponEmissiveMaterial(): THREE.MeshStandardMaterial {
  if (!sharedEmissiveMat) {
    sharedEmissiveMat = createVoxelEmissiveMaterial(1.1);
  }
  return sharedEmissiveMat;
}

// Paleta padrão para armamentos em voxel
const C = {
  steelDark: 0x262b30,
  steelMid: 0x454d55,
  steelLight: 0x8d99a6,
  chrome: 0xcfd8e3,
  black: 0x181a1d,
  woodDark: 0x5c371c,
  woodMid: 0x7d4c27,
  woodLight: 0xa46b3b,
  tan: 0xb79b6c,
  tanDark: 0x877049,
  olive: 0x4b5c34,
  oliveDark: 0x354224,
  brass: 0xd4a438,
  crimson: 0xb52b2b,
  orange: 0xe6681e,
  bottle: 0x4f7836,
  bottleLiquid: 0xc26e22,
  cloth: 0xe2dfd2,
  flameOut: 0xff6b1a,
  flameCore: 0xffe46b,
  scopeLens: 0x38bdf8,
};

function makeAsset(
  id: string,
  gripKind: WeaponGripKind,
  twoHanded: boolean,
  offHandOffset: [number, number, number],
  basePitch: number,
  baseRoll: number,
  voxelSize: number,
  origin: [number, number, number],
  draw: (g: VoxelGrid) => number,
): VoxelWeaponAsset {
  const g = new VoxelGrid();
  const maxX = draw(g);
  const { solid, emissive } = g.build(voxelSize, origin);
  return {
    id,
    solidGeo: solid,
    emissiveGeo: emissive,
    gripKind,
    twoHanded,
    offHandOffset,
    basePitch,
    baseRoll,
    muzzleX: (maxX - origin[0]) * voxelSize,
  };
}

function buildWeaponAsset(id: string): VoxelWeaponAsset {
  const vs = 0.032;

  switch (id) {
    case "revolver38":
      return makeAsset(id, "pistol", false, [0.015, -0.02, -0.028], 0, 0, vs, [1.5, 1.5, 1], (g) => {
        g.box(0, 0, 0, 2, 3, 2, C.woodDark);
        g.box(1, 2, 0, 5, 2, 2, C.steelMid);
        g.box(3, 3, 0, 3, 2, 2, C.steelDark); // Tambor
        g.box(6, 3, 0, 5, 1, 2, C.steelLight); // Cano
        g.set(10, 4, 0, C.chrome);
        return 11;
      });

    case "garrucha":
      return makeAsset(id, "pistol", false, [0.015, -0.02, -0.028], 0, 0, vs, [1.5, 1.5, 1], (g) => {
        g.box(0, 0, 0, 2, 3, 2, C.woodMid);
        g.box(1, 2, 0, 4, 2, 2, C.steelDark);
        g.box(5, 3, 0, 5, 1, 2, C.chrome); // Cano duplo curto
        g.box(5, 2, 0, 4, 1, 2, C.steelMid);
        return 10;
      });

    case "pistola9mm":
      return makeAsset(id, "pistol", false, [0.015, -0.018, -0.028], 0, 0, vs, [1.5, 1.5, 1], (g) => {
        g.box(0, 0, 0, 2, 3, 2, C.black);
        g.box(0, 3, 0, 7, 1, 2, C.steelDark);
        g.box(0, 4, 0, 8, 1, 2, C.steelMid); // Ferrolho
        g.set(7, 5, 0, C.chrome); // Massa de mira
        return 8;
      });

    case "silenciada":
      return makeAsset(id, "pistol", false, [0.015, -0.018, -0.028], 0, 0, vs, [1.5, 1.5, 1], (g) => {
        g.box(0, 0, 0, 2, 3, 2, C.black);
        g.box(0, 3, 0, 7, 2, 2, C.steelDark);
        g.box(7, 3, 0, 6, 2, 2, C.black); // Supressor
        g.box(8, 4, 0, 4, 1, 2, C.steelMid);
        return 13;
      });

    case "magnum":
      return makeAsset(id, "pistol", false, [0.018, -0.02, -0.028], 0, 0, vs, [1.5, 1.5, 1], (g) => {
        g.box(0, 0, 0, 2, 3, 2, C.woodDark);
        g.box(1, 2, 0, 5, 3, 2, C.steelLight);
        g.box(3, 3, 0, 3, 2, 2, C.chrome); // Tambor cromado pesado
        g.box(6, 3, 0, 7, 2, 2, C.chrome); // Cano longo .357
        g.set(12, 5, 0, C.orange);
        return 13;
      });

    case "submetralhadora":
      return makeAsset(id, "rifle", true, [0.16, 0.015, -0.022], 0, 0, vs, [1.5, 1.5, 1], (g) => {
        g.box(-3, 3, 0, 3, 2, 2, C.black); // Coronha rebatida
        g.box(0, 0, 0, 2, 3, 2, C.black); // Empunhadura
        g.box(0, 3, 0, 8, 2, 2, C.steelDark); // Corpo
        g.box(4, -2, 0, 2, 5, 2, C.steelMid); // Carregador longo
        g.box(8, 3, 0, 5, 2, 2, C.steelMid);
        g.box(13, 4, 0, 3, 1, 2, C.steelDark);
        return 16;
      });

    case "cartucheira":
      return makeAsset(id, "rifle", true, [0.23, 0.005, -0.024], 0, 0, vs, [1.0, 2.0, 1], (g) => {
        g.box(-5, 1, 0, 5, 2, 2, C.woodDark); // Coronha madeira
        g.box(-1, 2, 0, 5, 2, 2, C.steelDark); // Receptáculo
        g.box(4, 2, 0, 12, 1, 2, C.steelLight); // Cano duplo paralelo
        g.box(4, 3, 0, 12, 1, 2, C.steelMid);
        g.box(5, 1, 0, 5, 1, 2, C.woodMid); // Telha
        return 16;
      });

    case "escopeta_tatica":
      return makeAsset(id, "rifle", true, [0.23, 0.01, -0.024], 0, 0, vs, [1.5, 1.5, 1], (g) => {
        g.box(-4, 2, 0, 4, 2, 2, C.black);
        g.box(0, 0, 0, 2, 3, 2, C.black);
        g.box(0, 3, 0, 6, 2, 2, C.steelDark);
        g.box(6, 4, 0, 10, 1, 2, C.steelMid); // Cano
        g.box(6, 3, 0, 9, 1, 2, C.steelLight); // Tubo carregador
        g.box(8, 2, 0, 4, 2, 2, C.black); // Pump
        return 16;
      });

    case "ak47":
      return makeAsset(id, "rifle", true, [0.24, 0.018, -0.024], 0, 0, vs, [1.5, 1.5, 1], (g) => {
        g.box(-6, 1, 0, 5, 2, 2, C.woodMid); // Coronha madeira
        g.box(-2, 2, 0, 3, 2, 2, C.woodDark);
        g.box(0, 0, 0, 2, 3, 2, C.woodDark); // Grip
        g.box(1, 3, 0, 7, 2, 2, C.steelDark); // Caixa da culatra
        g.box(4, 0, 0, 2, 3, 2, C.steelMid); // Carregador curvado
        g.box(5, -2, 0, 2, 2, 2, C.steelMid);
        g.box(8, 3, 0, 5, 2, 2, C.woodLight); // Guarda-mão madeira
        g.box(13, 3, 0, 6, 1, 2, C.steelDark); // Cano
        g.set(17, 4, 0, C.steelMid);
        return 19;
      });

    case "carabina":
      return makeAsset(id, "rifle", true, [0.23, 0.018, -0.024], 0, 0, vs, [1.5, 1.5, 1], (g) => {
        g.box(-6, 2, 0, 5, 2, 2, C.black); // Coronha tática
        g.box(0, 0, 0, 2, 3, 2, C.black);
        g.box(0, 3, 0, 8, 2, 2, C.steelDark);
        g.box(2, 5, 0, 5, 1, 2, C.black); // Alça de transporte/trilho
        g.box(4, -1, 0, 2, 4, 2, C.steelMid); // Carregador
        g.box(8, 3, 0, 5, 2, 2, C.black); // Handguard
        g.box(13, 4, 0, 6, 1, 2, C.steelMid);
        g.set(15, 5, 0, C.black);
        return 19;
      });

    case "scar":
      return makeAsset(id, "rifle", true, [0.23, 0.012, -0.024], 0, 0, vs, [1.5, 1.5, 1], (g) => {
        g.box(-6, 2, 0, 5, 3, 2, C.tan); // Coronha SCAR
        g.box(0, 0, 0, 2, 3, 2, C.black);
        g.box(0, 3, 0, 12, 2, 2, C.tan); // Corpo superior tan
        g.box(1, 2, 0, 6, 1, 2, C.tanDark);
        g.box(4, -1, 0, 2, 3, 2, C.tanDark); // Carregador
        g.box(7, 1, 0, 1, 2, 2, C.black); // Foregrip
        g.box(3, 5, 0, 4, 1, 2, C.black); // Holográfica
        g.box(12, 4, 0, 7, 1, 2, C.steelDark); // Cano
        return 19;
      });

    case "sniper":
      return makeAsset(id, "rifle", true, [0.26, 0.015, -0.024], 0, 0, vs, [1.5, 1.5, 1], (g) => {
        g.box(-7, 1, 0, 6, 3, 2, C.olive);
        g.box(-1, 2, 0, 10, 2, 2, C.oliveDark);
        g.box(0, 0, 0, 2, 2, 2, C.black);
        g.box(4, 1, 0, 2, 1, 2, C.black);
        // Luneta com lente azulada
        g.box(1, 4, 0, 7, 2, 2, C.black);
        g.set(1, 5, 0, C.scopeLens);
        g.set(7, 5, 0, C.scopeLens);
        // Cano longo com quebra-chamas
        g.box(9, 3, 0, 13, 1, 2, C.steelDark);
        g.box(21, 3, 0, 2, 2, 2, C.black);
        return 23;
      });

    case "metralhadora":
      return makeAsset(id, "heavy", true, [0.24, 0.015, -0.032], 0, 0, vs, [1.5, 1.5, 1.5], (g) => {
        g.box(-5, 1, 0, 4, 3, 3, C.black);
        g.box(0, 0, 0, 2, 3, 2, C.black);
        g.box(-1, 2, 0, 10, 3, 3, C.steelDark); // Corpo largo
        g.box(3, -1, 0, 4, 3, 3, C.oliveDark); // Caixa de munição
        g.box(4, 2, 0, 2, 1, 3, C.brass); // Fita de balas dourada
        g.box(2, 5, 0, 4, 1, 2, C.steelMid); // Alça
        g.box(9, 3, 0, 9, 2, 2, C.steelMid); // Cano pesado
        g.box(16, 1, 0, 1, 2, 3, C.black); // Bipé recolhido
        return 18;
      });

    case "rpg":
      return makeAsset(id, "rpg", true, [0.21, -0.01, -0.025], 0.04, 0, 0.036, [1.5, 1.5, 1.5], (g) => {
        // Tubo lançador longo passando por cima do ombro
        g.box(-10, 2, 0, 3, 3, 3, C.steelDark); // Bocal traseiro largo
        g.box(-7, 2, 0, 7, 2, 2, C.oliveDark);
        g.box(0, 2, 0, 6, 3, 3, C.woodMid); // Protetor térmico de madeira
        g.box(0, 0, 0, 2, 2, 2, C.woodDark); // Punho gatilho
        g.box(5, 0, 0, 2, 2, 2, C.black); // Punho dianteiro
        g.box(6, 2, 0, 6, 2, 2, C.oliveDark);
        // Ogiva PG-7 destacada na ponta
        g.box(12, 2, 0, 2, 2, 2, C.steelMid);
        g.box(14, 1, 0, 3, 4, 4, C.olive);
        g.box(17, 2, 0, 2, 2, 2, C.tan);
        return 19;
      });

    case "faca":
      return makeAsset(id, "melee_knife", false, [0, 0, 0], -0.45, 0, 0.028, [0.5, 1.5, 0.5], (g) => {
        g.box(0, 0, 0, 1, 4, 1, C.woodDark); // Cabo
        g.box(-1, 3, 0, 3, 1, 2, C.brass); // Guarda
        g.box(0, 4, 0, 2, 5, 1, C.chrome); // Lâmina vertical voltada para cima/frente
        g.set(1, 9, 0, C.chrome);
        g.box(2, 4, 0, 1, 4, 1, C.steelLight);
        return 4;
      });

    case "facao":
      return makeAsset(id, "melee_sword", false, [0, 0, 0], -0.42, 0, 0.032, [0.5, 1.5, 0.5], (g) => {
        g.box(0, 0, 0, 2, 4, 1, C.woodMid);
        g.box(0, 4, 0, 2, 9, 1, C.steelLight);
        g.box(2, 6, 0, 1, 7, 1, C.chrome); // Lâmina larga estilo facão
        g.set(1, 13, 0, C.chrome);
        return 4;
      });

    case "katana":
      return makeAsset(id, "melee_sword", true, [0.01, -0.055, -0.02], -0.35, 0, 0.032, [0.5, 1.5, 0.5], (g) => {
        g.box(0, -1, 0, 1, 5, 1, C.crimson); // Tsuka envolto
        g.set(0, 0, 0, C.black);
        g.set(0, 2, 0, C.black);
        g.box(-1, 4, 0, 3, 1, 2, C.brass); // Tsuba dourada
        // Longa lâmina levemente curvada para frente (+X)
        g.box(0, 5, 0, 1, 5, 1, C.chrome);
        g.box(1, 9, 0, 1, 6, 1, C.chrome);
        g.box(2, 14, 0, 1, 5, 1, C.chrome);
        g.set(2, 19, 0, C.steelLight);
        return 5;
      });

    case "taco":
      return makeAsset(id, "melee_bat", true, [0.01, 0.065, -0.022], -0.30, 0, 0.034, [0.5, 1.5, 0.5], (g) => {
        g.box(0, 0, 0, 1, 4, 1, C.black); // Fita da pegada
        g.box(0, 4, 0, 1, 3, 1, C.woodMid);
        g.box(0, 7, 0, 2, 5, 2, C.woodLight);
        g.box(0, 12, 0, 2, 4, 2, C.woodMid);
        return 3;
      });

    case "motosserra":
      return makeAsset(id, "chainsaw", true, [0.20, 0.11, -0.03], 0, 0, 0.034, [-3.0, 1.5, 1.5], (g) => {
        g.box(-4, 0, 0, 2, 3, 2, C.black); // Punho traseiro
        g.box(-2, 0, 0, 7, 4, 3, C.orange); // Motor laranja
        g.box(-1, 1, 0, 4, 2, 3, C.black); // Entrada de ar
        g.box(3, 4, 0, 2, 2, 3, C.steelMid); // Alça superior
        // Sabre longo com dentes alternados
        g.box(5, 1, 0, 10, 2, 1, C.steelLight);
        g.box(6, 3, 0, 8, 1, 1, C.steelDark);
        for (let x = 6; x <= 14; x += 2) {
          g.set(x, 3, 0, C.chrome);
          g.set(x, 0, 0, C.chrome);
        }
        g.set(15, 2, 0, C.steelDark);
        return 16;
      });

    case "molotov":
    default:
      return makeAsset(id, "bottle", false, [0, 0, 0], -0.08, 0, 0.032, [1.5, 1.5, 1.5], (g) => {
        g.box(0, 0, 0, 3, 4, 3, C.bottle); // Garrafa de vidro
        g.box(0, 1, 0, 3, 2, 3, C.bottleLiquid); // Combustível interno visível
        g.box(1, 4, 1, 1, 2, 1, C.bottle); // Gargalo
        g.box(1, 6, 1, 1, 2, 1, C.cloth); // Pano
        // Chama emissiva no topo
        g.set(1, 8, 1, C.flameOut, C.flameOut);
        g.set(1, 9, 1, C.flameCore, C.flameCore);
        g.set(0, 8, 1, C.flameOut, C.flameOut);
        return 4;
      });
  }
}

export function getVoxelWeapon(weaponId: string): VoxelWeaponAsset {
  const hit = cache.get(weaponId);
  if (hit) return hit;
  const asset = buildWeaponAsset(weaponId);
  cache.set(weaponId, asset);
  return asset;
}

export function buildVoxelWeaponMesh(weaponId: string): {
  group: THREE.Group;
  asset: VoxelWeaponAsset;
} {
  const asset = getVoxelWeapon(weaponId);
  const group = new THREE.Group();

  const solid = new THREE.Mesh(asset.solidGeo, getVoxelWeaponSolidMaterial());
  solid.castShadow = true;
  solid.receiveShadow = false;
  group.add(solid);

  if (asset.emissiveGeo) {
    const em = new THREE.Mesh(asset.emissiveGeo, getVoxelWeaponEmissiveMaterial());
    em.castShadow = false;
    em.receiveShadow = false;
    group.add(em);
  }

  return { group, asset };
}
