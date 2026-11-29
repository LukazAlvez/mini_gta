import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import {
  areBallsMoving,
  cloneBalls,
  computeAimPreview,
  FIXED_DT,
  getLegalTargetBallIds,
  isValidCuePlacement,
  stepPhysics,
  type BallState,
  type BilliardsAimState,
  type BilliardsSeatId,
  type BilliardsTableState,
} from "@cc/shared";
import { createSmoothRoundBalls } from "./ballFactory";
import {
  BALL_WORLD_RADIUS,
  buildRetroVoxelBar,
  buildVoxelBilliardsTable,
  physicsToWorldX,
  physicsToWorldZ,
  TABLE_SURFACE_Y,
  worldToPhysicsX,
  worldToPhysicsY,
} from "./voxelBuilder";
import { createAimGuide3D, createVoxelCueStick } from "./voxelCueFactory";

export type CameraPreset = "free" | "behind_cue" | "top_down" | "bar_view";
export type PointerInteractionMode = "aim" | "orbit";

export interface BilliardsSceneCallbacks {
  onPowerChange(power: number): void;
  onPullReadout?(pct: number): void;
  onAimChange(angle: number, power: number): void;
  onFireShot(angle: number, power: number): void;
  onPlaceCueBall(x: number, y: number): void;
}

const MAX_PULL_WORLD = 2.0;

const _ndc = new THREE.Vector2();
const _raycaster = new THREE.Raycaster();
const _feltPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -TABLE_SURFACE_Y);
const _hitWorld = new THREE.Vector3();
const _rollAxis = new THREE.Vector3();
const _deltaQuat = new THREE.Quaternion();
const _desiredCamPos = new THREE.Vector3();
const _desiredTarget = new THREE.Vector3();

