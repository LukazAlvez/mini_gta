import * as THREE from "three";
import { DEFAULT_APPEARANCE, type CharacterAppearance, type ContentRegistry } from "@cc/shared";
import { buildVoxelCharacter, updateVoxelCharacterPose, type VoxelCharRig } from "./voxelCharacter";

export interface ExteriorGarageGateHandle {
  group: THREE.Group;
  setOpenProgress(t: number): void;
  openProgress: number;
  dispose(): void;
}

export interface TuningBayStudioHandle {
  group: THREE.Group;
  setDoorProgress(t: number): void;
  setNeonPreview(hex: string | null): void;
  triggerCelebrate(): void;
  update(elapsed: number, dt: number): void;
  dispose(): void;
}

const SEU_RAIMUNDO_APPEARANCE: CharacterAppearance = {
  ...DEFAULT_APPEARANCE,
  skin: "parda",
  hairStyle: "careca",
  hairColor: "#4a4a4a",
  topStyle: "camisa",
  topColor: "#ea580c",
  topAccent: "#1e293b",
  bottomStyle: "calca",
  bottomColor: "#1e3a5f",
  shoeStyle: "bota",
  shoeColor: "#18181b",
  accessory: "bone",
  accessoryColor: "#c2410c",
};

function makeSignTexture(text: string, sub: string, bg: string, fg: string): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 128;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 512, 128);
  ctx.strokeStyle = fg;
  ctx.lineWidth = 6;
  ctx.strokeRect(8, 8, 496, 112);
  ctx.fillStyle = fg;
  ctx.font = "bold 36px sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, 256, 48);
  ctx.fillStyle = "#f8fafc";
  ctx.font = "bold 20px sans-serif";
  ctx.fillText(sub, 256, 92);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function makeGarageFloorTexture(): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext("2d")!;
  const step = 32;
  for (let y = 0; y < 256; y += step) {
    for (let x = 0; x < 256; x += step) {
      const even = ((x / step + y / step) & 1) === 0;
      ctx.fillStyle = even ? "#202631" : "#2b3342";
      ctx.fillRect(x, y, step, step);
    }
  }
  ctx.strokeStyle = "rgba(255,255,255,0.06)";
  ctx.lineWidth = 2;
  for (let i = 0; i <= 256; i += step) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, 256);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(256, i);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(7, 6);
  tex.needsUpdate = true;
  return tex;
}

interface RollShutterAssembly {
  group: THREE.Group;
  slats: THREE.Mesh[];
  clearHeight: number;
  baseY: number;
}

function createRollShutter(
  w: number,
  clearHeight: number,
  slatCount: number,
  trackGeo: (g: THREE.BufferGeometry) => THREE.BufferGeometry,
  steelMat: THREE.Material,
  stripeMat: THREE.Material,
  drumMat: THREE.Material,
): RollShutterAssembly {
  const g = new THREE.Group();
  const drum = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.24, 0.24, w + 0.16, 12)), drumMat);
  drum.rotation.x = Math.PI / 2;
  drum.position.set(0, clearHeight + 0.26, 0);
  g.add(drum);

  const slatH = clearHeight / slatCount;
  const slats: THREE.Mesh[] = [];
  for (let i = 0; i < slatCount; i++) {
    const isStripe = i === 1 || i === slatCount - 2;
    const mesh = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.08, slatH * 0.94, w)),
      isStripe ? stripeMat : steelMat,
    );
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.position.set(0, slatH * (i + 0.5), 0);
    mesh.userData.baseY = mesh.position.y;
    g.add(mesh);
    slats.push(mesh);
  }
  return { group: g, slats, clearHeight, baseY: 0 };
}

function applyShutterProgress(shutter: RollShutterAssembly, openProgress: number) {
  const p = Math.max(0, Math.min(1, openProgress));
  const liftY = p * (shutter.clearHeight - 0.12);
  for (const s of shutter.slats) {
    const by = (s.userData.baseY as number) + liftY;
    const hideThresh = shutter.clearHeight + 0.04;
    if (by > hideThresh) {
      s.visible = false;
    } else {
      s.visible = true;
      s.position.y = by;
    }
  }
}

