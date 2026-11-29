import * as THREE from "three";
import {
  getBarInteriorDef,
  getInteriorLayout,
  isBarInterior,
  type BarInteriorId,
  type CharacterAppearance,
  type ContentRegistry,
} from "@cc/shared";
import { buildVehicleMesh, disposeOwnedMaterials, type VehicleVisual } from "./vehicles";
import {
  buildVoxelCharacter,
  updateVoxelCharacterPose,
  type VoxelCharRig,
} from "./voxelCharacter";
import { buildVoxelWeaponMesh } from "./voxelWeapons";

export interface InteriorSceneHandle {
  group: THREE.Group;
  update(elapsed: number, dt: number): void;
  dispose(): void;
}

class InteriorBuilder {
  readonly group = new THREE.Group();
  private geos: THREE.BufferGeometry[] = [];
  private mats: THREE.Material[] = [];
  private texs: THREE.Texture[] = [];
  private vehicles: VehicleVisual[] = [];
  private mannequins: VoxelCharRig[] = [];
  private updaters: ((elapsed: number, dt: number) => void)[] = [];

  trackGeo<T extends THREE.BufferGeometry>(geo: T): T {
    this.geos.push(geo);
    return geo;
  }

  trackMat<T extends THREE.Material>(mat: T): T {
    this.mats.push(mat);
    return mat;
  }

  trackTex<T extends THREE.Texture>(tex: T): T {
    this.texs.push(tex);
    return tex;
  }

  makeMat(params: THREE.MeshStandardMaterialParameters): THREE.MeshStandardMaterial {
    return this.trackMat(new THREE.MeshStandardMaterial(params));
  }

  addBox(
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    mat: THREE.Material,
    opts?: { castShadow?: boolean; receiveShadow?: boolean; ry?: number; rx?: number; rz?: number; parent?: THREE.Object3D },
  ): THREE.Mesh {
    const geo = this.trackGeo(new THREE.BoxGeometry(w, h, d));
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    if (opts?.rx) mesh.rotation.x = opts.rx;
    if (opts?.ry) mesh.rotation.y = opts.ry;
    if (opts?.rz) mesh.rotation.z = opts.rz;
    mesh.castShadow = opts?.castShadow ?? false;
    mesh.receiveShadow = opts?.receiveShadow ?? false;
    (opts?.parent ?? this.group).add(mesh);
    return mesh;
  }

  addCyl(
    rt: number,
    rb: number,
    h: number,
    seg: number,
    x: number,
    y: number,
    z: number,
    mat: THREE.Material,
    opts?: { castShadow?: boolean; receiveShadow?: boolean; openEnded?: boolean; parent?: THREE.Object3D },
  ): THREE.Mesh {
    const geo = this.trackGeo(new THREE.CylinderGeometry(rt, rb, h, seg, 1, opts?.openEnded ?? false));
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    mesh.castShadow = opts?.castShadow ?? false;
    mesh.receiveShadow = opts?.receiveShadow ?? false;
    (opts?.parent ?? this.group).add(mesh);
    return mesh;
  }

  makeCanvasTex(
    w: number,
    h: number,
    draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
    repeat?: [number, number],
  ): THREE.CanvasTexture {
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d")!;
    draw(ctx, w, h);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    if (repeat) {
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.set(repeat[0], repeat[1]);
    }
    tex.needsUpdate = true;
    return this.trackTex(tex);
  }

  trackVehicle(vis: VehicleVisual) {
    this.vehicles.push(vis);
  }

  trackMannequin(rig: VoxelCharRig) {
    this.mannequins.push(rig);
  }

  onUpdate(fn: (elapsed: number, dt: number) => void) {
    this.updaters.push(fn);
  }

  buildHandle(): InteriorSceneHandle {
    return {
      group: this.group,
      update: (elapsed, dt) => {
        for (const fn of this.updaters) fn(elapsed, dt);
      },
      dispose: () => {
        for (const vis of this.vehicles) disposeOwnedMaterials(vis);
        for (const rig of this.mannequins) {
          rig.charMat.dispose();
          rig.equipMat.dispose();
        }
        for (const geo of this.geos) geo.dispose();
        for (const mat of this.mats) mat.dispose();
        for (const tex of this.texs) tex.dispose();
      },
    };
  }
}

function addPlantPot(b: InteriorBuilder, x: number, z: number, scale = 1) {
  const grp = new THREE.Group();
  grp.position.set(x, 0, z);
  grp.scale.setScalar(scale);
  const potMat = b.makeMat({ color: 0x9a3412, roughness: 0.78 });
  const soilMat = b.makeMat({ color: 0x3f2718, roughness: 0.95 });
  const leafMat = b.makeMat({ color: 0x15803d, roughness: 0.68 });
  const leafHiMat = b.makeMat({ color: 0x22c55e, roughness: 0.65 });

  b.addCyl(0.28, 0.21, 0.44, 10, 0, 0.22, 0, potMat, { castShadow: true, parent: grp });
  b.addCyl(0.25, 0.25, 0.05, 10, 0, 0.43, 0, soilMat, { parent: grp });
  b.addCyl(0.05, 0.06, 0.5, 6, 0, 0.66, 0, soilMat, { parent: grp });

  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const leaf = b.addBox(0.38, 0.06, 0.14, Math.cos(a) * 0.22, 0.85 + (i % 2) * 0.14, Math.sin(a) * 0.22, i % 2 === 0 ? leafMat : leafHiMat, {
      ry: -a,
      rz: 0.35,
      castShadow: true,
      parent: grp,
    });
    void leaf;
  }
  b.group.add(grp);
}

function addShopShell(
  b: InteriorBuilder,
  opts: {
    floorTex: THREE.CanvasTexture;
    floorRoughness: number;
    floorMetalness?: number;
    wallColor: number;
    wainscotColor: number;
    trimColor: number;
    signTitle: string;
    signSub: string;
    signBg: string;
    signAccent: string;
    signTextColor: string;
    exitX: number;
    exitZ: number;
  },
) {
  const floorMat = b.makeMat({
    map: opts.floorTex,
    roughness: opts.floorRoughness,
    metalness: opts.floorMetalness ?? 0.05,
  });
  const wallMat = b.makeMat({ color: opts.wallColor, roughness: 0.85 });
  const wainscotMat = b.makeMat({ color: opts.wainscotColor, roughness: 0.72 });
  const trimMat = b.makeMat({ color: opts.trimColor, roughness: 0.45, metalness: 0.25 });

  // Piso 14.4m x 10.4m (interior útil -7..+7 x -5..+5)
  b.addBox(14.4, 0.24, 10.4, 0, -0.12, 0, floorMat, { receiveShadow: true });

  // Paredes (Norte, Oeste, Leste, altura 4.0m)
  b.addBox(14.6, 4.0, 0.4, 0, 2.0, -5.0, wallMat, { receiveShadow: true });
  b.addBox(0.4, 4.0, 10.2, -7.05, 2.0, 0, wallMat, { receiveShadow: true });
  b.addBox(0.4, 4.0, 10.2, 7.05, 2.0, 0, wallMat, { receiveShadow: true });

  // Lambril inferior (h = 1.05) + rodapé + moldura superior
  b.addBox(13.8, 1.05, 0.08, 0, 0.525, -4.78, wainscotMat, { receiveShadow: true });
  b.addBox(0.08, 1.05, 9.7, -6.82, 0.525, 0, wainscotMat, { receiveShadow: true });
  b.addBox(0.08, 1.05, 9.7, 6.82, 0.525, 0, wainscotMat, { receiveShadow: true });

  b.addBox(13.9, 0.12, 0.14, 0, 1.06, -4.77, trimMat);
  b.addBox(0.14, 0.12, 9.8, -6.81, 1.06, 0, trimMat);
  b.addBox(0.14, 0.12, 9.8, 6.81, 1.06, 0, trimMat);

  b.addBox(14.1, 0.22, 0.24, 0, 3.89, -4.77, trimMat);
  b.addBox(0.24, 0.22, 10.0, -6.82, 3.89, 0, trimMat);
  b.addBox(0.24, 0.22, 10.0, 6.82, 3.89, 0, trimMat);

  // Pilares de canto
  for (const px of [-6.82, 6.82]) {
    for (const pz of [-4.78, 4.78]) {
      b.addBox(0.48, 4.04, 0.48, px, 2.02, pz, trimMat, { castShadow: true });
    }
  }

  // Entrada sul com batentes baixos de vidro escuro (sem bloquear a câmera isométrica)
  const glassFrameMat = b.makeMat({ color: 0x1e293b, roughness: 0.4, metalness: 0.5 });
  const glassPaneMat = b.makeMat({
    color: 0x93c5fd,
    roughness: 0.15,
    metalness: 0.3,
    transparent: true,
    opacity: 0.28,
  });
  for (const side of [-1, 1]) {
    b.addBox(4.3, 0.18, 0.24, side * 4.45, 0.09, 4.86, glassFrameMat);
    b.addBox(4.2, 1.05, 0.08, side * 4.45, 0.7, 4.86, glassPaneMat);
    b.addBox(4.3, 0.1, 0.2, side * 4.45, 1.24, 4.86, glassFrameMat);
    b.addBox(0.18, 1.32, 0.26, side * 2.25, 0.66, 4.86, glassFrameMat, { castShadow: true });
  }

  // Tapete de saída
  const exitTex = b.makeCanvasTex(256, 128, (ctx, w, h) => {
    ctx.fillStyle = "#0f172a";
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = "#22c55e";
    ctx.lineWidth = 10;
    ctx.strokeRect(8, 8, w - 16, h - 16);
    ctx.fillStyle = "#dcfce7";
    ctx.font = "bold 36px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("SAÍDA · [E]", w / 2, h / 2 + 2);
  });
  const exitMat = b.makeMat({
    map: exitTex,
    roughness: 0.75,
    emissive: 0x14532d,
    emissiveIntensity: 0.35,
  });
  b.addBox(2.4, 0.05, 1.25, opts.exitX, 0.025, opts.exitZ, exitMat, { receiveShadow: true });

  const stripLedMat = b.makeMat({
    color: 0x4ade80,
    emissive: 0x22c55e,
    emissiveIntensity: 1.2,
  });
  b.addBox(2.5, 0.02, 0.06, opts.exitX, 0.015, opts.exitZ - 0.65, stripLedMat);

  addPlantPot(b, -2.85, 4.35, 0.92);
  addPlantPot(b, 2.85, 4.35, 0.92);

  // Letreiro luminoso principal na parede norte (acima da cabeça e tag do balconista)
  const signTex = b.makeCanvasTex(768, 160, (ctx, w, h) => {
    ctx.fillStyle = opts.signBg;
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = opts.signAccent;
    ctx.lineWidth = 10;
    ctx.strokeRect(8, 8, w - 16, h - 16);
    ctx.fillStyle = opts.signTextColor;
    ctx.font = "900 54px sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(opts.signTitle, w / 2, 74);
    ctx.fillStyle = opts.signAccent;
    ctx.font = "bold 24px sans-serif";
    ctx.fillText(opts.signSub, w / 2, 122);
  });
  const signFrameMat = b.makeMat({ color: 0x0f172a, roughness: 0.4, metalness: 0.5 });
  const signFaceMat = b.makeMat({
    map: signTex,
    emissiveMap: signTex,
    emissive: 0xffffff,
    emissiveIntensity: 0.55,
    roughness: 0.35,
  });
  b.addBox(5.1, 1.12, 0.14, 0, 3.12, -4.72, signFrameMat, { castShadow: true });
  b.addBox(4.92, 0.96, 0.06, 0, 3.12, -4.64, signFaceMat);

  // Barras LED de teto visíveis nas paredes laterais
  const ceilLedMat = b.makeMat({
    color: 0xffffff,
    emissive: 0xfff7ed,
    emissiveIntensity: 1.1,
  });
  b.addBox(0.14, 0.12, 6.2, -6.76, 3.68, -0.3, ceilLedMat);
  b.addBox(0.14, 0.12, 6.2, 6.76, 3.68, -0.3, ceilLedMat);
}

