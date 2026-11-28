import * as THREE from "three";
import { clamp, lerp, type WeatherKind, type WeatherState } from "@cc/shared";
import type { DayState } from "./dayNight";

interface CloudProfile {
  threshold: number;
  softness: number;
  strength: number;
  scale: number;
  vx: number;
  vz: number;
  tint: number;
}

const CLOUD_PROFILES: Record<WeatherKind, CloudProfile> = {
  clear: {
    threshold: 0.60,
    softness: 0.11,
    strength: 0.52,
    scale: 0.0085,
    vx: -2.4,
    vz: 0.8,
    tint: 0x6f89b0,
  },
  cloudy: {
    threshold: 0.47,
    softness: 0.14,
    strength: 0.68,
    scale: 0.0072,
    vx: -4.6,
    vz: 1.45,
    tint: 0x5c7596,
  },
  rain: {
    threshold: 0.39,
    softness: 0.15,
    strength: 0.74,
    scale: 0.0062,
    vx: -7.2,
    vz: 2.0,
    tint: 0x4b5f7a,
  },
  storm: {
    threshold: 0.33,
    softness: 0.15,
    strength: 0.82,
    scale: 0.0054,
    vx: -11.0,
    vz: 2.8,
    tint: 0x394a63,
  },
};

function hash2(ix: number, iy: number, seed: number): number {
  let h = (ix * 374761393 + iy * 668265263 + seed * 1442695041) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = h ^ (h >>> 16);
  return (h >>> 0) / 4294967296;
}

function quintic(t: number): number {
  return t * t * t * (t * (t * 6 - 15) + 10);
}

/** Ruído 2D periódico sem emendas ao repetir UV em [0, 1]. */
function tileNoise(u: number, v: number, period: number, seed: number): number {
  const px = u * period;
  const py = v * period;
  const ix0 = Math.floor(px);
  const iy0 = Math.floor(py);
  const fx = quintic(px - ix0);
  const fy = quintic(py - iy0);

  const x0 = ((ix0 % period) + period) % period;
  const y0 = ((iy0 % period) + period) % period;
  const x1 = (x0 + 1) % period;
  const y1 = (y0 + 1) % period;

  const n00 = hash2(x0, y0, seed);
  const n10 = hash2(x1, y0, seed);
  const n01 = hash2(x0, y1, seed);
  const n11 = hash2(x1, y1, seed);

  const nx0 = n00 + (n10 - n00) * fx;
  const nx1 = n01 + (n11 - n01) * fx;
  return nx0 + (nx1 - nx0) * fy;
}

function fbmTile(u: number, v: number, octaves: readonly { period: number; weight: number; seed: number }[]): number {
  let sum = 0;
  let wSum = 0;
  for (const o of octaves) {
    sum += tileNoise(u, v, o.period, o.seed) * o.weight;
    wSum += o.weight;
  }
  return wSum > 0 ? sum / wSum : 0;
}

let cachedCloudTex: THREE.DataTexture | null = null;

export function getCloudNoiseTexture(): THREE.DataTexture {
  if (cachedCloudTex) return cachedCloudTex;

  const size = 256;
  const data = new Uint8Array(size * size * 4);
  const octA = [
    { period: 4, weight: 0.5, seed: 11 },
    { period: 8, weight: 0.27, seed: 29 },
    { period: 16, weight: 0.14, seed: 53 },
    { period: 32, weight: 0.09, seed: 97 },
  ];
  const octB = [
    { period: 6, weight: 0.54, seed: 131 },
    { period: 12, weight: 0.3, seed: 173 },
    { period: 24, weight: 0.16, seed: 211 },
  ];

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const r = fbmTile(u, v, octA);
      const g = fbmTile(u, v, octB);
      const idx = (y * size + x) * 4;
      data[idx] = Math.max(0, Math.min(255, Math.round(r * 255)));
      data[idx + 1] = Math.max(0, Math.min(255, Math.round(g * 255)));
      data[idx + 2] = 128;
      data[idx + 3] = 255;
    }
  }

  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  cachedCloudTex = tex;
  return tex;
}

export const cloudUniforms = {
  uCloudMap: { value: getCloudNoiseTexture() },
  uCloudOffsetA: { value: new THREE.Vector2(0, 0) },
  uCloudOffsetB: { value: new THREE.Vector2(0.37, 0.21) },
  uCloudSunSlope: { value: new THREE.Vector2(-0.3, 0.25) },
  // threshold, strength, worldScale, softness (strength=0 inicialmente para manter previews limpos)
  uCloudParams: { value: new THREE.Vector4(0.63, 0, 0.0085, 0.11) },
  uCloudTint: { value: new THREE.Color(CLOUD_PROFILES.clear.tint) },
};

let curThreshold = CLOUD_PROFILES.clear.threshold;
let curSoftness = CLOUD_PROFILES.clear.softness;
let curStrength = CLOUD_PROFILES.clear.strength;
let curScale = CLOUD_PROFILES.clear.scale;
let curVx = CLOUD_PROFILES.clear.vx;
let curVz = CLOUD_PROFILES.clear.vz;
const curTint = new THREE.Color(CLOUD_PROFILES.clear.tint);
const targetTint = new THREE.Color(CLOUD_PROFILES.clear.tint);

const wrap01 = (v: number) => ((v % 1) + 1) % 1;

