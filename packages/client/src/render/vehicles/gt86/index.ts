import * as THREE from "three";
import { applyCloudShadowShader } from "../../cloudShadows";
import { disposeOwnedMaterials, type VehicleBuilder, type VehicleVisual, type VehicleWheelRig } from "../parts";
import { buildFacetedCar } from "./facetedCarBuilder";
import { WHEEL_SPECS } from "./facetedCarSpec";
import type { CarMaterialId } from "./carTypes";

interface CockpitTextures {
  leatherBump: THREE.CanvasTexture;
  carbonBump: THREE.CanvasTexture;
  dashCanvas: HTMLCanvasElement;
  dashCtx: CanvasRenderingContext2D;
  dashDisplay: THREE.CanvasTexture;
  screenDisplay: THREE.CanvasTexture;
}

function createCockpitTextures(): CockpitTextures {
  const leatherCanvas = document.createElement("canvas");
  leatherCanvas.width = 128;
  leatherCanvas.height = 128;
  const lCtx = leatherCanvas.getContext("2d")!;
  lCtx.fillStyle = "#808080";
  lCtx.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 1200; i++) {
    const x = (i * 41) % 128;
    const y = (i * 89 + Math.floor(i / 4) * 13) % 128;
    const v = 104 + ((i * 23) % 48);
    lCtx.fillStyle = `rgb(${v},${v},${v})`;
    lCtx.fillRect(x, y, 2, 2);
  }
  const leatherBump = new THREE.CanvasTexture(leatherCanvas);
  leatherBump.wrapS = THREE.RepeatWrapping;
  leatherBump.wrapT = THREE.RepeatWrapping;
  leatherBump.repeat.set(4, 4);

  const carbonCanvas = document.createElement("canvas");
  carbonCanvas.width = 64;
  carbonCanvas.height = 64;
  const cCtx = carbonCanvas.getContext("2d")!;
  cCtx.fillStyle = "#686868";
  cCtx.fillRect(0, 0, 64, 64);
  for (let y = 0; y < 64; y += 8) {
    for (let x = 0; x < 64; x += 8) {
      const diag = ((x + y) / 8) % 2 === 0;
      cCtx.fillStyle = diag ? "#a8a8a8" : "#4a4a4a";
      cCtx.fillRect(x, y, 6, 4);
      cCtx.fillStyle = diag ? "#585858" : "#969696";
      cCtx.fillRect(x + 2, y + 4, 6, 4);
    }
  }
  const carbonBump = new THREE.CanvasTexture(carbonCanvas);
  carbonBump.wrapS = THREE.RepeatWrapping;
  carbonBump.wrapT = THREE.RepeatWrapping;
  carbonBump.repeat.set(6, 6);

  const dashCanvas = document.createElement("canvas");
  dashCanvas.width = 512;
  dashCanvas.height = 192;
  const dashCtx = dashCanvas.getContext("2d")!;
  const dashDisplay = new THREE.CanvasTexture(dashCanvas);
  dashDisplay.colorSpace = THREE.SRGBColorSpace;
  drawDashCanvas(dashCtx, 0, "N", 0.14);
  dashDisplay.needsUpdate = true;

  const scrCanvas = document.createElement("canvas");
  scrCanvas.width = 512;
  scrCanvas.height = 256;
  const scCtx = scrCanvas.getContext("2d")!;
  scCtx.fillStyle = "#0d1320";
  scCtx.fillRect(0, 0, 512, 256);
  scCtx.strokeStyle = "#1e2d45";
  scCtx.lineWidth = 2;
  for (let gx = 0; gx <= 340; gx += 42) {
    scCtx.beginPath();
    scCtx.moveTo(gx, 0);
    scCtx.lineTo(gx, 256);
    scCtx.stroke();
  }
  for (let gy = 0; gy <= 256; gy += 42) {
    scCtx.beginPath();
    scCtx.moveTo(0, gy);
    scCtx.lineTo(340, gy);
    scCtx.stroke();
  }
  scCtx.strokeStyle = "#38bdf8";
  scCtx.lineWidth = 5;
  scCtx.beginPath();
  scCtx.moveTo(50, 220);
  scCtx.lineTo(130, 160);
  scCtx.lineTo(130, 95);
  scCtx.lineTo(255, 55);
  scCtx.stroke();
  scCtx.fillStyle = "#f59e0b";
  scCtx.beginPath();
  scCtx.moveTo(130, 140);
  scCtx.lineTo(142, 168);
  scCtx.lineTo(118, 168);
  scCtx.closePath();
  scCtx.fill();
  scCtx.fillStyle = "#131b2b";
  scCtx.fillRect(340, 0, 172, 256);
  scCtx.fillStyle = "#94a3b8";
  scCtx.font = "600 14px sans-serif";
  scCtx.fillText("MODO", 362, 60);
  scCtx.fillStyle = "#f59e0b";
  scCtx.font = "700 28px monospace";
  scCtx.fillText("SPORT", 362, 98);
  scCtx.fillStyle = "#38bdf8";
  scCtx.fillRect(362, 132, 126, 8);
  const screenDisplay = new THREE.CanvasTexture(scrCanvas);
  screenDisplay.colorSpace = THREE.SRGBColorSpace;

  return { leatherBump, carbonBump, dashCanvas, dashCtx, dashDisplay, screenDisplay };
}