function detectSoftwareWebGL(): boolean {
  try {
    const gl = document.createElement("canvas").getContext("webgl2");
    if (!gl) return true;
    const ext = gl.getExtension("WEBGL_debug_renderer_info");
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export class BilliardsScene3D {
  private readonly container: HTMLElement;
  private readonly cb: BilliardsSceneCallbacks;

  private table: BilliardsTableState;
  private yourSeat: BilliardsSeatId | "spectator" | null = null;
  private remoteAim: BilliardsAimState | null = null;
  private renderBalls: BallState[] = [];
  private simulating = false;
  private localStep = 0;
  private simAccum = 0;

  public aimAngle = 0;
  private externalPower = 0.55;
  private showGuide = true;
  private interactionMode: PointerInteractionMode = "aim";

  private camTransition = {
    active: false,
    pos: new THREE.Vector3(0, 6.9, 7.6),
    target: new THREE.Vector3(0, TABLE_SURFACE_Y, 0),
  };

  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private disposables: Array<{ dispose: () => void }> = [];
  private resizeObserver: ResizeObserver;
  private cleanupListeners: () => void;

  private frameId = 0;
  private timeoutId = 0;
  private disposed = false;
  private isPullingNow = false;
  private cancelPullFn: (() => void) | null = null;

  constructor(
    container: HTMLElement,
    initialTable: BilliardsTableState,
    cb: BilliardsSceneCallbacks,
  ) {
    this.container = container;
    this.table = initialTable;
    this.renderBalls = cloneBalls(initialTable.balls);
    this.cb = cb;

    const isSoftwareGl = detectSoftwareWebGL();

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x16111c);
    scene.fog = new THREE.FogExp2(0x16111c, 0.022);
    this.scene = scene;

    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;
    const camera = new THREE.PerspectiveCamera(44, width / height, 0.1, 80);
    camera.position.set(0.0, 6.9, 7.6);
    this.camera = camera;

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: "high-performance",
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.domElement.style.display = "block";
    renderer.domElement.style.width = "100%";
    renderer.domElement.style.height = "100%";
    renderer.domElement.style.touchAction = "none";
    container.appendChild(renderer.domElement);
    this.renderer = renderer;

    const maxAnisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envTarget = pmremGenerator.fromScene(roomEnv, 0.04);
    scene.environment = envTarget.texture;
    roomEnv.dispose();
    pmremGenerator.dispose();
    this.disposables.push(envTarget);

    const hemiLight = new THREE.HemisphereLight(0xd9e6ff, 0x3b211a, 0.65);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xffe6bd, 1.85);
    keyLight.position.set(2.2, 9.8, 3.0);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 1.0;
    keyLight.shadow.camera.far = 22.0;
    keyLight.shadow.camera.left = -7.5;
    keyLight.shadow.camera.right = 7.5;
    keyLight.shadow.camera.top = 5.5;
    keyLight.shadow.camera.bottom = -5.5;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    scene.add(keyLight);

    const tableLampLight = new THREE.PointLight(0xffd28c, 22, 16, 1.55);
    tableLampLight.position.set(0, 6.2, 0);
    scene.add(tableLampLight);

    const barAccentLight = new THREE.PointLight(0xff8e52, 16, 18, 1.6);
    barAccentLight.position.set(-1.2, 4.4, -5.8);
    scene.add(barAccentLight);

    const rimFillLight = new THREE.PointLight(0x3ad9c7, 10, 18, 1.7);
    rimFillLight.position.set(7.2, 4.2, -5.2);
    scene.add(rimFillLight);

    const voxelTable = buildVoxelBilliardsTable(maxAnisotropy);
    scene.add(voxelTable.group);
    this.disposables.push(...voxelTable.disposables);

    const retroBar = buildRetroVoxelBar();
    scene.add(retroBar.group);
    this.disposables.push(...retroBar.disposables);

    const smoothBalls = createSmoothRoundBalls(maxAnisotropy);
    scene.add(smoothBalls.group);
    this.disposables.push(...smoothBalls.disposables);

    const voxelCue = createVoxelCueStick();
    scene.add(voxelCue.cueGroup);
    this.disposables.push(...voxelCue.disposables);

    const aimGuide = createAimGuide3D();
    scene.add(aimGuide.group);
    this.disposables.push(...aimGuide.disposables);

    const placePreviewGroup = new THREE.Group();
    const placeBallGeo = new THREE.SphereGeometry(BALL_WORLD_RADIUS, 24, 16);
    const placeBallMat = new THREE.MeshBasicMaterial({
      color: 0xf7f3e6,
      transparent: true,
      opacity: 0.65,
      depthWrite: false,
    });
    const placeBallMesh = new THREE.Mesh(placeBallGeo, placeBallMat);
    const placeRingGeo = new THREE.RingGeometry(
      BALL_WORLD_RADIUS * 1.08,
      BALL_WORLD_RADIUS * 1.38,
      32,
    );
    const placeRingMat = new THREE.MeshBasicMaterial({
      color: 0x34d399,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
    });
    const placeRingMesh = new THREE.Mesh(placeRingGeo, placeRingMat);
    placeRingMesh.rotation.x = -Math.PI / 2;
    placeRingMesh.position.y = -BALL_WORLD_RADIUS + 0.02;
    placePreviewGroup.add(placeBallMesh, placeRingMesh);
    placePreviewGroup.visible = false;
    scene.add(placePreviewGroup);
    this.disposables.push(placeBallGeo, placeBallMat, placeRingGeo, placeRingMat);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(0, TABLE_SURFACE_Y, 0);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.07;
    controls.rotateSpeed = 0.85;
    controls.zoomSpeed = 0.95;
    controls.panSpeed = 0.7;
    controls.minDistance = 3.2;
    controls.maxDistance = 14.2;
    controls.minPolarAngle = 0.08;
    controls.maxPolarAngle = Math.PI * 0.44;
    controls.addEventListener("start", () => {
      this.camTransition.active = false;
    });
    controls.update();
    this.controls = controls;
    this.applyControlMode();

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    let pullPower = 0;
    let pullStartX = 0;
    let pullStartZ = 0;
    let hoverPhysicsX: number | null = null;
    let hoverPhysicsY: number | null = null;
    let fineAimHeld = false;
    let initializedBallPositions = false;

    const resetPull = () => {
      this.isPullingNow = false;
      pullPower = 0;
      this.cb.onPullReadout?.(0);
      this.cb.onPowerChange(0);
    };
    this.cancelPullFn = resetPull;

    const raycastToFelt = (clientX: number, clientY: number): THREE.Vector3 | null => {
      const rect = renderer.domElement.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;
      _ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      _ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      _raycaster.setFromCamera(_ndc, camera);
      return _raycaster.ray.intersectPlane(_feltPlane, _hitWorld);
    };

    const onPointerMove = (e: PointerEvent) => {
      if (this.interactionMode === "orbit") return;
      const hit = raycastToFelt(e.clientX, e.clientY);
      if (!hit) return;

      hoverPhysicsX = worldToPhysicsX(hit.x);
      hoverPhysicsY = worldToPhysicsY(hit.z);

      if (!this.canControlNow()) return;
      if (this.table.phase !== "AIMING") return;

      const cue = this.renderBalls.find((b) => b.id === 0 && !b.pocketed);
      if (!cue) return;

      if (this.isPullingNow) {
        const backX = -Math.cos(this.aimAngle);
        const backZ = -Math.sin(this.aimAngle);
        const dx = hit.x - pullStartX;
        const dz = hit.z - pullStartZ;
        const proj = dx * backX + dz * backZ;
        pullPower = THREE.MathUtils.clamp(proj / MAX_PULL_WORLD, 0, 1);
        this.cb.onPullReadout?.(Math.round(pullPower * 100));
        this.cb.onPowerChange(pullPower);
        this.cb.onAimChange(this.aimAngle, pullPower);
      } else {
        const cueWX = physicsToWorldX(cue.x);
        const cueWZ = physicsToWorldZ(cue.y);
        const targetAngle = Math.atan2(hit.z - cueWZ, hit.x - cueWX);
        if (fineAimHeld) {
          let diff = targetAngle - this.aimAngle;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          this.aimAngle += diff * 0.2;
        } else {
          this.aimAngle = targetAngle;
        }
        this.cb.onAimChange(this.aimAngle, 0);
      }
    };

    const onPointerDown = (e: PointerEvent) => {
      if (e.button !== 0) {
        if (e.button === 2 && this.isPullingNow) {
          resetPull();
        }
        return;
      }
      if (this.interactionMode === "orbit") return;
      if (!this.canControlNow()) return;

      const hit = raycastToFelt(e.clientX, e.clientY);
      if (!hit) return;

      const px = worldToPhysicsX(hit.x);
      const py = worldToPhysicsY(hit.z);
      hoverPhysicsX = px;
      hoverPhysicsY = py;

      if (this.table.phase === "BALL_IN_HAND") {
        if (isValidCuePlacement(this.renderBalls, px, py, this.table.ballInHandKitchenOnly)) {
          this.cb.onPlaceCueBall(px, py);
        }
        return;
      }

      if (this.table.phase === "AIMING") {
        renderer.domElement.setPointerCapture(e.pointerId);
        this.isPullingNow = true;
        pullStartX = hit.x;
        pullStartZ = hit.z;
        pullPower = 0;
        this.cb.onPullReadout?.(0);
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      if (!this.isPullingNow || e.button !== 0) return;
      if (renderer.domElement.hasPointerCapture(e.pointerId)) {
        renderer.domElement.releasePointerCapture(e.pointerId);
      }
      const firedPower = pullPower;
      resetPull();

      if (firedPower >= 0.05 && this.canControlNow() && this.table.phase === "AIMING") {
        this.cb.onFireShot(this.aimAngle, firedPower);
      }
    };

    const onContextMenu = (e: MouseEvent) => e.preventDefault();

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Shift") fineAimHeld = true;
      if (e.key === "Escape" && this.isPullingNow) {
        resetPull();
        return;
      }
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      if (!this.canControlNow() || this.table.phase !== "AIMING") return;

      const stepAngle = e.shiftKey ? 0.004 : 0.022;
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        this.aimAngle -= stepAngle;
        this.cb.onAimChange(this.aimAngle, this.externalPower);
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        this.aimAngle += stepAngle;
        this.cb.onAimChange(this.aimAngle, this.externalPower);
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        this.externalPower = Math.min(1, Number((this.externalPower + 0.05).toFixed(2)));
        this.cb.onPowerChange(this.externalPower);
        this.cb.onAimChange(this.aimAngle, this.externalPower);
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        this.externalPower = Math.max(0.1, Number((this.externalPower - 0.05).toFixed(2)));
        this.cb.onPowerChange(this.externalPower);
        this.cb.onAimChange(this.aimAngle, this.externalPower);
      } else if (e.key === " " || e.key === "Enter") {
        e.preventDefault();
        const power = this.externalPower > 0.05 ? this.externalPower : 0.55;
        this.cb.onFireShot(this.aimAngle, power);
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === "Shift") fineAimHeld = false;
    };

    const domEl = renderer.domElement;
    domEl.addEventListener("pointermove", onPointerMove);
    domEl.addEventListener("pointerdown", onPointerDown);
    domEl.addEventListener("pointerup", onPointerUp);
    domEl.addEventListener("pointercancel", onPointerUp);
    domEl.addEventListener("contextmenu", onContextMenu);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);

    this.cleanupListeners = () => {
      domEl.removeEventListener("pointermove", onPointerMove);
      domEl.removeEventListener("pointerdown", onPointerDown);
      domEl.removeEventListener("pointerup", onPointerUp);
      domEl.removeEventListener("pointercancel", onPointerUp);
      domEl.removeEventListener("contextmenu", onContextMenu);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };

    this.resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.max(1, Math.round(entry.contentRect.width));
        const h = Math.max(1, Math.round(entry.contentRect.height));
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h, false);
      }
    });
    this.resizeObserver.observe(container);

    const clock = new THREE.Clock();
    const afterDraw = (cbFn: () => void) => {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (this.disposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          this.timeoutId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          this.timeoutId = window.setTimeout(cbFn, 80);
        }
      };
      this.timeoutId = window.setTimeout(poll, 5);
    };

    const tick = () => {
      if (this.disposed) return;
      const delta = Math.min(0.05, clock.getDelta());

      // Client-side deterministic prediction between 30Hz sync frames
      if (this.simulating && this.renderBalls.length > 0) {
        this.simAccum += delta;
        while (this.simAccum >= FIXED_DT) {
          this.simAccum -= FIXED_DT;
          if (areBallsMoving(this.renderBalls)) {
            this.localStep++;
            stepPhysics(this.renderBalls, this.localStep, FIXED_DT);
          }
        }
      } else {
        this.simAccum = 0;
      }

      const balls = this.renderBalls;
      const canCtrl = this.canControlNow();

      for (let i = 0; i < balls.length; i++) {
        const b = balls[i];
        const entity = smoothBalls.ballsMap.get(b.id);
        if (!entity) continue;

        const wx = physicsToWorldX(b.x);
        const wz = physicsToWorldZ(b.y);

        if (!initializedBallPositions) {
          entity.lastX = wx;
          entity.lastZ = wz;
          entity.dropProgress = b.pocketed ? 1 : 0;
        }

        if (b.pocketed) {
          entity.dropProgress = Math.min(1, entity.dropProgress + delta * 5.2);
          const dropY = TABLE_SURFACE_Y + BALL_WORLD_RADIUS - entity.dropProgress * 0.62;
          entity.mesh.position.set(wx, dropY, wz);
          entity.mesh.visible = entity.dropProgress < 0.96;
          entity.shadow.visible = false;
        } else {
          entity.dropProgress = 0;
          const isRelocatingCue =
            b.id === 0 && this.table.phase === "BALL_IN_HAND" && canCtrl && hoverPhysicsX !== null;

          entity.mesh.visible = !isRelocatingCue;
          entity.shadow.visible = !isRelocatingCue;

          const dx = wx - entity.lastX;
          const dz = wz - entity.lastZ;
          const dist = Math.hypot(dx, dz);
          if (dist > 0.0002 && dist < 1.5) {
            _rollAxis.set(dz / dist, 0, -dx / dist);
            _deltaQuat.setFromAxisAngle(_rollAxis, dist / BALL_WORLD_RADIUS);
            entity.mesh.quaternion.premultiply(_deltaQuat);
          }

          entity.mesh.position.set(wx, TABLE_SURFACE_Y + BALL_WORLD_RADIUS, wz);
          entity.shadow.position.set(wx, TABLE_SURFACE_Y + 0.008, wz);
          entity.lastX = wx;
          entity.lastZ = wz;
        }
      }
      initializedBallPositions = true;

      if (
        this.table.phase === "BALL_IN_HAND" &&
        canCtrl &&
        hoverPhysicsX !== null &&
        hoverPhysicsY !== null
      ) {
        const valid = isValidCuePlacement(
          balls,
          hoverPhysicsX,
          hoverPhysicsY,
          this.table.ballInHandKitchenOnly,
        );
        placePreviewGroup.visible = true;
        placePreviewGroup.position.set(
          physicsToWorldX(hoverPhysicsX),
          TABLE_SURFACE_Y + BALL_WORLD_RADIUS,
          physicsToWorldZ(hoverPhysicsY),
        );
        placeRingMat.color.setHex(valid ? 0x34d399 : 0xf87171);
        placeBallMat.color.setHex(valid ? 0xf7f3e6 : 0xfca5a5);
      } else {
        placePreviewGroup.visible = false;
      }

      const cue = balls.find((b) => b.id === 0 && !b.pocketed);
      if (cue && this.table.phase === "AIMING") {
        const cueWX = physicsToWorldX(cue.x);
        const cueWZ = physicsToWorldZ(cue.y);

        if (canCtrl) {
          const angle = this.aimAngle;
          const activePull = this.isPullingNow ? pullPower * 1.15 : this.externalPower * 0.25;
          voxelCue.cueGroup.visible = true;
          voxelCue.setRemoteStyle(false);
          voxelCue.cueGroup.position.set(cueWX, TABLE_SURFACE_Y + BALL_WORLD_RADIUS + 0.015, cueWZ);
          voxelCue.cueGroup.rotation.y = -angle;
          voxelCue.setPullback(activePull);

          if (this.showGuide) {
            const preview = computeAimPreview(balls, angle);
            if (preview) {
              const targetBall =
                preview.hitBallId !== null
                  ? balls.find((b) => b.id === preview.hitBallId)
                  : undefined;
              aimGuide.update({
                visible: true,
                cueX: cueWX,
                cueZ: cueWZ,
                hitX: physicsToWorldX(preview.hitPoint.x),
                hitZ: physicsToWorldZ(preview.hitPoint.y),
                targetX: targetBall ? physicsToWorldX(targetBall.x) : undefined,
                targetZ: targetBall ? physicsToWorldZ(targetBall.y) : undefined,
                objDirX: preview.objectDirection?.x,
                objDirZ: preview.objectDirection?.y,
                defDirX: preview.cueDeflection?.x,
                defDirZ: preview.cueDeflection?.y,
              });
            } else {
              aimGuide.update({ visible: false, cueX: 0, cueZ: 0, hitX: 0, hitZ: 0 });
            }
          } else {
            aimGuide.update({ visible: false, cueX: 0, cueZ: 0, hitX: 0, hitZ: 0 });
          }
        } else if (this.remoteAim && this.remoteAim.seat === this.table.turnSeat) {
          voxelCue.cueGroup.visible = true;
          voxelCue.setRemoteStyle(true);
          voxelCue.cueGroup.position.set(cueWX, TABLE_SURFACE_Y + BALL_WORLD_RADIUS + 0.015, cueWZ);
          voxelCue.cueGroup.rotation.y = -this.remoteAim.angle;
          voxelCue.setPullback(this.remoteAim.power * 0.65);
          aimGuide.update({ visible: false, cueX: 0, cueZ: 0, hitX: 0, hitZ: 0 });
        } else {
          voxelCue.cueGroup.visible = false;
          aimGuide.update({ visible: false, cueX: 0, cueZ: 0, hitX: 0, hitZ: 0 });
        }
      } else {
        voxelCue.cueGroup.visible = false;
        aimGuide.update({ visible: false, cueX: 0, cueZ: 0, hitX: 0, hitZ: 0 });
      }

      if (this.camTransition.active) {
        _desiredCamPos.copy(this.camTransition.pos);
        _desiredTarget.copy(this.camTransition.target);
        const lambda = 7.5;
        camera.position.x = THREE.MathUtils.damp(camera.position.x, _desiredCamPos.x, lambda, delta);
        camera.position.y = THREE.MathUtils.damp(camera.position.y, _desiredCamPos.y, lambda, delta);
        camera.position.z = THREE.MathUtils.damp(camera.position.z, _desiredCamPos.z, lambda, delta);
        controls.target.x = THREE.MathUtils.damp(controls.target.x, _desiredTarget.x, lambda, delta);
        controls.target.y = THREE.MathUtils.damp(controls.target.y, _desiredTarget.y, lambda, delta);
        controls.target.z = THREE.MathUtils.damp(controls.target.z, _desiredTarget.z, lambda, delta);

        if (
          camera.position.distanceToSquared(_desiredCamPos) < 0.002 &&
          controls.target.distanceToSquared(_desiredTarget) < 0.002
        ) {
          camera.position.copy(_desiredCamPos);
          controls.target.copy(_desiredTarget);
          this.camTransition.active = false;
        }
      }

      controls.target.x = THREE.MathUtils.clamp(controls.target.x, -5.5, 5.5);
      controls.target.y = THREE.MathUtils.clamp(controls.target.y, 1.4, 3.2);
      controls.target.z = THREE.MathUtils.clamp(controls.target.z, -3.2, 3.2);
      controls.update();

      renderer.render(scene, camera);

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        this.frameId = requestAnimationFrame(tick);
      }
    };

    tick();
  }

  private canControlNow(): boolean {
    if (this.table.phase !== "AIMING" && this.table.phase !== "BALL_IN_HAND") return false;
    return this.yourSeat !== null && this.yourSeat !== "spectator" && this.yourSeat === this.table.turnSeat;
  }

  private applyControlMode() {
    if (this.interactionMode === "orbit") {
      this.controls.mouseButtons = {
        LEFT: THREE.MOUSE.ROTATE,
        MIDDLE: THREE.MOUSE.PAN,
        RIGHT: THREE.MOUSE.ROTATE,
      };
      this.controls.touches = {
        ONE: THREE.TOUCH.ROTATE,
        TWO: THREE.TOUCH.DOLLY_PAN,
      };
    } else {
      this.controls.mouseButtons = {
        LEFT: null as unknown as THREE.MOUSE,
        MIDDLE: THREE.MOUSE.PAN,
        RIGHT: THREE.MOUSE.ROTATE,
      };
      this.controls.touches = {
        ONE: null as unknown as THREE.TOUCH,
        TWO: THREE.TOUCH.DOLLY_ROTATE,
      };
    }
  }

  public setTableState(table: BilliardsTableState, yourSeat: BilliardsSeatId | "spectator" | null) {
    const prevTurn = this.table.turnSeat;
    const prevPhase = this.table.phase;
    this.table = table;
    this.yourSeat = yourSeat;
    if (table.phase !== "SIMULATING") {
      this.renderBalls = cloneBalls(table.balls);
      this.simulating = false;
    }
    this.remoteAim = table.aim;

    if (
      table.phase === "AIMING" &&
      yourSeat === table.turnSeat &&
      (prevPhase !== "AIMING" || prevTurn !== table.turnSeat)
    ) {
      // Orienta o taco em direção a uma bola legal automaticamente ao começar o turno
      const cue = this.renderBalls.find((b) => b.id === 0 && !b.pocketed);
      const legalIds = getLegalTargetBallIds(table, table.turnSeat);
      const target = this.renderBalls.find((b) => legalIds.includes(b.id) && !b.pocketed);
      if (cue && target) {
        this.aimAngle = Math.atan2(target.y - cue.y, target.x - cue.x);
      }
    }
  }

  public setRemoteAim(aim: BilliardsAimState | null) {
    this.remoteAim = aim;
  }

  public startSimulation(balls: BallState[]) {
    this.renderBalls = cloneBalls(balls);
    this.simulating = true;
    this.localStep = 0;
    this.simAccum = 0;
    this.remoteAim = null;
    this.table = { ...this.table, phase: "SIMULATING", aim: null };
  }

  public syncPhysics(balls: BallState[]) {
    if (this.renderBalls.length !== balls.length) {
      this.renderBalls = cloneBalls(balls);
      return;
    }
    for (let i = 0; i < balls.length; i++) {
      const srv = balls[i];
      const loc = this.renderBalls[i];
      if (srv.pocketed !== loc.pocketed) {
        Object.assign(loc, srv);
      } else {
        const err = Math.hypot(srv.x - loc.x, srv.y - loc.y);
        if (err > 8) {
          loc.x = srv.x;
          loc.y = srv.y;
        } else {
          loc.x += (srv.x - loc.x) * 0.45;
          loc.y += (srv.y - loc.y) * 0.45;
        }
        loc.vx = srv.vx;
        loc.vy = srv.vy;
        loc.spinX = srv.spinX;
        loc.spinY = srv.spinY;
      }
    }
  }

  public setShowGuide(show: boolean) {
    this.showGuide = show;
  }

  public setExternalPower(power: number) {
    this.externalPower = Math.max(0.05, Math.min(1, power));
  }

  public setInteractionMode(mode: PointerInteractionMode) {
    this.interactionMode = mode;
    this.applyControlMode();
  }

  public setCameraPreset(preset: CameraPreset) {
    const cue = this.renderBalls.find((b) => b.id === 0 && !b.pocketed);
    const cueX = cue ? physicsToWorldX(cue.x) : -2.6;
    const cueZ = cue ? physicsToWorldZ(cue.y) : 0;
    const angle = this.aimAngle;

    if (preset === "free") {
      this.camTransition.pos.set(0.0, 6.9, 7.6);
      this.camTransition.target.set(0, TABLE_SURFACE_Y, 0);
      this.camTransition.active = true;
    } else if (preset === "top_down") {
      this.camTransition.pos.set(0.0, 11.4, 0.35);
      this.camTransition.target.set(0, TABLE_SURFACE_Y, 0);
      this.camTransition.active = true;
    } else if (preset === "behind_cue") {
      const distBack = 3.6;
      const camX = THREE.MathUtils.clamp(cueX - Math.cos(angle) * distBack, -9.8, 9.8);
      const camZ = THREE.MathUtils.clamp(cueZ - Math.sin(angle) * distBack, -7.2, 8.2);
      this.camTransition.pos.set(camX, TABLE_SURFACE_Y + 1.65, camZ);
      this.camTransition.target.set(
        cueX + Math.cos(angle) * 1.4,
        TABLE_SURFACE_Y + 0.1,
        cueZ + Math.sin(angle) * 1.4,
      );
      this.camTransition.active = true;
    } else if (preset === "bar_view") {
      this.camTransition.pos.set(6.4, 5.2, 7.8);
      this.camTransition.target.set(-0.6, TABLE_SURFACE_Y + 0.35, -1.2);
      this.camTransition.active = true;
    }
  }

  public isPullingActive(): boolean {
    return this.isPullingNow;
  }

  public cancelPull() {
    this.cancelPullFn?.();
  }

  public dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.timeoutId);
    this.resizeObserver.disconnect();
    this.cleanupListeners();
    this.controls.dispose();
    for (const d of this.disposables) {
      d.dispose();
    }
    this.disposables.length = 0;
    this.renderer.dispose();
    const domEl = this.renderer.domElement;
    if (domEl.parentNode === this.container) {
      this.container.removeChild(domEl);
    }
  }
}
