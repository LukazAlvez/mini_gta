import * as THREE from "three";
import { computeTuningStats, supportsFullBodyTuning, type VehicleComp, type VehicleDef } from "@cc/shared";
import { createRoundedWheel, type WheelRimStyle } from "./wheels";
import type { VehicleVisual } from "./parts";

const carbonMat = new THREE.MeshStandardMaterial({ color: 0x16191f, roughness: 0.34, metalness: 0.42 });
const matteTrimMat = new THREE.MeshStandardMaterial({ color: 0x1e2026, roughness: 0.78, metalness: 0.14 });
const darkMeshMat = new THREE.MeshStandardMaterial({ color: 0x0b0d10, roughness: 0.9, metalness: 0.1 });
const chromeBilletMat = new THREE.MeshStandardMaterial({ color: 0xe6ecf2, roughness: 0.14, metalness: 0.94 });
const aluminumMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.28, metalness: 0.82 });
const pipeBlueMat = new THREE.MeshStandardMaterial({ color: 0x1d4ed8, roughness: 0.26, metalness: 0.72 });
const titaniumTipMat = new THREE.MeshStandardMaterial({ color: 0x60a5fa, roughness: 0.2, metalness: 0.9, emissive: 0x1e3a8a, emissiveIntensity: 0.22 });
const towRedMat = new THREE.MeshStandardMaterial({ color: 0xef4444, roughness: 0.32, metalness: 0.35 });
const f1RainMat = new THREE.MeshStandardMaterial({ color: 0xff2222, emissive: 0xff1111, emissiveIntensity: 0.85, roughness: 0.2 });
const nosBottleMat = new THREE.MeshStandardMaterial({ color: 0x0284c7, roughness: 0.22, metalness: 0.78 });

const tintG20Mat = new THREE.MeshStandardMaterial({
  color: 0x080c12,
  roughness: 0.12,
  metalness: 0.5,
  transparent: true,
  opacity: 0.56,
  polygonOffset: true,
  polygonOffsetFactor: -1,
});
const tintG5Mat = new THREE.MeshStandardMaterial({
  color: 0x030508,
  roughness: 0.08,
  metalness: 0.65,
  transparent: true,
  opacity: 0.86,
  polygonOffset: true,
  polygonOffsetFactor: -1,
});
const tintChameleonMat = new THREE.MeshStandardMaterial({
  color: 0x0ea5e9,
  emissive: 0x1d4ed8,
  emissiveIntensity: 0.28,
  roughness: 0.08,
  metalness: 0.88,
  transparent: true,
  opacity: 0.68,
  polygonOffset: true,
  polygonOffsetFactor: -1,
});