function drawDashCanvas(dCtx: CanvasRenderingContext2D, speedKmh: number, gear: string, rpmRatio: number) {
  dCtx.fillStyle = "#090d14";
  dCtx.fillRect(0, 0, 512, 192);
  dCtx.strokeStyle = "#1e293b";
  dCtx.lineWidth = 3;
  dCtx.strokeRect(8, 8, 496, 176);

  const rpmSegments = 22;
  const activeCount = Math.max(1, Math.min(rpmSegments, Math.round(rpmRatio * rpmSegments)));
  for (let i = 0; i < rpmSegments; i++) {
    const sx = 28 + i * 20.5;
    const h = 14 + Math.min(i, 12) * 1.8;
    const sy = 56 - h;
    if (i < 13) dCtx.fillStyle = "#38bdf8";
    else if (i < 17) dCtx.fillStyle = "#f59e0b";
    else dCtx.fillStyle = "#ef4444";
    dCtx.globalAlpha = i < activeCount ? 1.0 : 0.22;
    dCtx.fillRect(sx, sy, 14, h);
  }
  dCtx.globalAlpha = 1.0;

  dCtx.fillStyle = "#f8fafc";
  dCtx.font = "700 62px monospace";
  dCtx.textAlign = "center";
  dCtx.fillText(String(Math.round(speedKmh)).padStart(3, "0"), 256, 134);

  dCtx.fillStyle = "#94a3b8";
  dCtx.font = "600 16px sans-serif";
  dCtx.fillText("KM/H", 256, 160);

  dCtx.strokeStyle = gear === "R" ? "#ef4444" : "#38bdf8";
  dCtx.lineWidth = 2;
  dCtx.strokeRect(42, 82, 74, 74);
  dCtx.fillStyle = gear === "R" ? "#ef4444" : "#38bdf8";
  dCtx.font = "700 44px monospace";
  dCtx.fillText(gear, 79, 134);

  dCtx.textAlign = "left";
  dCtx.font = "600 13px monospace";
  const bars: ReadonlyArray<readonly [string, number, string]> = [
    ["TEMP", 0.65, "#38bdf8"],
    ["ÓLEO", 0.82, "#22c55e"],
    ["COMB", 0.78, "#f59e0b"],
  ];
  bars.forEach(([label, fill, color], idx) => {
    const by = 90 + idx * 24;
    dCtx.fillStyle = "#94a3b8";
    dCtx.fillText(label, 354, by + 11);
    dCtx.fillStyle = "#1e293b";
    dCtx.fillRect(404, by, 76, 11);
    dCtx.fillStyle = color;
    dCtx.fillRect(404, by, Math.round(76 * fill), 11);
  });
}