function addServiceCounter(
  b: InteriorBuilder,
  opts: {
    baseColor: number;
    slatColor: number;
    topColor: number;
    accentColor: number;
    topRoughness?: number;
  },
) {
  const baseMat = b.makeMat({ color: opts.baseColor, roughness: 0.6 });
  const slatMat = b.makeMat({ color: opts.slatColor, roughness: 0.65 });
  const topMat = b.makeMat({ color: opts.topColor, roughness: opts.topRoughness ?? 0.3, metalness: 0.18 });
  const kickMat = b.makeMat({ color: 0x0f172a, roughness: 0.6 });
  const ledMat = b.makeMat({
    color: opts.accentColor,
    emissive: opts.accentColor,
    emissiveIntensity: 0.9,
  });

  // Balcão em z = -2.7 (alinhado com COUNTER_BOX [-2.75..2.75] x [-3.25..-2.15])
  b.addBox(5.1, 0.14, 0.86, 0, 0.07, -2.7, kickMat);
  b.addBox(5.2, 0.88, 0.94, 0, 0.58, -2.7, baseMat, { castShadow: true, receiveShadow: true });
  b.addBox(5.42, 0.12, 1.12, 0, 1.08, -2.7, topMat, { castShadow: true, receiveShadow: true });
  b.addBox(5.26, 0.04, 0.05, 0, 1.0, -2.2, ledMat);

  // Ripas decorativas frontais
  for (let i = -5; i <= 5; i++) {
    b.addBox(0.14, 0.72, 0.06, i * 0.44, 0.58, -2.21, slatMat);
  }

  // Caixa registradora / monitor POS deslocado para a direita (+1.55) deixando centro livre para o balconista NPC
  const posMetal = b.makeMat({ color: 0x1e293b, roughness: 0.4, metalness: 0.6 });
  const screenMat = b.makeMat({
    color: 0x38bdf8,
    emissive: 0x0284c7,
    emissiveIntensity: 0.85,
    roughness: 0.2,
  });
  b.addBox(0.42, 0.08, 0.34, 1.55, 1.18, -2.68, posMetal, { castShadow: true });
  b.addBox(0.08, 0.24, 0.08, 1.55, 1.32, -2.68, posMetal);
  b.addBox(0.48, 0.32, 0.06, 1.55, 1.46, -2.65, posMetal, { rx: -0.22 });
  b.addBox(0.42, 0.26, 0.02, 1.55, 1.46, -2.62, screenMat, { rx: -0.22 });
  // Maquininha de cartão
  b.addBox(0.16, 0.08, 0.24, 0.95, 1.18, -2.42, posMetal, { ry: 0.15 });

  // Tapete sutil indicando ponto de atendimento (z = -1.65)
  const matCarpet = b.makeMat({
    color: opts.accentColor,
    emissive: opts.accentColor,
    emissiveIntensity: 0.28,
    roughness: 0.75,
  });
  b.addBox(1.8, 0.03, 0.85, 0, 0.015, -1.65, matCarpet, { receiveShadow: true });
}

