import * as THREE from "three";
import type { SandboxObjectKind } from "@cc/shared";
import { createVoxelEmissiveMaterial, VoxelGrid } from "./voxelEngine";

interface CachedSandboxGeo {
  solid: THREE.BufferGeometry;
  emissive: THREE.BufferGeometry | null;
}

const geoCache = new Map<SandboxObjectKind, CachedSandboxGeo>();
const solidMat = new THREE.MeshStandardMaterial({
  vertexColors: true,
  roughness: 0.78,
  metalness: 0.08,
});
const emissiveMat = createVoxelEmissiveMaterial(1.1);
const ghostSolidMat = new THREE.MeshStandardMaterial({
  vertexColors: true,
  transparent: true,
  opacity: 0.52,
  roughness: 0.6,
  depthWrite: false,
});

function buildSandboxGeo(kind: SandboxObjectKind): CachedSandboxGeo {
  const cached = geoCache.get(kind);
  if (cached) return cached;

  let res: { solid: THREE.BufferGeometry | null; emissive: THREE.BufferGeometry | null };

  if (kind === "ramp") {
    // 4.6m (X) x 2.8m (Z) x 1.65m (Y) -> voxel = 0.2m => 23 x 14 x 9
    const vs = 0.2;
    const g = new VoxelGrid();
    const nx = 23;
    const nz = 14;
    for (let ix = 0; ix < nx; ix++) {
      const t = ix / (nx - 1);
      const topY = Math.max(1, Math.round(t * 8.2));
      for (let iz = 0; iz < nz; iz++) {
        const isRail = iz === 0 || iz === nz - 1;
        for (let iy = 0; iy <= topY; iy++) {
          let col = 0x4b5563;
          if (iy === topY) {
            if (isRail) {
              col = ix % 2 === 0 ? 0xfacc15 : 0x1e293b;
            } else if (ix >= nx - 2) {
              col = 0xf59e0b; // borda de salto
            } else if (iz === 6 || iz === 7) {
              col = ix % 3 === 0 ? 0xfacc15 : 0x374151;
            } else {
              col = 0x374151;
            }
          } else if (isRail || ix === nx - 1) {
            col = (ix + iy) % 2 === 0 ? 0x94a3b8 : 0x64748b;
          }
          g.set(ix, iy, iz, col);
        }
      }
    }
    res = g.build(vs, [0.5, 0, 0.5]);
  } else if (kind === "house") {
    // 5.2m x 4.4m x 3.4m -> voxel = 0.25m => 21 x 18 x 14
    const vs = 0.25;
    const g = new VoxelGrid();
    const nx = 21, nz = 18, ny = 10;
    for (let ix = 0; ix < nx; ix++) {
      for (let iz = 0; iz < nz; iz++) {
        const wall = ix === 0 || ix === nx - 1 || iz === 0 || iz === nz - 1;
        for (let iy = 0; iy < ny; iy++) {
          if (!wall && iy > 0) continue;
          const isDoor = iz === nz - 1 && ix >= 9 && ix <= 11 && iy >= 1 && iy <= 6;
          const isWinFront = iz === nz - 1 && (ix >= 3 && ix <= 5 || ix >= 15 && ix <= 17) && iy >= 4 && iy <= 6;
          const isWinSide = (ix === 0 || ix === nx - 1) && iz >= 7 && iz <= 10 && iy >= 4 && iy <= 6;
          if (isDoor) {
            g.set(ix, iy, iz, 0x7c2d12);
          } else if (isWinFront || isWinSide) {
            g.set(ix, iy, iz, 0xfef08a, 0xfef08a);
          } else if (iy === 0) {
            g.set(ix, iy, iz, 0x64748b);
          } else {
            g.set(ix, iy, iz, 0xfef3c7);
          }
        }
        // Telhado cerâmico inclinado
        const roofH = Math.min(4, Math.floor((Math.min(iz, nz - 1 - iz)) * 0.45));
        for (let ry = 0; ry <= roofH; ry++) {
          g.set(ix, ny + ry, iz, (ix + iz) % 2 === 0 ? 0xc2410c : 0x9a3412);
        }
      }
    }
    res = g.build(vs, [0.5, 0, 0.5]);
  } else if (kind === "tent") {
    // 3.2m x 2.6m x 2.3m -> voxel = 0.2m => 16 x 13 x 12
    const vs = 0.2;
    const g = new VoxelGrid();
    const nx = 16, nz = 13;
    // 4 postes
    for (const px of [1, nx - 2]) {
      for (const pz of [1, nz - 2]) {
        for (let iy = 0; iy < 9; iy++) g.set(px, iy, pz, 0x78350f);
      }
    }
    // Balcão
    for (let ix = 2; ix <= nx - 3; ix++) {
      for (let iz = 2; iz <= 4; iz++) {
        for (let iy = 0; iy < 4; iy++) g.set(ix, iy, iz, iy === 3 ? 0xd97706 : 0x92400e);
      }
    }
    // Toldo listrado
    for (let ix = 0; ix < nx; ix++) {
      for (let iz = 0; iz < nz; iz++) {
        const edgeDrop = iz === 0 || iz === nz - 1 ? 8 : 9;
        const col = ix % 2 === 0 ? 0xef4444 : 0xfacc15;
        g.set(ix, edgeDrop, iz, col);
        if (iz > 1 && iz < nz - 2 && ix > 1 && ix < nx - 2) {
          g.set(ix, 10, iz, col);
        }
      }
    }
    res = g.build(vs, [0.5, 0, 0.5]);
  } else if (kind === "pole") {
    // Poste de luz 5.0m -> voxel = 0.2m
    const vs = 0.2;
    const g = new VoxelGrid();
    for (let iy = 0; iy < 24; iy++) {
      g.set(2, iy, 2, iy < 3 ? 0x475569 : 0x94a3b8);
    }
    for (let ix = 2; ix <= 5; ix++) {
      g.set(ix, 23, 2, 0x64748b);
    }
    g.set(5, 22, 2, 0xfef08a, 0xfef08a);
    g.set(6, 22, 2, 0xfef08a, 0xfef08a);
    res = g.build(vs, [0.5, 0, 0.5]);
  } else if (kind === "fence") {
    // Cerca/Barricada 2.8m x 0.5m x 1.15m -> voxel = 0.15m => 19 x 3 x 8
    const vs = 0.15;
    const g = new VoxelGrid();
    for (let ix = 0; ix < 19; ix++) {
      const isPost = ix === 1 || ix === 9 || ix === 17;
      for (let iy = 0; iy < 7; iy++) {
        if (isPost) {
          g.set(ix, iy, 1, 0x475569);
        } else if (iy === 2 || iy === 5) {
          g.set(ix, iy, 1, ix % 2 === 0 ? 0xfacc15 : 0x1e293b);
        }
      }
    }
    res = g.build(vs, [0.5, 0, 0.5]);
  } else if (kind === "tree") {
    // Ipê Amarelo voxel 4.4m -> voxel = 0.25m
    const vs = 0.25;
    const g = new VoxelGrid();
    for (let iy = 0; iy < 10; iy++) {
      g.set(4, iy, 4, 0x5c3a21);
      if (iy < 3) {
        g.set(3, iy, 4, 0x5c3a21);
        g.set(4, iy, 3, 0x5c3a21);
      }
    }
    for (let dx = -3; dx <= 3; dx++) {
      for (let dz = -3; dz <= 3; dz++) {
        for (let dy = 8; dy <= 15; dy++) {
          const dist = Math.hypot(dx, dz, (dy - 11.5) * 0.9);
          if (dist <= 3.3) {
            const col = (dx + dy + dz) % 3 === 0 ? 0xf59e0b : 0xfacc15;
            g.set(4 + dx, dy, 4 + dz, col);
          }
        }
      }
    }
    res = g.build(vs, [0.5, 0, 0.5]);
  } else {
    // crate: Caixote 1.1m x 1.1m x 1.1m -> voxel = 0.14m => 8 x 8 x 8
    const vs = 0.14;
    const g = new VoxelGrid();
    for (let ix = 0; ix < 8; ix++) {
      for (let iy = 0; iy < 8; iy++) {
        for (let iz = 0; iz < 8; iz++) {
          const edge =
            ix === 0 || ix === 7 || iy === 0 || iy === 7 || iz === 0 || iz === 7;
          const border =
            (ix === 0 || ix === 7) && (iy === 0 || iy === 7 || iz === 0 || iz === 7) ||
            (iy === 0 || iy === 7) && (iz === 0 || iz === 7);
          const diag = ix === iy || ix === 7 - iy || iz === iy;
          if (!edge) continue;
          g.set(ix, iy, iz, border || diag ? 0x78350f : 0xb45309);
        }
      }
    }
    res = g.build(vs, [0.5, 0, 0.5]);
  }

  const out: CachedSandboxGeo = {
    solid: res.solid ?? new THREE.BoxGeometry(1, 1, 1),
    emissive: res.emissive,
  };
  geoCache.set(kind, out);
  return out;
}

export function createSandboxObjectMesh(kind: SandboxObjectKind, ghost = false): THREE.Group {
  const { solid, emissive } = buildSandboxGeo(kind);
  const group = new THREE.Group();
  const sMesh = new THREE.Mesh(solid, ghost ? ghostSolidMat : solidMat);
  if (!ghost) {
    sMesh.castShadow = true;
    sMesh.receiveShadow = true;
  }
  group.add(sMesh);
  if (emissive && !ghost) {
    const eMesh = new THREE.Mesh(emissive, emissiveMat);
    group.add(eMesh);
  }
  return group;
}
