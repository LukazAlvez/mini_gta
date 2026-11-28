import * as THREE from "three";
import { clamp, lerp, type WeatherKind, type WeatherState } from "@cc/shared";
import type { DayState } from "./dayNight";
import { cloudUniforms, getCloudNoiseTexture } from "./cloudShadows";

interface SkyCloudVisual {
  coverage: number;
  softness: number;
  darkness: number;
  speedMul: number;
}

const SKY_PROFILES: Record<WeatherKind, SkyCloudVisual> = {
  clear: { coverage: 0.56, softness: 0.14, darkness: 0.0, speedMul: 1.0 },
  cloudy: { coverage: 0.39, softness: 0.16, darkness: 0.28, speedMul: 1.4 },
  rain: { coverage: 0.27, softness: 0.14, darkness: 0.54, speedMul: 2.0 },
  storm: { coverage: 0.18, softness: 0.12, darkness: 0.76, speedMul: 2.8 },
};

/**
 * Domo de céu atmosférico com nuvens procedurais suaves, sol, lua e estrelas em 1 draw call.
 */
export class SkySystem {
  readonly group = new THREE.Group();

  private domeMesh: THREE.Mesh;
  private domeMat: THREE.ShaderMaterial;

  private curCoverage = SKY_PROFILES.clear.coverage;
  private curSoftness = SKY_PROFILES.clear.softness;
  private curDarkness = SKY_PROFILES.clear.darkness;
  private cloudScrollX = 0;
  private cloudScrollZ = 0;

  private cZenith = new THREE.Color(0x3a82d6);
  private cHorizon = new THREE.Color(0xbce2f7);
  private cCloudLit = new THREE.Color(0xffffff);
  private cCloudShadow = new THREE.Color(0x9fb3c8);
  private cTmpA = new THREE.Color();
  private cTmpB = new THREE.Color();

