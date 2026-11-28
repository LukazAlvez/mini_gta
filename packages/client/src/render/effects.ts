import * as THREE from "three";

interface ParticleSlot {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  gravity: number;
  age: number;
  life: number;
  startScale: number;
  endScale: number;
  rotX: number;
  rotY: number;
  rotZ: number;
  rotSpeed: number;
  bounce: boolean;
  hasScaleVec: boolean;
  svx: number;
  svy: number;
  svz: number;
  r: number;
  g: number;
  b: number;
}

interface TracerSlot {
  x0: number;
  y0: number;
  z0: number;
  x1: number;
  y1: number;
  z1: number;
  r: number;
  g: number;
  b: number;
  age: number;
  life: number;
}

interface FlashLightSlot {
  light: THREE.PointLight;
  age: number;
  life: number;
  maxIntensity: number;
}

interface ExplosionCoreSlot {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  age: number;
  life: number;
  startScale: number;
  endScale: number;
}

interface DecalSlot {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  active: boolean;
  age: number;
  life: number;
  fadeStart: number;
  baseOpacity: number;
}

interface HydrantGeyser {
  x: number;
  y: number;
  age: number;
  life: number;
  emitAcc: number;
}

interface FirePatch {
  x: number;
  y: number;
  radius: number;
  age: number;
  life: number;
  emitAcc: number;
}

const MAX_PARTICLES = 480;
const MAX_TRACERS = 64;
const FLASH_LIGHT_COUNT = 4;
const EXPLOSION_CORE_COUNT = 8;
const MAX_DISC_DECALS = 48;
const MAX_SKID_DECALS = 120;

const unitBox = new THREE.BoxGeometry(1, 1, 1);
const unitSphere = new THREE.SphereGeometry(1, 10, 8);
const unitDisc = new THREE.CircleGeometry(1, 14);
unitDisc.rotateX(-Math.PI / 2);
const unitPlane = new THREE.PlaneGeometry(1, 1);
unitPlane.rotateX(-Math.PI / 2);

let tireTrackTexture: THREE.DataTexture | null = null;
function getTireTrackTexture(): THREE.DataTexture {
  if (tireTrackTexture) return tireTrackTexture;
  const w = 4;
  const h = 16;
  const data = new Uint8Array(w * h * 4);
  for (let py = 0; py < h; py++) {
    const inLeft = py >= 1 && py <= 3;
    const inRight = py >= 12 && py <= 14;
    const alpha = inLeft || inRight ? 230 : 0;
    for (let px = 0; px < w; px++) {
      const idx = (py * w + px) * 4;
      data[idx] = 18;
      data[idx + 1] = 18;
      data[idx + 2] = 20;
      data[idx + 3] = alpha;
    }
  }
  const tex = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
  tex.needsUpdate = true;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tireTrackTexture = tex;
  return tex;
}

/**
 * Sistema de efeitos visuais sem alocações em tempo real (InstancedMesh, LineSegments e pools fixos).
 * Nunca cria ou remove PointLights após a construção, evitando recompilações de shaders D3D11/ANGLE.
 */
export class Effects {
  readonly group = new THREE.Group();

  private partInst: THREE.InstancedMesh;
  private particles: ParticleSlot[] = [];
  private particleCount = 0;

  private tracerPos: Float32Array;
  private tracerCol: Float32Array;
  private tracerGeo: THREE.BufferGeometry;
  private tracerLines: THREE.LineSegments;
  private flashInst: THREE.InstancedMesh;
  private tracers: TracerSlot[] = [];
  private tracerCount = 0;

  private lights: FlashLightSlot[] = [];
  private cores: ExplosionCoreSlot[] = [];
  private discDecals: DecalSlot[] = [];
  private discCursor = 0;
  private skidDecals: DecalSlot[] = [];
  private skidCursor = 0;

  private geysers: HydrantGeyser[] = [];
  private firePatches: FirePatch[] = [];

  private tmpColor = new THREE.Color();
  private tmpMat = new THREE.Matrix4();
  private tmpPos = new THREE.Vector3();
  private tmpQuat = new THREE.Quaternion();
  private tmpEuler = new THREE.Euler();
  private tmpScale = new THREE.Vector3();
  private groundYFn: ((x: number, z: number) => number) | null = null;
  private slopeFn: ((x: number, z: number) => { nx: number; nz: number }) | null = null;
  private tmpUp = new THREE.Vector3(0, 1, 0);
  private tmpNormal = new THREE.Vector3();
  private tmpSlopeQuat = new THREE.Quaternion();
  private tmpYawQuat = new THREE.Quaternion();

  setGroundHeightFn(
    heightFn: (x: number, z: number) => number,
    slopeFn?: (x: number, z: number) => { nx: number; nz: number },
  ) {
    this.groundYFn = heightFn;
    this.slopeFn = slopeFn ?? null;
  }

  private gy(x: number, z: number): number {
    return this.groundYFn ? this.groundYFn(x, z) : 0;
  }