/** Pórtico externo 3D com porta de aço de enrolar que abre ao se aproximar de uma Oficina no mapa. */
export function buildExteriorOficinaGate(): ExteriorGarageGateHandle {
  const group = new THREE.Group();
  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];
  const texs: THREE.Texture[] = [];

  const trackG = <T extends THREE.BufferGeometry>(g: T): T => { geos.push(g); return g; };
  const trackM = <T extends THREE.Material>(m: T): T => { mats.push(m); return m; };

  const pillarMat = trackM(new THREE.MeshStandardMaterial({ color: 0xea580c, roughness: 0.45, metalness: 0.35 }));
  const darkSteelMat = trackM(new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.55, metalness: 0.6 }));
  const shutterSteelMat = trackM(new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.42, metalness: 0.72 }));
  const shutterStripeMat = trackM(new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.48, metalness: 0.35 }));

  const bayW = 5.4;
  const clearH = 3.2;

  // Pilares laterais do pórtico
  for (const side of [-1, 1] as const) {
    const pil = new THREE.Mesh(trackG(new THREE.BoxGeometry(0.45, clearH + 0.6, 0.45)), pillarMat);
    pil.position.set(0, (clearH + 0.6) * 0.5, side * (bayW * 0.5 + 0.24));
    pil.castShadow = true;
    pil.receiveShadow = true;
    group.add(pil);

    const trim = new THREE.Mesh(trackG(new THREE.BoxGeometry(0.5, 0.35, 0.5)), darkSteelMat);
    trim.position.set(0, 0.18, side * (bayW * 0.5 + 0.24));
    group.add(trim);
  }

  // Viga superior com placa luminosa
  const header = new THREE.Mesh(trackG(new THREE.BoxGeometry(0.58, 0.72, bayW + 0.96)), darkSteelMat);
  header.position.set(0, clearH + 0.45, 0);
  header.castShadow = true;
  group.add(header);

  const signTex = makeSignTexture("OFICINA & TUNING", "SEU RAIMUNDO · PERSONALIZAÇÃO", "#111827", "#f97316");
  texs.push(signTex);
  const signMat = trackM(new THREE.MeshBasicMaterial({ map: signTex }));
  for (const side of [-1, 1] as const) {
    const sign = new THREE.Mesh(trackG(new THREE.PlaneGeometry(bayW + 0.5, 0.66)), signMat);
    sign.position.set(side * 0.30, clearH + 0.45, 0);
    sign.rotation.y = side > 0 ? Math.PI / 2 : -Math.PI / 2;
    group.add(sign);
  }

  // Porta de enrolar segmentada no centro do vão
  const shutter = createRollShutter(bayW, clearH, 10, trackG, shutterSteelMat, shutterStripeMat, darkSteelMat);
  group.add(shutter.group);

  const handle: ExteriorGarageGateHandle = {
    group,
    openProgress: 0,
    setOpenProgress(t: number) {
      this.openProgress = Math.max(0, Math.min(1, t));
      applyShutterProgress(shutter, this.openProgress);
    },
    dispose() {
      geos.forEach((g) => g.dispose());
      mats.forEach((m) => m.dispose());
      texs.forEach((t) => t.dispose());
    },
  };
  handle.setOpenProgress(0);
  return handle;
}

