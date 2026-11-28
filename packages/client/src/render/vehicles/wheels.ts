import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

export type WheelRimStyle =
  | "steel"
  | "black"
  | "alloy"
  | "chrome"
  | "sport"
  | "gold"
  | "spoke"
  | "heavy"
  | "tractor";

export interface VehicleWheelSpec {
  /** Posição X do eixo em coordenadas de pixel/voxel do blueprint (0..frameW). */
  axleX: number;
  /** Distância lateral Z em pixels a partir do centro do blueprint (0 para moto central). */
  sideOffset: number;
  /** Raio do pneu em pixels horizontais (convertido por worldLen / frameW). */
  radiusPx: number;
  /** Largura do pneu em pixels laterais (convertido por worldWid / frameH). */
  widthPx: number;
  steerable?: boolean;
  rearSteer?: boolean;
  dual?: boolean;
  rimStyle?: WheelRimStyle;
  /** Se false, não recorta caixa de roda na lataria (usado na moto). Padrão: true. */
  carveArch?: boolean;
}

interface WheelGeoBundle {
  tire: THREE.BufferGeometry;
  innerRim: THREE.BufferGeometry;
  outerRim: THREE.BufferGeometry;
  hub: THREE.BufferGeometry;
}

const wheelGeoCache = new Map<string, WheelGeoBundle>();

const tireMat = new THREE.MeshStandardMaterial({ color: 0x181a1f, roughness: 0.92, metalness: 0.04 });
const rimDarkMat = new THREE.MeshStandardMaterial({ color: 0x2f353d, roughness: 0.52, metalness: 0.45 });
const rimSteelMat = new THREE.MeshStandardMaterial({ color: 0xbac2cc, roughness: 0.42, metalness: 0.62 });
const rimBlackMat = new THREE.MeshStandardMaterial({ color: 0x1f242c, roughness: 0.46, metalness: 0.55 });
const rimAlloyMat = new THREE.MeshStandardMaterial({ color: 0xd5dce4, roughness: 0.28, metalness: 0.80 });
const rimChromeMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.14, metalness: 0.94 });
const rimSportMat = new THREE.MeshStandardMaterial({ color: 0x4b5563, roughness: 0.26, metalness: 0.82 });
const rimGoldMat = new THREE.MeshStandardMaterial({ color: 0xeab308, roughness: 0.24, metalness: 0.85 });
const rimHeavyMat = new THREE.MeshStandardMaterial({ color: 0x7e8792, roughness: 0.55, metalness: 0.50 });
const rimTractorMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.45, metalness: 0.25 });
const hubCapMat = new THREE.MeshStandardMaterial({ color: 0x262a31, roughness: 0.55, metalness: 0.45 });
const caliperRedMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.35, metalness: 0.45 });

function makeTireGeo(R: number, tireW: number, isSpoke: boolean): THREE.BufferGeometry {
  const hw = tireW * 0.5;
  const pts = isSpoke
    ? [
        new THREE.Vector2(R * 0.64, -hw * 0.82),
        new THREE.Vector2(R * 0.86, -hw * 0.98),
        new THREE.Vector2(R * 0.96, -hw * 0.60),
        new THREE.Vector2(R, 0),
        new THREE.Vector2(R * 0.96, hw * 0.60),
        new THREE.Vector2(R * 0.86, hw * 0.98),
        new THREE.Vector2(R * 0.64, hw * 0.82),
      ]
    : [
        new THREE.Vector2(R * 0.55, -hw * 0.76),
        new THREE.Vector2(R * 0.62, -hw * 0.84),
        new THREE.Vector2(R * 0.84, -hw),
        new THREE.Vector2(R * 0.95, -hw * 0.96),
        new THREE.Vector2(R, -hw * 0.72),
        new THREE.Vector2(R, hw * 0.72),
        new THREE.Vector2(R * 0.95, hw * 0.96),
        new THREE.Vector2(R * 0.84, hw),
        new THREE.Vector2(R * 0.62, hw * 0.84),
        new THREE.Vector2(R * 0.55, hw * 0.76),
      ];

  const geo = new THREE.LatheGeometry(pts, 24);
  geo.rotateX(Math.PI / 2);
  return geo;
}