  private orientDecalOnSlope(mesh: THREE.Mesh, x: number, z: number, yaw = 0) {
    if (this.slopeFn) {
      const sl = this.slopeFn(x, z);
      const ny = Math.sqrt(Math.max(0.02, 1 - sl.nx * sl.nx - sl.nz * sl.nz));
      this.tmpNormal.set(sl.nx, ny, sl.nz).normalize();
      this.tmpSlopeQuat.setFromUnitVectors(this.tmpUp, this.tmpNormal);
    } else {
      this.tmpSlopeQuat.identity();
    }
    if (yaw !== 0) {
      this.tmpYawQuat.setFromAxisAngle(this.tmpUp, yaw);
      mesh.quaternion.copy(this.tmpSlopeQuat).multiply(this.tmpYawQuat);
    } else {
      mesh.quaternion.copy(this.tmpSlopeQuat);
    }
  }

  constructor() {
    // 1. Pool fixo de luzes (3 para disparos/explosões + slot final compartilhado p/ fogo de molotov)
    for (let i = 0; i < FLASH_LIGHT_COUNT; i++) {
      const light = new THREE.PointLight(0xffcb6b, 0, 14, 1.7);
      this.group.add(light);
      this.lights.push({ light, age: 1, life: 1, maxIntensity: 0 });
    }

    // 2. Partículas 3D em 1 único InstancedMesh
    const partMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    this.partInst = new THREE.InstancedMesh(unitBox, partMat, MAX_PARTICLES);
    this.partInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.partInst.frustumCulled = false;
    this.tmpMat.makeScale(0, 0, 0);
    this.tmpColor.setHex(0xffffff);
    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.partInst.setMatrixAt(i, this.tmpMat);
      this.partInst.setColorAt(i, this.tmpColor);
      this.particles.push({
        x: 0, y: 0, z: 0,
        vx: 0, vy: 0, vz: 0,
        gravity: 0,
        age: 0, life: 1,
        startScale: 0.1, endScale: 0.1,
        rotX: 0, rotY: 0, rotZ: 0,
        rotSpeed: 0,
        bounce: false,
        hasScaleVec: false,
        svx: 1, svy: 1, svz: 1,
        r: 1, g: 1, b: 1,
      });
    }
    this.partInst.count = 0;
    this.group.add(this.partInst);

    // 3. Traçantes de tiro + flashes de boca de cano
    this.tracerPos = new Float32Array(MAX_TRACERS * 6);
    this.tracerCol = new Float32Array(MAX_TRACERS * 6);
    this.tracerGeo = new THREE.BufferGeometry();
    const posAttr = new THREE.BufferAttribute(this.tracerPos, 3);
    posAttr.setUsage(THREE.DynamicDrawUsage);
    const colAttr = new THREE.BufferAttribute(this.tracerCol, 3);
    colAttr.setUsage(THREE.DynamicDrawUsage);
    this.tracerGeo.setAttribute("position", posAttr);
    this.tracerGeo.setAttribute("color", colAttr);
    this.tracerGeo.setDrawRange(0, 0);
    const tracerMat = new THREE.LineBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.tracerLines = new THREE.LineSegments(this.tracerGeo, tracerMat);
    this.tracerLines.frustumCulled = false;
    this.group.add(this.tracerLines);

    const flashMat = new THREE.MeshBasicMaterial({ color: 0xfff0a0 });
    this.flashInst = new THREE.InstancedMesh(unitBox, flashMat, MAX_TRACERS);
    this.flashInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.flashInst.frustumCulled = false;
    this.flashInst.count = 0;
    for (let i = 0; i < MAX_TRACERS; i++) {
      this.flashInst.setMatrixAt(i, this.tmpMat);
      this.tracers.push({ x0: 0, y0: 0, z0: 0, x1: 0, y1: 0, z1: 0, r: 1, g: 1, b: 1, age: 0, life: 0.1 });
    }
    this.group.add(this.flashInst);

    // 4. Núcleos incandescentes de explosão em pool
    for (let i = 0; i < EXPLOSION_CORE_COUNT; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xff9a2e,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const mesh = new THREE.Mesh(unitSphere, mat);
      mesh.visible = false;
      this.group.add(mesh);
      this.cores.push({ mesh, mat, age: 1, life: 1, startScale: 1, endScale: 2 });
    }