/** Atualiza cobertura, vento, escala e intensidade das sombras de nuvens conforme clima e hora. */
export function updateCloudShadows(
  dt: number,
  weather: WeatherState | undefined,
  day: DayState,
  inInterior: boolean,
) {
  if (inInterior) {
    cloudUniforms.uCloudParams.value.y = 0;
    return;
  }

  const kind: WeatherKind = weather?.kind ?? "clear";
  const prof = CLOUD_PROFILES[kind] ?? CLOUD_PROFILES.clear;
  const k = 1 - Math.exp(-0.85 * Math.max(0, dt));

  const intensityBoost = weather ? clamp(weather.intensity, 0, 1) * 0.04 : 0;
  curThreshold = lerp(curThreshold, prof.threshold - intensityBoost * 0.5, k);
  curSoftness = lerp(curSoftness, prof.softness, k);
  curStrength = lerp(curStrength, prof.strength + intensityBoost, k);
  curScale = lerp(curScale, prof.scale, k);
  curVx = lerp(curVx, prof.vx, k);
  curVz = lerp(curVz, prof.vz, k);

  targetTint.setHex(prof.tint);
  curTint.lerp(targetTint, k);

  cloudUniforms.uCloudOffsetA.value.set(
    wrap01(cloudUniforms.uCloudOffsetA.value.x - curVx * curScale * dt),
    wrap01(cloudUniforms.uCloudOffsetA.value.y - curVz * curScale * dt),
  );
  cloudUniforms.uCloudOffsetB.value.set(
    wrap01(cloudUniforms.uCloudOffsetB.value.x - curVx * curScale * 1.45 * dt),
    wrap01(cloudUniforms.uCloudOffsetB.value.y - curVz * curScale * 1.25 * dt),
  );

  const sunY = Math.max(12, day.sunOffset.y);
  cloudUniforms.uCloudSunSlope.value.set(
    clamp(day.sunOffset.x / sunY, -1.2, 1.2),
    clamp(day.sunOffset.z / sunY, -1.2, 1.2),
  );

  const nightAtten = lerp(1.0, 0.24, day.nightFactor);
  const flashAtten = 1.0 - day.lightningFlash * 0.85;
  const finalStrength = curStrength * nightAtten * flashAtten;

  cloudUniforms.uCloudParams.value.set(curThreshold, finalStrength, curScale, curSoftness);
  cloudUniforms.uCloudTint.value.copy(curTint);
}

/** Injeta projeção de sombras de nuvens em world-space sem sobrescrever shaders anteriores do material. */
export function applyCloudShadowShader(mat: THREE.MeshStandardMaterial) {
  const prevCompile = mat.onBeforeCompile;
  const prevCacheKey = mat.customProgramCacheKey?.bind(mat);

  mat.customProgramCacheKey = () => {
    const base = prevCacheKey ? prevCacheKey() : "";
    return base ? `${base}|cloud_shadow_v1` : "cloud_shadow_v1";
  };

  mat.onBeforeCompile = (shader, renderer) => {
    if (prevCompile) {
      prevCompile.call(mat, shader, renderer);
    }

    shader.uniforms.uCloudMap = cloudUniforms.uCloudMap;
    shader.uniforms.uCloudOffsetA = cloudUniforms.uCloudOffsetA;
    shader.uniforms.uCloudOffsetB = cloudUniforms.uCloudOffsetB;
    shader.uniforms.uCloudSunSlope = cloudUniforms.uCloudSunSlope;
    shader.uniforms.uCloudParams = cloudUniforms.uCloudParams;
    shader.uniforms.uCloudTint = cloudUniforms.uCloudTint;

    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vCloudWorldPos;")
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
vec4 cloudWp = vec4( transformed, 1.0 );
#ifdef USE_INSTANCING
  cloudWp = instanceMatrix * cloudWp;
#endif
cloudWp = modelMatrix * cloudWp;
vCloudWorldPos = cloudWp.xyz;`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
varying vec3 vCloudWorldPos;
uniform sampler2D uCloudMap;
uniform vec2 uCloudOffsetA;
uniform vec2 uCloudOffsetB;
uniform vec2 uCloudSunSlope;
uniform vec4 uCloudParams;
uniform vec3 uCloudTint;`,
      )
      .replace(
        "#include <lights_fragment_end>",
        `#include <lights_fragment_end>
if ( uCloudParams.y > 0.001 ) {
  vec2 cloudProj = vCloudWorldPos.xz - uCloudSunSlope * vCloudWorldPos.y;
  float cScale = uCloudParams.z;
  float cn1 = texture2D( uCloudMap, cloudProj * cScale + uCloudOffsetA ).r;
  float cn2 = texture2D( uCloudMap, cloudProj * ( cScale * 1.65 ) + uCloudOffsetB ).g;
  float cDens = cn1 * 0.68 + cn2 * 0.32;
  float cMask = smoothstep( uCloudParams.x - uCloudParams.w, uCloudParams.x + uCloudParams.w, cDens );
  float cShadow = cMask * uCloudParams.y;
  reflectedLight.directDiffuse *= mix( vec3( 1.0 ), uCloudTint, cShadow );
  reflectedLight.directSpecular *= ( 1.0 - cShadow * 0.85 );
  reflectedLight.indirectDiffuse *= ( 1.0 - cShadow * 0.42 );
}`,
      );
  };
}
