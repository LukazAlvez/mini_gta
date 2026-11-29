import * as THREE from "three";
import {
  BREAK_LINE_X,
  CORNER_GAP,
  FOOT_SPOT,
  HEAD_SPOT,
  POCKETS,
  SIDE_GAP,
  TABLE_HEIGHT,
  TABLE_WIDTH,
} from "@cc/shared";

/**
 * 1000 x 500 logical physics units map to 10.0 x 5.0 Three.js world units,
 * centered horizontally around (0, TABLE_SURFACE_Y, 0).
 */
export const WORLD_SCALE = 0.01;
export const TABLE_W = TABLE_WIDTH * WORLD_SCALE;
export const TABLE_D = TABLE_HEIGHT * WORLD_SCALE;
export const TABLE_SURFACE_Y = 2.0;
export const BALL_WORLD_RADIUS = 0.14;

export function physicsToWorldX(px: number): number {
  return (px - TABLE_WIDTH / 2) * WORLD_SCALE;
}

export function physicsToWorldZ(py: number): number {
  return (py - TABLE_HEIGHT / 2) * WORLD_SCALE;
}

export function worldToPhysicsX(wx: number): number {
  return wx / WORLD_SCALE + TABLE_WIDTH / 2;
}

export function worldToPhysicsY(wz: number): number {
  return wz / WORLD_SCALE + TABLE_HEIGHT / 2;
}

interface VoxelBoxEntry {
  x: number;
  y: number;
  z: number;
  sx: number;
  sy: number;
  sz: number;
  color: number;
}

type VoxelBucket = "matte" | "wood" | "brass" | "gloss" | "emissive";

class VoxelBatchBuilder {
  private readonly buckets: Record<VoxelBucket, VoxelBoxEntry[]> = {
    matte: [],
    wood: [],
    brass: [],
    gloss: [],
    emissive: [],
  };

  public addBox(
    bucket: VoxelBucket,
    x: number,
    y: number,
    z: number,
    sx: number,
    sy: number,
    sz: number,
    color: number,
  ): void {
    this.buckets[bucket].push({ x, y, z, sx, sy, sz, color });
  }

  public addGroundedBox(
    bucket: VoxelBucket,
    x: number,
    bottomY: number,
    z: number,
    sx: number,
    sy: number,
    sz: number,
    color: number,
  ): void {
    this.addBox(bucket, x, bottomY + sy / 2, z, sx, sy, sz, color);
  }

  public buildGroup(
    name: string,
    castShadows: boolean,
    receiveShadows: boolean,
  ): { group: THREE.Group; disposables: Array<{ dispose: () => void }> } {
    const group = new THREE.Group();
    group.name = name;
    const disposables: Array<{ dispose: () => void }> = [];

    const unitBox = new THREE.BoxGeometry(1, 1, 1);
    disposables.push(unitBox);

    const materials: Record<VoxelBucket, THREE.MeshStandardMaterial> = {
      matte: new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: 0.84,
        metalness: 0.04,
      }),
      wood: new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: 0.56,
        metalness: 0.08,
      }),
      brass: new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: 0.24,
        metalness: 0.88,
      }),
      gloss: new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: 0.22,
        metalness: 0.14,
      }),
      emissive: new THREE.MeshStandardMaterial({
        color: 0xffffff,
        emissive: 0xffffff,
        emissiveIntensity: 0.9,
        roughness: 0.3,
        metalness: 0.0,
        toneMapped: false,
      }),
    };

    const dummy = new THREE.Object3D();
    const colorObj = new THREE.Color();

    (Object.keys(this.buckets) as VoxelBucket[]).forEach((bucketKey) => {
      const entries = this.buckets[bucketKey];
      if (entries.length === 0) return;

      const mat = materials[bucketKey];
      disposables.push(mat);

      const inst = new THREE.InstancedMesh(unitBox, mat, entries.length);
      inst.castShadow = castShadows && bucketKey !== "emissive";
      inst.receiveShadow = receiveShadows && bucketKey !== "emissive";

      for (let i = 0; i < entries.length; i++) {
        const e = entries[i];
        dummy.position.set(e.x, e.y, e.z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(e.sx, e.sy, e.sz);
        dummy.updateMatrix();
        inst.setMatrixAt(i, dummy.matrix);
        colorObj.setHex(e.color);
        inst.setColorAt(i, colorObj);
      }

      inst.instanceMatrix.needsUpdate = true;
      if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
      inst.computeBoundingSphere();
      group.add(inst);
    });

    return { group, disposables };
  }
}

function createVoxelFeltTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 1024;
  canvas.height = 512;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const tile = 16;
    for (let y = 0; y < canvas.height; y += tile) {
      for (let x = 0; x < canvas.width; x += tile) {
        const checker = ((x / tile + y / tile) & 1) === 0;
        const distCenter = Math.hypot(
          (x + tile / 2 - canvas.width / 2) / (canvas.width / 2),
          (y + tile / 2 - canvas.height / 2) / (canvas.height / 2),
        );
        const shade = Math.max(0, 1 - distCenter * 0.28);
        const r = Math.round((checker ? 19 : 15) * shade + 4);
        const g = Math.round((checker ? 114 : 105) * shade + 12);
        const b = Math.round((checker ? 86 : 79) * shade + 10);
        ctx.fillStyle = `rgb(${r},${g},${b})`;
        ctx.fillRect(x, y, tile, tile);
      }
    }

    const breakX = Math.round((BREAK_LINE_X / TABLE_WIDTH) * canvas.width);
    ctx.fillStyle = "rgba(244, 240, 224, 0.26)";
    ctx.fillRect(breakX - 1, 10, 3, canvas.height - 20);

    const headX = Math.round((HEAD_SPOT.x / TABLE_WIDTH) * canvas.width);
    const headY = Math.round((HEAD_SPOT.y / TABLE_HEIGHT) * canvas.height);
    ctx.fillStyle = "rgba(244, 240, 224, 0.36)";
    ctx.fillRect(headX - 4, headY - 4, 8, 8);

    const footX = Math.round((FOOT_SPOT.x / TABLE_WIDTH) * canvas.width);
    const footY = Math.round((FOOT_SPOT.y / TABLE_HEIGHT) * canvas.height);
    ctx.fillStyle = "rgba(244, 240, 224, 0.42)";
    ctx.fillRect(footX - 5, footY - 5, 10, 10);

    for (const p of POCKETS) {
      const px = (p.x / TABLE_WIDTH) * canvas.width;
      const py = (p.y / TABLE_HEIGHT) * canvas.height;
      const pr = (p.radius / TABLE_WIDTH) * canvas.width;

      ctx.fillStyle = "#09090b";
      const step = 6;
      for (let dy = -pr - step; dy <= pr + step; dy += step) {
        for (let dx = -pr - step; dx <= pr + step; dx += step) {
          if (dx * dx + dy * dy <= (pr + 2) * (pr + 2)) {
            ctx.fillRect(Math.round(px + dx - step / 2), Math.round(py + dy - step / 2), step, step);
          }
        }
      }
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

export function buildVoxelBilliardsTable(maxAnisotropy: number): {
  group: THREE.Group;
  disposables: Array<{ dispose: () => void }>;
} {
  const root = new THREE.Group();
  root.name = "VoxelBilliardsTable";
  const disposables: Array<{ dispose: () => void }> = [];
  const vb = new VoxelBatchBuilder();

  const halfW = TABLE_W / 2;
  const halfD = TABLE_D / 2;
  const yFelt = TABLE_SURFACE_Y;

  const feltTex = createVoxelFeltTexture(maxAnisotropy);
  disposables.push(feltTex);
  const feltGeo = new THREE.BoxGeometry(TABLE_W + 0.12, 0.16, TABLE_D + 0.12);
  const feltMat = new THREE.MeshStandardMaterial({
    map: feltTex,
    roughness: 0.88,
    metalness: 0.02,
  });
  disposables.push(feltGeo, feltMat);
  const feltMesh = new THREE.Mesh(feltGeo, feltMat);
  feltMesh.position.set(0, yFelt - 0.08, 0);
  feltMesh.receiveShadow = true;
  root.add(feltMesh);

  vb.addGroundedBox("wood", 0, yFelt - 0.56, 0, TABLE_W + 0.55, 0.42, TABLE_D + 0.55, 0x3f1d10);
  vb.addGroundedBox("wood", 0, yFelt - 0.68, 0, TABLE_W + 0.22, 0.14, TABLE_D + 0.22, 0x2d130a);

  for (let x = -4.2; x <= 4.21; x += 1.4) {
    vb.addBox("brass", x, yFelt - 0.36, halfD + 0.29, 0.16, 0.1, 0.06, 0xd4ae58);
    vb.addBox("brass", x, yFelt - 0.36, -halfD - 0.29, 0.16, 0.1, 0.06, 0xd4ae58);
  }

  vb.addBox("wood", 0, yFelt - 0.44, halfD + 0.34, 1.5, 0.22, 0.16, 0x240f07);
  vb.addBox("brass", 0, yFelt - 0.35, halfD + 0.43, 1.32, 0.06, 0.05, 0xc8a253);

  const legPositions: Array<[number, number]> = [
    [-halfW + 0.45, -halfD + 0.42],
    [halfW - 0.45, -halfD + 0.42],
    [-halfW + 0.45, halfD - 0.42],
    [halfW - 0.45, halfD - 0.42],
  ];
  for (const [lx, lz] of legPositions) {
    vb.addGroundedBox("brass", lx, 0, lz, 0.56, 0.12, 0.56, 0xc79e4a);
    vb.addGroundedBox("wood", lx, 0.12, lz, 0.64, 0.24, 0.64, 0x452012);
    vb.addGroundedBox("wood", lx, 0.36, lz, 0.46, 0.44, 0.46, 0x582a18);
    vb.addGroundedBox("wood", lx, 0.8, lz, 0.6, 0.2, 0.6, 0x3b1a0e);
    vb.addGroundedBox("brass", lx, 0.87, lz, 0.64, 0.06, 0.64, 0xd6b05c);
    vb.addGroundedBox("wood", lx, 1.0, lz, 0.5, 0.44, 0.5, 0x512615);
    vb.addGroundedBox("wood", lx, 1.44, lz, 0.66, 0.18, 0.66, 0x3f1d10);
  }

  vb.addGroundedBox("wood", 0, 0.42, 0, TABLE_W - 1.1, 0.14, 0.22, 0x38190d);
  vb.addGroundedBox("wood", -halfW + 0.45, 0.42, 0, 0.22, 0.14, TABLE_D - 1.1, 0x38190d);
  vb.addGroundedBox("wood", halfW - 0.45, 0.42, 0, 0.22, 0.14, TABLE_D - 1.1, 0x38190d);

  const cornerGapW = CORNER_GAP * WORLD_SCALE;
  const sideGapW = SIDE_GAP * WORLD_SCALE;
  const railHeight = 0.22;
  const cushionThick = 0.14;
  const woodRailThick = 0.44;
  const woodRailHeight = 0.28;

  const longSegLen = halfW - cornerGapW - sideGapW;
  const longLeftCenter = -halfW + cornerGapW + longSegLen / 2;
  const longRightCenter = halfW - cornerGapW - longSegLen / 2;
  const shortSegLen = TABLE_D - cornerGapW * 2;

  const cushionColor = 0x0f6349;
  const cushionTrim = 0x0a4936;
  for (const cx of [longLeftCenter, longRightCenter]) {
    vb.addGroundedBox("matte", cx, yFelt, -halfD - cushionThick / 2, longSegLen, railHeight, cushionThick, cushionColor);
    vb.addGroundedBox("matte", cx, yFelt + railHeight, -halfD - cushionThick / 2, longSegLen, 0.03, cushionThick, cushionTrim);
    vb.addGroundedBox("wood", cx, yFelt - 0.02, -halfD - cushionThick - woodRailThick / 2, longSegLen + 0.08, woodRailHeight, woodRailThick, 0x5c2c18);
    vb.addGroundedBox("wood", cx, yFelt + woodRailHeight - 0.02, -halfD - cushionThick - woodRailThick / 2, longSegLen + 0.04, 0.05, woodRailThick - 0.08, 0x6e371f);
  }
  for (const cx of [longLeftCenter, longRightCenter]) {
    vb.addGroundedBox("matte", cx, yFelt, halfD + cushionThick / 2, longSegLen, railHeight, cushionThick, cushionColor);
    vb.addGroundedBox("matte", cx, yFelt + railHeight, halfD + cushionThick / 2, longSegLen, 0.03, cushionThick, cushionTrim);
    vb.addGroundedBox("wood", cx, yFelt - 0.02, halfD + cushionThick + woodRailThick / 2, longSegLen + 0.08, woodRailHeight, woodRailThick, 0x5c2c18);
    vb.addGroundedBox("wood", cx, yFelt + woodRailHeight - 0.02, halfD + cushionThick + woodRailThick / 2, longSegLen + 0.04, 0.05, woodRailThick - 0.08, 0x6e371f);
  }
  for (const side of [-1, 1]) {
    const xCushion = side * (halfW + cushionThick / 2);
    const xWood = side * (halfW + cushionThick + woodRailThick / 2);
    vb.addGroundedBox("matte", xCushion, yFelt, 0, cushionThick, railHeight, shortSegLen, cushionColor);
    vb.addGroundedBox("matte", xCushion, yFelt + railHeight, 0, cushionThick, 0.03, shortSegLen, cushionTrim);
    vb.addGroundedBox("wood", xWood, yFelt - 0.02, 0, woodRailThick, woodRailHeight, shortSegLen + 0.08, 0x5c2c18);
    vb.addGroundedBox("wood", xWood, yFelt + woodRailHeight - 0.02, 0, woodRailThick - 0.08, 0.05, shortSegLen + 0.04, 0x6e371f);
  }

  const railOuterX = halfW + cushionThick + woodRailThick;
  const railOuterZ = halfD + cushionThick + woodRailThick;

  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      vb.addGroundedBox("brass", sx * (railOuterX - 0.16), yFelt - 0.04, sz * (railOuterZ - 0.16), 0.36, 0.36, 0.36, 0xd4ae58);
      vb.addGroundedBox("brass", sx * (railOuterX - 0.5), yFelt - 0.02, sz * (railOuterZ - 0.18), 0.38, 0.34, 0.32, 0xbd9440);
      vb.addGroundedBox("brass", sx * (railOuterX - 0.18), yFelt - 0.02, sz * (railOuterZ - 0.5), 0.32, 0.34, 0.38, 0xbd9440);
      vb.addGroundedBox("matte", sx * (halfW + 0.1), yFelt - 0.58, sz * (halfD + 0.1), 0.46, 0.46, 0.46, 0x161214);
    }
  }

  for (const sz of [-1, 1]) {
    vb.addGroundedBox("brass", 0, yFelt - 0.03, sz * (railOuterZ - 0.17), 0.72, 0.35, 0.34, 0xd4ae58);
    vb.addGroundedBox("matte", 0, yFelt - 0.58, sz * (halfD + 0.12), 0.52, 0.46, 0.42, 0x161214);
  }

  const sightY = yFelt + woodRailHeight + 0.035;
  const sightLongXs = [-3.75, -2.5, -1.25, 1.25, 2.5, 3.75];
  for (const sx of sightLongXs) {
    vb.addBox("brass", sx, sightY, -halfD - cushionThick - woodRailThick / 2, 0.09, 0.03, 0.09, 0xe8c97b);
    vb.addBox("brass", sx, sightY, halfD + cushionThick + woodRailThick / 2, 0.09, 0.03, 0.09, 0xe8c97b);
  }
  const sightShortZs = [-1.25, 0, 1.25];
  for (const sz of sightShortZs) {
    vb.addBox("brass", -halfW - cushionThick - woodRailThick / 2, sightY, sz, 0.09, 0.03, 0.09, 0xe8c97b);
    vb.addBox("brass", halfW + cushionThick + woodRailThick / 2, sightY, sz, 0.09, 0.03, 0.09, 0xe8c97b);
  }

  const lampY = 6.9;
  vb.addGroundedBox("brass", -2.2, lampY + 0.4, 0, 0.1, 2.6, 0.1, 0xc8a253);
  vb.addGroundedBox("brass", 2.2, lampY + 0.4, 0, 0.1, 2.6, 0.1, 0xc8a253);
  vb.addBox("brass", 0, lampY + 0.45, 0, 5.2, 0.14, 0.14, 0xd4ae58);
  for (const lx of [-2.2, 0, 2.2]) {
    vb.addGroundedBox("brass", lx, lampY + 0.25, 0, 0.28, 0.18, 0.28, 0xd4ae58);
    vb.addGroundedBox("gloss", lx, lampY + 0.05, 0, 0.85, 0.22, 0.85, 0x167855);
    vb.addGroundedBox("gloss", lx, lampY - 0.16, 0, 1.25, 0.22, 1.25, 0x126246);
    vb.addGroundedBox("brass", lx, lampY - 0.22, 0, 1.32, 0.07, 1.32, 0xe0ba63);
    vb.addGroundedBox("emissive", lx, lampY - 0.26, 0, 0.46, 0.16, 0.46, 0xffe4a8);
  }

  const built = vb.buildGroup("VoxelTableGeometry", true, true);
  root.add(built.group);
  disposables.push(...built.disposables);

  return { group: root, disposables };
}

