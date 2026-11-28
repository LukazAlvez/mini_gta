import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { TILE, elevationAt, terrainSlopeAt, type CityMap, type StreetPole } from "@cc/shared";
import { getLampHaloTexture, getLightPoolTexture } from "./textures";

export type { StreetPole };

export interface PowerNetwork {
  group: THREE.Group;
  poles: StreetPole[];
  setNight(nightFactor: number, rainWetness?: number): void;
}

function boxGeo(w: number, h: number, d: number, x: number, y: number, z: number, rz = 0): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  if (rz !== 0) g.rotateZ(rz);
  g.translate(x, y, z);
  return g;
}

function cylGeo(rt: number, rb: number, h: number, seg: number, x: number, y: number, z: number): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(rt, rb, h, seg);
  g.translate(x, y, z);
  return g;
}

function addCatenary(
  verts: number[],
  x0: number, y0: number, z0: number,
  x1: number, y1: number, z1: number,
  sag: number,
  segs: number,
) {
  for (let i = 0; i < segs; i++) {
    const t0 = i / segs;
    const t1 = (i + 1) / segs;
    const s0 = 4 * sag * t0 * (1 - t0);
    const s1 = 4 * sag * t1 * (1 - t1);
    verts.push(
      x0 + (x1 - x0) * t0, y0 + (y1 - y0) * t0 - s0, z0 + (z1 - z0) * t0,
      x0 + (x1 - x0) * t1, y0 + (y1 - y0) * t1 - s1, z0 + (z1 - z0) * t1,
    );
  }
}

/**
 * Gera postes de concreto brasileiros ao longo das calçadas, luminárias que acendem
 * à noite, transformadores e cabos elétricos com catenária ligando postes e casas.
 */