function buildConcessionaria(b: InteriorBuilder, content: ContentRegistry) {
  const floorTex = b.makeCanvasTex(
    256,
    256,
    (ctx, w, h) => {
      ctx.fillStyle = "#e2e8f0";
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = "#f1f5f9";
      ctx.fillRect(0, 0, w / 2, h / 2);
      ctx.fillRect(w / 2, h / 2, w / 2, h / 2);
      ctx.strokeStyle = "#cbd5e1";
      ctx.lineWidth = 4;
      ctx.strokeRect(0, 0, w, h);
      ctx.beginPath();
      ctx.moveTo(w / 2, 0);
      ctx.lineTo(w / 2, h);
      ctx.moveTo(0, h / 2);
      ctx.lineTo(w, h / 2);
      ctx.stroke();
    },
    [7, 5],
  );

  addShopShell(b, {
    floorTex,
    floorRoughness: 0.24,
    floorMetalness: 0.18,
    wallColor: 0xf1f5f9,
    wainscotColor: 0x0f172a,
    trimColor: 0x0284c7,
    signTitle: "CAPIM MOTORS",
    signSub: "CONCESSIONÁRIA · 0 KM & SEMINOVOS",
    signBg: "#0b192c",
    signAccent: "#38bdf8",
    signTextColor: "#f8fafc",
    exitX: 0,
    exitZ: 3.9,
  });

  addServiceCounter(b, {
    baseColor: 0x0f172a,
    slatColor: 0x0284c7,
    topColor: 0xf8fafc,
    accentColor: 0x38bdf8,
    topRoughness: 0.22,
  });

  // Folhetos de carros no lado esquerdo do balcão
  const folderMat = b.makeMat({ color: 0x0ea5e9, roughness: 0.5 });
  const paperMat = b.makeMat({ color: 0xffffff, roughness: 0.7 });
  b.addBox(0.36, 0.04, 0.28, -1.35, 1.16, -2.48, folderMat);
  b.addBox(0.28, 0.03, 0.22, -1.85, 1.15, -2.56, paperMat, { ry: -0.2 });

  // Quadro de chaves automotivas atrás do Seu Valdir
  const boardMat = b.makeMat({ color: 0x1e293b, roughness: 0.5 });
  const keyTagMat = b.makeMat({ color: 0xfacc15, roughness: 0.4 });
  b.addBox(1.4, 0.9, 0.08, 2.5, 1.75, -4.74, boardMat);
  for (let r = 0; r < 2; r++) {
    for (let c = 0; c < 4; c++) {
      b.addBox(0.08, 0.14, 0.04, 2.0 + c * 0.32, 1.9 - r * 0.34, -4.68, keyTagMat);
    }
  }

  // Pôsteres automotivos na parede norte
  for (const [px, accent, title] of [
    [-4.3, "#ef4444", "LINHA ESPORTIVA"],
    [4.3, "#facc15", "FROTA RURAL & MOTOS"],
  ] as const) {
    const pTex = b.makeCanvasTex(256, 192, (ctx, w, h) => {
      ctx.fillStyle = "#0f172a";
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = accent;
      ctx.fillRect(16, 20, w - 32, 86);
      ctx.fillStyle = "#f8fafc";
      ctx.fillRect(48, 48, 160, 32);
      ctx.font = "bold 20px sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(title, w / 2, 148);
    });
    b.addBox(1.85, 1.35, 0.08, px, 2.25, -4.75, b.makeMat({ color: 0x1e293b, roughness: 0.4 }));
    b.addBox(1.68, 1.18, 0.04, px, 2.25, -4.7, b.makeMat({ map: pTex, roughness: 0.4 }));
  }

  // 2 Pedestais giratórios com veículos reais 3D do jogo
  const pedMat = b.makeMat({ color: 0x1e293b, roughness: 0.3, metalness: 0.45 });
  const pedTopMat = b.makeMat({ color: 0x334155, roughness: 0.25, metalness: 0.3 });

  const showcases: { x: number; z: number; defId: string; color: string; scale: number; led: number; speed: number; label: string }[] = [
    { x: -4.3, z: -0.2, defId: "golzinho", color: "#e11d48", scale: 0.72, led: 0x38bdf8, speed: 0.24, label: "GOLZINHO · R$ 680" },
    { x: 4.3, z: -0.2, defId: "motoca", color: "#facc15", scale: 1.08, led: 0xfacc15, speed: -0.32, label: "MOTOCA 160 · R$ 320" },
  ];

  for (const sc of showcases) {
    b.addCyl(1.52, 1.62, 0.22, 24, sc.x, 0.11, sc.z, pedMat, { castShadow: true, receiveShadow: true });
    b.addCyl(1.44, 1.44, 0.04, 24, sc.x, 0.23, sc.z, pedTopMat, { receiveShadow: true });
    const ringGeo = b.trackGeo(new THREE.TorusGeometry(1.53, 0.035, 8, 32));
    ringGeo.rotateX(Math.PI / 2);
    const ringMat = b.makeMat({ color: sc.led, emissive: sc.led, emissiveIntensity: 1.1 });
    const ringMesh = new THREE.Mesh(ringGeo, ringMat);
    ringMesh.position.set(sc.x, 0.22, sc.z);
    b.group.add(ringMesh);

    const vdef = content.vehicles.get(sc.defId);
    if (vdef) {
      const vis = buildVehicleMesh(vdef, sc.color, 0);
      vis.group.position.set(sc.x, 0.25, sc.z);
      vis.group.scale.setScalar(sc.scale);
      vis.group.rotation.y = sc.x < 0 ? 0.45 : -0.45;
      b.trackVehicle(vis);
      b.group.add(vis.group);
      b.onUpdate((_elapsed, dt) => {
        vis.group.rotation.y += sc.speed * dt;
      });
    }

    // Totem de preço ao lado do pedestal
    const tTex = b.makeCanvasTex(256, 96, (ctx, w, h) => {
      ctx.fillStyle = "#0f172a";
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = "#38bdf8";
      ctx.lineWidth = 5;
      ctx.strokeRect(4, 4, w - 8, h - 8);
      ctx.fillStyle = "#f8fafc";
      ctx.font = "bold 24px sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(sc.label, w / 2, h / 2);
    });
    const totemX = sc.x < 0 ? sc.x + 1.15 : sc.x - 1.15;
    b.addBox(0.08, 0.9, 0.08, totemX, 0.45, sc.z + 1.25, pedMat);
    b.addBox(0.95, 0.36, 0.06, totemX, 0.96, sc.z + 1.25, b.makeMat({ map: tTex, roughness: 0.35 }), { rx: -0.35 });
  }

  // Área de espera sul-oeste (x -6.5..-4.0, z 2.2..3.9)
  const leatherMat = b.makeMat({ color: 0x1e293b, roughness: 0.55 });
  const cushionMat = b.makeMat({ color: 0x334155, roughness: 0.65 });
  b.addBox(2.2, 0.38, 0.9, -5.3, 0.19, 3.3, leatherMat, { castShadow: true });
  b.addBox(2.2, 0.52, 0.24, -5.3, 0.62, 3.63, leatherMat, { castShadow: true });
  b.addBox(2.05, 0.12, 0.72, -5.3, 0.42, 3.25, cushionMat);
  // Mesinha com vidro
  b.addBox(1.1, 0.34, 0.55, -5.3, 0.17, 2.35, b.makeMat({ color: 0x0f172a, roughness: 0.4 }));
  b.addBox(1.2, 0.05, 0.64, -5.3, 0.36, 2.35, b.makeMat({ color: 0xbae6fd, transparent: true, opacity: 0.55, roughness: 0.1 }));
  // Bebedouro com galão
  b.addBox(0.48, 0.95, 0.48, -6.28, 0.475, 2.45, b.makeMat({ color: 0xf8fafc, roughness: 0.35 }), { castShadow: true });
  b.addCyl(0.18, 0.18, 0.42, 12, -6.28, 1.16, 2.45, b.makeMat({ color: 0x38bdf8, transparent: true, opacity: 0.65, roughness: 0.15 }));

  // Expositor de rodas/pneus sul-leste (x 4.9..6.6, z 1.8..3.8)
  const rackMat = b.makeMat({ color: 0x334155, roughness: 0.45, metalness: 0.6 });
  const tireMat = b.makeMat({ color: 0x18181b, roughness: 0.9 });
  const alloyMat = b.makeMat({ color: 0xe2e8f0, roughness: 0.2, metalness: 0.85 });
  b.addBox(0.7, 1.65, 1.75, 6.05, 0.825, 2.8, rackMat, { castShadow: true });
  for (let i = 0; i < 3; i++) {
    const tz = 2.25 + i * 0.55;
    b.addCyl(0.32, 0.32, 0.22, 14, 5.75, 1.15, tz, tireMat);
    b.addCyl(0.18, 0.18, 0.24, 10, 5.75, 1.15, tz, alloyMat);
    b.addCyl(0.32, 0.32, 0.22, 14, 5.75, 0.48, tz, tireMat);
    b.addCyl(0.18, 0.18, 0.24, 10, 5.75, 0.48, tz, alloyMat);
  }

  // Iluminação de showroom
  const mainLight = new THREE.PointLight(0xf0f9ff, 2.5, 24, 1.2);
  mainLight.position.set(0, 3.6, 0);
  const leftSpot = new THREE.PointLight(0xe0f2fe, 1.6, 10, 1.4);
  leftSpot.position.set(-4.3, 3.1, -0.2);
  const rightSpot = new THREE.PointLight(0xfef3c7, 1.6, 10, 1.4);
  rightSpot.position.set(4.3, 3.1, -0.2);
  b.group.add(mainLight, leftSpot, rightSpot);
}