let sharedNeonTex: THREE.CanvasTexture | null = null;
function getNeonGlowTexture(): THREE.CanvasTexture {
  if (sharedNeonTex) return sharedNeonTex;
  const c = document.createElement("canvas");
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext("2d")!;
  const grad = ctx.createRadialGradient(64, 64, 14, 64, 64, 62);
  grad.addColorStop(0.0, "rgba(255,255,255,0.92)");
  grad.addColorStop(0.42, "rgba(255,255,255,0.58)");
  grad.addColorStop(0.75, "rgba(255,255,255,0.18)");
  grad.addColorStop(1.0, "rgba(255,255,255,0.0)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  sharedNeonTex = tex;
  return tex;
}

interface CarBodyProfile {
  frontX: number;
  rearX: number;
  halfW: number;
  hoodX: number;
  hoodY: number;
  hoodLen: number;
  deckX: number;
  deckY: number;
  roofRearX: number;
  roofY: number;
  cabinX: number;
  cabinLen: number;
  cabinW: number;
  cabinBaseY: number;
  cabinH: number;
  frontAxleX: number;
  rearAxleX: number;
  wheelR: number;
  isHatch: boolean;
}

function getCarBodyProfile(def: VehicleDef): CarBodyProfile {
  const L = def.length;
  const W = def.width;
  const H = def.height;
  const isHatch = def.model === "uno" || def.model === "gol" || def.model === "kombi";
  const isTruckish = def.model === "caminhonete";
  const isFusca = def.model === "fusca";

  const halfW = W * (def.model === "opala" || def.model === "skyline" ? 0.50 : 0.49);
  const frontX = L * 0.485;
  const rearX = -L * 0.485;
  const hoodX = isFusca ? L * 0.24 : def.model === "kombi" ? L * 0.40 : L * 0.27;
  const hoodLen = isFusca ? L * 0.28 : def.model === "opala" ? L * 0.34 : L * 0.30;
  const hoodY = isTruckish ? H * 0.54 : def.model === "kombi" ? H * 0.44 : H * 0.51;
  const roofY = H * 0.99;
  const roofRearX = isHatch ? -L * 0.36 : -L * 0.22;
  const deckX = isHatch ? roofRearX : isTruckish ? -L * 0.44 : -L * 0.43;
  const deckY = isHatch ? roofY : isTruckish ? H * 0.56 : H * 0.54;

  const frontAxleX = L * 0.28;
  const rearAxleX = -L * 0.27;
  const wheelR = isTruckish ? 0.36 : 0.30;

  return {
    frontX,
    rearX,
    halfW,
    hoodX,
    hoodY,
    hoodLen,
    deckX,
    deckY,
    roofRearX,
    roofY,
    cabinX: def.model === "kombi" ? 0.05 : -L * 0.05,
    cabinLen: def.model === "kombi" ? L * 0.72 : L * 0.46,
    cabinW: W * 0.84,
    cabinBaseY: H * 0.54,
    cabinH: H * 0.38,
    frontAxleX,
    rearAxleX,
    wheelR,
    isHatch,
  };
}

export function getTuningVisualKey(v: VehicleComp): string {
  const t = v.tuning ?? {};
  return [
    v.color,
    v.tuned ? 1 : 0,
    v.nitro ? 1 : 0,
    v.armored ? 1 : 0,
    v.offroad ? 1 : 0,
    t.engine ?? 0,
    t.brakes ?? 0,
    t.suspension ?? 0,
    t.frontBumper ?? 0,
    t.rearBumper ?? 0,
    t.sideSkirts ?? 0,
    t.hood ?? 0,
    t.spoiler ?? 0,
    t.rims ?? 0,
    t.windowTint ?? 0,
    t.paintFinish ?? "solid",
    t.neonColor ?? "",
  ].join("|");
}

function diffKeyPart(prevKey: string | undefined, nextKey: string): string | undefined {
  if (!prevKey) return undefined;
  const a = prevKey.split("|");
  const b = nextKey.split("|");
  const names = [
    "color",
    "tuned",
    "nitro",
    "armored",
    "offroad",
    "engine",
    "brakes",
    "suspension",
    "frontBumper",
    "rearBumper",
    "sideSkirts",
    "hood",
    "spoiler",
    "rims",
    "windowTint",
    "paintFinish",
    "neonColor",
  ];
  for (let i = 0; i < names.length; i++) {
    if (a[i] !== b[i]) return names[i];
  }
  return undefined;
}

function rimStyleForIndex(idx: number, base: WheelRimStyle): WheelRimStyle {
  switch (idx) {
    case 1:
      return "black";
    case 2:
      return "alloy";
    case 3:
      return "chrome";
    case 4:
      return "sport";
    case 5:
      return "gold";
    default:
      return base;
  }
}

function addPartBox(
  vis: VehicleVisual,
  parent: THREE.Object3D,
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  mat: THREE.Material,
  opts?: { rx?: number; ry?: number; rz?: number; castShadow?: boolean },
): THREE.Mesh {
  const geo = new THREE.BoxGeometry(w, h, d);
  vis.tuningOwnedGeos!.push(geo);
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  if (opts?.rx) m.rotation.x = opts.rx;
  if (opts?.ry) m.rotation.y = opts.ry;
  if (opts?.rz) m.rotation.z = opts.rz;
  m.castShadow = opts?.castShadow ?? true;
  m.receiveShadow = true;
  parent.add(m);
  return m;
}

function addPartCyl(
  vis: VehicleVisual,
  parent: THREE.Object3D,
  rt: number,
  rb: number,
  h: number,
  seg: number,
  x: number,
  y: number,
  z: number,
  mat: THREE.Material,
  opts?: { rx?: number; ry?: number; rz?: number; openEnded?: boolean },
): THREE.Mesh {
  const geo = new THREE.CylinderGeometry(rt, rb, h, seg, 1, opts?.openEnded ?? false);
  vis.tuningOwnedGeos!.push(geo);
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  if (opts?.rx) m.rotation.x = opts.rx;
  if (opts?.ry) m.rotation.y = opts.ry;
  if (opts?.rz) m.rotation.z = opts.rz;
  m.castShadow = true;
  parent.add(m);
  return m;
}

export function clearVisualTuningParts(vis: VehicleVisual) {
  if (vis.tuningGroup) {
    vis.tuningGroup.clear();
  }
  if (vis.tuningPartsMap) {
    vis.tuningPartsMap.clear();
  }
  if (vis.tuningOwnedGeos) {
    for (const g of vis.tuningOwnedGeos) g.dispose();
    vis.tuningOwnedGeos.length = 0;
  }
  if (vis.tuningOwnedMats) {
    for (const m of vis.tuningOwnedMats) m.dispose();
    vis.tuningOwnedMats.length = 0;
  }
}

/** Aplica visualmente acabamento de pintura, suspensão, rodas, bodykit, spoiler, blower, insulfilm e neon 3D. */
export function applyVisualTuningToVehicle(vis: VehicleVisual, v: VehicleComp) {
  const nextKey = getTuningVisualKey(v);
  if (vis.appliedTuningKey === nextKey) return;
  const changedPart = diffKeyPart(vis.appliedTuningKey, nextKey);
  vis.appliedTuningKey = nextKey;

  const t = v.tuning ?? {};
  const canBody = supportsFullBodyTuning(vis.def);
  const stats = computeTuningStats(vis.def, v);
  const finish = t.paintFinish ?? "solid";

  // 1. Acabamento PBR da lataria
  if (!vis.wrecked && vis.bodyMeshes.length > 0) {
    const mainMat = vis.bodyMeshes[0].material;
    if (mainMat instanceof THREE.MeshStandardMaterial) {
      if (finish === "metallic") {
        mainMat.roughness = 0.16;
        mainMat.metalness = 0.64;
      } else if (finish === "matte") {
        mainMat.roughness = 0.84;
        mainMat.metalness = 0.05;
      } else if (finish === "pearlescent") {
        mainMat.roughness = 0.11;
        mainMat.metalness = 0.52;
      } else {
        mainMat.roughness = 0.42;
        mainMat.metalness = 0.24;
      }
      mainMat.needsUpdate = true;
    }
  }

  // 2. Altura da suspensão (rebaixada / ar / lift rally) mantendo pneus tocando o chão
  const rideY = stats.rideHeightOffset;
  vis.modelRoot.position.y = rideY;

  // 3. Rodas customizadas (aro / estilo) + compensação da altura no cubo da roda
  if (vis.wheels && vis.wheels.length > 0) {
    const rimIdx = canBody ? (t.rims ?? 0) : 0;
    for (const w of vis.wheels) {
      w.steerPivot.position.y = w.radius - rideY;
      const desiredStyle = rimStyleForIndex(rimIdx, w.baseRimStyle ?? "steel");
      if (w.steerPivot.userData.rimStyle !== desiredStyle) {
        const oldSpinRot = w.spinGroup.rotation.z;
        w.steerPivot.remove(w.spinGroup);
        const newSpin = createRoundedWheel(w.radius, w.width ?? w.radius * 0.72, desiredStyle, !!w.dual);
        newSpin.rotation.z = oldSpinRot;
        w.steerPivot.add(newSpin);
        w.spinGroup = newSpin;
        w.steerPivot.userData.rimStyle = desiredStyle;
      }
    }
  }

  // 4. Montagem de peças 3D modulares
  if (!vis.tuningGroup) {
    vis.tuningGroup = new THREE.Group();
    vis.modelRoot.add(vis.tuningGroup);
  }
  if (!vis.tuningPartsMap) vis.tuningPartsMap = new Map();
  if (!vis.tuningOwnedGeos) vis.tuningOwnedGeos = [];
  if (!vis.tuningOwnedMats) vis.tuningOwnedMats = [];

  clearVisualTuningParts(vis);

  const p = getCarBodyProfile(vis.def);
  const paintMat = new THREE.MeshStandardMaterial({
    color: v.color,
    roughness: finish === "matte" ? 0.84 : finish === "metallic" || finish === "pearlescent" ? 0.16 : 0.40,
    metalness: finish === "metallic" ? 0.64 : finish === "pearlescent" ? 0.50 : finish === "matte" ? 0.05 : 0.24,
  });
  vis.tuningOwnedMats.push(paintMat);

  const mkGroup = (name: string): THREE.Group => {
    const g = new THREE.Group();
    g.name = name;
    vis.tuningGroup!.add(g);
    vis.tuningPartsMap!.set(name, g);
    return g;
  };

  if (canBody && !vis.usingGlb) {
    // A. Para-choque dianteiro (Splitter / Canards / Intercooler Exposto)
    const fb = t.frontBumper ?? 0;
    if (fb >= 1) {
      const fg = mkGroup("frontBumper");
      const splitY = 0.14;
      const splitMat = fb >= 2 ? carbonMat : matteTrimMat;
      addPartBox(vis, fg, 0.34, 0.045, p.halfW * 2.04, p.frontX + 0.08, splitY, 0, splitMat);
      // Hastes tirantes cromadas
      for (const side of [-1, 1] as const) {
        addPartCyl(vis, fg, 0.011, 0.011, 0.2, 6, p.frontX + 0.12, splitY + 0.09, side * (p.halfW * 0.44), chromeBilletMat, { rz: 0.28 });
      }
      // Tow hook vermelho esportivo
      addPartBox(vis, fg, 0.09, 0.035, 0.09, p.frontX + 0.19, splitY + 0.04, p.halfW * 0.56, towRedMat);

      if (fb >= 2) {
        // Canards duplos laterais
        for (const side of [-1, 1] as const) {
          addPartBox(vis, fg, 0.24, 0.03, 0.11, p.frontX - 0.02, splitY + 0.13, side * (p.halfW + 0.03), carbonMat, { ry: side * 0.25, rx: side * -0.14 });
          addPartBox(vis, fg, 0.19, 0.03, 0.09, p.frontX - 0.04, splitY + 0.23, side * (p.halfW + 0.02), carbonMat, { ry: side * 0.22 });
        }
      }
      if (fb >= 3) {
        // Radiador Intercooler frontal de alumínio + dutos azuis
        addPartBox(vis, fg, 0.1, 0.24, p.halfW * 1.15, p.frontX + 0.06, splitY + 0.17, 0, aluminumMat);
        for (let r = -2; r <= 2; r++) {
          addPartBox(vis, fg, 0.11, 0.015, p.halfW * 1.12, p.frontX + 0.065, splitY + 0.17 + r * 0.042, 0, darkMeshMat);
        }
        for (const side of [-1, 1] as const) {
          addPartCyl(vis, fg, 0.032, 0.032, 0.22, 8, p.frontX + 0.02, splitY + 0.19, side * (p.halfW * 0.62), pipeBlueMat, { rx: Math.PI / 2 });
        }
      }
    }

    // B. Traseira & Escapamento (Difusor + Duplo / Quad Titânio + Cilindro Nitro se tiver)
    const rb = t.rearBumper ?? 0;
    if (rb >= 1 || v.nitro) {
      const rg = mkGroup("rearBumper");
      const difY = 0.17;
      if (rb >= 1) {
        const difMat = rb >= 2 ? carbonMat : matteTrimMat;
        addPartBox(vis, rg, 0.24, 0.14, p.halfW * 1.9, p.rearX - 0.04, difY, 0, difMat);
        const finCount = rb >= 2 ? 5 : 3;
        for (let i = 0; i < finCount; i++) {
          const fz = ((i - (finCount - 1) * 0.5) / Math.max(1, finCount - 1)) * (p.halfW * 1.35);
          addPartBox(vis, rg, 0.28, 0.17, 0.032, p.rearX - 0.06, difY - 0.02, fz, carbonMat);
        }
        if (rb >= 2) {
          // Luz central F1 de chuva
          addPartBox(vis, rg, 0.06, 0.07, 0.1, p.rearX - 0.14, difY + 0.02, 0, f1RainMat);
          // 4 ponteiras largas de titânio
          for (const side of [-1, 1] as const) {
            for (const sub of [0.56, 0.72]) {
              addPartCyl(vis, rg, 0.052, 0.052, 0.24, 10, p.rearX - 0.11, difY + 0.01, side * p.halfW * sub, chromeBilletMat, { rz: Math.PI / 2 });
              addPartCyl(vis, rg, 0.055, 0.055, 0.06, 10, p.rearX - 0.21, difY + 0.01, side * p.halfW * sub, titaniumTipMat, { rz: Math.PI / 2 });
            }
          }
        } else {
          // 2 ponteiras cromadas esportivas
          for (const side of [-1, 1] as const) {
            addPartCyl(vis, rg, 0.056, 0.056, 0.24, 10, p.rearX - 0.10, difY + 0.02, side * p.halfW * 0.64, chromeBilletMat, { rz: Math.PI / 2 });
          }
        }
      }
      if (v.nitro) {
        // Pequenos cilindros de NOS azuis sob a traseira / vidro traseiro
        addPartCyl(vis, rg, 0.055, 0.055, 0.36, 10, p.rearX + 0.36, p.deckY + 0.05, -0.18, nosBottleMat, { rx: Math.PI / 2, rz: 0.25 });
        addPartCyl(vis, rg, 0.055, 0.055, 0.36, 10, p.rearX + 0.36, p.deckY + 0.05, 0.18, nosBottleMat, { rx: Math.PI / 2, rz: 0.25 });
      }
    }

    // C. Saias Laterais & Widebody Paralamas
    const ss = t.sideSkirts ?? 0;
    if (ss >= 1) {
      const sg = mkGroup("sideSkirts");
      const skirtLen = Math.max(1.2, p.frontAxleX - p.rearAxleX - p.wheelR * 1.9);
      const midX = (p.frontAxleX + p.rearAxleX) * 0.5;
      const skMat = ss >= 2 ? carbonMat : matteTrimMat;
      for (const side of [-1, 1] as const) {
        addPartBox(vis, sg, skirtLen, 0.09, 0.13, midX, 0.15, side * (p.halfW + 0.03), skMat);
        if (ss >= 2) {
          addPartBox(vis, sg, skirtLen + 0.14, 0.035, 0.18, midX, 0.11, side * (p.halfW + 0.055), paintMat);
          // Alargadores de paralama (fender flares)
          for (const ax of [p.frontAxleX, p.rearAxleX]) {
            addPartBox(vis, sg, p.wheelR * 1.95, 0.12, 0.12, ax, p.wheelR * 1.15 + 0.16, side * (p.halfW + 0.035), carbonMat);
            addPartBox(vis, sg, p.wheelR * 0.55, 0.26, 0.11, ax - p.wheelR * 0.88, p.wheelR * 0.78 + 0.10, side * (p.halfW + 0.03), carbonMat, { rz: -0.55 });
            addPartBox(vis, sg, p.wheelR * 0.55, 0.26, 0.11, ax + p.wheelR * 0.88, p.wheelR * 0.78 + 0.10, side * (p.halfW + 0.03), carbonMat, { rz: 0.55 });
          }
        }
      }
    }

    // D. Capô (Scoop / Fibra de Carbono / Blower V8 Exposto)
    const hd = t.hood ?? 0;
    if (hd >= 1) {
      const hg = mkGroup("hood");
      if (hd === 1) {
        // Scoop aerodinâmico elevado
        addPartBox(vis, hg, p.hoodLen * 0.55, 0.11, p.halfW * 0.72, p.hoodX, p.hoodY + 0.055, 0, paintMat);
        addPartBox(vis, hg, 0.04, 0.075, p.halfW * 0.58, p.hoodX + p.hoodLen * 0.26, p.hoodY + 0.055, 0, darkMeshMat);
      } else if (hd === 2) {
        // Capô em Fibra de Carbono ventilado + travas cromadas
        addPartBox(vis, hg, p.hoodLen * 0.88, 0.045, p.halfW * 1.56, p.hoodX + 0.02, p.hoodY + 0.022, 0, carbonMat);
        for (let i = 0; i < 3; i++) {
          addPartBox(vis, hg, 0.08, 0.03, p.halfW * 0.96, p.hoodX - 0.18 + i * 0.18, p.hoodY + 0.045, 0, darkMeshMat);
        }
        for (const side of [-1, 1] as const) {
          addPartCyl(vis, hg, 0.035, 0.035, 0.02, 8, p.hoodX + p.hoodLen * 0.34, p.hoodY + 0.05, side * p.halfW * 0.56, chromeBilletMat);
        }
      } else if (hd >= 3) {
        // Supercharger Blower V8 Cromado + Polias + Coletor 3 borboletas vermelhas!
        addPartBox(vis, hg, 0.44, 0.24, 0.38, p.hoodX, p.hoodY + 0.14, 0, chromeBilletMat);
        addPartBox(vis, hg, 0.46, 0.14, 0.42, p.hoodX + 0.02, p.hoodY + 0.31, 0, chromeBilletMat);
        // Correia e polias dianteiras
        addPartCyl(vis, hg, 0.09, 0.09, 0.06, 12, p.hoodX + 0.26, p.hoodY + 0.18, 0, darkMeshMat, { rz: Math.PI / 2 });
        addPartCyl(vis, hg, 0.065, 0.065, 0.07, 10, p.hoodX + 0.26, p.hoodY + 0.18, 0, chromeBilletMat, { rz: Math.PI / 2 });
        // 3 Borboletas vermelhas na entrada dianteira do coletor
        for (const oz of [-0.11, 0, 0.11]) {
          addPartCyl(vis, hg, 0.044, 0.044, 0.04, 10, p.hoodX + 0.25, p.hoodY + 0.31, oz, towRedMat, { rz: Math.PI / 2 });
        }
      }
    }

    // E. Aerofólio Traseiro (Ducktail / Asa GT / Asa Dupla Carbono)
    const sp = t.spoiler ?? 0;
    if (sp >= 1) {
      const spg = mkGroup("spoiler");
      if (sp === 1) {
        addPartBox(vis, spg, 0.22, 0.11, p.halfW * 1.72, p.deckX + 0.02, p.deckY + 0.05, 0, paintMat, { rz: 0.32 });
      } else if (sp === 2) {
        for (const side of [-1, 1] as const) {
          addPartBox(vis, spg, 0.14, 0.22, 0.04, p.deckX + 0.04, p.deckY + 0.10, side * p.halfW * 0.56, matteTrimMat);
        }
        addPartBox(vis, spg, 0.28, 0.045, p.halfW * 1.92, p.deckX - 0.02, p.deckY + 0.22, 0, paintMat, { rz: -0.08 });
        for (const side of [-1, 1] as const) {
          addPartBox(vis, spg, 0.30, 0.11, 0.03, p.deckX - 0.02, p.deckY + 0.22, side * p.halfW * 0.96, carbonMat);
        }
      } else {
        // Asa dupla Racing Alta de Fibra de Carbono
        for (const side of [-1, 1] as const) {
          addPartBox(vis, spg, 0.16, 0.42, 0.045, p.deckX + 0.06, p.deckY + 0.20, side * p.halfW * 0.58, chromeBilletMat, { rz: 0.14 });
          addPartBox(vis, spg, 0.36, 0.22, 0.035, p.deckX - 0.04, p.deckY + 0.41, side * (p.halfW * 1.04), paintMat);
        }
        addPartBox(vis, spg, 0.34, 0.042, p.halfW * 2.08, p.deckX - 0.02, p.deckY + 0.36, 0, carbonMat, { rz: -0.1 });
        addPartBox(vis, spg, 0.26, 0.036, p.halfW * 2.04, p.deckX - 0.10, p.deckY + 0.47, 0, carbonMat, { rz: -0.16 });
      }
    }

    // F. Quebra-mato / Blindagem reforçada se v.armored
    if (v.armored) {
      const ag = mkGroup("armor");
      addPartBox(vis, ag, 0.09, 0.26, p.halfW * 1.18, p.frontX + 0.13, 0.46, 0, matteTrimMat);
      for (const side of [-1, 1] as const) {
        addPartBox(vis, ag, 0.12, 0.34, 0.06, p.frontX + 0.12, 0.44, side * p.halfW * 0.44, chromeBilletMat);
      }
    }
  }

  // 5. Insulfilm nos vidros (todos carros fechados)
  const wt = t.windowTint ?? 0;
  if (wt >= 1 && vis.def.kind === "car" && !vis.usingGlb) {
    const wg = mkGroup("windowTint");
    const tMat = wt === 1 ? tintG20Mat : wt === 2 ? tintG5Mat : tintChameleonMat;
    addPartBox(vis, wg, p.cabinLen, p.cabinH, p.cabinW, p.cabinX, p.cabinBaseY + p.cabinH * 0.5, 0, tMat, { castShadow: false });
  }

  // 6. Neon inferior (2 planos concêntricos em AdditiveBlending — zero impacto de recompilação de luzes)
  const neonHex = t.neonColor;
  if (neonHex) {
    const ng = mkGroup("neonColor");
    const coreMat = new THREE.MeshBasicMaterial({
      map: getNeonGlowTexture(),
      color: new THREE.Color(neonHex),
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const haloMat = new THREE.MeshBasicMaterial({
      map: getNeonGlowTexture(),
      color: new THREE.Color(neonHex),
      transparent: true,
      opacity: 0.42,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    vis.tuningOwnedMats.push(coreMat, haloMat);
    const coreGeo = new THREE.PlaneGeometry(vis.def.length * 1.12, vis.def.width * 1.32);
    coreGeo.rotateX(-Math.PI / 2);
    const haloGeo = new THREE.PlaneGeometry(vis.def.length * 1.48, vis.def.width * 1.85);
    haloGeo.rotateX(-Math.PI / 2);
    vis.tuningOwnedGeos.push(coreGeo, haloGeo);
    const corePlane = new THREE.Mesh(coreGeo, coreMat);
    corePlane.position.set(0, 0.048 - rideY, 0);
    const haloPlane = new THREE.Mesh(haloGeo, haloMat);
    haloPlane.position.set(0, 0.04 - rideY, 0);
    ng.add(haloPlane, corePlane);
  }

  // 7. Animação de "encaixe" quando uma peça foi trocada ao vivo
  if (changedPart) {
    const animTarget =
      vis.tuningPartsMap.get(changedPart) ??
      (changedPart === "rims" && vis.wheels?.[0]?.steerPivot) ??
      undefined;
    if (animTarget) {
      vis.installAnim = { partGroup: animTarget, timer: 0, duration: 0.32 };
    }
  }
}

export function updateVehicleTuningAnim(vis: VehicleVisual, dt: number) {
  const anim = vis.installAnim;
  if (!anim) return;
  anim.timer += dt;
  const p = Math.min(1, anim.timer / anim.duration);
  // Pop suave com leve overshoot: 0.65 -> 1.14 -> 1.0
  const s = p < 0.55 ? THREE.MathUtils.lerp(0.65, 1.14, p / 0.55) : THREE.MathUtils.lerp(1.14, 1.0, (p - 0.55) / 0.45);
  anim.partGroup.scale.setScalar(s);
  if (p >= 1) {
    anim.partGroup.scale.setScalar(1);
    vis.installAnim = undefined;
  }
}
