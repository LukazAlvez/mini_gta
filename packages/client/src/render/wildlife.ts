import * as THREE from "three";
import { elevationAt, type CityMap } from "@cc/shared";

interface Bird {
  cx: number;
  cz: number;
  radius: number;
  angle: number;
  speed: number;
  baseY: number;
  flapPhase: number;
  flapSpeed: number;
  scale: number;
  glideTimer: number;
  isGliding: boolean;
}

interface Critter {
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
  phase: number;
  life: number;
  maxLife: number;
  scale: number;
}

const BIRD_COUNT = 36;
const CRITTER_COUNT = 48;

/**
 * Sistema leve de vida ambiente em InstancedMesh (apenas 3 draw calls no total):
 * - Pássaros voando em bandos sobre a cidade, lago e serras (com bater de asas e planagem)
 * - Borboletas coloridas de dia e vagalumes brilhantes à noite perto do jogador
 */
export class AmbientWildlife {
  readonly group = new THREE.Group();

  private birdBodyInst: THREE.InstancedMesh;
  private birdWingLInst: THREE.InstancedMesh;
  private birdWingRInst: THREE.InstancedMesh;
  private birds: Bird[] = [];

  private critterInst: THREE.InstancedMesh;
  private critterMat: THREE.MeshBasicMaterial;
  private critters: Critter[] = [];

  private tmpMat = new THREE.Matrix4();
  private tmpPos = new THREE.Vector3();
  private tmpQuat = new THREE.Quaternion();
  private tmpEuler = new THREE.Euler();
  private tmpScale = new THREE.Vector3();
  private tmpColor = new THREE.Color();