function buildArmas(b: InteriorBuilder) {
  const floorTex = b.makeCanvasTex(
    256,
    256,
    (ctx, w, h) => {
      ctx.fillStyle = "#1e293b";
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = "#334155";
      ctx.lineWidth = 4;
      ctx.strokeRect(0, 0, w, h);
      for (let i = 0; i < 24; i++) {
        ctx.fillStyle = i % 2 === 0 ? "rgba(255,255,255,0.025)" : "rgba(0,0,0,0.06)";
        ctx.fillRect((i * 37) % w, (i * 53) % h, 18, 18);
      }
    },
    [7, 5],
  );

  addShopShell(b, {
    floorTex,
    floorRoughness: 0.78,
    floorMetalness: 0.08,
    wallColor: 0x1e293b,
    wainscotColor: 0x0f172a,
    trimColor: 0xdc2626,
    signTitle: "BANCA TÁTICA",
    signSub: "ARMAMENTO · MUNIÇÕES · COLETES BALÍSTICOS",
    signBg: "#18181b",
    signAccent: "#ef4444",
    signTextColor: "#f8fafc",
    exitX: 0,
    exitZ: 3.9,
  });

  // Faixa de segurança tática amarela/preta diante do balcão
  const hazardTex = b.makeCanvasTex(
    256,
    32,
    (ctx, w, h) => {
      ctx.fillStyle = "#111827";
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = "#eab308";
      for (let x = -32; x < w + 32; x += 32) {
        ctx.beginPath();
        ctx.moveTo(x, h);
        ctx.lineTo(x + 16, h);
        ctx.lineTo(x + 28, 0);
        ctx.lineTo(x + 12, 0);
        ctx.closePath();
        ctx.fill();
      }
    },
    [5, 1],
  );
  b.addBox(5.6, 0.02, 0.24, 0, 0.01, -2.02, b.makeMat({ map: hazardTex, roughness: 0.7 }));

  addServiceCounter(b, {
    baseColor: 0x18181b,
    slatColor: 0x991b1b,
    topColor: 0x334155,
    accentColor: 0xef4444,
    topRoughness: 0.38,
  });

  // Grades metálicas laterais ao balcão
  const steelDarkMat = b.makeMat({ color: 0x334155, roughness: 0.45, metalness: 0.7 });
  const redLedMat = b.makeMat({ color: 0xef4444, emissive: 0xdc2626, emissiveIntensity: 1.0 });
  b.addBox(0.14, 1.5, 0.14, -2.6, 1.85, -2.25, steelDarkMat);
  b.addBox(0.14, 1.5, 0.14, 2.6, 1.85, -2.25, steelDarkMat);

  // Alvos táticos de papel na parede norte flanqueando o balcão
  const targetTex = b.makeCanvasTex(160, 200, (ctx, w, h) => {
    ctx.fillStyle = "#f5f5f4";
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = "#1e293b";
    ctx.lineWidth = 6;
    ctx.strokeRect(4, 4, w - 8, h - 8);
    ctx.fillStyle = "#334155";
    ctx.beginPath();
    ctx.arc(w / 2, 108, 48, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#ef4444";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(w / 2, 108, 28, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = "#ef4444";
    ctx.beginPath();
    ctx.arc(w / 2, 108, 9, 0, Math.PI * 2);
    ctx.fill();
  });
  for (const tx of [-3.35, 3.35]) {
    b.addBox(0.95, 1.25, 0.04, tx, 2.2, -4.76, b.makeMat({ map: targetTex, roughness: 0.85 }));
  }

  // Painéis perfurados laterais com ARMAS 3D REAIS em Voxel (NÃO chamar .dispose nos meshes de arma)
  const pegMat = b.makeMat({ color: 0x0f172a, roughness: 0.5, metalness: 0.55 });
  const benchMat = b.makeMat({ color: 0x27272a, roughness: 0.6, metalness: 0.35 });

  // Parede Oeste (x = -6.7, z = -3.4..+2.6 -> alinhado com [-6.8..-5.7, -3.6..2.8])
  b.addBox(0.14, 2.25, 6.0, -6.72, 1.95, -0.4, pegMat);
  b.addBox(0.65, 0.72, 6.0, -6.42, 0.36, -0.4, benchMat, { castShadow: true, receiveShadow: true });
  b.addBox(0.08, 0.05, 5.9, -6.68, 3.04, -0.4, redLedMat);

  const westWeapons = ["ak47", "carabina", "scar", "sniper", "escopeta_tatica", "cartucheira"] as const;
  westWeapons.forEach((id, idx) => {
    const { group } = buildVoxelWeaponMesh(id);
    const col = idx % 3;
    const row = Math.floor(idx / 3);
    group.position.set(-6.54, row === 0 ? 2.42 : 1.55, -2.25 + col * 1.95);
    group.rotation.y = Math.PI / 2;
    group.scale.setScalar(1.45);
    b.group.add(group);
  });

  // Parede Leste (x = +6.7, z = -3.4..+2.6 -> alinhado com [5.7..6.8, -3.6..2.8])
  b.addBox(0.14, 2.25, 6.0, 6.72, 1.95, -0.4, pegMat);
  b.addBox(0.65, 0.72, 6.0, 6.42, 0.36, -0.4, benchMat, { castShadow: true, receiveShadow: true });
  b.addBox(0.08, 0.05, 5.9, 6.68, 3.04, -0.4, redLedMat);

  const eastWeapons = ["submetralhadora", "metralhadora", "rpg", "katana", "motosserra", "facao"] as const;
  eastWeapons.forEach((id, idx) => {
    const { group } = buildVoxelWeaponMesh(id);
    const col = idx % 3;
    const row = Math.floor(idx / 3);
    const isBlade = id === "katana" || id === "facao";
    group.position.set(6.54, row === 0 ? 2.42 : 1.55, -2.25 + col * 1.95);
    group.rotation.order = "YXZ";
    group.rotation.y = -Math.PI / 2;
    if (isBlade) {
      group.rotation.z = 0.45;
      group.position.y -= 0.22;
    }
    group.scale.setScalar(id === "rpg" ? 1.25 : 1.42);
    b.group.add(group);
  });

  // 2 Vitrines centrais de vidro com pistolas reais ([-5.4..-3.2] e [3.2..5.4], z [-2.3..-0.9])
  const velvetMat = b.makeMat({ color: 0x7f1d1d, roughness: 0.9 });
  const glassMat = b.makeMat({
    color: 0xbae6fd,
    roughness: 0.1,
    metalness: 0.2,
    transparent: true,
    opacity: 0.24,
  });
  const vitrines: { x: number; weapons: readonly string[] }[] = [
    { x: -4.3, weapons: ["pistola9mm", "revolver38"] },
    { x: 4.3, weapons: ["magnum", "silenciada"] },
  ];
  for (const vit of vitrines) {
    b.addBox(1.95, 0.86, 1.15, vit.x, 0.43, -1.6, benchMat, { castShadow: true, receiveShadow: true });
    b.addBox(1.82, 0.06, 1.02, vit.x, 0.89, -1.6, velvetMat);
    b.addBox(1.92, 0.34, 1.12, vit.x, 1.09, -1.6, glassMat);
    b.addBox(1.96, 0.04, 1.16, vit.x, 1.27, -1.6, steelDarkMat);
    vit.weapons.forEach((wid, k) => {
      const { group } = buildVoxelWeaponMesh(wid);
      group.position.set(vit.x + (k === 0 ? -0.45 : 0.45), 0.98, -1.55);
      group.rotation.set(Math.PI / 2, 0, -0.35);
      group.scale.setScalar(1.55);
      b.group.add(group);
    });
  }

  // Cofre e caixotes de munição nos fundos norte (±5.5, -3.9 -> [-6.6..-4.4] e [4.4..6.6], [-4.6..-3.2])
  const ammoCrateMat = b.makeMat({ color: 0x3f6212, roughness: 0.8 });
  const safeMat = b.makeMat({ color: 0x334155, roughness: 0.45, metalness: 0.65 });
  b.addBox(1.15, 2.05, 0.95, -5.9, 1.025, -4.15, safeMat, { castShadow: true });
  b.addCyl(0.18, 0.18, 0.06, 10, -5.9, 1.12, -3.65, b.makeMat({ color: 0x94a3b8, metalness: 0.8, roughness: 0.25 }));
  b.addBox(0.9, 0.46, 0.65, -4.85, 0.23, -3.75, ammoCrateMat, { castShadow: true });
  b.addBox(0.75, 0.4, 0.56, -4.85, 0.66, -3.78, ammoCrateMat, { castShadow: true, ry: 0.14 });

  b.addBox(1.05, 0.52, 0.72, 5.5, 0.26, -3.95, ammoCrateMat, { castShadow: true });
  b.addBox(0.88, 0.45, 0.64, 5.35, 0.745, -3.95, ammoCrateMat, { castShadow: true, ry: -0.18 });
  b.addBox(1.1, 1.85, 0.85, 6.0, 0.925, -4.15, safeMat, { castShadow: true });

  const mainLight = new THREE.PointLight(0xfff1f2, 2.2, 22, 1.3);
  mainLight.position.set(0, 3.55, -0.4);
  const redAccentW = new THREE.PointLight(0xf87171, 1.3, 9, 1.5);
  redAccentW.position.set(-5.4, 2.5, -0.5);
  const redAccentE = new THREE.PointLight(0xf87171, 1.3, 9, 1.5);
  redAccentE.position.set(5.4, 2.5, -0.5);
  b.group.add(mainLight, redAccentW, redAccentE);
}

function buildMercado(b: InteriorBuilder) {
  const floorTex = b.makeCanvasTex(
    256,
    256,
    (ctx, w, h) => {
      ctx.fillStyle = "#fef3c7";
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = "#fde68a";
      ctx.fillRect(4, 4, w / 2 - 8, h / 2 - 8);
      ctx.fillRect(w / 2 + 4, h / 2 + 4, w / 2 - 8, h / 2 - 8);
      ctx.fillStyle = "#f5d0a9";
      ctx.fillRect(w / 2 + 4, 4, w / 2 - 8, h / 2 - 8);
      ctx.fillRect(4, h / 2 + 4, w / 2 - 8, h / 2 - 8);
      ctx.strokeStyle = "#b45309";
      ctx.lineWidth = 3;
      ctx.strokeRect(0, 0, w, h);
    },
    [7, 5],
  );

  addShopShell(b, {
    floorTex,
    floorRoughness: 0.74,
    wallColor: 0xfef9c3,
    wainscotColor: 0x78350f,
    trimColor: 0x4d7c0f,
    signTitle: "MERCADO & FEIRA RURAL",
    signSub: "SEMENTES · HORTIFRUTI · PASTEL FEITO NA HORA",
    signBg: "#1a2e05",
    signAccent: "#a3e635",
    signTextColor: "#fef9c3",
    exitX: 0,
    exitZ: 3.9,
  });

  addServiceCounter(b, {
    baseColor: 0x78350f,
    slatColor: 0x4d7c0f,
    topColor: 0xfef3c7,
    accentColor: 0x84cc16,
    topRoughness: 0.45,
  });

  // Balança clássica no lado esquerdo do balcão da Dona Cida
  const scaleMat = b.makeMat({ color: 0xe2e8f0, roughness: 0.35, metalness: 0.6 });
  b.addBox(0.32, 0.14, 0.28, -1.45, 1.21, -2.55, b.makeMat({ color: 0x65a30d, roughness: 0.5 }));
  b.addCyl(0.18, 0.14, 0.05, 12, -1.45, 1.32, -2.55, scaleMat);

  // Lousa "OFERTA DO DIA" na parede norte
  const chalkTex = b.makeCanvasTex(320, 180, (ctx, w, h) => {
    ctx.fillStyle = "#14532d";
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = "#78350f";
    ctx.lineWidth = 12;
    ctx.strokeRect(6, 6, w - 12, h - 12);
    ctx.fillStyle = "#fde047";
    ctx.font = "bold 26px sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("OFERTA DA FEIRA", w / 2, 48);
    ctx.fillStyle = "#ffffff";
    ctx.font = "22px sans-serif";
    ctx.fillText("Pastel Quentinho R$ 25", w / 2, 92);
    ctx.fillText("Sementes · Água de Coco", w / 2, 130);
  });
  b.addBox(1.8, 1.05, 0.06, -3.55, 2.25, -4.75, b.makeMat({ map: chalkTex, roughness: 0.85 }));

  // Bandeirinhas festivas verde/amarelo no alto da parede norte
  const flagCols = [0x16a34a, 0xfacc15, 0x22c55e, 0xf59e0b];
  for (let i = 0; i < 14; i++) {
    const fx = -5.85 + i * 0.9;
    const fy = 2.4 + Math.abs(i - 6.5) * 0.05;
    b.addBox(0.24, 0.32, 0.03, fx, fy, -4.68, b.makeMat({ color: flagCols[i % flagCols.length], roughness: 0.7 }));
  }

  // Bancas de Hortifrúti Oeste (x -6.6..-3.8, z -2.6..2.4)
  const woodMat = b.makeMat({ color: 0x78350f, roughness: 0.82 });
  const woodLightMat = b.makeMat({ color: 0xb45309, roughness: 0.8 });
  const awningTex = b.makeCanvasTex(
    128,
    64,
    (ctx, w, h) => {
      for (let i = 0; i < 4; i++) {
        ctx.fillStyle = i % 2 === 0 ? "#16a34a" : "#fef08a";
        ctx.fillRect((w / 4) * i, 0, w / 4, h);
      }
    },
    [3, 1],
  );
  b.addBox(1.85, 0.65, 4.7, -5.25, 0.325, -0.1, woodMat, { castShadow: true, receiveShadow: true });
  b.addBox(0.12, 2.1, 0.12, -6.1, 1.65, -2.35, woodMat);
  b.addBox(0.12, 2.1, 0.12, -6.1, 1.65, 2.15, woodMat);
  b.addBox(2.05, 0.14, 4.9, -5.25, 2.68, -0.1, b.makeMat({ map: awningTex, roughness: 0.8 }), { rz: -0.22, castShadow: true });

  // 4 caixotes inclinados: Milho, Tomate, Soja, Café
  const crates: { z: number; col: number; accent: number; sack?: boolean }[] = [
    { z: -1.85, col: 0xfacc15, accent: 0x65a30d }, // Milho
    { z: -0.68, col: 0xef4444, accent: 0x16a34a }, // Tomate
    { z: 0.48, col: 0xd9b44a, accent: 0xa16207, sack: true }, // Soja
    { z: 1.65, col: 0x451a03, accent: 0x92400e, sack: true }, // Café
  ];
  for (const cr of crates) {
    b.addBox(1.45, 0.22, 0.98, -5.1, 0.72, cr.z, woodLightMat, { rz: -0.18, castShadow: true });
    const itemMat = b.makeMat({ color: cr.col, roughness: 0.72 });
    const accMat = b.makeMat({ color: cr.accent, roughness: 0.75 });
    for (let k = -2; k <= 2; k++) {
      b.addBox(0.24, 0.18, 0.22, -5.3 + (Math.abs(k) % 2) * 0.36, 0.86, cr.z + k * 0.15, itemMat);
    }
    b.addBox(0.22, 0.12, 0.65, -4.65, 0.78, cr.z, accMat, { rz: -0.18 });
  }

  // Lado Leste: Prateleiras de sementes & ESTUFA QUENTE DE PASTEL (x 3.8..6.6, z -2.6..2.4)
  b.addBox(1.5, 0.75, 4.7, 5.25, 0.375, -0.1, woodMat, { castShadow: true, receiveShadow: true });
  b.addBox(1.45, 1.35, 2.3, 5.35, 1.42, -1.25, woodLightMat, { castShadow: true });
  // Potes e sacos de sementes nas prateleiras
  const seedCols = [0xfacc15, 0xef4444, 0x22c55e, 0xf97316];
  for (let s = 0; s < 4; s++) {
    b.addCyl(0.14, 0.14, 0.32, 8, 4.82, 1.05, -2.0 + s * 0.48, b.makeMat({ color: seedCols[s], roughness: 0.45 }));
    b.addBox(0.26, 0.36, 0.32, 4.82, 1.68, -2.0 + s * 0.48, b.makeMat({ color: seedCols[(s + 2) % 4], roughness: 0.75 }));
  }

  // Estufa aquecida de Pastéis com brilho âmbar (x 4.95, z 1.15)
  const estufaGlass = b.makeMat({ color: 0xfef3c7, transparent: true, opacity: 0.32, roughness: 0.12 });
  const estufaFrame = b.makeMat({ color: 0xd97706, roughness: 0.35, metalness: 0.65 });
  const pastelMat = b.makeMat({ color: 0xf59e0b, roughness: 0.6 });
  b.addBox(1.1, 0.72, 1.45, 4.95, 1.12, 1.15, estufaGlass);
  b.addBox(1.14, 0.08, 1.49, 4.95, 1.5, 1.15, estufaFrame);
  b.addBox(0.95, 0.04, 1.3, 4.95, 0.88, 1.15, b.makeMat({ color: 0xe2e8f0, metalness: 0.8, roughness: 0.25 }));
  for (let p = 0; p < 5; p++) {
    b.addBox(0.28, 0.09, 0.18, 4.8 + (p % 2) * 0.28, 0.94, 0.7 + p * 0.22, pastelMat, { ry: 0.25 * p });
  }
  const estufaLight = new THREE.PointLight(0xfbbf24, 1.4, 5.5, 1.5);
  estufaLight.position.set(4.5, 1.35, 1.15);
  b.group.add(estufaLight);

  // Sacarias no fundo oeste (-6.5..-4.2, -4.6..-3.2)
  const sackMat = b.makeMat({ color: 0xc29b61, roughness: 0.92 });
  b.addBox(1.2, 0.55, 0.85, -5.35, 0.275, -3.85, sackMat, { castShadow: true });
  b.addBox(0.95, 0.48, 0.72, -5.5, 0.78, -3.9, sackMat, { castShadow: true, ry: 0.2 });

  // Geladeira iluminada de bebidas no fundo leste (4.2..6.5, -4.6..-3.2)
  const fridgeBody = b.makeMat({ color: 0xf8fafc, roughness: 0.35, metalness: 0.2 });
  const fridgeInner = b.makeMat({
    color: 0xe0f2fe,
    emissive: 0x7dd3fc,
    emissiveIntensity: 0.45,
    roughness: 0.3,
  });
  b.addBox(1.65, 2.25, 0.95, 5.35, 1.125, -4.05, fridgeBody, { castShadow: true });
  b.addBox(1.42, 1.85, 0.1, 5.35, 1.18, -3.56, fridgeInner);
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 4; c++) {
      b.addCyl(0.06, 0.06, 0.22, 8, 4.82 + c * 0.34, 0.65 + r * 0.55, -3.54, b.makeMat({ color: seedCols[(r + c) % 4], roughness: 0.3 }));
    }
  }

  const mainLight = new THREE.PointLight(0xfff7ed, 2.4, 24, 1.2);
  mainLight.position.set(0, 3.6, 0);
  b.group.add(mainLight);
}

