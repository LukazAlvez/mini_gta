import * as THREE from "three";

interface VoxelCell {
  color: number;
  emissive?: number;
}

interface MeshAccumulator {
  positions: number[];
  normals: number[];
  colors: number[];
  indices: number[];
}

const tmpCol = new THREE.Color();

// Normais e sombreamento sutil por direção para reforçar o volume 3D de cada cubo
const FACES: ReadonlyArray<{
  dx: number;
  dy: number;
  dz: number;
  nx: number;
  ny: number;
  nz: number;
  shade: number;
  corners: ReadonlyArray<readonly [number, number, number]>;
}> = [
  {
    dx: 1, dy: 0, dz: 0, nx: 1, ny: 0, nz: 0, shade: 0.96,
    corners: [[1, 0, 1], [1, 0, 0], [1, 1, 0], [1, 1, 1]],
  },
  {
    dx: -1, dy: 0, dz: 0, nx: -1, ny: 0, nz: 0, shade: 0.94,
    corners: [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]],
  },
  {
    dx: 0, dy: 1, dz: 0, nx: 0, ny: 1, nz: 0, shade: 1.04,
    corners: [[0, 1, 1], [1, 1, 1], [1, 1, 0], [0, 1, 0]],
  },
  {
    dx: 0, dy: -1, dz: 0, nx: 0, ny: -1, nz: 0, shade: 0.74,
    corners: [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]],
  },
  {
    dx: 0, dy: 0, dz: 1, nx: 0, ny: 0, nz: 1, shade: 0.90,
    corners: [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]],
  },
  {
    dx: 0, dy: 0, dz: -1, nx: 0, ny: 0, nz: -1, shade: 0.88,
    corners: [[1, 0, 0], [0, 0, 0], [0, 1, 0], [1, 1, 0]],
  },
];

function createAcc(): MeshAccumulator {
  return { positions: [], normals: [], colors: [], indices: [] };
}

function pushFace(
  acc: MeshAccumulator,
  x0: number,
  y0: number,
  z0: number,
  sx: number,
  sy: number,
  sz: number,
  face: (typeof FACES)[number],
  r: number,
  g: number,
  b: number,
) {
  const base = acc.positions.length / 3;
  const sr = r * face.shade;
  const sg = g * face.shade;
  const sb = b * face.shade;
  for (let c = 0; c < 4; c++) {
    const corner = face.corners[c];
    acc.positions.push(x0 + corner[0] * sx, y0 + corner[1] * sy, z0 + corner[2] * sz);
    acc.normals.push(face.nx, face.ny, face.nz);
    acc.colors.push(sr, sg, sb);
  }
  acc.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
}

function finalizeAcc(acc: MeshAccumulator): THREE.BufferGeometry | null {
  if (acc.indices.length === 0) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(acc.positions, 3));
  geo.setAttribute("normal", new THREE.Float32BufferAttribute(acc.normals, 3));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(acc.colors, 3));
  const use32 = acc.positions.length / 3 > 65535;
  geo.setIndex(use32 ? new THREE.Uint32BufferAttribute(acc.indices, 1) : new THREE.Uint16BufferAttribute(acc.indices, 1));
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  return geo;
}

/** Cria material PBR para voxels emissivos que multiplica o brilho emissivo pela cor linear do vértice. */
export function createVoxelEmissiveMaterial(emissiveIntensity = 0.35): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    emissive: new THREE.Color(0xffffff),
    emissiveIntensity,
    roughness: 0.42,
    metalness: 0.05,
  });
  mat.customProgramCacheKey = () => "voxel_emissive_v1";
  mat.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <emissivemap_fragment>",
      `#include <emissivemap_fragment>
#ifdef USE_COLOR
totalEmissiveRadiance *= vColor.rgb;
#endif`,
    );
  };
  return mat;
}

/** Grade esparsa de voxels com face-culling automático e conversão sRGB -> Linear. */
export class VoxelGrid {
  private cells = new Map<string, { x: number; y: number; z: number; cell: VoxelCell }>();

  private key(x: number, y: number, z: number): string {
    return `${x},${y},${z}`;
  }

  set(x: number, y: number, z: number, color: number, emissive?: number) {
    const ix = Math.round(x);
    const iy = Math.round(y);
    const iz = Math.round(z);
    this.cells.set(this.key(ix, iy, iz), { x: ix, y: iy, z: iz, cell: { color, emissive } });
  }

  clear(x: number, y: number, z: number) {
    this.cells.delete(this.key(Math.round(x), Math.round(y), Math.round(z)));
  }

  has(x: number, y: number, z: number): boolean {
    return this.cells.has(this.key(Math.round(x), Math.round(y), Math.round(z)));
  }

  box(x0: number, y0: number, z0: number, w: number, h: number, d: number, color: number, emissive?: number) {
    const ax = Math.round(x0);
    const ay = Math.round(y0);
    const az = Math.round(z0);
    const aw = Math.max(0, Math.round(w));
    const ah = Math.max(0, Math.round(h));
    const ad = Math.max(0, Math.round(d));
    for (let x = ax; x < ax + aw; x++) {
      for (let y = ay; y < ay + ah; y++) {
        for (let z = az; z < az + ad; z++) {
          this.set(x, y, z, color, emissive);
        }
      }
    }
  }