export function buildRetroVoxelBar(): {
  group: THREE.Group;
  disposables: Array<{ dispose: () => void }>;
} {
  const root = new THREE.Group();
  root.name = "RetroVoxelBarEnvironment";
  const disposables: Array<{ dispose: () => void }> = [];
  const vb = new VoxelBatchBuilder();

  const tileSize = 1.6;
  const tilesX = 18;
  const tilesZ = 15;
  const startX = -((tilesX - 1) * tileSize) / 2;
  const startZ = -((tilesZ - 1) * tileSize) / 2;
  for (let ix = 0; ix < tilesX; ix++) {
    for (let iz = 0; iz < tilesZ; iz++) {
      const tx = startX + ix * tileSize;
      const tz = startZ + iz * tileSize;
      const alt = (ix + iz) % 2 === 0;
      const color = alt ? 0x2c2026 : 0x22181e;
      vb.addBox("matte", tx, -0.1, tz, tileSize - 0.03, 0.2, tileSize - 0.03, color);
    }
  }

  vb.addGroundedBox("matte", 0, 0.0, 0, 12.6, 0.035, 7.6, 0x5c2329);
  vb.addGroundedBox("matte", 0, 0.015, 0, 11.8, 0.035, 6.8, 0xc78938);
  vb.addGroundedBox("matte", 0, 0.03, 0, 11.2, 0.035, 6.2, 0x3b1b22);

  const backZ = -9.2;
  const leftX = -12.6;
  const rightX = 12.6;

  vb.addGroundedBox("wood", 0, 0, backZ, 26.0, 2.4, 0.5, 0x3d1e15);
  vb.addGroundedBox("matte", 0, 2.4, backZ, 26.0, 6.8, 0.45, 0x2a1b28);
  vb.addGroundedBox("wood", 0, 2.35, backZ + 0.26, 26.0, 0.16, 0.14, 0x6b3a22);

  vb.addGroundedBox("wood", leftX, 0, 0, 0.5, 2.4, 20.0, 0x3d1e15);
  vb.addGroundedBox("matte", leftX, 2.4, 0, 0.45, 6.8, 20.0, 0x251a26);
  vb.addGroundedBox("wood", leftX + 0.26, 2.35, 0, 0.14, 0.16, 20.0, 0x6b3a22);

  vb.addGroundedBox("wood", rightX, 0, 0, 0.5, 2.4, 20.0, 0x3d1e15);
  vb.addGroundedBox("matte", rightX, 2.4, 0, 0.45, 6.8, 20.0, 0x251a26);
  vb.addGroundedBox("wood", rightX - 0.26, 2.35, 0, 0.14, 0.16, 20.0, 0x6b3a22);

  const barX = -1.2;
  const barZ = -6.7;
  vb.addGroundedBox("wood", barX, 0, barZ, 9.6, 2.2, 1.3, 0x4b2416);
  for (let bx = barX - 4.4; bx <= barX + 4.41; bx += 0.55) {
    vb.addGroundedBox("wood", bx, 0.22, barZ + 0.68, 0.24, 1.72, 0.1, 0x66341f);
  }
  vb.addGroundedBox("brass", barX, 0.32, barZ + 0.92, 9.4, 0.1, 0.1, 0xd8b159);
  for (let fx = barX - 4.2; fx <= barX + 4.21; fx += 2.1) {
    vb.addGroundedBox("brass", fx, 0.0, barZ + 0.92, 0.1, 0.34, 0.1, 0xb88f3b);
  }
  vb.addGroundedBox("wood", barX, 2.2, barZ + 0.08, 10.2, 0.22, 1.75, 0x733c23);
  vb.addGroundedBox("emissive", barX, 2.08, barZ + 0.72, 9.6, 0.07, 0.07, 0xffae47);

  const glassColors = [0xff6b4a, 0x2dd4bf, 0xfacc15, 0xf472b6];
  for (let i = 0; i < 4; i++) {
    const gx = barX - 3.3 + i * 2.2;
    vb.addGroundedBox("gloss", gx, 2.42, barZ + 0.25, 0.22, 0.34, 0.22, glassColors[i]);
    vb.addGroundedBox("emissive", gx, 2.74, barZ + 0.25, 0.16, 0.06, 0.16, 0xfff5d6);
  }

  const stoolColors = [0xd94848, 0x1c9b8b, 0xd94848, 0x1c9b8b, 0xd94848];
  for (let i = 0; i < 5; i++) {
    const sx = barX - 3.6 + i * 1.8;
    const sz = barZ + 1.48;
    vb.addGroundedBox("brass", sx, 0, sz, 0.65, 0.08, 0.65, 0xc7c2b6);
    vb.addGroundedBox("brass", sx, 0.08, sz, 0.14, 1.38, 0.14, 0xbdb7aa);
    vb.addGroundedBox("brass", sx, 0.56, sz, 0.52, 0.07, 0.52, 0xc7c2b6);
    vb.addGroundedBox("gloss", sx, 1.46, sz, 0.76, 0.24, 0.76, stoolColors[i]);
    vb.addGroundedBox("brass", sx, 1.42, sz, 0.8, 0.06, 0.8, 0xe0d9ca);
  }

  const shelfZ = backZ + 0.65;
  vb.addGroundedBox("wood", barX, 2.7, shelfZ, 8.8, 0.16, 0.7, 0x5c2e1b);
  vb.addGroundedBox("wood", barX, 3.85, shelfZ, 8.8, 0.16, 0.7, 0x5c2e1b);
  vb.addGroundedBox("emissive", barX, 2.62, shelfZ - 0.2, 8.4, 0.06, 0.06, 0xffc66d);
  vb.addGroundedBox("emissive", barX, 3.77, shelfZ - 0.2, 8.4, 0.06, 0.06, 0x38d9c0);

  const bottlePalette = [
    0xe65239, 0x22b89b, 0xf2b738, 0x9b5de5, 0x3b82f6, 0xec4899, 0x16a34a, 0xf97316,
  ];
  for (let row = 0; row < 2; row++) {
    const baseY = row === 0 ? 2.86 : 4.01;
    for (let i = 0; i < 16; i++) {
      const bx = barX - 3.9 + i * 0.52;
      const col = bottlePalette[(i + row * 3) % bottlePalette.length];
      const h = 0.44 + ((i * 7 + row * 5) % 3) * 0.12;
      vb.addGroundedBox("gloss", bx, baseY, shelfZ + 0.02, 0.24, h, 0.24, col);
      vb.addGroundedBox("gloss", bx, baseY + h, shelfZ + 0.02, 0.1, 0.2, 0.1, col);
      vb.addGroundedBox("brass", bx, baseY + h + 0.2, shelfZ + 0.02, 0.11, 0.06, 0.11, 0xe8c97b);
    }
  }

  const signY = 5.65;
  const signZ = backZ + 0.34;
  vb.addBox("matte", barX, signY, signZ - 0.04, 6.2, 1.45, 0.16, 0x17121b);
  vb.addBox("emissive", barX, signY + 0.68, signZ + 0.06, 6.0, 0.1, 0.1, 0xff6b57);
  vb.addBox("emissive", barX, signY - 0.68, signZ + 0.06, 6.0, 0.1, 0.1, 0x2de0c7);
  vb.addBox("emissive", barX - 2.95, signY, signZ + 0.06, 0.1, 1.36, 0.1, 0xffb347);
  vb.addBox("emissive", barX + 2.95, signY, signZ + 0.06, 0.1, 1.36, 0.1, 0xffb347);
  const px = 0.16;
  const eightBitmap = ["01110", "10001", "01110", "10001", "01110"];
  for (let r = 0; r < eightBitmap.length; r++) {
    for (let c = 0; c < eightBitmap[r].length; c++) {
      if (eightBitmap[r][c] === "1") {
        vb.addBox(
          "emissive",
          barX + (c - 2) * px,
          signY + (2 - r) * px,
          signZ + 0.08,
          px * 0.9,
          px * 0.9,
          0.1,
          0xffe27a,
        );
      }
    }
  }
  for (const side of [-1, 1]) {
    vb.addBox("emissive", barX + side * 1.75, signY + 0.24, signZ + 0.08, 1.65, 0.1, 0.08, 0xff7559);
    vb.addBox("emissive", barX + side * 1.55, signY, signZ + 0.08, 1.25, 0.1, 0.08, 0xffe27a);
    vb.addBox("emissive", barX + side * 1.75, signY - 0.24, signZ + 0.08, 1.65, 0.1, 0.08, 0x2de0c7);
  }

  const jx = 7.6;
  const jz = -7.7;
  vb.addGroundedBox("wood", jx, 0, jz, 2.2, 2.9, 1.4, 0x5c2416);
  vb.addGroundedBox("wood", jx, 2.9, jz, 1.85, 0.35, 1.35, 0x5c2416);
  vb.addGroundedBox("wood", jx, 3.25, jz, 1.3, 0.28, 1.3, 0x5c2416);
  vb.addGroundedBox("emissive", jx - 1.0, 0.2, jz + 0.72, 0.16, 2.6, 0.14, 0xff5e7e);
  vb.addGroundedBox("emissive", jx + 1.0, 0.2, jz + 0.72, 0.16, 2.6, 0.14, 0x2de0c7);
  vb.addGroundedBox("emissive", jx, 3.28, jz + 0.68, 1.36, 0.18, 0.14, 0xffcf54);
  vb.addGroundedBox("emissive", jx - 0.8, 2.94, jz + 0.7, 0.26, 0.3, 0.14, 0xff8a47);
  vb.addGroundedBox("emissive", jx + 0.8, 2.94, jz + 0.7, 0.26, 0.3, 0.14, 0x4fd1ff);
  vb.addGroundedBox("emissive", jx, 0.35, jz + 0.71, 1.5, 1.15, 0.08, 0xffae4a);
  for (let gx = jx - 0.6; gx <= jx + 0.61; gx += 0.3) {
    vb.addGroundedBox("brass", gx, 0.35, jz + 0.76, 0.07, 1.15, 0.06, 0xd8b159);
  }
  vb.addGroundedBox("emissive", jx, 1.75, jz + 0.71, 1.55, 0.85, 0.08, 0xfff0c2);

  const bx = -10.6;
  vb.addGroundedBox("wood", bx, 0, 0, 1.8, 0.55, 5.2, 0x3b1a0f);
  vb.addGroundedBox("gloss", bx + 0.15, 0.55, 0, 1.5, 0.42, 5.0, 0xc93b3b);
  vb.addGroundedBox("gloss", bx - 0.55, 0.95, 0, 0.45, 1.45, 5.0, 0xb53232);
  vb.addGroundedBox("emissive", bx - 0.3, 2.42, 0, 0.12, 0.08, 4.8, 0xffd073);
  vb.addGroundedBox("brass", bx + 2.2, 0, 0, 0.9, 0.1, 0.9, 0xbdb7aa);
  vb.addGroundedBox("brass", bx + 2.2, 0.1, 0, 0.18, 1.45, 0.18, 0xbdb7aa);
  vb.addGroundedBox("wood", bx + 2.2, 1.55, 0, 1.5, 0.14, 2.4, 0x20897b);
  vb.addGroundedBox("brass", bx + 2.2, 1.56, 0, 1.56, 0.1, 2.46, 0xe0d9ca);
  vb.addGroundedBox("brass", bx + 2.2, 1.69, 0, 0.24, 0.16, 0.24, 0xd4ae58);
  vb.addGroundedBox("emissive", bx + 2.2, 1.85, 0, 0.28, 0.34, 0.28, 0xffcf70);

  const rx = rightX - 0.42;
  vb.addGroundedBox("wood", rx, 1.2, 0, 0.25, 0.2, 3.8, 0x5c2c18);
  vb.addGroundedBox("wood", rx, 4.1, 0, 0.25, 0.2, 3.8, 0x5c2c18);
  for (let i = 0; i < 6; i++) {
    const cz = -1.5 + i * 0.6;
    vb.addGroundedBox("wood", rx - 0.05, 1.4, cz, 0.1, 1.6, 0.1, 0x451d10);
    vb.addGroundedBox("wood", rx - 0.05, 3.0, cz, 0.08, 1.8, 0.08, 0xe2c295);
    vb.addGroundedBox("gloss", rx - 0.05, 4.8, cz, 0.08, 0.08, 0.08, 0x3b82c4);
  }

  for (const wz of [-4.5, 4.5]) {
    vb.addGroundedBox("brass", leftX + 0.38, 4.1, wz, 0.24, 0.24, 0.24, 0xd4ae58);
    vb.addGroundedBox("emissive", leftX + 0.45, 4.32, wz, 0.32, 0.46, 0.32, 0xffd27d);
    vb.addGroundedBox("brass", rightX - 0.38, 4.1, wz, 0.24, 0.24, 0.24, 0xd4ae58);
    vb.addGroundedBox("emissive", rightX - 0.45, 4.32, wz, 0.32, 0.46, 0.32, 0xffd27d);
  }

  const artConfigs = [
    { z: -2.0, bg: 0x1b6f6a, accent1: 0xff7054, accent2: 0xf7c948 },
    { z: 2.0, bg: 0x7c2d4a, accent1: 0x2dd4bf, accent2: 0xfde047 },
  ];
  for (const art of artConfigs) {
    vb.addBox("wood", leftX + 0.32, 4.4, art.z, 0.12, 2.2, 1.8, 0x6b3a22);
    vb.addBox("matte", leftX + 0.38, 4.4, art.z, 0.08, 1.9, 1.5, art.bg);
    vb.addBox("gloss", leftX + 0.43, 4.7, art.z - 0.25, 0.08, 0.65, 0.65, art.accent1);
    vb.addBox("gloss", leftX + 0.43, 4.0, art.z + 0.28, 0.08, 0.52, 0.52, art.accent2);
  }

  const built = vb.buildGroup("RetroBarGeometry", true, true);
  root.add(built.group);
  disposables.push(...built.disposables);

  return { group: root, disposables };
}