function buildBoutique(b: InteriorBuilder) {
  const floorTex = b.makeCanvasTex(
    256,
    256,
    (ctx, w, h) => {
      ctx.fillStyle = "#b45309";
      ctx.fillRect(0, 0, w, h);
      const cols = ["#92400e", "#a16207", "#b45309", "#78350f"];
      const plankH = 32;
      for (let y = 0; y < h; y += plankH) {
        for (let x = 0; x < w; x += 64) {
          ctx.fillStyle = cols[((x / 64 + y / plankH) | 0) % cols.length];
          ctx.fillRect(x, y, 62, plankH - 2);
        }
      }
    },
    [6, 5],
  );

  addShopShell(b, {
    floorTex,
    floorRoughness: 0.52,
    floorMetalness: 0.08,
    wallColor: 0xfdf2f8,
    wainscotColor: 0xfce7f3,
    trimColor: 0xdb2777,
    signTitle: "MODA CERRADO",
    signSub: "BOUTIQUE · ESTILO & ACESSÓRIOS",
    signBg: "#500724",
    signAccent: "#f472b6",
    signTextColor: "#fdf2f8",
    exitX: 0,
    exitZ: 3.9,
  });

  // Passadeira rosa/vinho da entrada ao balcão
  const rugMat = b.makeMat({ color: 0x9d174d, roughness: 0.92 });
  const rugTrimMat = b.makeMat({ color: 0xfbbf24, roughness: 0.5 });
  b.addBox(2.2, 0.03, 4.9, 0, 0.015, 0.95, rugMat, { receiveShadow: true });
  b.addBox(2.34, 0.02, 5.02, 0, 0.01, 0.95, rugTrimMat);

  addServiceCounter(b, {
    baseColor: 0x831843,
    slatColor: 0xdb2777,
    topColor: 0xf8fafc,
    accentColor: 0xf472b6,
    topRoughness: 0.22,
  });

  // Sacolas de grife e frascos de perfume no balcão
  b.addBox(0.32, 0.36, 0.18, -1.35, 1.32, -2.55, b.makeMat({ color: 0xf472b6, roughness: 0.6 }));
  b.addBox(0.28, 0.32, 0.16, -1.72, 1.3, -2.52, b.makeMat({ color: 0xfbbf24, roughness: 0.55 }), { ry: 0.3 });

  // Espelho Camarim com moldura dourada e lâmpadas emissivas atrás/ao lado da Bia (parede norte)
  const goldMat = b.makeMat({ color: 0xfbbf24, roughness: 0.25, metalness: 0.85 });
  const mirrorMat = b.makeMat({ color: 0xe0f2fe, roughness: 0.08, metalness: 0.9 });
  const bulbMat = b.makeMat({ color: 0xfffbeb, emissive: 0xfef08a, emissiveIntensity: 1.3 });
  b.addBox(1.85, 2.1, 0.1, 2.95, 1.85, -4.74, goldMat);
  b.addBox(1.62, 1.86, 0.06, 2.95, 1.85, -4.69, mirrorMat);
  for (let i = 0; i < 5; i++) {
    b.addBox(0.08, 0.08, 0.08, 2.25 + i * 0.35, 2.82, -4.66, bulbMat);
  }

  // Provador no canto noroeste (x -6.6..-3.8, z -4.6..-3.0)
  const curtainMat = b.makeMat({ color: 0xbe185d, roughness: 0.88 });
  b.addBox(2.4, 2.6, 0.16, -5.2, 1.3, -3.2, curtainMat, { castShadow: true });
  b.addBox(2.55, 0.1, 0.12, -5.2, 2.62, -3.18, goldMat);
  b.addBox(0.95, 0.45, 0.5, -5.6, 0.225, -4.1, b.makeMat({ color: 0xfce7f3, roughness: 0.8 }));

  // 2 Pedestais de mármore com MANEQUINS VOXEL REAIS (x = ±4.4, z = -0.3)
  const marbleMat = b.makeMat({ color: 0xf8fafc, roughness: 0.24, metalness: 0.1 });
  const mannequinApps: { x: number; spin: boolean; app: CharacterAppearance }[] = [
    {
      x: -4.4,
      spin: false,
      app: {
        skin: "clara",
        hairStyle: "topete",
        hairColor: "#241c17",
        topStyle: "jaqueta",
        topColor: "#189ab4",
        topAccent: "#f4f4f0",
        bottomStyle: "calca",
        bottomColor: "#1d2c42",
        shoeStyle: "tenis",
        shoeColor: "#edece6",
        accessory: "oculos",
        accessoryColor: "#f9c80e",
      },
    },
    {
      x: 4.4,
      spin: true,
      app: {
        skin: "dourada",
        hairStyle: "longo",
        hairColor: "#7b4b2a",
        topStyle: "jaqueta",
        topColor: "#d93829",
        topAccent: "#f9c80e",
        bottomStyle: "saia",
        bottomColor: "#25272b",
        shoeStyle: "bota",
        shoeColor: "#7d4c29",
        accessory: "chapeu",
        accessoryColor: "#d8b878",
      },
    },
  ];

  for (const mq of mannequinApps) {
    b.addCyl(0.75, 0.82, 0.26, 20, mq.x, 0.13, -0.3, marbleMat, { castShadow: true, receiveShadow: true });
    b.addCyl(0.72, 0.72, 0.04, 20, mq.x, 0.28, -0.3, b.makeMat({ color: 0xf472b6, emissive: 0xec4899, emissiveIntensity: 0.7 }));

    const rig = buildVoxelCharacter(mq.app, false);
    b.trackMannequin(rig);
    updateVoxelCharacterPose(rig, {
      faceAngle: mq.x < 0 ? 0.9 : 2.2,
      moving: false,
      running: false,
      inMoto: false,
      dead: false,
      deadRollSign: 1,
      elapsed: 0,
      phaseOffset: 0,
      weaponId: null,
      aiming: false,
      reloading: 0,
      recoil: 0,
      meleeSwing: 0,
      meleeDir: 1,
      cooldown: 0,
      hasVest: false,
      bagId: "none",
    });
    rig.root.position.set(mq.x, 0.3, -0.3);
    b.group.add(rig.root);
    if (mq.spin) {
      b.onUpdate((_elapsed, dt) => {
        rig.root.rotation.y += 0.35 * dt;
      });
    }
  }

  // Araras douradas com roupas e prateleiras nas paredes Oeste e Leste (x ±6.1, z -2.8..+3.0)
  const rackPalette = [0xf43f5e, 0x3b82f6, 0xfacc15, 0xa855f7, 0x10b981, 0xf97316];
  for (let side = 0; side < 2; side++) {
    const rx = side === 0 ? -6.1 : 6.1;
    b.addCyl(0.05, 0.05, 1.85, 8, rx, 0.925, -2.55, goldMat);
    b.addCyl(0.05, 0.05, 1.85, 8, rx, 0.925, 0.95, goldMat);
    b.addBox(0.1, 0.08, 3.6, rx, 1.82, -0.8, goldMat);
    b.addBox(0.8, 0.22, 3.7, rx, 0.11, -0.8, marbleMat, { receiveShadow: true });

    for (let k = 0; k < 6; k++) {
      const shirtMat = b.makeMat({ color: rackPalette[(side * 3 + k) % rackPalette.length], roughness: 0.72 });
      b.addBox(0.46, 0.85, 0.38, rx, 1.32, -2.2 + k * 0.56, shirtMat, { castShadow: true });
    }

    // Expositor de calçados e bonés na ponta sul de cada parede (z = 2.0..2.9)
    b.addBox(0.75, 1.45, 1.15, rx, 0.725, 2.35, marbleMat, { castShadow: true });
    b.addBox(0.42, 0.2, 0.24, side === 0 ? rx + 0.1 : rx - 0.1, 1.56, 2.1, b.makeMat({ color: 0xef4444, roughness: 0.5 }));
    b.addBox(0.42, 0.2, 0.24, side === 0 ? rx + 0.1 : rx - 0.1, 1.56, 2.6, b.makeMat({ color: 0x2563eb, roughness: 0.5 }));
  }

  const mainLight = new THREE.PointLight(0xfff5f9, 2.5, 24, 1.2);
  mainLight.position.set(0, 3.6, -0.2);
  const spotL = new THREE.PointLight(0xfdf2f8, 1.35, 9, 1.5);
  spotL.position.set(-4.4, 2.9, -0.3);
  const spotR = new THREE.PointLight(0xfdf2f8, 1.35, 9, 1.5);
  spotR.position.set(4.4, 2.9, -0.3);
  b.group.add(mainLight, spotL, spotR);
}