  constructor() {
    const skyTex = getCloudNoiseTexture();

    this.domeMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        uCloudMap: { value: skyTex },
        uZenithColor: { value: new THREE.Color(0x3a82d6) },
        uHorizonColor: { value: new THREE.Color(0xbce2f7) },
        uCloudLitColor: { value: new THREE.Color(0xffffff) },
        uCloudShadowColor: { value: new THREE.Color(0x94a7be) },
        uSunDir: { value: new THREE.Vector3(0.4, 0.7, 0.3).normalize() },
        uSunColor: { value: new THREE.Color(0xfff1cf) },
        uCloudParams: { value: new THREE.Vector4(0.56, 0.14, 0, 0) }, // threshold, softness, offX, offZ
        uSkyFlags: { value: new THREE.Vector4(0, 0, 0, 1) }, // nightFactor, lightningFlash, time, sunVis
      },
      vertexShader: /* glsl */ `
        varying vec3 vWorldDir;
        void main() {
          vWorldDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D uCloudMap;
        uniform vec3 uZenithColor;
        uniform vec3 uHorizonColor;
        uniform vec3 uCloudLitColor;
        uniform vec3 uCloudShadowColor;
        uniform vec3 uSunDir;
        uniform vec3 uSunColor;
        uniform vec4 uCloudParams;
        uniform vec4 uSkyFlags;

        varying vec3 vWorldDir;

        float hash21(vec2 p) {
          p = fract(p * vec2(234.34, 435.345));
          p += dot(p, p + 34.23);
          return fract(p.x * p.y);
        }

        void main() {
          vec3 dir = normalize(vWorldDir);
          float h = clamp(dir.y, 0.0, 1.0);
          float night = uSkyFlags.x;
          float flash = uSkyFlags.y;
          float time = uSkyFlags.z;
          float sunVis = uSkyFlags.w;

          // Gradiente atmosférico suave horizonte -> zênite
          float horizonCurve = pow(1.0 - h, 2.35);
          vec3 sky = mix(uZenithColor, uHorizonColor, horizonCurve);

          // Halo e disco do Sol / Lua
          float sunDot = max(0.0, dot(dir, normalize(uSunDir)));
          float disc = smoothstep(0.9985, 0.9994, sunDot);
          float glow = pow(sunDot, 12.0) * 0.42 + pow(sunDot, 64.0) * 0.55;
          vec3 celestial = uSunColor * (glow + disc * 1.65) * sunVis;
          sky += celestial;

          // Estrelas noturnas cintilantes no céu limpo
          if (night > 0.12 && h > 0.03) {
            vec2 starUv = dir.xz / (h + 0.38) * 34.0;
            vec2 cell = floor(starUv);
            vec2 gv = fract(starUv) - 0.5;
            float rnd = hash21(cell);
            if (rnd > 0.962) {
              float d = length(gv);
              float twinkle = 0.65 + 0.35 * sin(time * (2.5 + rnd * 5.0) + rnd * 40.0);
              float star = smoothstep(0.14, 0.01, d) * twinkle * smoothstep(0.12, 0.72, night) * smoothstep(0.03, 0.25, h);
              sky += vec3(0.88, 0.93, 1.0) * star * 0.95;
            }
          }

          // Camada de nuvens em projeção planar infinita
          if (dir.y > 0.015) {
            float planeT = 1.0 / (dir.y + 0.13);
            vec2 uv1 = dir.xz * planeT * 0.24 + uCloudParams.zw;
            vec2 uv2 = dir.xz * planeT * 0.42 + uCloudParams.zw * 1.45 + vec2(0.31, 0.17);
            float n1 = texture2D(uCloudMap, uv1).r;
            float n2 = texture2D(uCloudMap, uv2).g;
            float density = n1 * 0.68 + n2 * 0.32;

            float thresh = uCloudParams.x;
            float soft = uCloudParams.y;
            float cloudAlpha = smoothstep(thresh - soft, thresh + soft, density);
            float horizonFade = smoothstep(0.015, 0.18, dir.y);
            cloudAlpha *= horizonFade;

            if (cloudAlpha > 0.005) {
              // Sombreamento interno da nuvem + brilho direcional do sol / relâmpago
              float depthMix = clamp((density - thresh) / max(0.08, 1.0 - thresh), 0.0, 1.0);
              vec3 cCol = mix(uCloudLitColor, uCloudShadowColor, depthMix * 0.62);
              float silverLining = pow(sunDot, 16.0) * (1.0 - depthMix * 0.5) * sunVis;
              cCol += uSunColor * silverLining * 0.65;
              cCol += vec3(0.82, 0.90, 1.0) * flash * 0.9;
              sky = mix(sky, cCol, clamp(cloudAlpha * 0.92, 0.0, 0.96));
            }
          }

          // Mistura suave abaixo da linha do horizonte para evitar emendas com a neblina
          float below = smoothstep(0.02, -0.12, vWorldDir.y);
          sky = mix(sky, uHorizonColor, below);

          gl_FragColor = vec4(sky, 1.0);
        }
      `,
    });

    const domeGeo = new THREE.SphereGeometry(320, 28, 18);
    this.domeMesh = new THREE.Mesh(domeGeo, this.domeMat);
    this.domeMesh.frustumCulled = false;
    this.group.add(this.domeMesh);
  }

  update(
    dt: number,
    camX: number,
    camY: number,
    camZ: number,
    day: DayState,
    weather: WeatherState | undefined,
    elapsed: number,
    hideWorld: boolean,
  ) {
    this.group.visible = !hideWorld;
    if (hideWorld) return;

    this.domeMesh.position.set(camX, camY * 0.35, camZ);

    const kind: WeatherKind = weather?.kind ?? "clear";
    const prof = SKY_PROFILES[kind] ?? SKY_PROFILES.clear;
    const k = 1 - Math.exp(-0.9 * Math.max(0, dt));
    const wInt = weather ? clamp(weather.intensity, 0, 1) : 0;

    this.curCoverage = lerp(this.curCoverage, prof.coverage - wInt * 0.04, k);
    this.curSoftness = lerp(this.curSoftness, prof.softness, k);
    this.curDarkness = lerp(this.curDarkness, prof.darkness, k);

    const windVx = (cloudUniforms.uCloudOffsetA.value.x !== undefined ? -2.4 : -2.4) * prof.speedMul;
    const windVz = 0.8 * prof.speedMul;
    this.cloudScrollX = (this.cloudScrollX - windVx * 0.0022 * dt) % 100;
    this.cloudScrollZ = (this.cloudScrollZ - windVz * 0.0022 * dt) % 100;

    // Cores do céu sincronizadas com horário + clima
    this.cZenith.copy(day.skyColor);
    if (day.nightFactor < 0.75 && this.curDarkness < 0.45) {
      // Dia claro: zênite azul mais profundo que o horizonte
      this.cTmpA.setHex(0x286ec7);
      this.cZenith.lerp(this.cTmpA, (1 - day.nightFactor) * (1 - this.curDarkness) * 0.45);
    } else if (day.nightFactor >= 0.75) {
      this.cTmpA.setHex(0x040814);
      this.cZenith.lerp(this.cTmpA, day.nightFactor * 0.55);
    }

    this.cHorizon.copy(day.fogColor);

    // Cor das nuvens conforme horário (douradas no pôr do sol, brancas de dia, azul-escuras de noite/tempestade)
    const isGolden = day.nightFactor > 0.04 && day.nightFactor < 0.75;
    this.cTmpA.setHex(0xffffff);
    this.cTmpB.setHex(0x1f2d47);
    this.cCloudLit.copy(this.cTmpA).lerp(this.cTmpB, day.nightFactor * 0.86);
    if (isGolden) {
      this.cTmpB.setHex(0xffa86b);
      this.cCloudLit.lerp(this.cTmpB, Math.sin(day.nightFactor * Math.PI) * 0.58);
    }
    // Escurece conforme neblina/tempestade
    this.cTmpA.setHex(0x394456);
    this.cCloudLit.lerp(this.cTmpA, this.curDarkness * (1 - day.nightFactor * 0.4));

    this.cCloudShadow.copy(this.cCloudLit).multiplyScalar(lerp(0.68, 0.45, this.curDarkness));
    if (day.lightningFlash > 0) {
      this.cTmpA.setHex(0xdce8ff);
      this.cCloudLit.lerp(this.cTmpA, day.lightningFlash * 0.75);
      this.cZenith.lerp(this.cTmpA, day.lightningFlash * 0.65);
    }

    const domeUniforms = this.domeMat.uniforms;
    (domeUniforms.uZenithColor.value as THREE.Color).copy(this.cZenith);
    (domeUniforms.uHorizonColor.value as THREE.Color).copy(this.cHorizon);
    (domeUniforms.uCloudLitColor.value as THREE.Color).copy(this.cCloudLit);
    (domeUniforms.uCloudShadowColor.value as THREE.Color).copy(this.cCloudShadow);
    (domeUniforms.uSunDir.value as THREE.Vector3).copy(day.sunOffset).normalize();
    (domeUniforms.uSunColor.value as THREE.Color).copy(day.sunColor);
    (domeUniforms.uCloudParams.value as THREE.Vector4).set(
      this.curCoverage,
      this.curSoftness,
      this.cloudScrollX,
      this.cloudScrollZ,
    );

    const sunVis = clamp(1 - this.curDarkness * 1.15, 0.08, 1);
    (domeUniforms.uSkyFlags.value as THREE.Vector4).set(
      day.nightFactor,
      day.lightningFlash,
      elapsed,
      sunVis,
    );
  }

  dispose() {
    this.domeMesh.geometry.dispose();
    this.domeMat.dispose();
  }
}
