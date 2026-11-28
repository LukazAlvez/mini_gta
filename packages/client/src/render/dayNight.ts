import * as THREE from "three";
import type { WeatherState } from "@cc/shared";

export interface DayState {
  hour: number;
  clockText: string;
  phaseName: string;
  nightFactor: number;
  sunOffset: THREE.Vector3;
  sunColor: THREE.Color;
  sunIntensity: number;
  hemiSky: THREE.Color;
  hemiGround: THREE.Color;
  hemiIntensity: number;
  skyColor: THREE.Color;
  fogColor: THREE.Color;
  fogDensity: number;
  exposure: number;
  lightningFlash: number;
  environmentIntensity: number;
  rainWetness: number;
}

/** Duração de um dia completo no jogo em segundos (6 minutos). */
export const DAY_CYCLE_SECONDS = 360;
const START_HOUR = 10;

interface Keyframe {
  h: number;
  sky: number;
  fog: number;
  sun: number;
  sunInt: number;
  hSky: number;
  hGround: number;
  hInt: number;
  night: number;
  exp: number;
}

const KEYS: Keyframe[] = [
  { h: 0,    sky: 0x091020, fog: 0x0d172c, sun: 0x7aa4eb, sunInt: 0.42, hSky: 0x1c315c, hGround: 0x0b0f1a, hInt: 0.34, night: 1.0,  exp: 0.96 },
  { h: 4.8,  sky: 0x141d38, fog: 0x202845, sun: 0x89aef0, sunInt: 0.46, hSky: 0x2d406b, hGround: 0x171822, hInt: 0.4,  night: 0.9,  exp: 0.97 },
  { h: 6.2,  sky: 0xf4a46e, fog: 0xefa774, sun: 0xffa75e, sunInt: 1.45, hSky: 0xffcb9c, hGround: 0x7c4f35, hInt: 0.68, night: 0.25, exp: 1.0 },
  { h: 9.0,  sky: 0x9cd8f7, fog: 0xcbe8f5, sun: 0xfff1cf, sunInt: 2.4,  hSky: 0x8cccf7, hGround: 0x8c684a, hInt: 0.86, night: 0.0,  exp: 1.05 },
  { h: 12.5, sky: 0x87ccf5, fog: 0xc6e6f7, sun: 0xfff6e0, sunInt: 2.65, hSky: 0x8fd2f7, hGround: 0x916e50, hInt: 0.88, night: 0.0,  exp: 1.06 },
  { h: 16.8, sky: 0xebbd7a, fog: 0xe6be82, sun: 0xffd188, sunInt: 2.15, hSky: 0x9cc7e8, hGround: 0x8a5d3d, hInt: 0.8,  night: 0.06, exp: 1.03 },
  { h: 18.1, sky: 0xd96e48, fog: 0xc96647, sun: 0xff934d, sunInt: 1.3,  hSky: 0x9e5f6e, hGround: 0x5c3426, hInt: 0.62, night: 0.55, exp: 0.98 },
  { h: 19.6, sky: 0x0f1830, fog: 0x13203b, sun: 0x7aa4eb, sunInt: 0.42, hSky: 0x1c315c, hGround: 0x0b0f1a, hInt: 0.34, night: 1.0,  exp: 0.96 },
  { h: 24,   sky: 0x091020, fog: 0x0d172c, sun: 0x7aa4eb, sunInt: 0.42, hSky: 0x1c315c, hGround: 0x0b0f1a, hInt: 0.34, night: 1.0,  exp: 0.96 },
];

const cA = new THREE.Color();
const cB = new THREE.Color();
const cCoolSun = new THREE.Color(0xcbd6e6);
const cFlashSky = new THREE.Color(0xdce8ff);
const cFlashFog = new THREE.Color(0xd6e4ff);
const cFlashSun = new THREE.Color(0xe8f2ff);
const lerpHex = (a: number, b: number, t: number) => cA.setHex(a).clone().lerp(cB.setHex(b), t);
const lerpNum = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth01 = (e0: number, e1: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - e0) / Math.max(1e-5, e1 - e0)));
  return t * t * (3 - 2 * t);
};
const hourDist = (a: number, b: number) => {
  const d = Math.abs(a - b) % 24;
  return d > 12 ? 24 - d : d;
};

function computeLightningFlash(dt: number): number {
  if (dt < 0 || dt > 0.28) return 0;
  // Duplo piscar agudo: primeiro flash [0..0.08], pausa curta [0.08..0.12], segundo flash [0.12..0.28]
  if (dt < 0.08) {
    if (dt < 0.02) return 0.95;
    return 0.95 * Math.pow(1 - (dt - 0.02) / 0.06, 1.5);
  }
  if (dt < 0.12) return 0;
  if (dt < 0.15) return 1.0;
  return Math.pow(1 - (dt - 0.15) / 0.13, 1.7);
}