    // 5. Decals circulares (queimaduras / poças) em anel
    for (let i = 0; i < MAX_DISC_DECALS; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: 0x151311, transparent: true, opacity: 0, depthWrite: false });
      const mesh = new THREE.Mesh(unitDisc, mat);
      mesh.visible = false;
      this.group.add(mesh);
      this.discDecals.push({ mesh, mat, active: false, age: 0, life: 1, fadeStart: 1, baseOpacity: 0.7 });
    }

    // 6. Marcas de derrapagem em anel
    const skidTex = getTireTrackTexture();
    for (let i = 0; i < MAX_SKID_DECALS; i++) {
      const mat = new THREE.MeshBasicMaterial({ map: skidTex, transparent: true, opacity: 0, depthWrite: false });
      const mesh = new THREE.Mesh(unitPlane, mat);
      mesh.visible = false;
      this.group.add(mesh);
      this.skidDecals.push({ mesh, mat, active: false, age: 0, life: 1, fadeStart: 1, baseOpacity: 0.4 });
    }
  }

  private spawnParticle(opts: {
    x: number;
    y: number;
    z: number;
    vx: number;
    vy: number;
    vz: number;
    gravity: number;
    life: number;
    startScale: number;
    endScale: number;
    color: number;
    rotY?: number;
    rotSpeed?: number;
    bounce?: boolean;
    scaleVec?: [number, number, number];
  }) {
    let slot: ParticleSlot;
    if (this.particleCount < MAX_PARTICLES) {
      slot = this.particles[this.particleCount++];
    } else {
      // Substitui a partícula mais antiga em proporção ao ciclo de vida (ou slot 0)
      let oldestIdx = 0;
      let bestProgress = -1;
      for (let i = 0; i < MAX_PARTICLES; i++) {
        const pr = this.particles[i].age / this.particles[i].life;
        if (pr > bestProgress) {
          bestProgress = pr;
          oldestIdx = i;
        }
      }
      slot = this.particles[oldestIdx];
    }

    slot.x = opts.x;
    slot.y = opts.y;
    slot.z = opts.z;
    slot.vx = opts.vx;
    slot.vy = opts.vy;
    slot.vz = opts.vz;
    slot.gravity = opts.gravity;
    slot.age = 0;
    slot.life = opts.life;
    slot.startScale = opts.startScale;
    slot.endScale = opts.endScale;
    slot.rotX = 0;
    slot.rotY = opts.rotY ?? 0;
    slot.rotZ = 0;
    slot.rotSpeed = opts.rotSpeed ?? 0;
    slot.bounce = !!opts.bounce;
    if (opts.scaleVec) {
      slot.hasScaleVec = true;
      slot.svx = opts.scaleVec[0];
      slot.svy = opts.scaleVec[1];
      slot.svz = opts.scaleVec[2];
    } else {
      slot.hasScaleVec = false;
    }
    this.tmpColor.setHex(opts.color);
    slot.r = this.tmpColor.r;
    slot.g = this.tmpColor.g;
    slot.b = this.tmpColor.b;
  }

  private claimLight(
    x: number,
    y: number,
    z: number,
    colorHex: number,
    maxIntensity: number,
    distance: number,
    life: number,
    maxSlot = FLASH_LIGHT_COUNT - 1,
  ) {
    let chosen = this.lights[0];
    let bestScore = Infinity;
    const limit = Math.max(1, Math.min(FLASH_LIGHT_COUNT, maxSlot));
    for (let i = 0; i < limit; i++) {
      const slot = this.lights[i];
      if (slot.age >= slot.life) {
        chosen = slot;
        break;
      }
      const rem = (1 - slot.age / slot.life) * slot.maxIntensity;
      if (rem < bestScore) {
        bestScore = rem;
        chosen = slot;
      }
    }
    chosen.light.color.setHex(colorHex);
    chosen.light.distance = distance;
    chosen.light.position.set(x, y, z);
    chosen.light.intensity = maxIntensity;
    chosen.maxIntensity = maxIntensity;
    chosen.age = 0;
    chosen.life = life;
  }

  private spawnDiscDecal(x: number, y: number, z: number, scale: number, colorHex: number, opacity: number, life: number, fadeStart: number) {
    const slot = this.discDecals[this.discCursor];
    this.discCursor = (this.discCursor + 1) % MAX_DISC_DECALS;
    slot.mesh.position.set(x, y, z);
    this.orientDecalOnSlope(slot.mesh, x, z, 0);
    slot.mesh.scale.setScalar(scale);
    slot.mesh.visible = true;
    slot.mat.color.setHex(colorHex);
    slot.mat.opacity = opacity;
    slot.baseOpacity = opacity;
    slot.age = 0;
    slot.life = life;
    slot.fadeStart = fadeStart;
    slot.active = true;
  }

  private spawnSkidDecal(x: number, y: number, z: number, rot: number, trackWidth: number, opacity: number) {
    const slot = this.skidDecals[this.skidCursor];
    this.skidCursor = (this.skidCursor + 1) % MAX_SKID_DECALS;
    slot.mesh.position.set(x, y, z);
    this.orientDecalOnSlope(slot.mesh, x, z, -rot);
    slot.mesh.scale.set(0.95, 1, trackWidth);
    slot.mesh.visible = true;
    slot.mat.opacity = opacity;
    slot.baseOpacity = opacity;
    slot.age = 0;
    slot.life = 14;
    slot.fadeStart = 9;
    slot.active = true;
  }

  addShot(x0: number, y0: number, x1: number, y1: number, color: string, h0?: number, h1?: number) {
    let slot: TracerSlot;
    if (this.tracerCount < MAX_TRACERS) {
      slot = this.tracers[this.tracerCount++];
    } else {
      slot = this.tracers[0];
    }
    const g0 = this.gy(x0, y0);
    const g1 = this.gy(x1, y1);
    const yStart = h0 ?? g0 + 1.05;
    const yEnd = h1 ?? g1 + 1.0;
    this.tmpColor.set(color);
    slot.x0 = x0;
    slot.y0 = yStart;
    slot.z0 = y0;
    slot.x1 = x1;
    slot.y1 = yEnd;
    slot.z1 = y1;
    slot.r = this.tmpColor.r;
    slot.g = this.tmpColor.g;
    slot.b = this.tmpColor.b;
    slot.age = 0;
    slot.life = 0.085;

    this.claimLight(x0, yStart + 0.15, y0, 0xffcb6b, 6.2, 10, 0.075, FLASH_LIGHT_COUNT - 1);

    // Cápsula dourada ejetada para a direita da arma
    const dx = x1 - x0;
    const dz = y1 - y0;
    const len = Math.hypot(dx, dz) || 1;
    const rx = -dz / len;
    const rz = dx / len;
    this.spawnParticle({
      x: x0,
      y: yStart + 0.05,
      z: y0,
      vx: rx * (1.8 + Math.random() * 1.4) + (Math.random() - 0.5) * 0.6,
      vy: 2.3 + Math.random() * 1.3,
      vz: rz * (1.8 + Math.random() * 1.4) + (Math.random() - 0.5) * 0.6,
      gravity: 13.5,
      life: 1.4,
      startScale: 1,
      endScale: 1,
      color: 0xe3ba4b,
      rotY: Math.random() * Math.PI,
      rotSpeed: 12 + Math.random() * 10,
      bounce: true,
      scaleVec: [0.045, 0.045, 0.12],
    });
  }

  addImpact(x: number, y: number, blood: boolean, metal = false, h?: number) {
    const g = this.gy(x, y);
    const yImp = h ?? g + (metal ? 0.85 : 0.9);
    const count = blood ? 3 : metal ? 4 : 3;
    for (let i = 0; i < count; i++) {
      const col = blood
        ? i % 2 === 0 ? 0xc0392b : 0x8b1a14
        : metal
          ? i % 3 === 0 ? 0xffffff : i % 2 === 0 ? 0xffe066 : 0xff922b
          : i % 2 === 0 ? 0xffd27a : 0xb0b5ba;
      const a = Math.random() * Math.PI * 2;
      const spd = (metal ? 3.5 : 1.5) + Math.random() * (metal ? 4.8 : 3.5);
      this.spawnParticle({
        x,
        y: yImp,
        z: y,
        vx: Math.cos(a) * spd,
        vy: (metal ? 2.2 : 1.5) + Math.random() * (metal ? 3.2 : 2.5),
        vz: Math.sin(a) * spd,
        gravity: metal ? 14 : 11,
        life: metal ? 0.22 + Math.random() * 0.16 : 0.28 + Math.random() * 0.18,
        startScale: blood ? 0.18 : metal ? 0.13 : 0.14,
        endScale: 0.02,
        color: col,
      });
    }
  }

  addExplosion(x: number, y: number, radius: number, h?: number) {
    const g = this.gy(x, y);
    const yExp = h ?? g + 0.8;
    if (Math.abs(yExp - g) < 2.5) {
      this.spawnDiscDecal(x, g + 0.048, y, Math.max(2.2, radius * 0.56), 0x151311, 0.72, 34, 24);
    }

    // Ativa bola de fogo do pool sem criar material nem geometria
    let core = this.cores.find((c) => !c.mesh.visible);
    if (!core) core = this.cores[0];
    core.mesh.visible = true;
    core.mesh.position.set(x, yExp, y);
    core.startScale = 0.8;
    core.endScale = radius * 0.78;
    core.mesh.scale.setScalar(0.8);
    core.mat.opacity = 0.95;
    core.age = 0;
    core.life = 0.42;

    this.claimLight(x, yExp + 1.4, y, 0xff8c24, 18, radius * 4, 0.45, FLASH_LIGHT_COUNT - 1);

    for (let i = 0; i < 18; i++) {
      const fire = i < 10;
      const col = fire ? (i % 2 === 0 ? 0xff6b1a : 0xffd147) : 0x2b2927;
      const a = Math.random() * Math.PI * 2;
      const spd = 2 + Math.random() * 6;
      this.spawnParticle({
        x: x + (Math.random() - 0.5) * 1.2,
        y: Math.max(g + 0.25, yExp - 0.3),
        z: y + (Math.random() - 0.5) * 1.2,
        vx: Math.cos(a) * spd,
        vy: (fire ? 4 : 3) + Math.random() * 5,
        vz: Math.sin(a) * spd,
        gravity: fire ? 6 : -1.2,
        life: fire ? 0.44 + Math.random() * 0.24 : 0.85 + Math.random() * 0.45,
        startScale: fire ? 0.56 : 0.65,
        endScale: fire ? 0.08 : 1.45,
        color: col,
      });
    }
  }

  addSmoke(x: number, y: number, fire: boolean) {
    this.spawnParticle({
      x: x + (Math.random() - 0.5) * 0.5,
      y: this.gy(x, y) + 0.9,
      z: y + (Math.random() - 0.5) * 0.5,
      vx: (Math.random() - 0.5) * 0.8,
      vy: fire ? 3.2 : 2.1,
      vz: (Math.random() - 0.5) * 0.8,
      gravity: -0.5,
      life: fire ? 0.4 : 0.85,
      startScale: fire ? 0.35 : 0.32,
      endScale: fire ? 0.06 : 0.95,
      color: fire ? (Math.random() < 0.5 ? 0xff7b1c : 0xffcc33) : 0x383635,
    });
  }

  /** Marca dupla de pneu derrapando no asfalto. */
  addSkidmark(x: number, y: number, rot: number, trackWidth = 1.25, intensity = 0.7) {
    const opacity = Math.min(0.55, 0.22 + intensity * 0.3);
    this.spawnSkidDecal(x, this.gy(x, y) + 0.048, y, rot, trackWidth, opacity);
  }

  /** Fumaça de pneu em derrapagem ou arranque. */
  addTireSmoke(x: number, y: number, intensity = 1) {
    void intensity;
    this.spawnParticle({
      x: x + (Math.random() - 0.5) * 0.6,
      y: this.gy(x, y) + 0.25,
      z: y + (Math.random() - 0.5) * 0.6,
      vx: (Math.random() - 0.5) * 1.4,
      vy: 0.7 + Math.random() * 0.7,
      vz: (Math.random() - 0.5) * 1.4,
      gravity: -0.4,
      life: 0.52 + Math.random() * 0.22,
      startScale: 0.26,
      endScale: 0.88,
      color: Math.random() < 0.5 ? 0xd9dde2 : 0xbcc2ca,
    });
  }

  /** Espuma e esteira na água atrás das lanchas. */
  addWaterWake(x: number, y: number, rot: number, speed: number) {
    const bx = x - Math.cos(rot) * 1.9;
    const by = y - Math.sin(rot) * 1.9;
    const count = speed > 10 ? 2 : 1;
    for (let i = 0; i < count; i++) {
      const side = (Math.random() - 0.5) * 1.2;
      const sx = -Math.sin(rot) * side;
      const sy = Math.cos(rot) * side;
      this.spawnParticle({
        x: bx + sx,
        y: 0.08,
        z: by + sy,
        vx: -Math.cos(rot) * 1.6 + (Math.random() - 0.5) * 1.5,
        vy: 0.4 + Math.random() * 0.6,
        vz: -Math.sin(rot) * 1.6 + (Math.random() - 0.5) * 1.5,
        gravity: 3.5,
        life: 0.48 + Math.random() * 0.22,
        startScale: 0.28,
        endScale: 0.9,
        color: i === 0 ? 0xf0f9ff : 0x93d5f5,
      });
    }
  }

  /** Chama azul-ciano do escapamento ao acionar o Nitro (SHIFT). */
  addNitroFlame(x: number, y: number, rot: number, length: number) {
    const bx = x - Math.cos(rot) * (length * 0.48);
    const bz = y - Math.sin(rot) * (length * 0.48);
    const baseY = this.gy(bx, bz) + 0.26;
    for (let i = 0; i < 2; i++) {
      this.spawnParticle({
        x: bx + (Math.random() - 0.5) * 0.22,
        y: baseY,
        z: bz + (Math.random() - 0.5) * 0.22,
        vx: -Math.cos(rot) * (4.5 + Math.random() * 2.5) + (Math.random() - 0.5) * 0.8,
        vy: 0.15 + Math.random() * 0.35,
        vz: -Math.sin(rot) * (4.5 + Math.random() * 2.5) + (Math.random() - 0.5) * 0.8,
        gravity: 0,
        life: 0.18 + Math.random() * 0.08,
        startScale: 0.28,
        endScale: 0.04,
        color: i === 0 ? 0x67e8f9 : 0xe0f2fe,
      });
    }
  }

  /** Faíscas amarelas do aro raspando no chão quando há pneu furado. */
  addTireSparks(x: number, y: number) {
    const g = this.gy(x, y);
    for (let i = 0; i < 2; i++) {
      this.spawnParticle({
        x: x + (Math.random() - 0.5) * 0.55,
        y: g + 0.14,
        z: y + (Math.random() - 0.5) * 0.55,
        vx: (Math.random() - 0.5) * 3.8,
        vy: 1.5 + Math.random() * 2.2,
        vz: (Math.random() - 0.5) * 3.8,
        gravity: 11,
        life: 0.24 + Math.random() * 0.12,
        startScale: 0.1,
        endScale: 0.03,
        color: i === 0 ? 0xfef08a : 0xfb923c,
      });
    }
  }

  /** Estilhaços de objetos urbanos quebrados (sacos, caixas, entulho ou jato de hidrante). */
  addPropBreak(kind: string, x: number, y: number, vx: number, vy: number) {
    const g = this.gy(x, y);
    if (kind === "hidrante") {
      this.geysers.push({ x, y, age: 0, life: 12, emitAcc: 0 });
      this.spawnDiscDecal(x, g + 0.048, y, 2.6, 0x38bdf8, 0.36, 15, 10);

      for (let i = 0; i < 8; i++) {
        const a = Math.random() * Math.PI * 2;
        this.spawnParticle({
          x,
          y: g + 0.55,
          z: y,
          vx: vx * 0.5 + Math.cos(a) * (2.5 + Math.random() * 3),
          vy: 4.5 + Math.random() * 3.5,
          vz: vy * 0.5 + Math.sin(a) * (2.5 + Math.random() * 3),
          gravity: 13,
          life: 1.3,
          startScale: 0.22,
          endScale: 0.12,
          color: i % 2 === 0 ? 0xd92626 : 0xd1d5db,
          rotSpeed: 8,
          bounce: true,
        });
      }
      return;
    }

    const palette =
      kind === "caixa"
        ? [0xba8b57, 0x9c7244, 0xd4a977]
        : kind === "entulho"
          ? [0x8b8e94, 0xa8553a, 0x6b6e74]
          : [0x1c1e24, 0x2563eb, 0x374151];
    for (let i = 0; i < 10; i++) {
      const a = Math.random() * Math.PI * 2;
      this.spawnParticle({
        x: x + (Math.random() - 0.5) * 0.5,
        y: g + 0.35,
        z: y + (Math.random() - 0.5) * 0.5,
        vx: vx * 0.55 + Math.cos(a) * (2 + Math.random() * 3.5),
        vy: 3.2 + Math.random() * 4.2,
        vz: vy * 0.55 + Math.sin(a) * (2 + Math.random() * 3.5),
        gravity: 13,
        life: 0.72 + Math.random() * 0.4,
        startScale: 0.24,
        endScale: 0.06,
        color: palette[i % palette.length],
        rotSpeed: 9,
        bounce: true,
      });
    }
  }

  /** Arco cortante do Facão do Cerrado. */
  addSlash(x: number, y: number, angle: number) {
    const g = this.gy(x, y);
    for (let i = -2; i <= 2; i++) {
      const a = angle + i * 0.24;
      const dist = 0.85 + Math.abs(i) * 0.08;
      this.spawnParticle({
        x: x + Math.cos(a) * dist,
        y: g + 1.0,
        z: y + Math.sin(a) * dist,
        vx: Math.cos(a) * 2.2,
        vy: 0.4,
        vz: Math.sin(a) * 2.2,
        gravity: 1.5,
        life: 0.14,
        startScale: 1,
        endScale: 0.4,
        color: i === 0 ? 0xffffff : 0xcbd5e1,
        rotY: -a,
        scaleVec: [0.35, 0.06, 0.16],
      });
    }
  }

  /** Traça a garrafa incendiária e cria foco de chamas contínuas no solo. */
  addMolotov(
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    radius: number,
    duration: number,
    h0?: number,
    h1?: number,
  ) {
    let slot: TracerSlot;
    if (this.tracerCount < MAX_TRACERS) {
      slot = this.tracers[this.tracerCount++];
    } else {
      slot = this.tracers[0];
    }
    const g0 = this.gy(x0, y0);
    const g1 = this.gy(x1, y1);
    this.tmpColor.setHex(0xff8c24);
    slot.x0 = x0;
    slot.y0 = h0 ?? g0 + 1.2;
    slot.z0 = y0;
    slot.x1 = x1;
    slot.y1 = h1 ?? g1 + 0.35;
    slot.z1 = y1;
    slot.r = this.tmpColor.r;
    slot.g = this.tmpColor.g;
    slot.b = this.tmpColor.b;
    slot.age = 0;
    slot.life = 0.22;

    this.spawnDiscDecal(x1, g1 + 0.048, y1, radius * 0.92, 0x1a120d, 0.65, duration + 18, duration + 10);
    this.firePatches.push({ x: x1, y: y1, radius, age: 0, life: duration, emitAcc: 0 });
  }

  /** Poeira leve nos pés ao saltar ou aterrissar no chão. */
  addJumpDust(x: number, y: number, intensity = 1) {
    const g = this.gy(x, y);
    const count = Math.round(4 + Math.min(4, intensity * 3));
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = (0.7 + Math.random() * 1.4) * Math.max(0.6, intensity);
      this.spawnParticle({
        x: x + Math.cos(a) * 0.18,
        y: g + 0.08,
        z: y + Math.sin(a) * 0.18,
        vx: Math.cos(a) * spd,
        vy: 0.35 + Math.random() * 0.55,
        vz: Math.sin(a) * spd,
        gravity: 2.2,
        life: 0.28 + Math.random() * 0.16,
        startScale: 0.14 * Math.max(0.7, intensity),
        endScale: 0.36 * Math.max(0.7, intensity),
        color: i % 2 === 0 ? 0xd6cfc2 : 0xb8af9f,
      });
    }
  }

  update(dt: number) {
    // Focos contínuos de fogo (Molotov)
    const fireLightSlot = this.lights[FLASH_LIGHT_COUNT - 1];
    let hasActiveFire = false;
    for (let i = this.firePatches.length - 1; i >= 0; i--) {
      const fp = this.firePatches[i];
      fp.age += dt;
      if (fp.age >= fp.life) {
        this.firePatches.splice(i, 1);
        continue;
      }
      const fade = Math.min(1, (fp.life - fp.age) / 1.5);
      if (!hasActiveFire && fireLightSlot) {
        hasActiveFire = true;
        fireLightSlot.light.color.setHex(0xff7722);
        fireLightSlot.light.distance = fp.radius * 4.2;
        fireLightSlot.light.position.set(fp.x, this.gy(fp.x, fp.y) + 1.4, fp.y);
        fireLightSlot.light.intensity = (8 + Math.sin(fp.age * 19 + i) * 2.5) * fade;
      }
      fp.emitAcc += dt * 24;
      while (fp.emitAcc >= 1) {
        fp.emitAcc -= 1;
        const a = Math.random() * Math.PI * 2;
        const dist = Math.sqrt(Math.random()) * fp.radius * 0.88;
        const isSmoke = Math.random() < 0.25;
        const px = fp.x + Math.cos(a) * dist;
        const pz = fp.y + Math.sin(a) * dist;
        this.spawnParticle({
          x: px,
          y: this.gy(px, pz) + 0.14,
          z: pz,
          vx: (Math.random() - 0.5) * 0.9,
          vy: (isSmoke ? 2.4 : 3.1) + Math.random() * 1.6,
          vz: (Math.random() - 0.5) * 0.9,
          gravity: -0.6,
          life: isSmoke ? 0.6 : 0.36 + Math.random() * 0.2,
          startScale: isSmoke ? 0.28 : 0.38 * fade,
          endScale: isSmoke ? 0.82 : 0.06,
          color: isSmoke ? 0x2d2926 : Math.random() < 0.5 ? 0xff6b1a : 0xffcc33,
        });
      }
    }
    if (!hasActiveFire && fireLightSlot) {
      fireLightSlot.light.intensity = 0;
    }

    // Jatos contínuos dos hidrantes quebrados
    for (let i = this.geysers.length - 1; i >= 0; i--) {
      const g = this.geysers[i];
      g.age += dt;
      if (g.age >= g.life) {
        this.geysers.splice(i, 1);
        continue;
      }
      const pressure = Math.min(1, (g.life - g.age) / 2.2);
      const gy = this.gy(g.x, g.y);
      g.emitAcc += dt * 36;
      while (g.emitAcc >= 1) {
        g.emitAcc -= 1;
        const a = Math.random() * Math.PI * 2;
        const spread = 0.6 + Math.random() * 1.4;
        this.spawnParticle({
          x: g.x + (Math.random() - 0.5) * 0.25,
          y: gy + 0.25,
          z: g.y + (Math.random() - 0.5) * 0.25,
          vx: Math.cos(a) * spread,
          vy: (8.5 + Math.random() * 4.0) * (0.45 + 0.55 * pressure),
          vz: Math.sin(a) * spread,
          gravity: 16.5,
          life: 0.78 + Math.random() * 0.26,
          startScale: 0.2,
          endScale: 0.48,
          color: Math.random() < 0.45 ? 0xf0f9ff : 0x7dd3fc,
          bounce: true,
        });
      }
    }

    // Traçantes & Muzzle Flashes (batch único)
    for (let i = this.tracerCount - 1; i >= 0; i--) {
      const tr = this.tracers[i];
      tr.age += dt;
      const k = 1 - tr.age / tr.life;
      if (k <= 0) {
        const last = this.tracerCount - 1;
        if (i !== last) {
          this.tracers[i] = this.tracers[last];
          this.tracers[last] = tr;
        }
        this.tracerCount--;
      } else {
        const pOff = i * 6;
        this.tracerPos[pOff] = tr.x0;
        this.tracerPos[pOff + 1] = tr.y0;
        this.tracerPos[pOff + 2] = tr.z0;
        this.tracerPos[pOff + 3] = tr.x1;
        this.tracerPos[pOff + 4] = tr.y1;
        this.tracerPos[pOff + 5] = tr.z1;

        this.tracerCol[pOff] = tr.r * k;
        this.tracerCol[pOff + 1] = tr.g * k;
        this.tracerCol[pOff + 2] = tr.b * k;
        this.tracerCol[pOff + 3] = tr.r * k * 0.65;
        this.tracerCol[pOff + 4] = tr.g * k * 0.65;
        this.tracerCol[pOff + 5] = tr.b * k * 0.65;

        this.tmpPos.set(tr.x0, tr.y0, tr.z0);
        this.tmpQuat.identity();
        const fs = 0.28 * k;
        this.tmpScale.set(fs, fs, fs);
        this.tmpMat.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
        this.flashInst.setMatrixAt(i, this.tmpMat);
      }
    }
    this.tracerGeo.setDrawRange(0, this.tracerCount * 2);
    this.flashInst.count = this.tracerCount;
    if (this.tracerCount > 0) {
      (this.tracerGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
      (this.tracerGeo.attributes.color as THREE.BufferAttribute).needsUpdate = true;
      this.flashInst.instanceMatrix.needsUpdate = true;
    }

    // Núcleos incandescentes de explosão
    for (let i = 0; i < this.cores.length; i++) {
      const c = this.cores[i];
      if (!c.mesh.visible) continue;
      c.age += dt;
      const t = c.age / c.life;
      if (t >= 1) {
        c.mesh.visible = false;
      } else {
        c.mesh.scale.setScalar(c.startScale + (c.endScale - c.startScale) * t);
        c.mat.opacity = 0.95 * (1 - t);
      }
    }

    // Partículas InstancedMesh (remoção O(1) por swap-with-last)
    for (let i = this.particleCount - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.age += dt;
      const t = p.age / p.life;
      if (t >= 1) {
        const last = this.particleCount - 1;
        if (i !== last) {
          this.particles[i] = this.particles[last];
          this.particles[last] = p;
        }
        this.particleCount--;
        continue;
      }
      p.vy -= p.gravity * dt;
      p.x += p.vx * dt;
      p.z += p.vz * dt;
      let ny = p.y + p.vy * dt;
      const floorY = this.gy(p.x, p.z) + 0.05;
      if (ny <= floorY) {
        ny = floorY;
        if (p.bounce && p.vy < -0.5) {
          p.vy = -p.vy * 0.35;
          p.vx *= 0.65;
          p.vz *= 0.65;
        }
      }
      p.y = ny;
      if (p.rotSpeed !== 0) {
        p.rotX += p.rotSpeed * dt;
        p.rotZ += p.rotSpeed * 0.7 * dt;
      }

      const fadeScale = t > 0.75 ? 1 - (t - 0.75) / 0.25 : 1;
      this.tmpPos.set(p.x, p.y, p.z);
      this.tmpEuler.set(p.rotX, p.rotY, p.rotZ);
      this.tmpQuat.setFromEuler(this.tmpEuler);
      if (p.hasScaleVec) {
        const sv = Math.max(0.001, (p.startScale + (p.endScale - p.startScale) * t) * fadeScale);
        this.tmpScale.set(p.svx * sv, p.svy * sv, p.svz * sv);
      } else {
        const sc = Math.max(0.001, (p.startScale + (p.endScale - p.startScale) * t) * fadeScale);
        this.tmpScale.set(sc, sc, sc);
      }
      this.tmpMat.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
      this.partInst.setMatrixAt(i, this.tmpMat);
      this.tmpColor.setRGB(p.r, p.g, p.b);
      this.partInst.setColorAt(i, this.tmpColor);
    }
    this.partInst.count = this.particleCount;
    if (this.particleCount > 0) {
      this.partInst.instanceMatrix.needsUpdate = true;
      if (this.partInst.instanceColor) this.partInst.instanceColor.needsUpdate = true;
    }

    // Decals circulares e marcas de pneu em anel
    for (let i = 0; i < this.discDecals.length; i++) {
      const d = this.discDecals[i];
      if (!d.active) continue;
      d.age += dt;
      if (d.age >= d.life) {
        d.active = false;
        d.mesh.visible = false;
      } else if (d.age > d.fadeStart) {
        const k = 1 - (d.age - d.fadeStart) / Math.max(0.01, d.life - d.fadeStart);
        d.mat.opacity = d.baseOpacity * k;
      }
    }
    for (let i = 0; i < this.skidDecals.length; i++) {
      const d = this.skidDecals[i];
      if (!d.active) continue;
      d.age += dt;
      if (d.age >= d.life) {
        d.active = false;
        d.mesh.visible = false;
      } else if (d.age > d.fadeStart) {
        const k = 1 - (d.age - d.fadeStart) / Math.max(0.01, d.life - d.fadeStart);
        d.mat.opacity = d.baseOpacity * k;
      }
    }

    // Luzes flash transitórias (índices 0..FLASH_LIGHT_COUNT-2)
    for (let i = 0; i < FLASH_LIGHT_COUNT - 1; i++) {
      const l = this.lights[i];
      if (l.age >= l.life) {
        l.light.intensity = 0;
        continue;
      }
      l.age += dt;
      const k = 1 - l.age / l.life;
      l.light.intensity = k <= 0 ? 0 : l.maxIntensity * k;
    }
  }
}
