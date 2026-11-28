import * as THREE from "three";
import type { WeatherState } from "@cc/shared";

const DROP_COUNT = 800;
const HALF_X = 27;
const HALF_Z = 27;
const SPAN_X = HALF_X * 2;
const SPAN_Z = HALF_Z * 2;
const HEIGHT = 24;

/**
 * Sistema de chuva em tempo real (LineSegments com buffer pré-alocado, zero GC por frame)
 * + detecção de novos raios para disparar o trovão no áudio.
 */
export class WeatherFx {
  readonly group = new THREE.Group();

  private readonly positions = new Float32Array(DROP_COUNT * 6);
  private readonly dropX = new Float32Array(DROP_COUNT);
  private readonly dropY = new Float32Array(DROP_COUNT);
  private readonly dropZ = new Float32Array(DROP_COUNT);
  private readonly dropVy = new Float32Array(DROP_COUNT);
  private readonly dropStreak = new Float32Array(DROP_COUNT);

  private readonly geometry: THREE.BufferGeometry;
  private readonly posAttr: THREE.BufferAttribute;
  private readonly material: THREE.LineBasicMaterial;
  private readonly rainMesh: THREE.LineSegments;

  private lastLightningAt = 0;
  private thunderDelay = -1;

  constructor() {
    for (let i = 0; i < DROP_COUNT; i++) {
      this.dropX[i] = (Math.random() - 0.5) * SPAN_X;
      this.dropY[i] = Math.random() * HEIGHT;
      this.dropZ[i] = (Math.random() - 0.5) * SPAN_Z;
      this.dropVy[i] = -(26 + Math.random() * 8); // -26..-34 m/s
      this.dropStreak[i] = 0.036 + Math.random() * 0.016;
    }

    this.geometry = new THREE.BufferGeometry();
    this.posAttr = new THREE.BufferAttribute(this.positions, 3);
    this.posAttr.setUsage(THREE.DynamicDrawUsage);
    this.geometry.setAttribute("position", this.posAttr);

    this.material = new THREE.LineBasicMaterial({
      color: 0xc8ddf2,
      transparent: true,
      opacity: 0.35,
      depthWrite: false,
    });

    this.rainMesh = new THREE.LineSegments(this.geometry, this.material);
    this.rainMesh.frustumCulled = false;
    this.rainMesh.visible = false;
    this.group.add(this.rainMesh);
  }

  update(
    dt: number,
    focusX: number,
    focusZ: number,
    weather: WeatherState | undefined,
    worldTime: number,
  ): { thunderTriggered: boolean } {
    let thunderTriggered = false;

    if (weather && weather.lightningAt > 0) {
      if (weather.lightningAt !== this.lastLightningAt) {
        this.lastLightningAt = weather.lightningAt;
        const age = worldTime - weather.lightningAt;
        if (age < 1.2) {
          this.thunderDelay = Math.max(0, 0.25 - Math.max(0, age));
        }
      }
    } else if (weather && weather.lightningAt <= 0) {
      this.lastLightningAt = 0;
      this.thunderDelay = -1;
    }

    if (this.thunderDelay >= 0) {
      this.thunderDelay -= dt;
      if (this.thunderDelay <= 0) {
        this.thunderDelay = -1;
        thunderTriggered = true;
      }
    }

    const raining =
      !!weather &&
      (weather.kind === "rain" || weather.kind === "storm") &&
      weather.intensity > 0.05;

    if (!raining) {
      this.rainMesh.visible = false;
      return { thunderTriggered };
    }

    this.rainMesh.visible = true;
    const intensity = Math.max(0, Math.min(1, weather.intensity));
    const isStorm = weather.kind === "storm";

    this.material.opacity = 0.18 + intensity * (0.55 - 0.18);
    const activeDrops = Math.max(120, Math.min(DROP_COUNT, Math.floor(DROP_COUNT * (0.35 + 0.65 * intensity))));
    this.geometry.setDrawRange(0, activeDrops * 2);

    const vx = isStorm ? -4.8 : -3.5;
    const vz = isStorm ? 1.0 : 0.45;
    const minX = focusX - HALF_X;
    const minZ = focusZ - HALF_Z;
    const pos = this.positions;

    for (let i = 0; i < DROP_COUNT; i++) {
      const vy = this.dropVy[i];
      let x = this.dropX[i] + vx * dt;
      let y = this.dropY[i] + vy * dt;
      let z = this.dropZ[i] + vz * dt;

      if (y < 0) {
        y = ((y % HEIGHT) + HEIGHT) % HEIGHT;
      }

      let rx = (x - minX) % SPAN_X;
      if (rx < 0) rx += SPAN_X;
      x = minX + rx;

      let rz = (z - minZ) % SPAN_Z;
      if (rz < 0) rz += SPAN_Z;
      z = minZ + rz;

      this.dropX[i] = x;
      this.dropY[i] = y;
      this.dropZ[i] = z;

      const s = this.dropStreak[i];
      const base = i * 6;
      pos[base] = x;
      pos[base + 1] = y;
      pos[base + 2] = z;
      pos[base + 3] = x - vx * s;
      pos[base + 4] = y - vy * s;
      pos[base + 5] = z - vz * s;
    }

    this.posAttr.needsUpdate = true;
    return { thunderTriggered };
  }

  dispose() {
    this.geometry.dispose();
    this.material.dispose();
  }
}