export function computeDayState(worldTimeSec: number, weather?: WeatherState): DayState {
  const hour = (((START_HOUR + (worldTimeSec / DAY_CYCLE_SECONDS) * 24) % 24) + 24) % 24;
  const hh = Math.floor(hour);
  const mm = Math.floor((hour - hh) * 60);
  const clockText = `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;

  const phaseName =
    hour >= 5 && hour < 7 ? "Amanhecer"
    : hour >= 7 && hour < 12 ? "Manhã"
    : hour >= 12 && hour < 17 ? "Tarde"
    : hour >= 17 && hour < 19 ? "Entardecer"
    : hour >= 19 || hour < 4 ? "Noite"
    : "Madrugada";

  let k0 = KEYS[0];
  let k1 = KEYS[1];
  for (let i = 0; i < KEYS.length - 1; i++) {
    if (hour >= KEYS[i].h && hour <= KEYS[i + 1].h) {
      k0 = KEYS[i];
      k1 = KEYS[i + 1];
      break;
    }
  }
  const span = Math.max(0.001, k1.h - k0.h);
  const t = (hour - k0.h) / span;

  // Movimento contínuo de sol (05h45..18h45) e lua (18h45..05h45), com atenuação suave no horizonte
  const SUNRISE_H = 5.75;
  const SUNSET_H = 18.75;
  const isDay = hour >= SUNRISE_H && hour <= SUNSET_H;
  let sunX: number;
  let sunY: number;
  let sunZ: number;
  if (isDay) {
    const arc = (hour - SUNRISE_H) / (SUNSET_H - SUNRISE_H);
    sunX = Math.cos(arc * Math.PI) * -46;
    sunY = 10 + Math.sin(arc * Math.PI) * 44;
    sunZ = 18 + Math.sin(arc * Math.PI) * 8;
  } else {
    const nHour = hour >= SUNSET_H ? hour - SUNSET_H : hour + (24 - SUNSET_H);
    const mArc = nHour / (24 - (SUNSET_H - SUNRISE_H));
    sunX = Math.cos(mArc * Math.PI) * 34;
    sunY = 18 + Math.sin(mArc * Math.PI) * 28;
    sunZ = 16 + Math.sin(mArc * Math.PI) * 6;
  }

  const handoffDist = Math.min(hourDist(hour, SUNRISE_H), hourDist(hour, SUNSET_H));
  const horizonFade = smooth01(0, 0.85, handoffDist);

  const baseNightFactor = lerpNum(k0.night, k1.night, t);
  let nightFactor = baseNightFactor;
  const sunColor = lerpHex(k0.sun, k1.sun, t);
  let sunIntensity = lerpNum(k0.sunInt, k1.sunInt, t) * horizonFade;
  const hemiSky = lerpHex(k0.hSky, k1.hSky, t);
  const hemiGround = lerpHex(k0.hGround, k1.hGround, t);
  let hemiIntensity = lerpNum(k0.hInt, k1.hInt, t);
  const skyColor = lerpHex(k0.sky, k1.sky, t);
  const fogColor = lerpHex(k0.fog, k1.fog, t);
  let fogDensity = 0.0042 + baseNightFactor * 0.0014;
  let exposure = lerpNum(k0.exp, k1.exp, t);
  let lightningFlash = 0;
  let rainWetness = 0;
  let weatherIntensity = 0;

  if (weather) {
    weatherIntensity = Math.max(0, Math.min(1, weather.intensity));
    if (weather.kind === "rain" || weather.kind === "storm") {
      rainWetness = weatherIntensity;
    }
    if (weatherIntensity > 0.001) {
      const overcastSky = lerpHex(0x5c6878, 0x0b101d, baseNightFactor);
      const overcastFog = lerpHex(0x647080, 0x0e1424, baseNightFactor);

      // Escurece ainda mais durante temporais para clima dramático
      const stormExtra = Math.max(0, (weatherIntensity - 0.68) / 0.32);
      if (stormExtra > 0) {
        const stormSky = lerpHex(0x2e394a, 0x060a14, baseNightFactor);
        const stormFog = lerpHex(0x364254, 0x080d19, baseNightFactor);
        overcastSky.lerp(stormSky, stormExtra * 0.65);
        overcastFog.lerp(stormFog, stormExtra * 0.6);
      }

      const skyBlend = Math.min(0.92, weatherIntensity * 0.9);
      const fogBlend = Math.min(0.94, weatherIntensity * 0.94);
      skyColor.lerp(overcastSky, skyBlend);
      fogColor.lerp(overcastFog, fogBlend);
      hemiSky.lerp(overcastSky, weatherIntensity * 0.55);
      sunColor.lerp(cCoolSun, weatherIntensity * 0.5);

      sunIntensity *= 1 - weatherIntensity * 0.58;
      hemiIntensity *= 1 - weatherIntensity * 0.24;
      fogDensity += weatherIntensity * 0.0045;
      exposure -= weatherIntensity * 0.08;
      nightFactor = Math.min(1, nightFactor + weatherIntensity * 0.35);
    }

    if (weather.lightningAt > 0) {
      lightningFlash = computeLightningFlash(worldTimeSec - weather.lightningAt);
      if (lightningFlash > 0) {
        skyColor.lerp(cFlashSky, lightningFlash * 0.85);
        fogColor.lerp(cFlashFog, lightningFlash * 0.8);
        hemiSky.lerp(cFlashSky, lightningFlash * 0.65);
        sunColor.lerp(cFlashSun, lightningFlash * 0.75);
        hemiIntensity += lightningFlash * 1.45;
        sunIntensity += lightningFlash * 2.2;
        exposure += lightningFlash * 0.18;
      }
    }
  }

  const environmentIntensity =
    lerpNum(0.56, 0.16, nightFactor) * (1 - weatherIntensity * 0.35) + lightningFlash * 0.35;

  return {
    hour,
    clockText,
    phaseName,
    nightFactor,
    sunOffset: new THREE.Vector3(sunX, sunY, sunZ),
    sunColor,
    sunIntensity,
    hemiSky,
    hemiGround,
    hemiIntensity,
    skyColor,
    fogColor,
    fogDensity,
    exposure,
    lightningFlash,
    environmentIntensity,
    rainWetness,
  };
}