  fillEllipsoid(
    cx: number,
    cy: number,
    cz: number,
    rx: number,
    ry: number,
    rz: number,
    color: number | ((x: number, y: number, z: number) => number),
  ) {
    const x0 = Math.floor(cx - rx);
    const x1 = Math.ceil(cx + rx);
    const y0 = Math.floor(cy - ry);
    const y1 = Math.ceil(cy + ry);
    const z0 = Math.floor(cz - rz);
    const z1 = Math.ceil(cz + rz);
    for (let x = x0; x <= x1; x++) {
      const dx = (x - cx) / Math.max(0.5, rx);
      for (let y = y0; y <= y1; y++) {
        const dy = (y - cy) / Math.max(0.5, ry);
        for (let z = z0; z <= z1; z++) {
          const dz = (z - cz) / Math.max(0.5, rz);
          if (dx * dx + dy * dy + dz * dz <= 1.0) {
            const col = typeof color === "function" ? color(x, y, z) : color;
            this.set(x, y, z, col);
          }
        }
      }
    }
  }

  build(
    voxelSize: number,
    origin: [number, number, number] = [0, 0, 0],
    voxelScaleY = voxelSize,
  ): { solid: THREE.BufferGeometry; emissive: THREE.BufferGeometry | null } {
    const solid = createAcc();
    const emissive = createAcc();
    const [ox, oy, oz] = origin;

    for (const entry of this.cells.values()) {
      const { x, y, z, cell } = entry;
      const isEm = cell.emissive != null && cell.emissive > 0;
      const targetAcc = isEm ? emissive : solid;
      tmpCol.setHex(isEm ? cell.emissive! : cell.color).convertSRGBToLinear();

      const px = (x - ox) * voxelSize;
      const py = (y - oy) * voxelScaleY;
      const pz = (z - oz) * voxelSize;

      for (let fi = 0; fi < FACES.length; fi++) {
        const f = FACES[fi];
        if (this.has(x + f.dx, y + f.dy, z + f.dz)) continue;
        pushFace(targetAcc, px, py, pz, voxelSize, voxelScaleY, voxelSize, f, tmpCol.r, tmpCol.g, tmpCol.b);
      }
    }

    return {
      solid: finalizeAcc(solid) ?? new THREE.BoxGeometry(0.01, 0.01, 0.01),
      emissive: finalizeAcc(emissive),
    };
  }
}

/**
 * Converte um volume denso (fatias PNG/Uint8ClampedArray) diretamente em uma malha 3D Voxel
 * com remoção de faces internas (face-culling nos 6 vizinhos).
 */
export function buildVoxelVolumeGeometry(
  colorData: Uint8ClampedArray,
  emissiveData: Uint8ClampedArray | null,
  frameW: number,
  frameH: number,
  slices: number,
  worldLen: number,
  worldWid: number,
  worldHeight: number,
  yBase = 0.03,
): { solid: THREE.BufferGeometry; emissive: THREE.BufferGeometry | null } {
  const texW = frameW * slices;
  const vx = worldLen / Math.max(1, frameW);
  const vy = worldHeight / Math.max(1, slices);
  const vz = worldWid / Math.max(1, frameH);
  const halfL = worldLen * 0.5;
  const halfW = worldWid * 0.5;

  const isOccupied = (ix: number, iy: number, iz: number): boolean => {
    if (ix < 0 || ix >= frameW || iy < 0 || iy >= slices || iz < 0 || iz >= frameH) return false;
    const row = iz;
    const idx = (row * texW + iy * frameW + ix) * 4;
    return colorData[idx + 3] >= 128;
  };

  const solid = createAcc();
  const emissive = createAcc();

  for (let iy = 0; iy < slices; iy++) {
    const xOff = iy * frameW;
    const py = yBase + iy * vy;
    for (let iz = 0; iz < frameH; iz++) {
      const row = iz;
      const pz = -halfW + iz * vz;
      for (let ix = 0; ix < frameW; ix++) {
        const idx = (row * texW + xOff + ix) * 4;
        if (colorData[idx + 3] < 128) continue;

        const isEm =
          !!emissiveData &&
          emissiveData[idx + 3] >= 128 &&
          (emissiveData[idx] > 4 || emissiveData[idx + 1] > 4 || emissiveData[idx + 2] > 4);

        const targetAcc = isEm ? emissive : solid;
        const rByte = isEm ? emissiveData![idx] : colorData[idx];
        const gByte = isEm ? emissiveData![idx + 1] : colorData[idx + 1];
        const bByte = isEm ? emissiveData![idx + 2] : colorData[idx + 2];
        tmpCol.setRGB(rByte / 255, gByte / 255, bByte / 255).convertSRGBToLinear();

        const px = -halfL + ix * vx;
        for (let fi = 0; fi < FACES.length; fi++) {
          const f = FACES[fi];
          if (isOccupied(ix + f.dx, iy + f.dy, iz + f.dz)) continue;
          pushFace(targetAcc, px, py, pz, vx, vy, vz, f, tmpCol.r, tmpCol.g, tmpCol.b);
        }
      }
    }
  }

  return {
    solid: finalizeAcc(solid) ?? new THREE.BoxGeometry(0.1, 0.1, 0.1),
    emissive: finalizeAcc(emissive),
  };
}
