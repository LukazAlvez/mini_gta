import * as THREE from "three";
import { buildVoxelWeaponMesh } from "./voxelWeapons";
import { VoxelGrid } from "./voxelEngine";

const previewCache = new Map<string, string>();

let renderer: THREE.WebGLRenderer | null = null;
let scene: THREE.Scene | null = null;
let camera: THREE.PerspectiveCamera | null = null;

const solidMat = new THREE.MeshStandardMaterial({
  vertexColors: true,
  roughness: 0.55,
  metalness: 0.14,
});

function ensureRenderer() {
  if (renderer && scene && camera) return;
  renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
  renderer.setSize(96, 96);
  renderer.setPixelRatio(1);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.setClearColor(0x000000, 0);

  scene = new THREE.Scene();
  const amb = new THREE.AmbientLight(0xffffff, 1.35);
  const key = new THREE.DirectionalLight(0xfff5e0, 1.85);
  key.position.set(3, 5, 4);
  const rim = new THREE.DirectionalLight(0x93c5fd, 0.9);
  rim.position.set(-4, 2, -3);
  scene.add(amb, key, rim);

  camera = new THREE.PerspectiveCamera(34, 1, 0.05, 50);
}

function buildVoxelItemGroup(itemId: string): THREE.Group {
  const g = new VoxelGrid();
  const vs = 0.08;

  if (itemId.startsWith("ammo_")) {
    const col =
      itemId === "ammo_pistol"
        ? 0xeab308
        : itemId === "ammo_smg"
          ? 0xf97316
          : itemId === "ammo_shotgun"
            ? 0xef4444
            : itemId === "ammo_rifle"
              ? 0x22c55e
              : itemId === "ammo_heavy"
                ? 0x475569
                : 0x38bdf8;
    const dark = 0x1e293b;
    for (let ix = 0; ix < 7; ix++) {
      for (let iy = 0; iy < 5; iy++) {
        for (let iz = 0; iz < 5; iz++) {
          g.set(ix, iy, iz, iy === 4 ? dark : col);
        }
      }
    }
    // Alça / projéteis no topo
    for (let ix = 2; ix <= 4; ix++) {
      g.set(ix, 5, 2, 0xfbbf24);
    }
  } else if (itemId === "medkit") {
    for (let ix = 0; ix < 8; ix++) {
      for (let iy = 0; iy < 6; iy++) {
        for (let iz = 0; iz < 4; iz++) {
          const isCross =
            (iz === 0 || iz === 3) &&
            ((ix >= 3 && ix <= 4 && iy >= 1 && iy <= 4) || (iy >= 2 && iy <= 3 && ix >= 2 && ix <= 5));
          g.set(ix, iy, iz, isCross ? 0xef4444 : 0xf8fafc);
        }
      }
    }
    for (let ix = 2; ix <= 5; ix++) {
      g.set(ix, 6, 1, 0x94a3b8);
      g.set(ix, 6, 2, 0x94a3b8);
    }
  } else if (itemId === "armor_plate") {
    for (let ix = 0; ix < 7; ix++) {
      for (let iy = 0; iy < 8; iy++) {
        for (let iz = 0; iz < 3; iz++) {
          if (iy >= 6 && ix >= 2 && ix <= 4) continue; // gola
          const isStripe = iy === 3 && ix >= 1 && ix <= 5;
          g.set(ix, iy, iz, isStripe ? 0x38bdf8 : 0x334155);
        }
      }
    }
  } else if (itemId === "fuel_can") {
    for (let ix = 0; ix < 6; ix++) {
      for (let iy = 0; iy < 8; iy++) {
        for (let iz = 0; iz < 4; iz++) {
          if (iy >= 6 && ix <= 1) continue; // espaço da alça
          g.set(ix, iy, iz, iy === 7 && ix >= 4 ? 0xfacc15 : 0xdc2626);
        }
      }
    }
    // Bico
    g.set(0, 8, 1, 0xfacc15);
    g.set(0, 8, 2, 0xfacc15);
    g.set(1, 7, 1, 0x991b1b);
  } else if (itemId.startsWith("seed_")) {
    const badge = itemId === "seed_erva" ? 0xa855f7 : itemId === "seed_milho" ? 0xfacc15 : itemId === "seed_tomate" ? 0xef4444 : itemId === "seed_soja" ? 0x84cc16 : 0x92400e;
    for (let ix = 0; ix < 6; ix++) {
      for (let iy = 0; iy < 7; iy++) {
        for (let iz = 0; iz < 3; iz++) {
          const isBand = iy >= 3 && iy <= 4;
          g.set(ix, iy, iz, isBand ? badge : 0xd6b37c);
        }
      }
    }
  } else if (itemId.startsWith("crop_")) {
    const col = itemId === "crop_milho" ? 0xfacc15 : itemId === "crop_tomate" ? 0xef4444 : itemId === "crop_soja" ? 0xa3e635 : 0x78350f;
    for (let ix = 0; ix < 7; ix++) {
      for (let iy = 0; iy < 6; iy++) {
        for (let iz = 0; iz < 7; iz++) {
          g.set(ix, iy, iz, iy >= 4 ? col : (ix + iz) % 2 === 0 ? 0x92400e : 0xb45309);
        }
      }
    }
  } else if (itemId === "raw_erva") {
    for (let ix = 1; ix < 6; ix++) {
      for (let iy = 0; iy < 6; iy++) {
        for (let iz = 1; iz < 6; iz++) {
          if (iy === 0 && (ix === 3 || iz === 3)) g.set(ix, iy, iz, 0x166534);
          else if ((ix + iy + iz) % 2 === 0 || iy === 2) g.set(ix, iy, iz, iy >= 4 ? 0x4ade80 : 0x15803d);
        }
      }
    }
  } else if (itemId === "pack_droga") {
    for (let ix = 0; ix < 7; ix++) {
      for (let iy = 0; iy < 4; iy++) {
        for (let iz = 0; iz < 5; iz++) {
          const tape = ix === 3 || iz === 2;
          g.set(ix, iy, iz, tape ? 0xd97706 : 0xf1f5f9);
        }
      }
    }
  } else {
    // Caixote genérico
    for (let ix = 0; ix < 6; ix++) {
      for (let iy = 0; iy < 6; iy++) {
        for (let iz = 0; iz < 6; iz++) {
          g.set(ix, iy, iz, (ix + iy + iz) % 2 === 0 ? 0xb45309 : 0x78350f);
        }
      }
    }
  }

  const built = g.build(vs, [0.5, 0.5, 0.5]);
  const group = new THREE.Group();
  if (built.solid) {
    group.add(new THREE.Mesh(built.solid, solidMat));
  }
  return group;
}