export function buildPowerNetwork(map: CityMap): PowerNetwork {
  const group = new THREE.Group();
  const poles = map.poles;

  // 1. Geometrias instanciadas dos postes (base estendida -0.35m para não flutuar em aclives)
  const concreteMerged = mergeGeometries([
    cylGeo(0.09, 0.14, 6.55, 6, 0, 2.925, 0),
    boxGeo(0.12, 0.12, 1.3, 0, 5.95, 0),
    cylGeo(0.045, 0.045, 0.12, 6, 0, 6.06, -0.5),
    cylGeo(0.045, 0.045, 0.12, 6, 0, 6.06, 0),
    cylGeo(0.045, 0.045, 0.12, 6, 0, 6.06, 0.5),
  ], false)!;

  const metalMerged = mergeGeometries([
    boxGeo(1.15, 0.06, 0.07, 0.52, 4.95, 0, 0.22),
    boxGeo(0.38, 0.08, 0.22, 1.05, 5.1, 0),
  ], false)!;

  const bulbGeo = boxGeo(0.28, 0.05, 0.16, 1.05, 5.04, 0);
  const trafoGeo = cylGeo(0.24, 0.24, 0.65, 8, -0.24, 4.35, 0);

  const concreteMat = new THREE.MeshStandardMaterial({ color: 0xb5b1a8, roughness: 0.9 });
  const metalMat = new THREE.MeshStandardMaterial({ color: 0x4c5258, roughness: 0.5, metalness: 0.6 });
  const lampMat = new THREE.MeshStandardMaterial({
    color: 0xfff0b8,
    emissive: 0xffb338,
    emissiveIntensity: 0.1,
    roughness: 0.3,
  });
  const trafoMat = new THREE.MeshStandardMaterial({ color: 0x676e75, roughness: 0.7, metalness: 0.3 });

  const poleCap = Math.max(1, poles.length);
  const concreteInst = new THREE.InstancedMesh(concreteMerged, concreteMat, poleCap);
  concreteInst.count = poles.length;
  concreteInst.castShadow = true;
  concreteInst.receiveShadow = true;
  concreteInst.frustumCulled = false;
  const metalInst = new THREE.InstancedMesh(metalMerged, metalMat, poleCap);
  metalInst.count = poles.length;
  metalInst.castShadow = true;
  metalInst.frustumCulled = false;
  const bulbInst = new THREE.InstancedMesh(bulbGeo, lampMat, poleCap);
  bulbInst.count = poles.length;
  bulbInst.frustumCulled = false;

  const trafos = poles.filter((_, i) => i % 6 === 0);
  const trafoInst = new THREE.InstancedMesh(trafoGeo, trafoMat, Math.max(1, trafos.length));
  trafoInst.count = trafos.length;
  trafoInst.castShadow = true;
  trafoInst.frustumCulled = false;

  // Poças suaves de luz no chão + halo atmosférico na lâmpada para TODOS os postes da cidade
  // (elimina qualquer apagar/acender súbito ao se afastar dos limites de PointLights)
  const poolGeo = new THREE.PlaneGeometry(14, 14);
  poolGeo.rotateX(-Math.PI / 2);
  const poolMat = new THREE.MeshBasicMaterial({
    map: getLightPoolTexture(),
    color: 0xffc66e,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const poolInst = new THREE.InstancedMesh(poolGeo, poolMat, poleCap);
  poolInst.count = poles.length;
  poolInst.frustumCulled = false;
  poolInst.visible = false;

  const haloGeo = new THREE.PlaneGeometry(1.9, 1.9);
  const haloMat = new THREE.MeshBasicMaterial({
    map: getLampHaloTexture(),
    color: 0xffd584,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const haloInst = new THREE.InstancedMesh(haloGeo, haloMat, poleCap);
  haloInst.count = poles.length;
  haloInst.frustumCulled = false;
  haloInst.visible = false;

  const dummy = new THREE.Object3D();
  const upVec = new THREE.Vector3(0, 1, 0);
  const slopeNormal = new THREE.Vector3();
  const poleY = new Float32Array(poles.length);
  poles.forEach((p, i) => {
    const py = elevationAt(map, p.x, p.z);
    poleY[i] = py;

    dummy.position.set(p.x, py, p.z);
    dummy.rotation.set(0, p.yaw, 0);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    concreteInst.setMatrixAt(i, dummy.matrix);
    metalInst.setMatrixAt(i, dummy.matrix);
    bulbInst.setMatrixAt(i, dummy.matrix);

    const lampGroundY = elevationAt(map, p.lampX, p.lampZ);
    const slope = terrainSlopeAt(map, p.lampX, p.lampZ);
    const ny = Math.sqrt(Math.max(0.02, 1 - slope.nx * slope.nx - slope.nz * slope.nz));
    slopeNormal.set(slope.nx, ny, slope.nz).normalize();
    dummy.position.set(p.lampX, lampGroundY + 0.06, p.lampZ);
    dummy.quaternion.setFromUnitVectors(upVec, slopeNormal);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    poolInst.setMatrixAt(i, dummy.matrix);

    dummy.position.set(p.lampX, py + 4.92, p.lampZ);
    dummy.rotation.set(-0.6, 0, 0);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    haloInst.setMatrixAt(i, dummy.matrix);
  });
  concreteInst.instanceMatrix.needsUpdate = true;
  metalInst.instanceMatrix.needsUpdate = true;
  bulbInst.instanceMatrix.needsUpdate = true;
  poolInst.instanceMatrix.needsUpdate = true;
  haloInst.instanceMatrix.needsUpdate = true;

  trafos.forEach((p, i) => {
    const py = elevationAt(map, p.x, p.z);
    dummy.position.set(p.x, py, p.z);
    dummy.rotation.set(0, p.yaw, 0);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    trafoInst.setMatrixAt(i, dummy.matrix);
  });
  trafoInst.instanceMatrix.needsUpdate = true;

  group.add(concreteInst, metalInst, bulbInst, trafoInst, poolInst, haloInst);

  // 2. Cabos elétricos indexados em grade espacial 32m (O(N) mesmo em mapas gigantescos)
  const wireVerts: number[] = [];
  const CELL = 32;
  const poleBuckets = new Map<number, number[]>();
  const keyOf = (cx: number, cz: number) => cx * 8192 + cz;

  for (let i = 0; i < poles.length; i++) {
    const cx = Math.floor(poles[i].x / CELL);
    const cz = Math.floor(poles[i].z / CELL);
    const k = keyOf(cx, cz);
    let arr = poleBuckets.get(k);
    if (!arr) poleBuckets.set(k, (arr = []));
    arr.push(i);
  }

  for (let i = 0; i < poles.length; i++) {
    const a = poles[i];
    const az = Math.cos(a.yaw);
    const ax = Math.sin(a.yaw);
    const cx0 = Math.floor(a.x / CELL);
    const cz0 = Math.floor(a.z / CELL);

    for (let dzCell = -1; dzCell <= 1; dzCell++) {
      for (let dxCell = -1; dxCell <= 1; dxCell++) {
        const bucket = poleBuckets.get(keyOf(cx0 + dxCell, cz0 + dzCell));
        if (!bucket) continue;
        for (let bi = 0; bi < bucket.length; bi++) {
          const j = bucket[bi];
          if (j <= i) continue;
          const b = poles[j];
          const dx = Math.abs(a.x - b.x);
          const dz = Math.abs(a.z - b.z);
          const alongZ = dx < 2.5 && dz >= 10 && dz <= 26;
          const alongX = dz < 2.5 && dx >= 10 && dx <= 26;
          if (!alongZ && !alongX) continue;

          const bz = Math.cos(b.yaw);
          const bx = Math.sin(b.yaw);
          const ya = poleY[i] + 6.08;
          const yb = poleY[j] + 6.08;
          for (const off of [-0.45, 0, 0.45]) {
            addCatenary(
              wireVerts,
              a.x - ax * off, ya, a.z + az * off,
              b.x - bx * off, yb, b.z + bz * off,
              0.36,
              4,
            );
          }
        }
      }
    }
  }

  // Ramais de ligação indo dos postes próximos até as casas e comércios
  for (const b of map.buildings) {
    if (b.style !== "house" && b.style !== "shop" && b.style !== "apartment") continue;
    const minX = b.x * TILE;
    const maxX = (b.x + b.w) * TILE;
    const minZ = b.y * TILE;
    const maxZ = (b.y + b.h) * TILE;
    const cx = (minX + maxX) / 2;
    const cz = (minZ + maxZ) / 2;
    const gx0 = Math.floor(cx / CELL);
    const gz0 = Math.floor(cz / CELL);

    let nearest: StreetPole | null = null;
    let nearestIdx = -1;
    let bd = 20;
    for (let dzCell = -1; dzCell <= 1; dzCell++) {
      for (let dxCell = -1; dxCell <= 1; dxCell++) {
        const bucket = poleBuckets.get(keyOf(gx0 + dxCell, gz0 + dzCell));
        if (!bucket) continue;
        for (let bi = 0; bi < bucket.length; bi++) {
          const pIdx = bucket[bi];
          const p = poles[pIdx];
          const d = Math.hypot(p.x - cx, p.z - cz);
          if (d < bd) {
            bd = d;
            nearest = p;
            nearestIdx = pIdx;
          }
        }
      }
    }
    if (!nearest || nearestIdx < 0) continue;

    const ax = Math.max(minX, Math.min(nearest.x, maxX));
    const az = Math.max(minZ, Math.min(nearest.z, maxZ));
    const pBaseY = poleY[nearestIdx];
    const bBaseY = elevationAt(map, cx, cz);
    const ay = bBaseY + Math.max(2.3, Math.min(b.height - 0.35, 3.6));
    addCatenary(wireVerts, nearest.x, pBaseY + 5.15, nearest.z, ax, ay, az, 0.24, 3);
    addCatenary(wireVerts, nearest.x, pBaseY + 5.05, nearest.z, ax + 0.12, ay - 0.1, az + 0.12, 0.24, 3);
  }

  const wireGeo = new THREE.BufferGeometry();
  wireGeo.setAttribute("position", new THREE.Float32BufferAttribute(wireVerts, 3));
  const wireMat = new THREE.LineBasicMaterial({ color: 0x1e2024, transparent: true, opacity: 0.78 });
  group.add(new THREE.LineSegments(wireGeo, wireMat));

  return {
    group,
    poles,
    setNight(nightFactor: number, rainWetness = 0) {
      const nf = Math.max(0, Math.min(1, nightFactor));
      const wet = Math.max(0, Math.min(1, rainWetness));
      lampMat.emissiveIntensity = 0.08 + nf * 4.2;
      poolMat.opacity = nf * (0.42 + wet * 0.16);
      haloMat.opacity = nf * (0.52 + wet * 0.14);
      const show = nf > 0.01 && poles.length > 0;
      poolInst.visible = show;
      haloInst.visible = show;
    },
  };
}
