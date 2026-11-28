import * as THREE from "three";
import { DEFAULT_APPEARANCE, sanitizeAppearance, type CharacterAppearance } from "@cc/shared";
import { applyVoxelAppearance, buildVoxelCharacter, updateVoxelCharacterPose, type VoxelCharRig } from "./voxelCharacter";

export type IntroPose = "idle" | "walk" | "run" | "moto";

/**
 * Cena 3D ao vivo da cidade de Palmas exibida atrás da tela de login,
 * com o personagem do jogador em close-up reagindo em tempo real às edições.
 */
export class IntroScene {
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private rig: VoxelCharRig;
  private rafId = 0;
  private disposed = false;
  private startTime = performance.now() * 0.001;

  private pose: IntroPose = "idle";
  private targetYaw = 0;
  private currentYaw = 0;
  private dragYaw = 0;
  private dragging = false;
  private dragStartX = 0;
  private dragStartYaw = 0;
  private targetCloseUp = 0.85;
  private closeUpBlend = 0.85;

  private onResizeBound: () => void;
  private onPointerDownBound: (e: PointerEvent) => void;
  private onPointerMoveBound: (e: PointerEvent) => void;
  private onPointerUpBound: () => void;

  constructor(private canvas: HTMLCanvasElement, initialAppearance: CharacterAppearance = DEFAULT_APPEARANCE) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x87bce8);
    this.scene.fog = new THREE.Fog(0xd8c3a5, 18, 62);

    this.camera = new THREE.PerspectiveCamera(36, window.innerWidth / Math.max(1, window.innerHeight), 0.1, 120);

    // Iluminação quente de fim de tarde no Cerrado
    const hemi = new THREE.HemisphereLight(0xfff4d6, 0x4b5563, 1.05);
    const sun = new THREE.DirectionalLight(0xffe6b8, 1.9);
    sun.position.set(10, 16, 12);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    sun.shadow.camera.near = 1;
    sun.shadow.camera.far = 45;
    sun.shadow.camera.left = -12;
    sun.shadow.camera.right = 12;
    sun.shadow.camera.top = 12;
    sun.shadow.camera.bottom = -12;
    sun.shadow.bias = -0.0005;

    const rim = new THREE.DirectionalLight(0x7cc4ff, 0.65);
    rim.position.set(-8, 6, -10);
    this.scene.add(hemi, sun, rim);

    this.buildPalmasBackdrop();

    this.rig = buildVoxelCharacter(sanitizeAppearance(initialAppearance), false);
    this.rig.root.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        obj.castShadow = true;
        obj.receiveShadow = true;
      }
    });
    this.scene.add(this.rig.root);

    this.onResizeBound = () => this.handleResize();
    this.onPointerDownBound = (e: PointerEvent) => {
      if (e.button !== 0) return;
      this.dragging = true;
      this.dragStartX = e.clientX;
      this.dragStartYaw = this.dragYaw;
    };
    this.onPointerMoveBound = (e: PointerEvent) => {
      if (!this.dragging) return;
      this.dragYaw = this.dragStartYaw + (e.clientX - this.dragStartX) * 0.012;
    };
    this.onPointerUpBound = () => {
      this.dragging = false;
    };

    window.addEventListener("resize", this.onResizeBound);
    canvas.addEventListener("pointerdown", this.onPointerDownBound);
    window.addEventListener("pointermove", this.onPointerMoveBound);
    window.addEventListener("pointerup", this.onPointerUpBound);
    window.addEventListener("pointercancel", this.onPointerUpBound);

    this.loop();
  }

  private buildPalmasBackdrop() {
    // Calçada / Praça principal onde o personagem está
    const plazaMat = new THREE.MeshStandardMaterial({ color: 0xd9ccb4, roughness: 0.9 });
    const plaza = new THREE.Mesh(new THREE.BoxGeometry(16, 0.24, 14), plazaMat);
    plaza.position.set(0, -0.12, 1.5);
    plaza.receiveShadow = true;
    this.scene.add(plaza);

    // Pedestal/calçamento sutil sob os pés
    const tileMat = new THREE.MeshStandardMaterial({ color: 0xcab89b, roughness: 0.85 });
    const pad = new THREE.Mesh(new THREE.CylinderGeometry(1.35, 1.45, 0.06, 24), tileMat);
    pad.position.set(0, 0.01, 0);
    pad.receiveShadow = true;
    this.scene.add(pad);

    // Avenida asfaltada atrás
    const roadMat = new THREE.MeshStandardMaterial({ color: 0x2f333a, roughness: 0.92 });
    const road = new THREE.Mesh(new THREE.PlaneGeometry(80, 12), roadMat);
    road.rotation.x = -Math.PI / 2;
    road.position.set(0, -0.02, -9.5);
    road.receiveShadow = true;
    this.scene.add(road);

    // Faixa amarela central
    const stripeMat = new THREE.MeshStandardMaterial({ color: 0xf4c430, roughness: 0.7 });
    for (let x = -28; x <= 28; x += 4.5) {
      const s = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.02, 0.22), stripeMat);
      s.position.set(x, 0.0, -9.5);
      this.scene.add(s);
    }

    // Chão de grama/cerrado distante
    const grassMat = new THREE.MeshStandardMaterial({ color: 0x6f8c46, roughness: 1 });
    const grass = new THREE.Mesh(new THREE.PlaneGeometry(140, 140), grassMat);
    grass.rotation.x = -Math.PI / 2;
    grass.position.set(0, -0.16, -20);
    grass.receiveShadow = true;
    this.scene.add(grass);

    // Prédios estilizados de Palmas ao fundo
    const bldgColors = [0xe8d8c3, 0xd8c2a8, 0xc7d2db, 0xe2c79f, 0xc9b59c];
    const winMat = new THREE.MeshStandardMaterial({ color: 0x3a5a78, roughness: 0.25, metalness: 0.4 });
    const bldgs: Array<[number, number, number, number, number]> = [
      [-15, -22, 6, 12, 6],
      [-7.5, -24, 5.5, 16, 6],
      [0.5, -23, 6.5, 10, 6],
      [8.5, -24, 5.5, 15, 6],
      [16, -21, 6, 11, 6],
      [-22, -18, 5, 8, 5],
      [22, -19, 5, 9, 5],
    ];
    bldgs.forEach(([x, z, w, h, d], idx) => {
      const mat = new THREE.MeshStandardMaterial({ color: bldgColors[idx % bldgColors.length], roughness: 0.85 });
      const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      b.position.set(x, h * 0.5 - 0.15, z);
      b.castShadow = true;
      b.receiveShadow = true;
      this.scene.add(b);
      for (let wy = 2; wy < h - 1.5; wy += 2.2) {
        const wStrip = new THREE.Mesh(new THREE.BoxGeometry(w * 0.78, 0.9, 0.12), winMat);
        wStrip.position.set(x, wy, z + d * 0.5 + 0.02);
        this.scene.add(wStrip);
      }
    });

    // Ipês amarelos e roxos do Cerrado
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x5c3c24, roughness: 0.95 });
    const ipeYellow = new THREE.MeshStandardMaterial({ color: 0xf7c924, roughness: 0.85 });
    const ipePurple = new THREE.MeshStandardMaterial({ color: 0xc055d8, roughness: 0.85 });
    const trees: Array<[number, number, boolean]> = [
      [-5.2, -3.2, true],
      [4.8, -4.0, false],
      [-11.5, -15.5, false],
      [11.0, -16.0, true],
      [-3.5, -16.5, true],
    ];
    for (const [tx, tz, yellow] of trees) {
      const g = new THREE.Group();
      const trunk = new THREE.Mesh(new THREE.BoxGeometry(0.42, 2.6, 0.42), trunkMat);
      trunk.position.y = 1.3;
      trunk.castShadow = true;
      const crown = new THREE.Mesh(new THREE.BoxGeometry(2.6, 1.9, 2.6), yellow ? ipeYellow : ipePurple);
      crown.position.y = 3.2;
      crown.castShadow = true;
      g.add(trunk, crown);
      g.position.set(tx, 0, tz);
      this.scene.add(g);
    }

    // Postes de iluminação na praça
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x4b5563, metalness: 0.5, roughness: 0.4 });
    const lampMat = new THREE.MeshStandardMaterial({
      color: 0xfff3c4,
      emissive: 0xffd266,
      emissiveIntensity: 0.8,
    });
    for (const px of [-3.6, 3.6]) {
      const pole = new THREE.Mesh(new THREE.BoxGeometry(0.14, 4.2, 0.14), poleMat);
      pole.position.set(px, 2.1, -2.8);
      pole.castShadow = true;
      const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.18, 0.3), lampMat);
      lamp.position.set(px, 4.2, -2.6);
      this.scene.add(pole, lamp);
    }
  }

  setAppearance(appearance: CharacterAppearance) {
    if (this.disposed) return;
    applyVoxelAppearance(this.rig, sanitizeAppearance(appearance));
  }

  setPose(pose: IntroPose) {
    this.pose = pose;
  }

  setView(yawOffset: number, closeUp: boolean) {
    this.targetYaw = yawOffset;
    this.targetCloseUp = closeUp ? 0.9 : 0.15;
  }

  private handleResize() {
    if (this.disposed) return;
    const w = window.innerWidth;
    const h = Math.max(1, window.innerHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
  }

  private loop = () => {
    if (this.disposed) return;
    const now = performance.now() * 0.001;
    const elapsed = now - this.startTime;

    this.closeUpBlend += (this.targetCloseUp - this.closeUpBlend) * 0.1;
    const desiredYaw = this.targetYaw + this.dragYaw;
    this.currentYaw += (desiredYaw - this.currentYaw) * 0.14;

    const subtleSpin = this.dragging ? 0 : Math.sin(elapsed * 0.65) * 0.1;
    const isMoto = this.pose === "moto";
    const isRun = this.pose === "run";
    const isWalk = this.pose === "walk" || isRun;

    // Personagem olha para a câmera (+Z) somado à rotação escolhida
    updateVoxelCharacterPose(this.rig, {
      faceAngle: Math.PI / 2 + this.currentYaw + subtleSpin,
      moving: isWalk,
      running: isRun,
      inMoto: isMoto,
      dead: false,
      deadRollSign: 1,
      elapsed,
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

    // Câmera em close-up deslocada à direita para deixar o personagem bem enquadrado à esquerda do menu lateral
    const z = this.closeUpBlend;
    const dist = 3.85 - z * 1.45;
    const camY = 1.48 + z * 0.06;
    const lookY = 1.02 + z * 0.28;
    const isWide = window.innerWidth > 820;
    const sideOff = isWide ? 0.78 - z * 0.24 : 0;

    this.camera.position.set(sideOff + Math.sin(elapsed * 0.35) * 0.08, camY, dist);
    this.camera.lookAt(sideOff, lookY, 0);

    this.renderer.render(this.scene, this.camera);
    this.rafId = window.requestAnimationFrame(this.loop);
  };

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    window.cancelAnimationFrame(this.rafId);
    window.removeEventListener("resize", this.onResizeBound);
    this.canvas.removeEventListener("pointerdown", this.onPointerDownBound);
    window.removeEventListener("pointermove", this.onPointerMoveBound);
    window.removeEventListener("pointerup", this.onPointerUpBound);
    window.removeEventListener("pointercancel", this.onPointerUpBound);
    this.renderer.dispose();
  }
}
