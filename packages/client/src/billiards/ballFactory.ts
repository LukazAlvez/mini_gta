import * as THREE from "three";
import { BALL_VISUALS } from "@cc/shared";
import { BALL_WORLD_RADIUS } from "./voxelBuilder";

export interface BallRenderEntity {
  id: number;
  mesh: THREE.Mesh;
  shadow: THREE.Mesh;
  lastX: number;
  lastZ: number;
  dropProgress: number;
}

function createBallTexture(ballId: number, maxAnisotropy: number): THREE.CanvasTexture {
  const spec = BALL_VISUALS[ballId];
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext("2d");

  if (ctx && spec) {
    if (ballId === 0) {
      ctx.fillStyle = "#f6f2e6";
      ctx.fillRect(0, 0, 512, 256);

      ctx.fillStyle = "#c83e3b";
      const dots: Array<[number, number]> = [
        [64, 128],
        [192, 128],
        [320, 128],
        [448, 128],
        [128, 42],
        [384, 214],
      ];
      for (const [dx, dy] of dots) {
        ctx.beginPath();
        ctx.arc(dx, dy, 8.5, 0, Math.PI * 2);
        ctx.fill();
      }
    } else {
      if (spec.stripe) {
        ctx.fillStyle = "#f5f1e4";
        ctx.fillRect(0, 0, 512, 256);
        ctx.fillStyle = spec.color;
        ctx.fillRect(0, 56, 512, 144);
      } else {
        ctx.fillStyle = spec.color;
        ctx.fillRect(0, 0, 512, 256);
      }

      const drawMedallion = (cx: number, cy: number) => {
        ctx.save();
        ctx.beginPath();
        ctx.arc(cx, cy, 38, 0, Math.PI * 2);
        ctx.fillStyle = "#faf7ee";
        ctx.fill();

        ctx.strokeStyle = "rgba(0,0,0,0.12)";
        ctx.lineWidth = 2;
        ctx.stroke();

        ctx.fillStyle = "#111214";
        ctx.font = '700 42px "JetBrains Mono", monospace';
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(String(ballId), cx, cy + 2);

        if (ballId === 6 || ballId === 9) {
          ctx.fillRect(cx - 12, cy + 23, 24, 3.5);
        }
        ctx.restore();
      };

      drawMedallion(128, 128);
      drawMedallion(384, 128);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

function createContactShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const grad = ctx.createRadialGradient(64, 64, 10, 64, 64, 62);
    grad.addColorStop(0, "rgba(0, 0, 0, 0.56)");
    grad.addColorStop(0.55, "rgba(0, 0, 0, 0.28)");
    grad.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 128);
  }
  return new THREE.CanvasTexture(canvas);
}

export function createSmoothRoundBalls(maxAnisotropy: number): {
  group: THREE.Group;
  ballsMap: Map<number, BallRenderEntity>;
  disposables: Array<{ dispose: () => void }>;
} {
  const group = new THREE.Group();
  group.name = "SmoothRoundBilliardBalls";
  const ballsMap = new Map<number, BallRenderEntity>();
  const disposables: Array<{ dispose: () => void }> = [];

  const sphereGeo = new THREE.SphereGeometry(BALL_WORLD_RADIUS, 36, 24);
  const shadowGeo = new THREE.PlaneGeometry(BALL_WORLD_RADIUS * 2.55, BALL_WORLD_RADIUS * 2.55);
  const shadowTex = createContactShadowTexture();
  const shadowMatBase = new THREE.MeshBasicMaterial({
    map: shadowTex,
    transparent: true,
    depthWrite: false,
    opacity: 0.72,
  });

  disposables.push(sphereGeo, shadowGeo, shadowTex, shadowMatBase);

  for (let id = 0; id <= 15; id++) {
    const tex = createBallTexture(id, maxAnisotropy);
    const mat = new THREE.MeshPhysicalMaterial({
      map: tex,
      roughness: 0.11,
      metalness: 0.03,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
      reflectivity: 0.9,
    });
    disposables.push(tex, mat);

    const mesh = new THREE.Mesh(sphereGeo, mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.rotation.set(0.5, id * 0.45, 0.25);

    const shadow = new THREE.Mesh(shadowGeo, shadowMatBase);
    shadow.rotation.x = -Math.PI / 2;
    shadow.renderOrder = 1;

    group.add(mesh);
    group.add(shadow);

    ballsMap.set(id, {
      id,
      mesh,
      shadow,
      lastX: 0,
      lastZ: 0,
      dropProgress: 0,
    });
  }

  return { group, ballsMap, disposables };
}