  constructor(private map: CityMap) {
    // 1. Pássaros (corpo + asa esquerda + asa direita em 3 InstancedMeshes)
    const bodyGeo = new THREE.BoxGeometry(0.16, 0.14, 0.48);
    const bodyMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.7,
      metalness: 0.05,
    });
    this.birdBodyInst = new THREE.InstancedMesh(bodyGeo, bodyMat, BIRD_COUNT);
    this.birdBodyInst.frustumCulled = false;

    const wingGeo = new THREE.BoxGeometry(0.52, 0.035, 0.22);
    wingGeo.translate(0.26, 0, 0); // pivô na raiz da asa
    this.birdWingLInst = new THREE.InstancedMesh(wingGeo, bodyMat, BIRD_COUNT);
    this.birdWingLInst.frustumCulled = false;

    const wingGeoR = new THREE.BoxGeometry(0.52, 0.035, 0.22);
    wingGeoR.translate(-0.26, 0, 0);
    this.birdWingRInst = new THREE.InstancedMesh(wingGeoR, bodyMat, BIRD_COUNT);
    this.birdWingRInst.frustumCulled = false;

    const birdPalette = [
      0xf8fafc, // garça branca
      0x334155, // urubu / gavião escuro
      0x2563eb, // arara azul
      0xeab308, // canário / bem-te-vi
      0xdc2626, // arara vermelha
    ];

    const worldW = map.width * 2;
    const worldH = map.height * 2;

    for (let i = 0; i < BIRD_COUNT; i++) {
      // Agrupa em bandos de ~6 pássaros
      const flockIdx = Math.floor(i / 6);
      const flockSeed = (flockIdx * 7919 + 104729) % 10000;
      const cx = ((flockSeed * 17) % (worldW - 240)) + 120;
      const cz = ((flockSeed * 31) % (worldH - 240)) + 120;
      const groundH = elevationAt(map, cx, cz);

      this.birds.push({
        cx: cx + (Math.random() - 0.5) * 18,
        cz: cz + (Math.random() - 0.5) * 18,
        radius: 16 + Math.random() * 28,
        angle: Math.random() * Math.PI * 2,
        speed: (0.28 + Math.random() * 0.22) * (flockIdx % 2 === 0 ? 1 : -1),
        baseY: Math.max(12, groundH + 14 + Math.random() * 18),
        flapPhase: Math.random() * Math.PI * 2,
        flapSpeed: 9 + Math.random() * 4,
        scale: 0.75 + Math.random() * 0.55,
        glideTimer: Math.random() * 4,
        isGliding: Math.random() < 0.35,
      });

      this.tmpColor.setHex(birdPalette[flockIdx % birdPalette.length]);
      this.birdBodyInst.setColorAt(i, this.tmpColor);
      this.birdWingLInst.setColorAt(i, this.tmpColor);
      this.birdWingRInst.setColorAt(i, this.tmpColor);
    }

    this.group.add(this.birdBodyInst, this.birdWingLInst, this.birdWingRInst);

    // 2. Borboletas (dia) / Vagalumes (noite) ao redor do foco da câmera
    const critterGeo = new THREE.BoxGeometry(0.11, 0.04, 0.11);
    this.critterMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    this.critterInst = new THREE.InstancedMesh(critterGeo, this.critterMat, CRITTER_COUNT);
    this.critterInst.frustumCulled = false;

    for (let i = 0; i < CRITTER_COUNT; i++) {
      this.critters.push({
        x: 0,
        y: -50,
        z: 0,
        vx: (Math.random() - 0.5) * 1.6,
        vz: (Math.random() - 0.5) * 1.6,
        phase: Math.random() * Math.PI * 2,
        life: Math.random() * 5,
        maxLife: 4 + Math.random() * 4,
        scale: 0.7 + Math.random() * 0.7,
      });
      this.tmpColor.setHex(i % 3 === 0 ? 0xfacc15 : i % 3 === 1 ? 0x38bdf8 : 0xf472b6);
      this.critterInst.setColorAt(i, this.tmpColor);
    }
    this.group.add(this.critterInst);
  }

  update(dt: number, focusX: number, focusZ: number, nightFactor: number, hideWorld: boolean) {
    this.group.visible = !hideWorld;
    if (hideWorld) return;

    // Atualiza pássaros (esconde os que estiverem muito longe para economizar GPU)
    const maxBirdDistSq = 150 * 150;
    for (let i = 0; i < BIRD_COUNT; i++) {
      const b = this.birds[i];
      b.angle += b.speed * dt;
      b.glideTimer -= dt;
      if (b.glideTimer <= 0) {
        b.isGliding = !b.isGliding;
        b.glideTimer = b.isGliding ? 1.8 + Math.random() * 2.5 : 1.2 + Math.random() * 2.0;
      }
      if (!b.isGliding) {
        b.flapPhase += b.flapSpeed * dt;
      }

      const x = b.cx + Math.cos(b.angle) * b.radius;
      const z = b.cz + Math.sin(b.angle) * b.radius;
      const dx = x - focusX;
      const dz = z - focusZ;

      if (dx * dx + dz * dz > maxBirdDistSq) {
        this.tmpScale.set(0, 0, 0);
        this.tmpMat.compose(this.tmpPos.set(x, b.baseY, z), this.tmpQuat.identity(), this.tmpScale);
        this.birdBodyInst.setMatrixAt(i, this.tmpMat);
        this.birdWingLInst.setMatrixAt(i, this.tmpMat);
        this.birdWingRInst.setMatrixAt(i, this.tmpMat);
        continue;
      }

      const y = b.baseY + Math.sin(b.angle * 2 + i) * 1.4;
      // Direção tangente ao círculo
      const yaw = b.speed >= 0 ? -b.angle : -b.angle + Math.PI;
      const bank = b.speed >= 0 ? 0.22 : -0.22;

      this.tmpPos.set(x, y, z);
      this.tmpEuler.set(0, yaw, bank, "YXZ");
      this.tmpQuat.setFromEuler(this.tmpEuler);
      this.tmpScale.setScalar(b.scale);
      this.tmpMat.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
      this.birdBodyInst.setMatrixAt(i, this.tmpMat);

      const flapAngle = b.isGliding ? 0.12 : Math.sin(b.flapPhase) * 0.68;
      this.tmpEuler.set(0, yaw, bank + flapAngle, "YXZ");
      this.tmpQuat.setFromEuler(this.tmpEuler);
      this.tmpMat.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
      this.birdWingLInst.setMatrixAt(i, this.tmpMat);

      this.tmpEuler.set(0, yaw, bank - flapAngle, "YXZ");
      this.tmpQuat.setFromEuler(this.tmpEuler);
      this.tmpMat.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
      this.birdWingRInst.setMatrixAt(i, this.tmpMat);
    }
    this.birdBodyInst.instanceMatrix.needsUpdate = true;
    this.birdWingLInst.instanceMatrix.needsUpdate = true;
    this.birdWingRInst.instanceMatrix.needsUpdate = true;

    // Atualiza borboletas (dia) / vagalumes (noite) ao redor do jogador
    const isNight = nightFactor > 0.45;
    for (let i = 0; i < CRITTER_COUNT; i++) {
      const c = this.critters[i];
      c.life += dt;
      c.phase += dt * (isNight ? 3.5 : 11);

      const dx = c.x - focusX;
      const dz = c.z - focusZ;
      if (c.life >= c.maxLife || dx * dx + dz * dz > 34 * 34) {
        const a = Math.random() * Math.PI * 2;
        const r = 3 + Math.random() * 24;
        c.x = focusX + Math.cos(a) * r;
        c.z = focusZ + Math.sin(a) * r;
        c.y = elevationAt(this.map, c.x, c.z) + 0.6 + Math.random() * 2.0;
        c.vx = (Math.random() - 0.5) * (isNight ? 0.9 : 1.8);
        c.vz = (Math.random() - 0.5) * (isNight ? 0.9 : 1.8);
        c.life = 0;
        c.maxLife = 4 + Math.random() * 4;
        if (isNight) {
          this.tmpColor.setHex(i % 2 === 0 ? 0xd9f99d : 0xfef08a);
        } else {
          this.tmpColor.setHex(i % 3 === 0 ? 0xfacc15 : i % 3 === 1 ? 0x38bdf8 : 0xf472b6);
        }
        this.critterInst.setColorAt(i, this.tmpColor);
      }

      c.x += (c.vx + Math.sin(c.phase * 0.7) * 0.4) * dt;
      c.z += (c.vz + Math.cos(c.phase * 0.6) * 0.4) * dt;
      const g = elevationAt(this.map, c.x, c.z);
      const targetY = g + 0.75 + Math.sin(c.phase) * 0.35;
      c.y += (targetY - c.y) * Math.min(1, dt * 4);

      const fade = Math.sin((c.life / c.maxLife) * Math.PI);
      const s = c.scale * fade * (isNight ? 0.75 + Math.sin(c.phase * 1.8) * 0.35 : 1.0);
      this.tmpPos.set(c.x, c.y, c.z);
      this.tmpEuler.set(0, c.phase * 0.5, isNight ? 0 : Math.sin(c.phase * 2.2) * 0.5);
      this.tmpQuat.setFromEuler(this.tmpEuler);
      this.tmpScale.setScalar(Math.max(0.01, s));
      this.tmpMat.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
      this.critterInst.setMatrixAt(i, this.tmpMat);
    }
    this.critterInst.instanceMatrix.needsUpdate = true;
    if (this.critterInst.instanceColor) this.critterInst.instanceColor.needsUpdate = true;
  }
}