function buildHouse(b: InteriorBuilder) {
  const floorMat = b.makeMat({ color: 0x92400e, roughness: 0.8 });
  const wallMat = b.makeMat({ color: 0xf5f5f4, roughness: 0.85 });
  const trimMat = b.makeMat({ color: 0x0f172a, roughness: 0.7 });
  const woodMat = b.makeMat({ color: 0x78350f, roughness: 0.75 });

  b.addBox(12.2, 0.2, 9.2, 0, -0.1, 0, floorMat, { receiveShadow: true });
  b.addBox(12.4, 3.6, 0.35, 0, 1.8, -4.5, wallMat, { receiveShadow: true });
  b.addBox(0.35, 3.6, 9.2, -6.05, 1.8, 0, wallMat);
  b.addBox(0.35, 3.6, 9.2, 6.05, 1.8, 0, wallMat);
  b.addBox(12.1, 0.18, 0.4, 0, 0.09, -4.48, trimMat);

  const light = new THREE.PointLight(0xfff7ed, 2.4, 20, 1.4);
  light.position.set(0, 3.3, 0);
  b.group.add(light);

  const exitMat = b.makeMat({
    color: 0x22c55e,
    emissive: 0x16a34a,
    emissiveIntensity: 0.35,
    roughness: 0.7,
  });
  b.addBox(2.2, 0.06, 1.2, 0, 0.03, 3.2, exitMat);

  // Cama (-3.6, -2.2)
  b.addBox(2.1, 0.42, 2.6, -3.6, 0.21, -2.2, woodMat);
  b.addBox(1.9, 0.28, 2.4, -3.6, 0.52, -2.2, b.makeMat({ color: 0xe2e8f0, roughness: 0.85 }));
  b.addBox(1.92, 0.3, 1.55, -3.6, 0.54, -1.75, b.makeMat({ color: 0x0284c7, roughness: 0.8 }));
  b.addBox(1.2, 0.18, 0.5, -3.6, 0.7, -3.0, b.makeMat({ color: 0xffffff }));

  // Guarda-roupa (3.6, -2.6)
  b.addBox(2.0, 2.35, 0.95, 3.6, 1.17, -2.6, woodMat, { castShadow: true });

  // Painel / Console Garagem + TV + Sofá
  b.addBox(2.8, 0.65, 0.85, 0, 0.32, -3.5, woodMat);
  b.addBox(2.1, 1.15, 0.12, 0, 1.45, -3.85, b.makeMat({ color: 0x0f172a, emissive: 0x1e293b, emissiveIntensity: 0.4 }));
  b.addBox(2.6, 0.72, 1.0, 0, 0.36, -1.1, b.makeMat({ color: 0x475569, roughness: 0.85 }));
  b.addBox(0.55, 0.55, 0.2, 0, 0.95, -3.3, b.makeMat({ color: 0xfacc15, emissive: 0xeab308, emissiveIntensity: 0.5 }));
}