const SW_AXIS = new THREE.Vector3(0, Math.sin(0.34), Math.cos(0.34)).normalize();

export const buildGt86: VehicleBuilder = (def, color, _variant) => {
  const group = new THREE.Group();
  const modelRoot = new THREE.Group();
  group.add(modelRoot);

  const tex = createCockpitTextures();
  const paintCol = new THREE.Color(color);
  const accentCol = paintCol.clone().multiplyScalar(0.68);

  const materials: Record<CarMaterialId, THREE.MeshStandardMaterial | THREE.MeshPhysicalMaterial> = {
    paint: new THREE.MeshPhysicalMaterial({
      color: paintCol,
      metalness: 0.45,
      roughness: 0.22,
      clearcoat: 0.9,
      clearcoatRoughness: 0.08,
      flatShading: true,
    }),
    paintAccent: new THREE.MeshPhysicalMaterial({
      color: accentCol,
      metalness: 0.4,
      roughness: 0.3,
      clearcoat: 0.75,
      flatShading: true,
    }),
    matteTrim: new THREE.MeshStandardMaterial({ color: 0x252830, metalness: 0.08, roughness: 0.78, flatShading: true }),
    carbonTrim: new THREE.MeshStandardMaterial({
      color: 0x1b1e25,
      metalness: 0.3,
      roughness: 0.38,
      bumpMap: tex.carbonBump,
      bumpScale: 0.006,
      flatShading: true,
    }),
    chrome: new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.9, roughness: 0.16 }),
    glass: new THREE.MeshPhysicalMaterial({
      color: 0x8fb2cc,
      metalness: 0.08,
      roughness: 0.08,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
    }),
    leatherPrimary: new THREE.MeshStandardMaterial({
      color: 0x202229,
      metalness: 0.04,
      roughness: 0.7,
      bumpMap: tex.leatherBump,
      bumpScale: 0.005,
      flatShading: true,
    }),
    leatherAccent: new THREE.MeshStandardMaterial({
      color: 0xdc2626,
      metalness: 0.05,
      roughness: 0.72,
      bumpMap: tex.leatherBump,
      bumpScale: 0.004,
      flatShading: true,
    }),
    carpet: new THREE.MeshStandardMaterial({ color: 0x18191e, roughness: 0.95 }),
    rubber: new THREE.MeshStandardMaterial({ color: 0x1b1d22, roughness: 0.88 }),
    alloy: new THREE.MeshStandardMaterial({ color: 0xd0d7e2, metalness: 0.85, roughness: 0.22 }),
    brakeRed: new THREE.MeshStandardMaterial({ color: 0xdc2626, metalness: 0.35, roughness: 0.32, flatShading: true }),
    headlight: new THREE.MeshStandardMaterial({
      color: 0xf8fafc,
      emissive: 0xeef8ff,
      emissiveIntensity: 0.8,
      roughness: 0.15,
    }),
    taillight: new THREE.MeshStandardMaterial({
      color: 0xef4444,
      emissive: 0xdc2626,
      emissiveIntensity: 0.7,
      roughness: 0.2,
    }),
    turnSignal: new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      emissive: 0xd97706,
      emissiveIntensity: 0.4,
      roughness: 0.25,
    }),
    dashDisplay: new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: tex.dashDisplay,
      emissive: 0xffffff,
      emissiveMap: tex.dashDisplay,
      emissiveIntensity: 1.0,
      roughness: 0.2,
    }),
    screenDisplay: new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: tex.screenDisplay,
      emissive: 0xffffff,
      emissiveMap: tex.screenDisplay,
      emissiveIntensity: 0.85,
      roughness: 0.2,
    }),
    domeLight: new THREE.MeshStandardMaterial({ color: 0xfff8e7, emissive: 0xfff3d6, emissiveIntensity: 0.8 }),
    engineMetal: new THREE.MeshStandardMaterial({ color: 0x9ca3af, metalness: 0.8, roughness: 0.32, flatShading: true }),
    engineAccent: new THREE.MeshStandardMaterial({ color: 0xb91c1c, metalness: 0.35, roughness: 0.36, flatShading: true }),
  };

  for (const mat of Object.values(materials)) {
    applyCloudShadowShader(mat);
  }

  const built = buildFacetedCar(materials, false);
  const gt86Pivot = new THREE.Group();
  gt86Pivot.rotation.y = -Math.PI / 2;
  gt86Pivot.add(built.root);
  modelRoot.add(gt86Pivot);

  // Move wheel groups into VehicleWheelRig hierarchy aligned to +X forward / +Z axle
  const wheels: VehicleWheelRig[] = [];
  for (const w of WHEEL_SPECS) {
    const g = built.groups[w.id];
    built.root.remove(g);
    g.position.set(0, 0, 0);

    const steerPivot = new THREE.Group();
    steerPivot.position.set(-w.pivot.z, w.pivot.y, w.pivot.x);

    const spinGroup = new THREE.Group();
    const orient = new THREE.Group();
    orient.rotation.y = -Math.PI / 2;
    orient.add(g);
    spinGroup.add(orient);
    steerPivot.add(spinGroup);
    modelRoot.add(steerPivot);

    wheels.push({
      steerPivot,
      spinGroup,
      radius: w.radius,
      width: w.width,
      baseRimStyle: "sport",
      steerable: w.isFront,
    });
  }

  const bodyMeshes: THREE.Mesh[] = [];
  const origColors: THREE.Color[] = [];
  built.root.traverse((obj) => {
    if (obj instanceof THREE.Mesh && obj.material === materials.paint) {
      bodyMeshes.push(obj);
      origColors.push(paintCol.clone());
    }
  });

  const ownedMaterials: THREE.Material[] = Object.values(materials);
  const swGroup = built.groups.steeringWheel;
  let lastSpeed = -1;
  let lastGear = "";
  let lastRpmBucket = -1;

  const vis: VehicleVisual = {
    group,
    modelRoot,
    bodyMeshes,
    origColors,
    ownedMaterials,
    wheels,
    wrecked: false,
    kind: "car",
    def,
    usingGlb: false,
    cockpit: {
      // Eye position inside modelRoot: ahead of driver headrest, aligned with steering wheel (-0.40 -> z = -0.39)
      seatEyeLocal: new THREE.Vector3(-0.14, 0.95, -0.39),
      passengerEyeLocal: new THREE.Vector3(-0.14, 0.95, 0.39),
      rearLeftEyeLocal: new THREE.Vector3(-0.78, 0.92, -0.39),
      rearRightEyeLocal: new THREE.Vector3(-0.78, 0.92, 0.39),
      updateCockpit: (steer, speedKmh, gear, rpmRatio, wrecked) => {
        swGroup.setRotationFromAxisAngle(SW_AXIS, wrecked ? 0 : -steer * 1.35);
        const roundedSpd = Math.round(speedKmh);
        const rpmBucket = Math.round(rpmRatio * 22);
        if (roundedSpd !== lastSpeed || gear !== lastGear || rpmBucket !== lastRpmBucket) {
          lastSpeed = roundedSpd;
          lastGear = gear;
          lastRpmBucket = rpmBucket;
          drawDashCanvas(tex.dashCtx, wrecked ? 0 : roundedSpd, wrecked ? "-" : gear, wrecked ? 0 : rpmRatio);
          tex.dashDisplay.needsUpdate = true;
        }
      },
    },
  };

  return vis;
};

export { disposeOwnedMaterials };