/** Renderiza e guarda em cache uma prévia 3D em voxel do item ou arma (96x96 PNG data URL). */
export function getItem3DPreview(kind: "weapon" | string, itemId: string): string {
  const key = `${kind}:${itemId}`;
  const cached = previewCache.get(key);
  if (cached) return cached;

  try {
    ensureRenderer();
    if (!renderer || !scene || !camera) return "";

    const obj = new THREE.Group();
    if (kind === "weapon") {
      const w = buildVoxelWeaponMesh(itemId);
      obj.add(w.group);
    } else {
      obj.add(buildVoxelItemGroup(itemId));
    }

    // Ângulo 3/4 de exibição
    obj.rotation.set(0.28, -0.62, 0.1);
    obj.updateMatrixWorld(true);

    const box = new THREE.Box3().setFromObject(obj);
    const center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    obj.position.sub(center);

    const maxDim = Math.max(size.x, size.y, size.z, 0.25);
    const dist = (maxDim / (2 * Math.tan((camera.fov * Math.PI) / 360))) * 1.48;
    camera.position.set(0, maxDim * 0.12, dist);
    camera.lookAt(0, 0, 0);

    scene.add(obj);
    renderer.render(scene, camera);
    const url = renderer.domElement.toDataURL("image/png");
    scene.remove(obj);

    previewCache.set(key, url);
    return url;
  } catch {
    return "";
  }
}