function buildBar(b: InteriorBuilder, interiorId: BarInteriorId) {
  const def = getBarInteriorDef(interiorId);
  const accentHex = def?.accentHex ?? 0xf59e0b;
  const feltHex = def?.feltHex ?? 0x166534;
  const signTitle = def?.signTitle ?? "BOTECO DO CERRADO";
  const accentCss = "#" + accentHex.toString(16).padStart(6, "0");

  // Piso de tábuas de madeira rústica (15.4m x 11.4m; útil -7.5..+7.5 x -5.5..+5.5)
  const floorTex = b.makeCanvasTex(
    256,
    256,
    (ctx, w, h) => {
      ctx.fillStyle = "#5c3419";
      ctx.fillRect(0, 0, w, h);
      for (let row = 0; row < 8; row++) {
        const y = row * 32;
        ctx.fillStyle = row % 2 === 0 ? "#6b3e20" : "#532f17";
        ctx.fillRect(0, y + 1, w, 30);
        ctx.fillStyle = "rgba(0,0,0,0.28)";
        ctx.fillRect(0, y, w, 2);
        const splitX = ((row * 73) % 180) + 32;
        ctx.fillRect(splitX, y, 2, 32);
      }
    },
    [4, 3],
  );
  const floorMat = b.makeMat({ map: floorTex, roughness: 0.78, metalness: 0.04 });
  const wallMat = b.makeMat({ color: 0x2a1810, roughness: 0.88 });
  const wainscotMat = b.makeMat({ color: 0x451a03, roughness: 0.72 });
  const trimMat = b.makeMat({ color: 0x1c120c, roughness: 0.5, metalness: 0.2 });
  const mahoganyMat = b.makeMat({ color: 0x5c2411, roughness: 0.42, metalness: 0.08 });
  const brassMat = b.makeMat({ color: 0xd9a441, roughness: 0.28, metalness: 0.85 });
  const chromeMat = b.makeMat({ color: 0xe2e8f0, roughness: 0.22, metalness: 0.88 });

  b.addBox(15.4, 0.24, 11.4, 0, -0.12, 0, floorMat, { receiveShadow: true });

  // Paredes (Norte, Oeste, Leste)
  b.addBox(15.6, 4.1, 0.4, 0, 2.05, -5.5, wallMat, { receiveShadow: true });
  b.addBox(0.4, 4.1, 11.2, -7.55, 2.05, 0, wallMat, { receiveShadow: true });
  b.addBox(0.4, 4.1, 11.2, 7.55, 2.05, 0, wallMat, { receiveShadow: true });

  // Lambril inferior e molduras
  b.addBox(14.8, 1.1, 0.08, 0, 0.55, -5.28, wainscotMat, { receiveShadow: true });
  b.addBox(0.08, 1.1, 10.6, -7.32, 0.55, 0, wainscotMat, { receiveShadow: true });
  b.addBox(0.08, 1.1, 10.6, 7.32, 0.55, 0, wainscotMat, { receiveShadow: true });
  b.addBox(15.0, 0.16, 0.2, 0, 3.96, -5.28, trimMat);
  b.addBox(0.2, 0.16, 10.8, -7.32, 3.96, 0, trimMat);
  b.addBox(0.2, 0.16, 10.8, 7.32, 3.96, 0, trimMat);

  // Entrada sul com batentes baixos e tapete de saída (z = 4.5)
  const glassFrameMat = b.makeMat({ color: 0x292524, roughness: 0.45, metalness: 0.4 });
  const glassPaneMat = b.makeMat({ color: 0xfde68a, roughness: 0.2, transparent: true, opacity: 0.2 });
  for (const side of [-1, 1]) {
    b.addBox(4.7, 0.18, 0.24, side * 4.85, 0.09, 5.36, glassFrameMat);
    b.addBox(4.6, 1.0, 0.08, side * 4.85, 0.68, 5.36, glassPaneMat);
    b.addBox(0.18, 1.3, 0.26, side * 2.45, 0.65, 5.36, glassFrameMat, { castShadow: true });
  }
  const exitTex = b.makeCanvasTex(256, 128, (ctx, w, h) => {
    ctx.fillStyle = "#111827";
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = "#22c55e";
    ctx.lineWidth = 10;
    ctx.strokeRect(8, 8, w - 16, h - 16);
    ctx.fillStyle = "#dcfce7";
    ctx.font = "bold 36px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("SAÍDA · [E]", w / 2, h / 2 + 2);
  });
  b.addBox(
    2.4,
    0.05,
    1.25,
    0,
    0.025,
    4.5,
    b.makeMat({ map: exitTex, roughness: 0.75, emissive: 0x14532d, emissiveIntensity: 0.35 }),
    { receiveShadow: true },
  );

  // Letreiro Neon do Bar na parede norte (bem acima do garçom)
  const signTex = b.makeCanvasTex(768, 160, (ctx, w, h) => {
    ctx.fillStyle = "#110b08";
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = accentCss;
    ctx.lineWidth = 10;
    ctx.strokeRect(8, 8, w - 16, h - 16);
    ctx.fillStyle = "#fef3c7";
    ctx.font = "900 50px sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(signTitle, w / 2, 74);
    ctx.fillStyle = accentCss;
    ctx.font = "bold 24px sans-serif";
    ctx.fillText("🎱 SINUCA REAL · BAR & BOTECO", w / 2, 122);
  });
  b.addBox(5.6, 1.15, 0.14, 0, 3.2, -5.22, trimMat, { castShadow: true });
  b.addBox(
    5.4,
    0.98,
    0.06,
    0,
    3.2,
    -5.14,
    b.makeMat({ map: signTex, emissiveMap: signTex, emissive: 0xffffff, emissiveIntensity: 0.7, roughness: 0.3 }),
  );

  // Balcão traseiro (x: -3.4..+3.4, z: -3.75..-2.65)
  b.addBox(6.8, 1.05, 1.05, 0, 0.525, -3.2, mahoganyMat, { castShadow: true, receiveShadow: true });
  b.addBox(7.0, 0.1, 1.18, 0, 1.08, -3.2, b.makeMat({ color: 0x292524, roughness: 0.25, metalness: 0.2 }), {
    castShadow: true,
    receiveShadow: true,
  });
  b.addBox(6.85, 0.08, 0.1, 0, 0.14, -2.63, brassMat); // descanso de pé no balcão

  // Chopeira cromada & copos no balcão
  b.addBox(0.32, 0.45, 0.26, -1.6, 1.34, -3.2, chromeMat, { castShadow: true });
  b.addCyl(0.05, 0.05, 0.24, 8, -1.6, 1.62, -3.15, brassMat);
  for (let gx = 1.2; gx <= 2.3; gx += 0.35) {
    b.addCyl(0.06, 0.05, 0.16, 8, gx, 1.2, -3.1, b.makeMat({ color: 0xfbbf24, roughness: 0.2, transparent: true, opacity: 0.85 }));
  }

  // Prateleira iluminada de garrafas atrás do garçom (z = -5.1)
  b.addBox(4.8, 0.08, 0.35, 0, 1.5, -5.06, mahoganyMat);
  b.addBox(4.8, 0.08, 0.35, 0, 2.08, -5.06, mahoganyMat);
  const bottleColors = [0x22c55e, 0xf59e0b, 0xef4444, 0x38bdf8, 0xa855f7, 0x84cc16, 0xfbbf24];
  for (let i = 0; i < 11; i++) {
    const bx = -2.1 + i * 0.42;
    const bMat = b.makeMat({ color: bottleColors[i % bottleColors.length], roughness: 0.18, metalness: 0.12 });
    b.addCyl(0.055, 0.065, 0.34, 8, bx, 1.71, -5.05, bMat);
    b.addCyl(0.05, 0.06, 0.32, 8, bx, 2.28, -5.05, bMat);
  }

  // =========================================================================
  // MESA DE SINUCA 3D VOXEL NO SALÃO (centro: x=0, z=0.45; box: -1.7..1.7 x -0.4..1.3)
  // =========================================================================
  const poolCenterZ = 0.45;
  const feltMat = b.makeMat({ color: feltHex, roughness: 0.92, metalness: 0.0 });
  const darkPocketMat = b.makeMat({ color: 0x09090b, roughness: 0.95 });

  // Anel luminoso sutil no chão indicando que pode apertar [E] na mesa
  const haloRingGeo = b.trackGeo(new THREE.RingGeometry(2.15, 2.32, 48));
  haloRingGeo.rotateX(-Math.PI / 2);
  const haloMesh = new THREE.Mesh(
    haloRingGeo,
    b.makeMat({
      color: accentHex,
      emissive: accentHex,
      emissiveIntensity: 0.85,
      transparent: true,
      opacity: 0.52,
      side: THREE.DoubleSide,
    }),
  );
  haloMesh.position.set(0, 0.02, poolCenterZ);
  b.group.add(haloMesh);
  b.onUpdate((elapsed) => {
    haloMesh.scale.setScalar(1 + Math.sin(elapsed * 3.2) * 0.03);
  });

  // Base, pernas torneadas e gabinete de mogno
  for (const lx of [-1.35, 1.35]) {
    for (const lz of [-0.62, 0.62]) {
      b.addBox(0.24, 0.68, 0.24, lx, 0.34, poolCenterZ + lz, trimMat, { castShadow: true });
      b.addBox(0.28, 0.08, 0.28, lx, 0.04, poolCenterZ + lz, brassMat);
    }
  }
  b.addBox(3.15, 0.24, 1.5, 0, 0.72, poolCenterZ, mahoganyMat, { castShadow: true, receiveShadow: true });
  // Bordas (tabelas) e feltro
  b.addBox(3.38, 0.14, 1.7, 0, 0.88, poolCenterZ, mahoganyMat, { castShadow: true, receiveShadow: true });
  b.addBox(3.04, 0.06, 1.36, 0, 0.93, poolCenterZ, feltMat, { receiveShadow: true });
  // 6 caçapas
  for (const px of [-1.45, 0, 1.45]) {
    for (const pz of [-0.62, 0.62]) {
      b.addCyl(0.085, 0.085, 0.08, 10, px, 0.94, poolCenterZ + pz, darkPocketMat);
    }
  }
  // Bola branca + triângulo de bolas decorativas sobre a mesa
  b.addBox(0.09, 0.09, 0.09, -0.78, 1.005, poolCenterZ, b.makeMat({ color: 0xf8fafc, roughness: 0.15 }), { castShadow: true });
  const rackColors = [0xeab308, 0x1d4ed8, 0xdc2626, 0x111827, 0x16a34a, 0x6d28d9, 0xea580c];
  let bIdx = 0;
  for (let row = 0; row < 4; row++) {
    for (let col = 0; col <= row; col++) {
      const bx = 0.45 + row * 0.095;
      const bz = poolCenterZ + (col - row * 0.5) * 0.105;
      b.addBox(0.085, 0.085, 0.085, bx, 1.002, bz, b.makeMat({ color: rackColors[bIdx % rackColors.length], roughness: 0.2 }));
      bIdx++;
    }
  }
  // Taco apoiado na tabela
  b.addBox(1.5, 0.04, 0.04, -0.25, 0.985, poolCenterZ + 0.72, b.makeMat({ color: 0xe3c396, roughness: 0.4 }), { ry: 0.06 });

  // Luminária pendente clássica de sinuca acima da mesa
  b.addBox(2.3, 0.28, 0.75, 0, 3.28, poolCenterZ, b.makeMat({ color: 0x15803d, emissive: 0x14532d, emissiveIntensity: 0.4, roughness: 0.35 }), {
    castShadow: true,
  });
  b.addBox(1.9, 0.08, 0.45, 0, 3.12, poolCenterZ, b.makeMat({ color: 0xfef3c7, emissive: 0xfde68a, emissiveIntensity: 1.4 }));
  b.addCyl(0.025, 0.025, 0.9, 6, -0.75, 3.85, poolCenterZ, brassMat);
  b.addCyl(0.025, 0.025, 0.9, 6, 0.75, 3.85, poolCenterZ, brassMat);

  // Suporte de tacos na parede leste
  b.addBox(0.12, 0.12, 1.5, 7.22, 1.8, -1.2, mahoganyMat);
  b.addBox(0.12, 0.12, 1.5, 7.22, 0.65, -1.2, mahoganyMat);
  for (let c = 0; c < 4; c++) {
    b.addBox(0.04, 1.25, 0.04, 7.16, 1.25, -1.65 + c * 0.3, b.makeMat({ color: 0xdeb887, roughness: 0.45 }));
  }

  // Mesas de boteco e banquetas laterais (Oeste x=-6.2, Leste x=+6.2, z=-1.3 e +1.3)
  const seatMat = b.makeMat({ color: 0x991b1b, roughness: 0.7 });
  for (const side of [-1, 1]) {
    const tx = side * 6.2;
    for (const tz of [-1.25, 1.25]) {
      b.addCyl(0.55, 0.55, 0.08, 12, tx, 0.8, tz, mahoganyMat, { castShadow: true });
      b.addCyl(0.08, 0.08, 0.78, 8, tx, 0.39, tz, trimMat);
      b.addCyl(0.32, 0.35, 0.06, 10, tx, 0.03, tz, trimMat);
      for (const sOff of [-0.72, 0.72]) {
        b.addCyl(0.2, 0.2, 0.1, 10, tx, 0.56, tz + sOff, seatMat, { castShadow: true });
        b.addCyl(0.05, 0.05, 0.52, 8, tx, 0.26, tz + sOff, trimMat);
      }
    }
  }

  // PC + Caixas de Som (YouTube) no canto Noroeste (-6.3, -4.6)
  const darkMat = b.makeMat({ color: 0x18181b, roughness: 0.7 });
  const speakerConeMat = b.makeMat({ color: 0x3f3f46, roughness: 0.5 });
  // Mesa do PC
  b.addBox(1.5, 0.78, 0.75, -6.3, 0.39, -4.65, mahoganyMat, { castShadow: true });
  // Monitor + tela acesa
  b.addBox(0.76, 0.48, 0.06, -6.3, 1.06, -4.72, darkMat, { castShadow: true });
  b.addBox(0.68, 0.40, 0.02, -6.3, 1.06, -4.68, b.makeMat({ color: 0xdc2626, emissive: 0xef4444, emissiveIntensity: 0.75 }));
  b.addBox(0.12, 0.14, 0.10, -6.3, 0.85, -4.72, darkMat);
  // Teclado e gabinete
  b.addBox(0.45, 0.03, 0.16, -6.3, 0.80, -4.48, darkMat);
  b.addBox(0.22, 0.42, 0.42, -5.75, 0.99, -4.65, darkMat, { castShadow: true });
  // Duas caixas de som estéreo
  for (const sx of [-6.9, -5.45]) {
    b.addBox(0.32, 0.56, 0.30, sx, 1.06, -4.65, darkMat, { castShadow: true });
    b.addBox(0.20, 0.20, 0.03, sx, 0.96, -4.49, speakerConeMat);
    b.addBox(0.12, 0.12, 0.03, sx, 1.18, -4.49, speakerConeMat);
  }

  // TV ligada na parede Nordeste (+5.8, -5.2)
  b.addBox(1.8, 1.05, 0.12, 5.8, 2.45, -5.24, trimMat, { castShadow: true });
  b.addBox(1.66, 0.92, 0.06, 5.8, 2.45, -5.17, b.makeMat({ color: 0x0c4a6e, emissive: 0x0284c7, emissiveIntensity: 0.55 }));

  // Iluminação quente de boteco + foco sobre a sinuca
  const poolLight = new THREE.PointLight(0xfff1c9, 3.0, 18, 1.2);
  poolLight.position.set(0, 2.95, poolCenterZ);
  const barBackLight = new THREE.PointLight(accentHex, 1.8, 14, 1.4);
  barBackLight.position.set(0, 2.8, -3.9);
  const warmFill = new THREE.PointLight(0xfde68a, 1.2, 22, 1.5);
  warmFill.position.set(-4.5, 3.3, 1.5);
  b.group.add(poolLight, barBackLight, warmFill);
}

/**
 * Constrói o cenário 3D em voxel e móveis detalhados para o interior selecionado.
 * Para lojas e bares, não gera boneco estático: o atendente/garçom é um NPC real do jogo.
 */
export function buildInteriorMesh(interiorId: string, content: ContentRegistry): InteriorSceneHandle {
  const b = new InteriorBuilder();
  const layout = getInteriorLayout(interiorId);

  if (layout.isHouse) {
    buildHouse(b);
  } else if (isBarInterior(interiorId)) {
    buildBar(b, interiorId);
  } else if (interiorId === "concessionaria") {
    buildConcessionaria(b, content);
  } else if (interiorId === "armas") {
    buildArmas(b);
  } else if (interiorId === "boutique") {
    buildBoutique(b);
  } else {
    buildMercado(b);
  }

  return b.buildHandle();
}