/** Box 3D completo de Oficina / Estúdio de Tunagem com porta frontal abrindo, rampa, ferramentas e Seu Raimundo. */
export function buildTuningBayStudio(_content: ContentRegistry): TuningBayStudioHandle {
  const group = new THREE.Group();
  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];
  const texs: THREE.Texture[] = [];

  const trackG = <T extends THREE.BufferGeometry>(g: T): T => { geos.push(g); return g; };
  const trackM = <T extends THREE.Material>(m: T): T => { mats.push(m); return m; };
  const addBox = (
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    mat: THREE.Material,
    castShadow = false,
  ) => {
    const m = new THREE.Mesh(trackG(new THREE.BoxGeometry(w, h, d)), mat);
    m.position.set(x, y, z);
    m.castShadow = castShadow;
    m.receiveShadow = true;
    group.add(m);
    return m;
  };

  const floorTex = makeGarageFloorTexture();
  texs.push(floorTex);
  const floorMat = trackM(new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.34, metalness: 0.25 }));
  const apronMat = trackM(new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.85 }));
  const wallMat = trackM(new THREE.MeshStandardMaterial({ color: 0x1e2530, roughness: 0.78 }));
  const wallLowerMat = trackM(new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.72 }));
  const accentOrangeMat = trackM(new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.42, metalness: 0.35 }));
  const yellowSafetyMat = trackM(new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.5 }));
  const redToolMat = trackM(new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.4, metalness: 0.35 }));
  const darkMetalMat = trackM(new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.48, metalness: 0.65 }));
  const shutterMat = trackM(new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.38, metalness: 0.75 }));
  const chromeMat = trackM(new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.16, metalness: 0.9 }));
  const tireMat = trackM(new THREE.MeshStandardMaterial({ color: 0x18181b, roughness: 0.9 }));
  const goldRimMat = trackM(new THREE.MeshStandardMaterial({ color: 0xfbbf24, roughness: 0.24, metalness: 0.85 }));
  const neonTubeMat = trackM(new THREE.MeshBasicMaterial({ color: 0xfff8eb }));
  const neonOrangeMat = trackM(new THREE.MeshBasicMaterial({ color: 0xfb923c }));

  // 1. Piso epóxi da oficina + pátio externo frontal (+X)
  addBox(16.5, 0.2, 15.0, -1.8, -0.1, 0.5, floorMat);
  addBox(10.0, 0.2, 15.0, 10.8, -0.1, 0.5, apronMat);

  // Plataforma baixa do alinhamento + faixas amarelas de segurança ao redor do carro
  addBox(5.6, 0.04, 2.55, 0, 0.02, 0, darkMetalMat);
  for (const side of [-1, 1] as const) {
    addBox(5.8, 0.045, 0.12, 0, 0.023, side * 1.48, yellowSafetyMat);
  }
  addBox(0.12, 0.045, 2.96, 2.9, 0.023, 0, yellowSafetyMat);
  addBox(0.12, 0.045, 2.96, -2.9, 0.023, 0, yellowSafetyMat);

  // 2. Paredes (Fundo X=-7.2, Lateral Z=-6.4, Fachada Frontal X=+6.2 com vão da porta)
  // Fundo X = -7.2
  addBox(0.35, 3.8, 14.5, -7.2, 3.6, 0.4, wallMat);
  addBox(0.38, 1.8, 14.5, -7.18, 0.9, 0.4, wallLowerMat);
  addBox(0.40, 0.16, 14.5, -7.16, 1.84, 0.4, accentOrangeMat);

  // Parede Z = -6.4 (sempre no lado oposto à câmera principal, com móveis e ferramentas)
  addBox(14.0, 3.8, 0.35, -0.4, 3.6, -6.4, wallMat);
  addBox(14.0, 1.8, 0.38, -0.4, 0.9, -6.38, wallLowerMat);
  addBox(14.0, 0.16, 0.40, -0.4, 1.84, -6.36, accentOrangeMat);

  // Letreiro principal iluminado na parede do fundo (-X) e lateral (-Z)
  const mainSignTex = makeSignTexture("OFICINA DO SEU RAIMUNDO", "TUNAGEM · TURBO · PINTURA · BODYKIT", "#0f172a", "#f97316");
  texs.push(mainSignTex);
  const mainSignMat = trackM(new THREE.MeshBasicMaterial({ map: mainSignTex }));
  const signBack = new THREE.Mesh(trackG(new THREE.PlaneGeometry(5.8, 1.45)), mainSignMat);
  signBack.position.set(-6.96, 3.25, 0);
  signBack.rotation.y = Math.PI / 2;
  group.add(signBack);

  const signWall = new THREE.Mesh(trackG(new THREE.PlaneGeometry(5.6, 1.4)), mainSignMat);
  signWall.position.set(-0.2, 3.25, -6.18);
  group.add(signWall);

  // Fachada Frontal X = +6.2 com vão central para a porta de enrolar (Z in [-2.85, +2.85])
  const doorW = 5.7;
  const doorH = 3.5;
  addBox(0.45, 5.2, 4.2, 6.2, 2.6, -4.9, wallMat);
  addBox(0.45, 5.2, 5.0, 6.2, 2.6, 5.35, wallMat);
  addBox(0.48, 1.7, doorW + 0.6, 6.2, doorH + 0.85, 0, darkMetalMat);
  addBox(0.52, 0.18, doorW + 0.4, 6.2, doorH + 0.08, 0, accentOrangeMat);

  const gateSignMesh = new THREE.Mesh(trackG(new THREE.PlaneGeometry(doorW, 0.85)), mainSignMat);
  gateSignMesh.position.set(6.48, doorH + 0.88, 0);
  gateSignMesh.rotation.y = Math.PI / 2;
  group.add(gateSignMesh);

  // Porta de Aço de Enrolar 3D na entrada (+X = 6.2)
  const shutter = createRollShutter(doorW, doorH, 12, trackG, shutterMat, accentOrangeMat, darkMetalMat);
  shutter.group.position.set(6.16, 0, 0);
  group.add(shutter.group);

  // Teto escuro discreto bem acima da câmera com barras de LED
  addBox(14.0, 0.2, 14.5, -0.4, 5.4, 0.4, wallMat);
  for (const lz of [-2.4, 0, 2.4]) {
    addBox(7.2, 0.08, 0.24, -0.5, 5.25, lz, neonTubeMat);
  }
  // Barras de LED de destaque nas colunas para realçar pintura metálica e peças
  for (const lz of [-4.2, -1.6, 1.4, 4.0]) {
    addBox(0.08, 2.4, 0.08, -6.88, 2.4, lz, neonTubeMat);
  }
  addBox(4.8, 0.07, 0.07, 0, 2.35, -6.12, neonOrangeMat);

  // 3. Equipamentos de oficina no fundo e lateral -Z (nunca bloqueiam a câmera +Z)
  // Bancada de ferramentas vermelha + gaveteiro
  addBox(1.1, 1.0, 2.8, -6.3, 0.5, -2.5, redToolMat, true);
  addBox(1.18, 0.08, 2.9, -6.3, 1.03, -2.5, chromeMat);
  addBox(0.95, 1.55, 1.3, -6.3, 0.78, 2.4, redToolMat, true);

  // Rack com rodas esportivas expostas na parede -Z
  addBox(2.6, 0.12, 0.65, -2.8, 1.5, -5.85, darkMetalMat);
  addBox(2.6, 0.12, 0.65, -2.8, 2.35, -5.85, darkMetalMat);
  for (let i = 0; i < 4; i++) {
    const rx = -3.7 + i * 0.6;
    const tMesh = new THREE.Mesh(trackG(new THREE.CylinderGeometry(0.27, 0.27, 0.24, 16)), tireMat);
    tMesh.rotation.z = Math.PI / 2;
    tMesh.position.set(rx, 1.82, -5.82);
    const rim = new THREE.Mesh(trackG(new THREE.CylinderGeometry(0.17, 0.17, 0.25, 12)), i % 2 === 0 ? goldRimMat : chromeMat);
    rim.rotation.z = Math.PI / 2;
    rim.position.copy(tMesh.position);
    group.add(tMesh, rim);
  }

  // Compressor industrial laranja + cilindros de nitro azuis no canto (-Z, +X)
  const comp = new THREE.Mesh(trackG(new THREE.CylinderGeometry(0.32, 0.32, 1.25, 14)), accentOrangeMat);
  comp.rotation.z = Math.PI / 2;
  comp.position.set(3.2, 0.42, -5.5);
  comp.castShadow = true;
  group.add(comp);

  // Torres de iluminação de estúdio posicionadas atrás/laterais para brilho automotivo
  const rimLight = new THREE.PointLight(0xffffff, 24, 18, 1.4);
  rimLight.position.set(-2.5, 4.4, 3.2);
  const keyLight = new THREE.PointLight(0xfff1d6, 26, 20, 1.35);
  keyLight.position.set(3.8, 4.1, 3.4);
  const warmBackLight = new THREE.PointLight(0xfb923c, 16, 16, 1.5);
  warmBackLight.position.set(-4.2, 2.9, -4.4);
  const neonPreviewLight = new THREE.PointLight(0x00f5d4, 0, 5.8, 1.7);
  neonPreviewLight.position.set(0, 0.38, 0);
  group.add(rimLight, keyLight, warmBackLight, neonPreviewLight);

  // 4. Seu Raimundo (mecânico real VoxelCharacter dentro da oficina)
  const raimundo: VoxelCharRig = buildVoxelCharacter(SEU_RAIMUNDO_APPEARANCE);
  raimundo.root.position.set(1.75, 0, -2.55);
  group.add(raimundo.root);

  // Chave combinada na mão do Seu Raimundo
  const wrench = new THREE.Mesh(trackG(new THREE.BoxGeometry(0.36, 0.045, 0.06)), chromeMat);
  wrench.position.set(0.16, 0.02, 0);
  raimundo.weaponMount.add(wrench);

  let doorProgress = 0;
  let celebrateTimer = 0;

  return {
    group,
    setDoorProgress(t: number) {
      doorProgress = Math.max(0, Math.min(1, t));
      applyShutterProgress(shutter, doorProgress);
    },
    setNeonPreview(hex: string | null) {
      if (hex) {
        neonPreviewLight.color.set(hex);
        neonPreviewLight.intensity = 6.2;
      } else {
        neonPreviewLight.intensity = 0;
      }
    },
    triggerCelebrate() {
      celebrateTimer = 0.65;
    },
    update(elapsed: number, dt: number) {
      if (celebrateTimer > 0) celebrateTimer = Math.max(0, celebrateTimer - dt);
      updateVoxelCharacterPose(raimundo, {
        faceAngle: Math.PI * 0.68,
        moving: false,
        running: false,
        inMoto: false,
        dead: false,
        deadRollSign: 1,
        elapsed,
        phaseOffset: 0,
        weaponId: null,
        aiming: false,
        reloading: 0,
        recoil: 0,
        meleeSwing: celebrateTimer > 0 ? celebrateTimer / 0.65 : 0,
        meleeDir: 1,
        cooldown: 0,
        hasVest: false,
        bagId: "none",
      });
    },
    dispose() {
      geos.forEach((g) => g.dispose());
      mats.forEach((m) => m.dispose());
      texs.forEach((t) => t.dispose());
      raimundo.charMat.dispose();
      raimundo.equipMat.dispose();
    },
  };
}