function mergeNormalized(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const prepped = parts.map((p) => {
    const g = p.index ? p.toNonIndexed() : p;
    if (g !== p) p.dispose();
    g.deleteAttribute("uv");
    return g;
  });
  const merged = mergeGeometries(prepped, false);
  for (const g of prepped) g.dispose();
  return merged ?? new THREE.BoxGeometry(0.01, 0.01, 0.01);
}

function buildWheelBundle(R: number, W: number, rimStyle: WheelRimStyle, dual: boolean): WheelGeoBundle {
  const isSpoke = rimStyle === "spoke";

  // 1) Pneu (simples ou duplo no caminhão)
  let tire: THREE.BufferGeometry;
  if (dual) {
    const singleW = W * 0.46;
    const g1 = makeTireGeo(R, singleW, false);
    g1.translate(0, 0, -W * 0.26);
    const g2 = makeTireGeo(R, singleW, false);
    g2.translate(0, 0, W * 0.26);
    tire = mergeNormalized([g1, g2]);
  } else if (rimStyle === "tractor") {
    const tireParts: THREE.BufferGeometry[] = [makeTireGeo(R * 0.93, W, false)];
    const lugCount = 12;
    for (let i = 0; i < lugCount; i++) {
      const ang = (i * Math.PI * 2) / lugCount;
      const lug = new THREE.BoxGeometry(R * 0.14, R * 0.22, W * 0.92);
      lug.translate(R * 0.92, 0, 0);
      lug.rotateZ(ang);
      tireParts.push(lug);
    }
    tire = mergeNormalized(tireParts);
  } else {
    tire = makeTireGeo(R, W, isSpoke);
  }

  // 2) Disco interno escuro do aro
  const innerCyl = new THREE.CylinderGeometry(R * 0.57, R * 0.57, W * 0.70, 20);
  innerCyl.rotateX(Math.PI / 2);

  // 3) Partes metálicas (aro, raios, calota) e cubo central escuro
  const outerParts: THREE.BufferGeometry[] = [];
  const hubParts: THREE.BufferGeometry[] = [];

  // Borda metálica do aro
  const rimBand = new THREE.CylinderGeometry(R * 0.60, R * 0.60, W * 0.76, 20);
  rimBand.rotateX(Math.PI / 2);
  // Usa apenas a borda externa com um anel oco estilizado via Lathe para deixar o disco interno visível
  rimBand.dispose();
  const lipPts = [
    new THREE.Vector2(R * 0.54, -W * 0.40),
    new THREE.Vector2(R * 0.60, -W * 0.40),
    new THREE.Vector2(R * 0.60, W * 0.40),
    new THREE.Vector2(R * 0.54, W * 0.40),
  ];
  const lip = new THREE.LatheGeometry(lipPts, 20);
  lip.rotateX(Math.PI / 2);
  outerParts.push(lip);

  if (rimStyle === "alloy") {
    // 5 raios metálicos simétricos
    for (let i = 0; i < 5; i++) {
      const ang = (i * Math.PI * 2) / 5;
      const spoke = new THREE.BoxGeometry(R * 0.50, R * 0.14, W * 0.82);
      spoke.translate(R * 0.28, 0, 0);
      spoke.rotateZ(ang);
      outerParts.push(spoke);
    }
    const hub = new THREE.CylinderGeometry(R * 0.19, R * 0.21, W * 0.90, 12);
    hub.rotateX(Math.PI / 2);
    hubParts.push(hub);
    for (let i = 0; i < 5; i++) {
      const a = (i * Math.PI * 2) / 5;
      const lug = new THREE.CylinderGeometry(R * 0.04, R * 0.04, W * 0.92, 6);
      lug.rotateX(Math.PI / 2);
      lug.translate(Math.cos(a) * R * 0.30, Math.sin(a) * R * 0.30, 0);
      hubParts.push(lug);
    }
  } else if (rimStyle === "steel") {
    const disc = new THREE.CylinderGeometry(R * 0.44, R * 0.50, W * 0.80, 16);
    disc.rotateX(Math.PI / 2);
    outerParts.push(disc);
    for (const ang of [0, Math.PI / 2]) {
      const rib = new THREE.BoxGeometry(R * 0.88, R * 0.10, W * 0.86);
      rib.rotateZ(ang);
      outerParts.push(rib);
    }
    const hub = new THREE.CylinderGeometry(R * 0.18, R * 0.20, W * 0.92, 12);
    hub.rotateX(Math.PI / 2);
    hubParts.push(hub);
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2 + Math.PI / 4;
      const lug = new THREE.CylinderGeometry(R * 0.04, R * 0.04, W * 0.94, 6);
      lug.rotateX(Math.PI / 2);
      lug.translate(Math.cos(a) * R * 0.28, Math.sin(a) * R * 0.28, 0);
      hubParts.push(lug);
    }
  } else if (rimStyle === "black") {
    const disc = new THREE.CylinderGeometry(R * 0.46, R * 0.52, W * 0.80, 16);
    disc.rotateX(Math.PI / 2);
    outerParts.push(disc);
    const hub = new THREE.CylinderGeometry(R * 0.18, R * 0.20, W * 0.92, 12);
    hub.rotateX(Math.PI / 2);
    hubParts.push(hub);
    for (let i = 0; i < 5; i++) {
      const a = (i * Math.PI * 2) / 5;
      const lug = new THREE.CylinderGeometry(R * 0.045, R * 0.045, W * 0.96, 6);
      lug.rotateX(Math.PI / 2);
      lug.translate(Math.cos(a) * R * 0.30, Math.sin(a) * R * 0.30, 0);
      outerParts.push(lug);
    }
  } else if (rimStyle === "sport") {
    // 6 raios duplos JDM finos
    for (let i = 0; i < 6; i++) {
      const ang = (i * Math.PI * 2) / 6;
      const spoke = new THREE.BoxGeometry(R * 0.52, R * 0.09, W * 0.84);
      spoke.translate(R * 0.29, 0, 0);
      spoke.rotateZ(ang);
      outerParts.push(spoke);
    }
    const hub = new THREE.CylinderGeometry(R * 0.18, R * 0.20, W * 0.92, 12);
    hub.rotateX(Math.PI / 2);
    hubParts.push(hub);
  } else if (rimStyle === "gold") {
    // 8 raios estilo BBS multiponto + porca central
    for (let i = 0; i < 8; i++) {
      const ang = (i * Math.PI * 2) / 8;
      const spoke = new THREE.BoxGeometry(R * 0.52, R * 0.075, W * 0.85);
      spoke.translate(R * 0.29, 0, 0);
      spoke.rotateZ(ang);
      outerParts.push(spoke);
    }
    const ring = new THREE.CylinderGeometry(R * 0.28, R * 0.28, W * 0.84, 14);
    ring.rotateX(Math.PI / 2);
    outerParts.push(ring);
    const hub = new THREE.CylinderGeometry(R * 0.15, R * 0.17, W * 0.95, 10);
    hub.rotateX(Math.PI / 2);
    hubParts.push(hub);
  } else if (rimStyle === "chrome") {
    // Calota cromada abaulada estilo Fusca / Kombi com 4 entalhes para marcar o giro
    const cap = new THREE.CylinderGeometry(R * 0.40, R * 0.48, W * 0.90, 16);
    cap.rotateX(Math.PI / 2);
    outerParts.push(cap);
    for (let i = 0; i < 4; i++) {
      const ang = (i * Math.PI) / 2;
      const lug = new THREE.BoxGeometry(R * 0.11, R * 0.11, W * 0.94);
      lug.translate(Math.cos(ang) * R * 0.27, Math.sin(ang) * R * 0.27, 0);
      hubParts.push(lug);
    }
  } else if (rimStyle === "heavy") {
    // Aro pesado + barras cruzadas + coroa de porcas + cubo de eixo saliente
    for (const ang of [0, Math.PI / 3, (2 * Math.PI) / 3]) {
      const bar = new THREE.BoxGeometry(R * 0.98, R * 0.14, W * 0.78);
      bar.rotateZ(ang);
      outerParts.push(bar);
    }
    const hub = new THREE.CylinderGeometry(R * 0.24, R * 0.28, W * 0.96, 12);
    hub.rotateX(Math.PI / 2);
    hubParts.push(hub);
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI * 2) / 6;
      const lug = new THREE.CylinderGeometry(R * 0.042, R * 0.042, W * 0.94, 6);
      lug.rotateX(Math.PI / 2);
      lug.translate(Math.cos(a) * R * 0.36, Math.sin(a) * R * 0.36, 0);
      hubParts.push(lug);
    }
  } else if (rimStyle === "tractor") {
    const disc = new THREE.CylinderGeometry(R * 0.50, R * 0.54, W * 0.80, 18);
    disc.rotateX(Math.PI / 2);
    outerParts.push(disc);
    const hub = new THREE.CylinderGeometry(R * 0.22, R * 0.25, W * 0.96, 12);
    hub.rotateX(Math.PI / 2);
    hubParts.push(hub);
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI * 2) / 6;
      const lug = new THREE.CylinderGeometry(R * 0.045, R * 0.045, W * 0.95, 6);
      lug.rotateX(Math.PI / 2);
      lug.translate(Math.cos(a) * R * 0.35, Math.sin(a) * R * 0.35, 0);
      hubParts.push(lug);
    }
  } else {
    // Spoke (Moto): 4 barras finas cruzadas + disco de freio/cubo central
    for (let i = 0; i < 4; i++) {
      const bar = new THREE.BoxGeometry(R * 1.12, R * 0.06, W * 0.48);
      bar.rotateZ((i * Math.PI) / 4);
      outerParts.push(bar);
    }
    const hub = new THREE.CylinderGeometry(R * 0.26, R * 0.26, W * 0.68, 14);
    hub.rotateX(Math.PI / 2);
    hubParts.push(hub);
  }

  return {
    tire,
    innerRim: innerCyl,
    outerRim: mergeNormalized(outerParts),
    hub: mergeNormalized(hubParts),
  };
}

function getOuterRimMat(style: WheelRimStyle): THREE.MeshStandardMaterial {
  switch (style) {
    case "black":
      return rimBlackMat;
    case "alloy":
      return rimAlloyMat;
    case "chrome":
      return rimChromeMat;
    case "sport":
      return rimSportMat;
    case "gold":
      return rimGoldMat;
    case "heavy":
      return rimHeavyMat;
    case "tractor":
      return rimTractorMat;
    case "steel":
    case "spoke":
    default:
      return rimSteelMat;
  }
}

export function createRoundedWheel(
  radius: number,
  width: number,
  rimStyle: WheelRimStyle = "steel",
  dual = false,
): THREE.Group {
  const key = `${radius.toFixed(3)}:${width.toFixed(3)}:${rimStyle}:${dual ? 1 : 0}`;
  let bundle = wheelGeoCache.get(key);
  if (!bundle) {
    bundle = buildWheelBundle(radius, width, rimStyle, dual);
    wheelGeoCache.set(key, bundle);
  }

  const spinGroup = new THREE.Group();

  const tireMesh = new THREE.Mesh(bundle.tire, tireMat);
  tireMesh.castShadow = true;
  tireMesh.receiveShadow = false;

  const innerMesh = new THREE.Mesh(bundle.innerRim, rimDarkMat);
  innerMesh.castShadow = false;
  innerMesh.receiveShadow = false;

  const outerMesh = new THREE.Mesh(bundle.outerRim, getOuterRimMat(rimStyle));
  outerMesh.castShadow = false;
  outerMesh.receiveShadow = false;

  const hubMesh = new THREE.Mesh(bundle.hub, rimStyle === "sport" ? caliperRedMat : hubCapMat);
  hubMesh.castShadow = false;
  hubMesh.receiveShadow = false;

  spinGroup.add(tireMesh, innerMesh, outerMesh, hubMesh);
  return spinGroup;
}
