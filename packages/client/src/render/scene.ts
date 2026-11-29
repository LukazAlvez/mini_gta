import * as THREE from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import {
  appearanceKey,
  clamp,
  CROP_DEFS,
  DEFAULT_APPEARANCE,
  elevationAt,
  getAllServicePoints,
  getInteriorLayout,
  lerp,
  rayCylinder3D,
  SANDBOX_CATALOG_MAP,
  terrainSlopeAt,
  vehicleCircles,
  wrapAngle,
  type ActiveJobState,
  type CharacterAppearance,
  type CityMap,
  type ContentRegistry,
  type FarmPlotNetState,
  type MissionState,
  type NetEntity,
  type SandboxObjectKind,
  type TuningFocusPreset,
  type VehicleDef,
  type WeatherState,
} from "@cc/shared";
import { buildInteriorMesh, type InteriorSceneHandle } from "./interiors";
import { AmbientWildlife } from "./wildlife";
import { SkySystem } from "./sky";
import {
  buildExteriorOficinaGate,
  buildTuningBayStudio,
  type ExteriorGarageGateHandle,
  type TuningBayStudioHandle,
} from "./tuningBay";
import { buildCityMeshes, type CityMeshes } from "./worldMesh";
import { createSandboxObjectMesh } from "./sandboxMesh";
import {
  applyGlbToVehicle,
  applySpriteStackToVehicle,
  applyVisualTuningToVehicle,
  buildVehicleMesh,
  disposeOwnedMaterials,
  getTuningVisualKey,
  setVehicleLightsNight,
  setVehicleWrecked,
  updateVehicleTuningAnim,
  VehicleGlbLibrary,
  VehicleStackLibrary,
  type VehicleVisual,
} from "./vehicles";
import { computeDayState } from "./dayNight";
import { updateCloudShadows } from "./cloudShadows";
import { Effects } from "./effects";
import { WeatherFx } from "./weatherFx";
import type { CharacterSpriteComposer } from "./characterComposer";
import { getHeadlightBeamTexture, getNameTagTexture } from "./textures";
import { StreetLightPool } from "./streetLightPool";
import {
  applyVoxelAppearance,
  buildVoxelCharacter,
  updateVoxelCharacterPose,
  type VoxelCharRig,
} from "./voxelCharacter";

const TiltShiftShader = {
  uniforms: {
    tDiffuse: { value: null },
    uResolution: { value: new THREE.Vector2(1280, 720) },
    uGta4: { value: 0 },
    uGtav: { value: 0 },
    uTime: { value: 0 },
    uTiltStrength: { value: 1 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform vec2 uResolution;
    uniform float uGta4;
    uniform float uGtav;
    uniform float uTime;
    uniform float uTiltStrength;
    varying vec2 vUv;
    void main() {
      float band = abs(vUv.y - 0.48);
      float blur = smoothstep(0.32, 0.62, band) * uTiltStrength;
      vec2 px = (1.2 * blur) / uResolution;
      vec4 col = texture2D(tDiffuse, vUv) * 0.4;
      col += texture2D(tDiffuse, vUv + vec2(px.x, 0.0)) * 0.15;
      col += texture2D(tDiffuse, vUv - vec2(px.x, 0.0)) * 0.15;
      col += texture2D(tDiffuse, vUv + vec2(0.0, px.y)) * 0.15;
      col += texture2D(tDiffuse, vUv - vec2(0.0, px.y)) * 0.15;
      float vig = smoothstep(0.40, 0.95, length(vUv - vec2(0.5)));
      col.rgb *= mix(1.0, 0.88, vig * 0.4);

      if (uGta4 > 0.001) {
        vec3 g = max(col.rgb, vec3(0.0));
        float lum = dot(g, vec3(0.2126, 0.7152, 0.0722));
        float peak = max(g.r, max(g.g, g.b));

        // Dessaturação realista estilo Liberty City mantendo cores fortes em luzes/sirenes HDR
        float desat = mix(0.54, 0.18, smoothstep(0.90, 1.85, peak));
        g = mix(g, vec3(lum), desat);

        // Split-toning GTA IV: sombras aço-frio e médios oliva-sépia urbano
        vec3 shadowTint = vec3(0.84, 0.90, 1.03);
        vec3 midTint = vec3(1.07, 0.99, 0.85);
        float toneMix = smoothstep(0.04, 0.48, lum);
        g *= mix(shadowTint * 0.86, midTint, toneMix);

        // Contraste dark realista (pretos profundos sem queimar highlights HDR)
        g = pow(max(g, vec3(0.0001)), vec3(1.14));
        g = max(g - 0.006, vec3(0.0)) * 1.08;

        // Vinheta cinematográfica + micro grão de película dinâmico
        float darkVig = smoothstep(0.32, 0.98, length(vUv - vec2(0.5)));
        g *= 1.0 - darkVig * 0.36;
        float grain = fract(sin(dot(gl_FragCoord.xy + vec2(uTime * 19.3, uTime * 37.1), vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
        g += grain * 0.020;

        col.rgb = mix(col.rgb, max(g, vec3(0.0)), uGta4);
      }

      if (uGtav > 0.001) {
        vec3 v5 = max(col.rgb, vec3(0.0));
        float lum5 = dot(v5, vec3(0.2126, 0.7152, 0.0722));

        // 1. Vibratilidade natural: realça tons ricos sem estourar superexposição
        v5 = mix(v5, mix(vec3(lum5), v5, 1.24), 0.76);

        // 2. Split-toning estilo Califórnia (Los Santos / ENB):
        // Luz solar dourada quente nos realces e médios, com contraste natural
        vec3 warmSun = vec3(1.08, 1.02, 0.93);
        vec3 coolBounce = vec3(0.97, 0.98, 1.02);
        float toneMix = smoothstep(0.06, 0.62, lum5);
        v5 *= mix(coolBounce, warmSun, toneMix);

        // 3. Tonemapping ACES Filmic cinematográfico
        float a = 2.51;
        float b = 0.03;
        float cc = 2.43;
        float d = 0.59;
        float e = 0.14;
        vec3 aces = clamp((v5 * (a * v5 + b)) / (v5 * (cc * v5 + d) + e), 0.0, 1.0);

        // 4. Contraste dinâmico ENB com suavização de pretos
        vec3 graded = pow(aces, vec3(1.04));
        graded = mix(graded, smoothstep(vec3(0.0), vec3(1.0), graded), 0.38);

        // 5. Vinheta óptica sutil de lente fotográfica
        float photoVig = smoothstep(0.38, 1.10, length(vUv - vec2(0.5)));
        graded *= 1.0 - photoVig * 0.16;

        col.rgb = mix(col.rgb, max(graded, vec3(0.0)), uGtav);
      }

      gl_FragColor = col;
    }
  `,
};

const _gta4SkyScratch = new THREE.Color();
const _gta4SunColor = new THREE.Color(0xd2cfc4);
const cDarkGtaNightSky = new THREE.Color(0x06080d);
const _gtavSunColor = new THREE.Color(0xffeed0);
const _gtavSkyDayColor = new THREE.Color(0x52a5e8);
const _gtavSkyNightColor = new THREE.Color(0x0a1020);

const HOSTILE_FALLBACK_APPEARANCE: CharacterAppearance = {
  ...DEFAULT_APPEARANCE,
  topStyle: "jaqueta",
  topColor: "#1f242d",
  topAccent: "#b91c1c",
  bottomStyle: "calca",
  bottomColor: "#18181b",
  shoeStyle: "bota",
  shoeColor: "#111111",
  accessory: "bandana",
  accessoryColor: "#b91c1c",
};

interface CharVisual {
  group: THREE.Group;
  rig: VoxelCharRig;
  hpBg: THREE.Mesh;
  hpFill: THREE.Mesh;
  tag: THREE.Sprite | null;
  shadow: THREE.Mesh;
  ring: THREE.Mesh | null;
  lastDead: boolean;
  deadRollSign: number;
  phaseOffset: number;
  recoil: number;
  meleeSwing: number;
  meleeDir: number;
  wasAirborne: boolean;
  peakAirY: number;
  isHostile: boolean;
  appearance: CharacterAppearance;
  appearanceKey: string;
}

function buildSkyEnvTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 64;
  const ctx = canvas.getContext("2d")!;
  const grad = ctx.createLinearGradient(0, 0, 0, 64);
  grad.addColorStop(0.0, "#5ba8e6");
  grad.addColorStop(0.38, "#9bd4f5");
  grad.addColorStop(0.49, "#ffe8c6");
  grad.addColorStop(0.52, "#9a6c4c");
  grad.addColorStop(1.0, "#32261e");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 64);

  const tex = new THREE.CanvasTexture(canvas);
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function getVehicleHeadlightAnchor(def: VehicleDef): { frontX: number; lampY: number; halfSep: number } {
  switch (def.model) {
    case "uno":
      return { frontX: def.length * 0.44, lampY: 0.56, halfSep: def.width * 0.27 };
    case "gol":
      return { frontX: def.length * 0.44, lampY: 0.48, halfSep: def.width * 0.27 };
    case "fusca":
      return { frontX: def.length * 0.38, lampY: 0.50, halfSep: def.width * 0.36 };
    case "chevette":
      return { frontX: def.length * 0.45, lampY: 0.48, halfSep: def.width * 0.28 };
    case "opala":
      return { frontX: def.length * 0.46, lampY: 0.50, halfSep: def.width * 0.30 };
    case "skyline":
      return { frontX: def.length * 0.46, lampY: 0.48, halfSep: def.width * 0.29 };
    case "viatura":
      return { frontX: def.length * 0.45, lampY: 0.56, halfSep: def.width * 0.30 };
    case "kombi":
      return { frontX: def.length * 0.47, lampY: 0.62, halfSep: def.width * 0.28 };
    case "caminhonete":
      return { frontX: def.length * 0.46, lampY: 0.66, halfSep: def.width * 0.31 };
    case "caminhao":
      return { frontX: def.length * 0.47, lampY: 0.72, halfSep: def.width * 0.34 };
    case "carreta":
      return { frontX: def.length * 0.47, lampY: 0.78, halfSep: def.width * 0.35 };
    case "trator":
      return { frontX: def.length * 0.43, lampY: 1.05, halfSep: def.width * 0.22 };
    case "guincho":
      return { frontX: def.length * 0.47, lampY: 0.7, halfSep: def.width * 0.34 };
    case "empilhadeira":
      return { frontX: def.length * 0.34, lampY: 1.08, halfSep: def.width * 0.28 };
    case "lancha":
      return { frontX: def.length * 0.46, lampY: 0.52, halfSep: 0 };
    case "moto":
      return { frontX: def.length * 0.31, lampY: 0.66, halfSep: 0 };
    default:
      return { frontX: def.length * 0.44, lampY: 0.50, halfSep: def.kind === "moto" ? 0 : def.width * 0.28 };
  }
}

function getVehicleRearLightAnchor(def: VehicleDef): { rearX: number; lampY: number; halfSep: number } {
  const isMoto = def.kind === "moto";
  const rearX = -def.length * (def.model === "caminhao" || def.model === "carreta" || def.model === "guincho" ? 0.47 : isMoto ? 0.38 : 0.46);
  const lampY =
    def.model === "caminhao" || def.model === "carreta"
      ? 0.78
      : def.model === "trator"
        ? 1.1
        : def.model === "empilhadeira"
          ? 0.85
          : def.model === "caminhonete" || def.model === "guincho"
            ? 0.68
            : isMoto
              ? 0.62
              : 0.62;
  const halfSep = isMoto ? 0 : def.width * 0.32;
  return { rearX, lampY, halfSep };
}

const towCableGeo = new THREE.CylinderGeometry(0.032, 0.032, 1, 6);
towCableGeo.rotateX(Math.PI / 2);
const towCableMat = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.4, metalness: 0.75 });

const tailLampGeo = new THREE.BoxGeometry(0.14, 0.14, 0.28);
const motoTailGeo = new THREE.BoxGeometry(0.12, 0.12, 0.22);
const revLampGeo = new THREE.BoxGeometry(0.12, 0.12, 0.2);
const tailBrakeMat = new THREE.MeshBasicMaterial({ color: 0xff2626 });
const tailRevMat = new THREE.MeshBasicMaterial({ color: 0xeef8ff });
const sirenLensGeo = new THREE.BoxGeometry(0.24, 0.16, 0.44);
const sirenRedOnMat = new THREE.MeshBasicMaterial({ color: 0xff2828 });
const sirenRedOffMat = new THREE.MeshStandardMaterial({ color: 0x6b1414, roughness: 0.3 });
const sirenBlueOnMat = new THREE.MeshBasicMaterial({ color: 0x3b82f6 });
const sirenBlueOffMat = new THREE.MeshStandardMaterial({ color: 0x162d5e, roughness: 0.3 });

const shadowGeo = new THREE.CircleGeometry(0.45, 16);
shadowGeo.rotateX(-Math.PI / 2);
const playerRingGeo = new THREE.RingGeometry(0.48, 0.62, 20);
playerRingGeo.rotateX(-Math.PI / 2);
const aimPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -1.0);
const beaconGeo = new THREE.CylinderGeometry(1.0, 1.0, 14, 16, 1, true);
beaconGeo.translate(0, 7, 0);
const ringGeo = new THREE.RingGeometry(1.4, 1.9, 24);
ringGeo.rotateX(-Math.PI / 2);

export interface TuningStudioState {
  active: boolean;
  vehicleId: number | null;
  focus: TuningFocusPreset;
  orbitOffsetYaw: number;
  zoomOffset: number;
}

export class WorldRenderer {
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private composer: EffectComposer;
  private bloomPass: UnrealBloomPass;
  private tiltPass: ShaderPass;
  private envRT: THREE.WebGLRenderTarget | null = null;
  private sun: THREE.DirectionalLight;
  private hemi: THREE.HemisphereLight;
  private fog: THREE.FogExp2;
  private streetLights: THREE.PointLight[] = [];
  private streetLightPool = new StreetLightPool(8);
  private headlight: THREE.SpotLight;
  private headlightTarget: THREE.Object3D;
  private headlightIntensity = 0;
  private rainWetnessSmooth = 0;
  private carBeamGeo: THREE.BufferGeometry;
  private motoBeamGeo: THREE.BufferGeometry;
  private headlightBeamMat: THREE.MeshBasicMaterial;
  private sirenLight: THREE.PointLight;
  private heliSpotLight: THREE.SpotLight;
  private heliSpotTarget: THREE.Object3D;
  private city: CityMeshes;
  readonly effects = new Effects();
  private weatherFx = new WeatherFx();
  private wildlife: AmbientWildlife;
  private sky: SkySystem;
  private onResizeBound = () => this.onResize();

  private chars = new Map<number, CharVisual>();
  private loots = new Map<number, THREE.Mesh>();
  private policeHelis = new Map<
    number,
    { group: THREE.Group; mainRotor: THREE.Mesh; tailRotor: THREE.Mesh; spot: THREE.Mesh }
  >();
  private aimLaser: THREE.Line;
  private vehicles = new Map<
    number,
    {
      vis: VehicleVisual;
      color: string;
      variant: number;
      ring: THREE.Mesh;
      headlightBeam: THREE.Group;
      brakeLights: THREE.Group | null;
      reverseLights: THREE.Group | null;
      sirenBar: { group: THREE.Group; redMesh: THREE.Mesh; blueMesh: THREE.Mesh } | null;
      towCable: THREE.Mesh | null;
      smokeCd: number;
      skidCd: number;
      wakeCd: number;
      lean: number;
      pitch: number;
      roll: number;
    }
  >();
  private beacons: { group: THREE.Group; mats: THREE.Material[] }[] = [];
  private lastBeaconKey = "";
  private vehicleGlbs = new VehicleGlbLibrary();
  private vehicleStacks = new VehicleStackLibrary();
  private shopMarkers: { group: THREE.Group; mats: THREE.Material[] }[] = [];
  private pingMarkers: { group: THREE.Group; mats: THREE.Material[] }[] = [];
  private lastPingKey = "";
  private sandboxProps = new Map<number, { kind: SandboxObjectKind; group: THREE.Group }>();
  private farmMeshes = new Map<string, { group: THREE.Group; key: string }>();
  private farmSpotPos = new Map<string, { x: number; y: number }>();
  private lastFarmKey = "";
  private activeInteriorId: string | null = null;
  private interiorHandle: InteriorSceneHandle | null = null;
  private exteriorOficinaGates: { x: number; y: number; gate: ExteriorGarageGateHandle; wasOpen: boolean }[] = [];
  private tuningStudio: TuningStudioState | null = null;
  private tuningBayHandle: TuningBayStudioHandle | null = null;
  private studioActive = false;
  private studioIntroTimer = 0;
  private studioCamPos = new THREE.Vector3(8, 2, 2);
  private studioCamLook = new THREE.Vector3(0, 0.5, 0);
  private studioCamInit = false;
  private buildPreviewGroup: THREE.Group | null = null;
  private buildPreviewKey = "";

  private raycaster = new THREE.Raycaster();
  private camFocus = new THREE.Vector3(290, 0, 260);
  private camLead = new THREE.Vector2(0, 0);
  private camZoom = 0;
  private camScale = 1;
  private inventoryInspect = false;
  private inspectBlend = 0;
  private dialogueCam: { px: number; py: number; nx: number; ny: number } | null = null;
  private lastDialogueCam: { px: number; py: number; nx: number; ny: number } | null = null;
  private dialogueBlend = 0;
  private wardrobeCamActive = false;
  private wardrobeBlend = 0;
  private wardrobeYaw = 0;
  private wardrobeCloseUp = false;
  private wardrobeCloseUpBlend = 0;
  private localAppearancePreview: CharacterAppearance | null = null;
  private shake = 0;
  private elapsed = 0;
  private gta4Filter = false;
  private gta4Blend = 0;
  private gtavFilter = false;
  private gtavBlend = 0;
  private cameraMode: "topdown" | "tps" = "topdown";
  private tpsBlend = 0;
  private tpsYaw = -Math.PI / 2;
  private tpsPitch = 0.22;
  private tpsAdsBlend = 0;
  private tpsIdleMouseTime = 99;
  private tpsAlignedOnce = false;
  private vehicleFirstPerson = false;
  private fpLookYawOffset = 0;
  private fpLookPitch = 0.02;
  private _fpEyeScratch = new THREE.Vector3();
  private currentCamHeading = -Math.PI / 2;
  private _camDirScratch = new THREE.Vector3();
  private _tpsCharPos = new THREE.Vector3();
  private _upVec = new THREE.Vector3(0, 1, 0);
  private _slopeNormal = new THREE.Vector3();
  private _slopeQuat = new THREE.Quaternion();
  private lastTpsAimTarget = new THREE.Vector3();
  private hasTpsAimTarget = false;
  private lastLocalAimPitch = 0;
  private _tpsMuzzleScratch = new THREE.Vector3();

  constructor(
    canvas: HTMLCanvasElement,
    private map: CityMap,
    private content: ContentRegistry,
    _composerLib?: CharacterSpriteComposer,
  ) {
    void _composerLib;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0xf2c57c);
    this.fog = new THREE.FogExp2(0xeec482, 0.0046);
    this.scene.fog = this.fog;

    // Reflexos de céu e solo via PMREM procedural (evita metais/vidros pretos e melhora PBR)
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    pmrem.compileEquirectangularShader();
    const skyEnvTex = buildSkyEnvTexture();
    this.envRT = pmrem.fromEquirectangular(skyEnvTex);
    skyEnvTex.dispose();
    pmrem.dispose();
    this.scene.environment = this.envRT.texture;
    this.scene.environmentIntensity = 0.56;

    this.camera = new THREE.PerspectiveCamera(36, window.innerWidth / window.innerHeight, 0.5, 220);

    // Luz solar quente + ambiente realista de ilha tropical
    this.hemi = new THREE.HemisphereLight(0x8fd2f7, 0x916e50, 0.88);
    this.scene.add(this.hemi);

    this.sun = new THREE.DirectionalLight(0xffe1a8, 2.5);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.camera.near = 5;
    this.sun.shadow.camera.far = 165;
    const d = 56;
    this.sun.shadow.camera.left = -d;
    this.sun.shadow.camera.right = d;
    this.sun.shadow.camera.top = d;
    this.sun.shadow.camera.bottom = -d;
    this.sun.shadow.bias = -0.0003;
    this.sun.shadow.normalBias = 0.04;
    this.scene.add(this.sun);
    this.scene.add(this.sun.target);

    for (let i = 0; i < this.streetLightPool.slotCount; i++) {
      const pl = new THREE.PointLight(0xffb454, 0, 24, 1.7);
      this.scene.add(pl);
      this.streetLights.push(pl);
    }

    this.headlight = new THREE.SpotLight(0xfff3d4, 0, 36, Math.PI / 4.2, 0.72, 1.4);
    this.headlightTarget = new THREE.Object3D();
    this.headlight.target = this.headlightTarget;
    this.scene.add(this.headlight);
    this.scene.add(this.headlightTarget);

    this.sirenLight = new THREE.PointLight(0xff2828, 0, 24, 1.5);
    this.scene.add(this.sirenLight);

    this.heliSpotLight = new THREE.SpotLight(0xe0f2fe, 0, 48, Math.PI / 7, 0.65, 1.1);
    this.heliSpotTarget = new THREE.Object3D();
    this.heliSpotLight.target = this.heliSpotTarget;
    this.scene.add(this.heliSpotLight, this.heliSpotTarget);

    this.scene.add(this.effects.group);
    this.effects.setGroundHeightFn(
      (x, z) => (this.activeInteriorId ? 0 : this.groundY(x, z)),
      (x, z) => (this.activeInteriorId ? { nx: 0, nz: 0 } : terrainSlopeAt(this.map, x, z)),
    );
    this.scene.add(this.weatherFx.group);

    this.carBeamGeo = new THREE.PlaneGeometry(11.5, 4.4);
    this.carBeamGeo.rotateX(-Math.PI / 2);
    this.carBeamGeo.translate(5.75, 0, 0);
    this.motoBeamGeo = new THREE.PlaneGeometry(9.5, 3.4);
    this.motoBeamGeo.rotateX(-Math.PI / 2);
    this.motoBeamGeo.translate(4.75, 0, 0);
    this.headlightBeamMat = new THREE.MeshBasicMaterial({
      map: getHeadlightBeamTexture(),
      color: 0xfff4d6,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    if (map.playerSpawns[0]) {
      const sx = map.playerSpawns[0].x;
      const sz = map.playerSpawns[0].y;
      this.camFocus.set(sx, this.groundY(sx, sz), sz);
    }
    this.city = buildCityMeshes(map);
    this.scene.add(this.city.group);
    this.wildlife = new AmbientWildlife(map);
    this.scene.add(this.wildlife.group);
    this.sky = new SkySystem();
    this.scene.add(this.sky.group);

    const laserGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(1, 0, 0),
    ]);
    const laserMat = new THREE.LineBasicMaterial({ color: 0xff2e2e, transparent: true, opacity: 0.52 });
    this.aimLaser = new THREE.Line(laserGeo, laserMat);
    this.aimLaser.visible = false;
    this.scene.add(this.aimLaser);

    for (const field of map.farmFields ?? []) {
      for (const spot of field.plots) {
        this.farmSpotPos.set(spot.id, { x: spot.x, y: spot.y });
      }
    }

    for (const sp of getAllServicePoints(map)) {
      const sg = new THREE.Group();
      sg.position.set(sp.x, this.groundY(sp.x, sp.y) + 0.05, sp.y);
      const colHex = new THREE.Color(sp.color);
      const rMat = new THREE.MeshBasicMaterial({
        color: colHex,
        transparent: true,
        opacity: 0.72,
        side: THREE.DoubleSide,
      });
      const bMat = new THREE.MeshBasicMaterial({
        color: colHex,
        transparent: true,
        opacity: 0.16,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const ring = new THREE.Mesh(ringGeo, rMat);
      ring.scale.setScalar(sp.id === "oficina" ? 1.55 : 1.05);
      const beam = new THREE.Mesh(beaconGeo, bMat);
      beam.scale.set(0.65, 0.45, 0.65);
      sg.add(ring, beam);
      this.scene.add(sg);
      this.shopMarkers.push({ group: sg, mats: [rMat, bMat] });

      if (sp.id === "oficina") {
        const gate = buildExteriorOficinaGate();
        const gz = sp.y - 2.6;
        gate.group.position.set(sp.x, this.groundY(sp.x, gz), gz);
        gate.group.rotation.y = Math.PI / 2;
        this.scene.add(gate.group);
        this.exteriorOficinaGates.push({ x: sp.x, y: sp.y, gate, wasOpen: false });
      }
    }

    // Pós-processamento HD-2D: Bloom sutil + Tilt-Shift leve nas bordas
    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloomPass = new UnrealBloomPass(new THREE.Vector2(window.innerWidth, window.innerHeight), 0.16, 0.4, 0.85);
    this.composer.addPass(this.bloomPass);
    this.tiltPass = new ShaderPass(TiltShiftShader);
    this.tiltPass.uniforms.uResolution.value.set(window.innerWidth, window.innerHeight);
    this.composer.addPass(this.tiltPass);
    this.composer.addPass(new OutputPass());

    this.vehicleStacks.onReady(() => {
      for (const rec of this.vehicles.values()) {
        if (rec.vis.usingGlb) continue;
        const hit = this.vehicleStacks.getFor(rec.vis.def);
        if (hit) applySpriteStackToVehicle(rec.vis, hit);
      }
    });
    void this.vehicleStacks.init(this.content.vehicles.values());

    this.vehicleGlbs.onReady(() => {
      for (const rec of this.vehicles.values()) {
        if (rec.vis.usingGlb) continue;
        const hit = this.vehicleGlbs.getFor(rec.vis.def);
        if (hit) applyGlbToVehicle(rec.vis, this.vehicleGlbs, hit.template, hit.cfg);
      }
    });
    void this.vehicleGlbs.init(this.content.vehicles.values());

    // Pré-compila todos os shaders da cena na inicialização para zero engasgo no primeiro tiro/explosão
    this.renderer.compile(this.scene, this.camera);

    window.addEventListener("resize", this.onResizeBound);
  }

  dispose() {
    window.removeEventListener("resize", this.onResizeBound);
    this.weatherFx.dispose();
    this.sky.dispose();
    this.envRT?.dispose();
    this.envRT = null;
    this.carBeamGeo.dispose();
    this.motoBeamGeo.dispose();
    this.headlightBeamMat.dispose();
    for (const sm of this.shopMarkers) {
      this.scene.remove(sm.group);
      sm.mats.forEach((m) => m.dispose());
    }
    this.shopMarkers.length = 0;
    for (const pm of this.pingMarkers) {
      this.scene.remove(pm.group);
      pm.mats.forEach((m) => m.dispose());
    }
    this.pingMarkers.length = 0;
    for (const fm of this.farmMeshes.values()) {
      this.scene.remove(fm.group);
    }
    this.farmMeshes.clear();
    if (this.interiorHandle) {
      this.scene.remove(this.interiorHandle.group);
      this.interiorHandle.dispose();
      this.interiorHandle = null;
    }
    if (this.tuningBayHandle) {
      this.scene.remove(this.tuningBayHandle.group);
      this.tuningBayHandle.dispose();
      this.tuningBayHandle = null;
    }
    for (const og of this.exteriorOficinaGates) {
      this.scene.remove(og.gate.group);
      og.gate.dispose();
    }
    this.exteriorOficinaGates.length = 0;
  }

  private onResize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.composer.setSize(w, h);
    this.tiltPass.uniforms.uResolution.value.set(w, h);
  }

  addShake(amount: number) {
    this.shake = Math.min(2.2, this.shake + amount);
  }

  triggerShotRecoil(shooterId: number, isMelee = false) {
    const vis = this.chars.get(shooterId);
    if (!vis) return;
    if (!isMelee) vis.recoil = 0.14;
    vis.meleeSwing = 1.0;
    vis.meleeDir = vis.meleeDir >= 0 ? -1 : 1;
  }

  private createCharVisual(e: NetEntity, isLocal: boolean): CharVisual {
    const c = e.character!;
    const hostile = e.ai?.kind === "hostile";
    const civilian = e.ai?.kind === "civilian";
    const isClerk = !!e.tags?.shopClerk;
    const appearance = c.appearance ?? (hostile ? HOSTILE_FALLBACK_APPEARANCE : DEFAULT_APPEARANCE);

    const group = new THREE.Group();
    const rig = buildVoxelCharacter(appearance, hostile);
    group.add(rig.root);

    const shadow = new THREE.Mesh(
      shadowGeo,
      new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.32, depthWrite: false }),
    );
    shadow.position.y = 0.06;
    group.add(shadow);

    let ring: THREE.Mesh | null = null;
    if (!hostile && !civilian && !isClerk) {
      ring = new THREE.Mesh(
        playerRingGeo,
        new THREE.MeshBasicMaterial({ color: c.color, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false }),
      );
      ring.position.y = 0.05;
      group.add(ring);
    }

    const hpBg = new THREE.Mesh(
      new THREE.PlaneGeometry(1.1, 0.14),
      new THREE.MeshBasicMaterial({ color: 0x111111, depthTest: false }),
    );
    hpBg.position.set(0, 1.98, 0);
    hpBg.renderOrder = 10;
    const hpFill = new THREE.Mesh(
      new THREE.PlaneGeometry(1.04, 0.09),
      new THREE.MeshBasicMaterial({ color: hostile ? 0xe74c3c : 0x2ecc71, depthTest: false }),
    );
    hpFill.position.set(0, 0, 0.01);
    hpFill.renderOrder = 11;
    hpBg.add(hpFill);
    hpBg.visible = false;
    group.add(hpBg);

    let tag: THREE.Sprite | null = null;
    if (!isLocal && !civilian) {
      const tagMat = new THREE.SpriteMaterial({
        map: getNameTagTexture(c.name, c.color, hostile),
        transparent: true,
        depthTest: false,
      });
      tag = new THREE.Sprite(tagMat);
      tag.scale.set(2.8, 0.52, 1);
      tag.position.set(0, 2.34, 0);
      tag.renderOrder = 12;
      group.add(tag);
    }

    this.scene.add(group);
    return {
      group,
      rig,
      hpBg,
      hpFill,
      tag,
      shadow,
      ring,
      lastDead: false,
      deadRollSign: e.id % 2 === 0 ? 1 : -1,
      phaseOffset: (e.id * 1.37) % (Math.PI * 2),
      recoil: 0,
      meleeSwing: 0,
      meleeDir: 1,
      wasAirborne: false,
      peakAirY: 0,
      isHostile: hostile,
      appearance,
      appearanceKey: appearanceKey(appearance),
    };
  }

  private getOrCreateVehicle(e: NetEntity) {
    const v = e.vehicle!;
    let rec = this.vehicles.get(e.id);
    if (rec) {
      if (rec.color === v.color && rec.variant === v.variant) return rec;
      this.scene.remove(rec.vis.group);
      if (rec.towCable) this.scene.remove(rec.towCable);
      disposeOwnedMaterials(rec.vis);
      (rec.ring.material as THREE.Material).dispose();
      this.vehicles.delete(e.id);
    }
    const def = this.content.vehicle(v.defId);
    const vis = buildVehicleMesh(def, v.color, v.variant);
    vis.group.rotation.order = "YZX";
    const glbHit = this.vehicleGlbs.getFor(def);
    if (glbHit) {
      applyGlbToVehicle(vis, this.vehicleGlbs, glbHit.template, glbHit.cfg);
    } else {
      const stackHit = this.vehicleStacks.getFor(def);
      if (stackHit) applySpriteStackToVehicle(vis, stackHit);
    }
    const ring = new THREE.Mesh(
      ringGeo,
      new THREE.MeshBasicMaterial({ color: 0xf9c80e, transparent: true, opacity: 0.7, side: THREE.DoubleSide }),
    );
    ring.position.y = 0.06;
    ring.visible = false;
    const isMoto = def.kind === "moto";
    const anchor = getVehicleHeadlightAnchor(def);
    const beamLen = isMoto ? 9.5 : 11.5;
    const slopeZ = -Math.atan2(anchor.lampY - 0.06, beamLen);
    const headlightBeam = new THREE.Group();
    if (anchor.halfSep > 0) {
      for (const side of [-1, 1] as const) {
        const beam = new THREE.Mesh(this.carBeamGeo, this.headlightBeamMat);
        beam.position.set(anchor.frontX - 0.06, anchor.lampY, side * anchor.halfSep);
        beam.rotation.z = slopeZ;
        headlightBeam.add(beam);
      }
    } else {
      const beam = new THREE.Mesh(this.motoBeamGeo, this.headlightBeamMat);
      beam.position.set(anchor.frontX - 0.04, anchor.lampY, 0);
      beam.rotation.z = slopeZ;
      headlightBeam.add(beam);
    }
    headlightBeam.visible = false;
    vis.group.add(ring, headlightBeam);

    // Luzes traseiras de freio e ré (apenas veículos terrestres)
    let brakeLights: THREE.Group | null = null;
    let reverseLights: THREE.Group | null = null;
    if (def.kind !== "boat") {
      const rear = getVehicleRearLightAnchor(def);
      brakeLights = new THREE.Group();
      reverseLights = new THREE.Group();
      if (rear.halfSep > 0) {
        for (const side of [-1, 1] as const) {
          const bMesh = new THREE.Mesh(tailLampGeo, tailBrakeMat);
          bMesh.position.set(rear.rearX, rear.lampY, side * rear.halfSep);
          brakeLights.add(bMesh);
          const rMesh = new THREE.Mesh(revLampGeo, tailRevMat);
          rMesh.position.set(rear.rearX, rear.lampY - 0.04, side * Math.max(0.18, rear.halfSep - 0.22));
          reverseLights.add(rMesh);
        }
      } else {
        const bMesh = new THREE.Mesh(motoTailGeo, tailBrakeMat);
        bMesh.position.set(rear.rearX, rear.lampY, 0);
        brakeLights.add(bMesh);
        const rMesh = new THREE.Mesh(revLampGeo, tailRevMat);
        rMesh.position.set(rear.rearX, rear.lampY - 0.1, 0);
        reverseLights.add(rMesh);
      }
      brakeLights.visible = false;
      reverseLights.visible = false;
      vis.group.add(brakeLights, reverseLights);
    }

    // Giroflex vermelho/azul no teto da Viatura PM
    let sirenBar: { group: THREE.Group; redMesh: THREE.Mesh; blueMesh: THREE.Mesh } | null = null;
    if (def.hasSiren) {
      const sGroup = new THREE.Group();
      sGroup.position.set(-0.08, def.height + 0.12, 0);
      const redMesh = new THREE.Mesh(sirenLensGeo, sirenRedOffMat);
      redMesh.position.set(0, 0, -0.28);
      const blueMesh = new THREE.Mesh(sirenLensGeo, sirenBlueOffMat);
      blueMesh.position.set(0, 0, 0.28);
      sGroup.add(redMesh, blueMesh);
      vis.group.add(sGroup);
      sirenBar = { group: sGroup, redMesh, blueMesh };
    }

    this.scene.add(vis.group);
    applyVisualTuningToVehicle(vis, v);
    rec = {
      vis,
      color: v.color,
      variant: v.variant,
      ring,
      headlightBeam,
      brakeLights,
      reverseLights,
      sirenBar,
      towCable: null,
      smokeCd: 0,
      skidCd: 0,
      wakeCd: 0,
      lean: 0,
      pitch: 0,
      roll: 0,
    };
    this.vehicles.set(e.id, rec);
    return rec;
  }

  private static plantStemGeo = new THREE.BoxGeometry(0.18, 0.55, 0.18);
  private static plantLeafGeo = new THREE.BoxGeometry(0.68, 0.16, 0.24);
  private static plantFruitGeo = new THREE.BoxGeometry(0.22, 0.22, 0.22);
  private static plantStemMat = new THREE.MeshStandardMaterial({ color: 0x22c55e, roughness: 0.78 });
  private static plantFruitMats = new Map<string, THREE.MeshStandardMaterial>();

  private syncFarmPlots(plots: FarmPlotNetState[]) {
    const key = plots.map((p) => `${p.id}:${p.cropId}:${p.stage}`).join("|");
    if (key === this.lastFarmKey) return;
    this.lastFarmKey = key;

    const activeIds = new Set<string>();
    for (const p of plots) {
      activeIds.add(p.id);
      const itemKey = `${p.cropId}:${p.stage}`;
      const existing = this.farmMeshes.get(p.id);
      if (existing && existing.key === itemKey) continue;
      if (existing) {
        this.scene.remove(existing.group);
        this.farmMeshes.delete(p.id);
      }

      const pos = this.farmSpotPos.get(p.id);
      if (!pos) continue;

      const g = new THREE.Group();
      const baseY = this.groundY(pos.x, pos.y) + 0.14;
      g.position.set(pos.x, baseY, pos.y);
      const crop = CROP_DEFS[p.cropId];
      const fColor = crop?.color ?? "#facc15";
      let fMat = WorldRenderer.plantFruitMats.get(fColor);
      if (!fMat) {
        fMat = new THREE.MeshStandardMaterial({
          color: new THREE.Color(fColor),
          emissive: new THREE.Color(fColor),
          emissiveIntensity: 0.22,
          roughness: 0.5,
        });
        WorldRenderer.plantFruitMats.set(fColor, fMat);
      }

      const plantScale = p.stage === 1 ? 0.5 : p.stage === 2 ? 0.85 : 1.15;
      for (const [ox, oz] of [
        [-0.45, -0.45],
        [0.45, -0.45],
        [-0.45, 0.45],
        [0.45, 0.45],
      ] as const) {
        const tuft = new THREE.Group();
        tuft.position.set(ox, 0, oz);
        tuft.scale.setScalar(plantScale);

        const stem = new THREE.Mesh(WorldRenderer.plantStemGeo, WorldRenderer.plantStemMat);
        stem.position.y = 0.27;
        tuft.add(stem);

        if (p.stage >= 2) {
          const leafA = new THREE.Mesh(WorldRenderer.plantLeafGeo, WorldRenderer.plantStemMat);
          leafA.position.y = 0.36;
          const leafB = new THREE.Mesh(WorldRenderer.plantLeafGeo, WorldRenderer.plantStemMat);
          leafB.position.y = 0.4;
          leafB.rotation.y = Math.PI / 2;
          tuft.add(leafA, leafB);
        }
        if (p.stage >= 3) {
          const fruit = new THREE.Mesh(WorldRenderer.plantFruitGeo, fMat);
          fruit.position.y = 0.62;
          tuft.add(fruit);
        }
        g.add(tuft);
      }

      this.scene.add(g);
      this.farmMeshes.set(p.id, { group: g, key: itemKey });
    }

    for (const [id, rec] of this.farmMeshes) {
      if (!activeIds.has(id)) {
        this.scene.remove(rec.group);
        this.farmMeshes.delete(id);
      }
    }
  }

  private syncBeacons(mission: MissionState, job: ActiveJobState | null = null) {
    const npcMarkKey = (mission.npcs ?? [])
      .filter((n) => n.hasAvailableMission || n.isCurrentObjective)
      .map((n) => `${n.id}:${n.isCurrentObjective ? 1 : 0}`)
      .join(",");
    const jobKey = job ? `J:${job.jobId}:${job.phase ?? "route"}:${job.stopIndex}:${Math.round(job.x)},${Math.round(job.y)}` : "J:none";
    const key = mission.active
      ? `A:${mission.active.id}:${mission.active.step}:${mission.active.marker?.x ?? ""},${mission.active.marker?.y ?? ""}|N:${npcMarkKey}|${jobKey}`
      : `V:${mission.available.map((m) => m.id).join(",")}|N:${npcMarkKey}|${jobKey}`;
    if (key === this.lastBeaconKey) return;
    this.lastBeaconKey = key;

    for (const b of this.beacons) {
      this.scene.remove(b.group);
      b.mats.forEach((m) => m.dispose());
    }
    this.beacons.length = 0;

    const addBeacon = (x: number, y: number, color: number, radiusScale: number) => {
      const g = new THREE.Group();
      g.position.set(x, this.groundY(x, y) + 0.05, y);
      const beamMat = new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0.28,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const beam = new THREE.Mesh(beaconGeo, beamMat);
      beam.scale.set(radiusScale, 1, radiusScale);
      const rMat = new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0.78,
        side: THREE.DoubleSide,
      });
      const ring = new THREE.Mesh(ringGeo, rMat);
      ring.scale.setScalar(radiusScale);
      g.add(beam, ring);
      this.scene.add(g);
      this.beacons.push({ group: g, mats: [beamMat, rMat] });
    };

    if (job) {
      addBeacon(job.x, job.y, 0x38bdf8, 1.3);
    }
    if (mission.active?.marker) {
      addBeacon(mission.active.marker.x, mission.active.marker.y, 0xf9c80e, 1.35);
    } else if (!mission.active) {
      for (const m of mission.available) {
        addBeacon(m.x, m.y, 0x2ecc71, 1.1);
      }
    }
    for (const npc of mission.npcs ?? []) {
      if (npc.isCurrentObjective) {
        const already =
          mission.active?.marker &&
          Math.hypot(mission.active.marker.x - npc.x, mission.active.marker.y - npc.y) < 1.5;
        if (!already) addBeacon(npc.x, npc.y, 0x38bdf8, 0.9);
      } else if (npc.hasAvailableMission && !mission.active) {
        const already = mission.available.some((m) => Math.hypot(m.x - npc.x, m.y - npc.y) < 1.5);
        if (!already) addBeacon(npc.x, npc.y, 0x2ecc71, 0.9);
      }
    }
  }

  setCooperativePings(pings: { x: number; y: number; color: string }[]) {
    const key = pings.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)},${p.color}`).join("|");
    if (key === this.lastPingKey) return;
    this.lastPingKey = key;
    for (const pm of this.pingMarkers) {
      this.scene.remove(pm.group);
      pm.mats.forEach((m) => m.dispose());
    }
    this.pingMarkers.length = 0;

    for (const p of pings) {
      const g = new THREE.Group();
      g.position.set(p.x, this.groundY(p.x, p.y) + 0.06, p.y);
      const col = new THREE.Color(p.color);
      const bMat = new THREE.MeshBasicMaterial({
        color: col,
        transparent: true,
        opacity: 0.24,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const rMat = new THREE.MeshBasicMaterial({
        color: col,
        transparent: true,
        opacity: 0.85,
        side: THREE.DoubleSide,
      });
      const beam = new THREE.Mesh(beaconGeo, bMat);
      beam.scale.set(0.55, 0.85, 0.55);
      const ring = new THREE.Mesh(ringGeo, rMat);
      ring.scale.setScalar(1.1);
      g.add(beam, ring);
      this.scene.add(g);
      this.pingMarkers.push({ group: g, mats: [bMat, rMat] });
    }
  }

  private groundY(wx: number, wz: number): number {
    return elevationAt(this.map, wx, wz);
  }

  hideTrashProp(propId: number) {
    this.city.hideTrashProp(propId);
  }

  render(
    dt: number,
    entities: NetEntity[],
    localEntityId: number | null,
    mission: MissionState,
    worldTime = 0,
    weather?: WeatherState,
    job: ActiveJobState | null = null,
    farmPlots: FarmPlotNetState[] = [],
  ): {
    thunderTriggered: boolean;
    localSkid: number;
    sirenSound: { active: boolean; dist: number };
    garageDoorTriggered: boolean;
    localJumped: boolean;
    localLandIntensity: number;
  } {
    this.elapsed += dt;
    this.city.update(worldTime);
    this.effects.update(dt);

    let localJumped = false;
    let localLandIntensity = 0;

    const seenChars = new Set<number>();
    const seenVehicles = new Set<number>();
    const seenLoots = new Set<number>();
    const seenHelis = new Set<number>();
    const entById = new Map<number, NetEntity>();
    for (const e of entities) entById.set(e.id, e);
    const localPre = localEntityId != null ? entById.get(localEntityId) : undefined;
    const localInteriorId = localPre?.character?.interiorId ?? null;
    const studioTargetId = this.tuningStudio?.active ? this.tuningStudio.vehicleId : null;
    const wantStudio = studioTargetId != null && !!entById.get(studioTargetId)?.vehicle;

    if (wantStudio !== this.studioActive) {
      this.studioActive = wantStudio;
      if (this.tuningBayHandle) {
        this.scene.remove(this.tuningBayHandle.group);
        this.tuningBayHandle.dispose();
        this.tuningBayHandle = null;
      }
      if (wantStudio) {
        this.tuningBayHandle = buildTuningBayStudio(this.content);
        this.scene.add(this.tuningBayHandle.group);
        this.tuningBayHandle.setDoorProgress(0);
        this.studioIntroTimer = 0;
        this.studioCamInit = false;
      }
    }

    if (localInteriorId !== this.activeInteriorId) {
      if (this.interiorHandle) {
        this.scene.remove(this.interiorHandle.group);
        this.interiorHandle.dispose();
        this.interiorHandle = null;
      }
      this.activeInteriorId = localInteriorId;
      if (localInteriorId) {
        this.interiorHandle = buildInteriorMesh(localInteriorId, this.content);
        this.scene.add(this.interiorHandle.group);
      }
    }
    const inInterior = !!localInteriorId;
    const inStudio = this.studioActive;
    const hideWorld = inInterior || inStudio;
    this.city.group.visible = !hideWorld;
    this.effects.group.visible = !hideWorld;
    this.weatherFx.group.visible = !hideWorld;
    for (const sm of this.shopMarkers) sm.group.visible = !hideWorld;
    for (const b of this.beacons) b.group.visible = !hideWorld;
    for (const pm of this.pingMarkers) pm.group.visible = !hideWorld;
    for (const sp of this.sandboxProps.values()) sp.group.visible = !hideWorld;
    for (const fm of this.farmMeshes.values()) fm.group.visible = !hideWorld;
    for (const og of this.exteriorOficinaGates) og.gate.group.visible = !hideWorld;

    if (this.interiorHandle && !inStudio) {
      this.interiorHandle.update(this.elapsed, dt);
    }
    if (this.tuningBayHandle && inStudio) {
      this.studioIntroTimer += dt;
      const doorP = clamp((this.studioIntroTimer - 0.04) / 0.88, 0, 1);
      this.tuningBayHandle.setDoorProgress(doorP);
      this.tuningBayHandle.update(this.elapsed, dt);
    }

    let garageDoorTriggered = false;
    if (!hideWorld && localPre) {
      const lx = localPre.t.x;
      const ly = localPre.t.y;
      for (const og of this.exteriorOficinaGates) {
        const d = Math.hypot(lx - og.x, ly - og.y);
        const wantOpen = d <= 13.5;
        if (wantOpen && !og.wasOpen) garageDoorTriggered = true;
        og.wasOpen = wantOpen;
        const targetP = wantOpen ? 1 : 0;
        const nextP = og.gate.openProgress + (targetP - og.gate.openProgress) * (1 - Math.exp(-6.5 * dt));
        og.gate.setOpenProgress(Math.abs(targetP - nextP) < 0.01 ? targetP : nextP);
      }
    }

    const localVehicleId = localPre?.character?.vehicleId ?? null;
    let localSkid = 0;

    // Drops de loot no chão (dinheiro, caixas de munição, medkits, coletes)
    for (const e of entities) {
      if (e.kind !== "prop" || !e.tags.loot) continue;
      seenLoots.add(e.id);
      let mesh = this.loots.get(e.id);
      if (!mesh) {
        const kind = String(e.tags.itemKind ?? "");
        const col =
          kind === "money" ? 0x22c55e
          : kind === "medkit" ? 0xef4444
          : kind === "armor_plate" ? 0x3b82f6
          : 0xf59e0b;
        const geo = kind === "money" ? new THREE.CylinderGeometry(0.24, 0.24, 0.08, 12) : new THREE.BoxGeometry(0.38, 0.28, 0.38);
        const mat = new THREE.MeshStandardMaterial({
          color: col,
          emissive: col,
          emissiveIntensity: 0.35,
          roughness: 0.4,
        });
        mesh = new THREE.Mesh(geo, mat);
        mesh.castShadow = true;
        this.scene.add(mesh);
        this.loots.set(e.id, mesh);
      }
      const gy = this.groundY(e.t.x, e.t.y);
      mesh.visible = !hideWorld;
      mesh.position.set(e.t.x, gy + 0.32 + Math.sin(this.elapsed * 3.5 + e.id) * 0.08, e.t.y);
      mesh.rotation.y = this.elapsed * 2.1 + e.id;
    }

    // Helicóptero da PM (5★) com holofote compartilhado (evita recompilar shaders)
    this.heliSpotLight.intensity = 0;
    for (const e of entities) {
      if (e.kind !== "prop" || !e.tags.policeHeli) continue;
      seenHelis.add(e.id);
      let heli = this.policeHelis.get(e.id);
      if (hideWorld && heli) {
        heli.group.visible = false;
        heli.spot.visible = false;
        continue;
      }
      if (!heli) {
        const g = new THREE.Group();
        const bodyMat = new THREE.MeshStandardMaterial({ color: 0x1e3a8a, roughness: 0.45, metalness: 0.2 });
        const stripeMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.5 });
        const glassMat = new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.15, metalness: 0.4 });
        const darkMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.7 });

        const hull = new THREE.Mesh(new THREE.BoxGeometry(2.6, 1.15, 1.25), bodyMat);
        hull.castShadow = true;
        const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.9, 1.15), glassMat);
        cabin.position.set(1.1, -0.05, 0);
        const stripe = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.22, 1.3), stripeMat);
        stripe.position.set(-0.1, -0.1, 0);
        const tail = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.35, 0.35), bodyMat);
        tail.position.set(-2.3, 0.15, 0);
        const skidL = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.1, 0.12), darkMat);
        skidL.position.set(0.1, -0.82, 0.58);
        const skidR = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.1, 0.12), darkMat);
        skidR.position.set(0.1, -0.82, -0.58);

        const mainRotor = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.06, 0.28), darkMat);
        mainRotor.position.set(0, 0.78, 0);
        const tailRotor = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.1, 0.14), darkMat);
        tailRotor.position.set(-3.4, 0.2, 0.22);

        g.add(hull, cabin, stripe, tail, skidL, skidR, mainRotor, tailRotor);
        this.scene.add(g);

        const spotMat = new THREE.MeshBasicMaterial({
          color: 0xe0f2fe,
          transparent: true,
          opacity: 0.28,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        });
        const spot = new THREE.Mesh(new THREE.CircleGeometry(3.2, 20), spotMat);
        spot.rotation.x = -Math.PI / 2;
        this.scene.add(spot);

        heli = { group: g, mainRotor, tailRotor, spot };
        this.policeHelis.set(e.id, heli);
      }

      heli.group.visible = !hideWorld;
      heli.spot.visible = !hideWorld;
      const gy = this.groundY(e.t.x, e.t.y);
      const hoverY = gy + 14.5 + Math.sin(this.elapsed * 3.1) * 0.28;
      heli.group.position.set(e.t.x, hoverY, e.t.y);
      heli.group.rotation.y = -e.t.rot;
      heli.group.rotation.z = -0.14; // inclinação para a frente em voo
      heli.mainRotor.rotation.y += dt * 26;
      heli.tailRotor.rotation.x += dt * 32;

      const tx = Number(e.tags.targetX ?? e.t.x);
      const tz = Number(e.tags.targetY ?? e.t.y);
      const tgy = this.groundY(tx, tz);
      heli.spot.position.set(tx, tgy + 0.09, tz);
      if (!hideWorld) {
        this.heliSpotLight.intensity = 22;
        this.heliSpotLight.position.set(e.t.x, hoverY - 0.6, e.t.y);
        this.heliSpotTarget.position.set(tx, tgy, tz);
        this.heliSpotTarget.updateMatrixWorld();
      }
    }
    let nearestSirenDistSq = Infinity;
    let nearestSirenX = 0;
    let nearestSirenZ = 0;
    let nearestSirenY = 1.6;
    const sirenFlashRed = Math.floor(this.elapsed * 9) % 2 === 0;

    // 1. Atualiza veículos primeiro (personagens em moto/lancha/caçamba usam posição do veículo)
    for (const e of entities) {
      if (!e.vehicle) continue;
      seenVehicles.add(e.id);
      const rec = this.getOrCreateVehicle(e);
      const isStudioTarget = inStudio && e.id === studioTargetId;
      rec.vis.group.visible = inStudio ? isStudioTarget : !inInterior;
      if (inStudio ? !isStudioTarget : inInterior) {
        if (rec.towCable) rec.towCable.visible = false;
        continue;
      }
      if (!isStudioTarget) {
        const vdx = e.t.x - this.camFocus.x;
        const vdz = e.t.y - this.camFocus.z;
        if (vdx * vdx + vdz * vdz > 135 * 135) {
          rec.vis.group.visible = false;
          if (rec.towCable) rec.towCable.visible = false;
          continue;
        }
      }

      if (isStudioTarget) {
        const prevKey = rec.vis.appliedTuningKey;
        rec.vis.group.position.set(0, 0.04, 0);
        rec.vis.group.rotation.set(0, 0, 0);
        rec.vis.modelRoot.rotation.set(0, 0, 0);
        rec.pitch = 0;
        rec.roll = 0;
        setVehicleWrecked(rec.vis, e.vehicle.wrecked);
        applyVisualTuningToVehicle(rec.vis, e.vehicle);
        updateVehicleTuningAnim(rec.vis, dt);
        this.tuningBayHandle?.setNeonPreview(e.vehicle.tuning?.neonColor ?? null);
        if (prevKey !== undefined && rec.vis.appliedTuningKey !== prevKey) {
          this.tuningBayHandle?.triggerCelebrate();
        }
        if (rec.vis.wheels && rec.vis.wheels.length > 0) {
          const studioSteer = this.tuningStudio?.focus === "wheels" ? 0.34 : this.tuningStudio?.focus === "overview" ? 0.22 : 0;
          const steerLerp = 1 - Math.exp(-8 * dt);
          for (const w of rec.vis.wheels) {
            if (w.steerable) {
              const tgt = w.rearSteer ? -studioSteer : studioSteer;
              w.steerPivot.rotation.y += (tgt - w.steerPivot.rotation.y) * steerLerp;
            }
          }
        }
        rec.ring.visible = false;
        rec.headlightBeam.visible = false;
        if (rec.brakeLights) rec.brakeLights.visible = false;
        if (rec.reverseLights) rec.reverseLights.visible = false;
        if (rec.towCable) rec.towCable.visible = false;
        continue;
      }

      applyVisualTuningToVehicle(rec.vis, e.vehicle);
      updateVehicleTuningAnim(rec.vis, dt);
      const isBoat = rec.vis.kind === "boat";
      const boatWave = isBoat ? Math.sin(this.elapsed * 2.6 + e.id * 1.5) * 0.038 + Math.cos(this.elapsed * 1.4 + e.id * 0.7) * 0.022 : 0;
      let vehY = 0.03 + (e.vehicle.airY ?? 0);
      const sinkT = !isBoat ? (e.vehicle.sinking ?? 0) : 0;
      if (isBoat) {
        // Barco flutuando exatamente no nível da água com ondulação suave de maré
        vehY = 0.03 + boatWave + (e.vehicle.airY ?? 0);
        rec.pitch = 0;
        rec.roll = 0;
        rec.vis.group.position.set(e.t.x, vehY, e.t.y);
        rec.vis.group.rotation.set(0, -e.t.rot, 0);
      } else {
        const halfL = Math.max(0.9, rec.vis.def.length * 0.42);
        const halfW = Math.max(0.5, rec.vis.def.width * 0.42);
        const cR = Math.cos(e.t.rot);
        const sR = Math.sin(e.t.rot);
        const hF = this.groundY(e.t.x + cR * halfL, e.t.y + sR * halfL);
        const hB = this.groundY(e.t.x - cR * halfL, e.t.y - sR * halfL);
        const hR = this.groundY(e.t.x - sR * halfW, e.t.y + cR * halfW);
        const hL = this.groundY(e.t.x + sR * halfW, e.t.y - cR * halfW);
        const hC = this.groundY(e.t.x, e.t.y);
        const sinkDepth = sinkT > 0 ? Math.min(2.5, sinkT * 0.85) : 0;
        const sinkPitch = sinkT > 0 ? -Math.min(0.38, sinkT * 0.22) : 0;
        vehY = Math.max(hC, (hF + hB + hR + hL) * 0.25) + (e.vehicle.airY ?? 0) - sinkDepth;
        const targetPitchZ = clamp(Math.atan2(hF - hB, 2 * halfL) + (e.vehicle.airPitch ?? 0) + sinkPitch, -0.65, 0.55);
        const targetRollX = clamp(-Math.atan2(hR - hL, 2 * halfW), -0.35, 0.35);
        const kSlope = 1 - Math.exp(-16 * dt);
        rec.pitch += (targetPitchZ - rec.pitch) * kSlope;
        rec.roll += (targetRollX - rec.roll) * kSlope;
        rec.vis.group.position.set(e.t.x, vehY, e.t.y);
        rec.vis.group.rotation.set(rec.roll, -e.t.rot, rec.pitch);
        if (sinkT > 0 && sinkT < 2.6 && Math.random() < 0.3) {
          this.effects.addWaterWake(e.t.x, e.t.y, e.t.rot, 4);
        }
      }
      setVehicleWrecked(rec.vis, e.vehicle.wrecked);

      // Inclinação visual em curvas (moto inclina para dentro, carro/lancha balança na suspensão/onda)
      const absSpeed = Math.abs(e.vehicle.speed);
      const speedRatio = clamp(absSpeed / Math.max(1, rec.vis.def.maxSpeed * 0.6), 0, 1);
      const targetLean = e.vehicle.wrecked
        ? 0
        : rec.vis.kind === "moto"
          ? clamp(e.vehicle.steer * speedRatio * 0.28, -0.32, 0.32)
          : clamp(-e.vehicle.steer * speedRatio * (isBoat ? 0.14 : 0.055), -0.16, 0.16);
      rec.lean += (targetLean - rec.lean) * (1 - Math.exp(-10 * dt));
      rec.vis.modelRoot.rotation.x = rec.lean;
      if (rec.vis.wheels && rec.vis.wheels.length > 0) {
        const steerTarget = e.vehicle.wrecked ? 0 : -clamp(e.vehicle.steer, -1, 1) * 0.42;
        const steerLerp = 1 - Math.exp(-14 * dt);
        const spinDelta = e.vehicle.wrecked ? 0 : e.vehicle.speed * dt;
        for (const w of rec.vis.wheels) {
          if (w.steerable) {
            const target = w.rearSteer ? -steerTarget : steerTarget;
            w.steerPivot.rotation.y += (target - w.steerPivot.rotation.y) * steerLerp;
          }
          if (spinDelta !== 0) {
            w.spinGroup.rotation.z -= spinDelta / Math.max(0.1, w.radius);
          }
        }
      }
      if (rec.vis.cockpit?.updateCockpit) {
        const speedKmh = absSpeed * 3.6;
        const maxSpd = Math.max(1, rec.vis.def.maxSpeed);
        const rpmRatio = clamp(absSpeed / maxSpd, 0.12, 1);
        const gear =
          e.vehicle.speed < -0.5
            ? "R"
            : absSpeed < 0.5
              ? "N"
              : String(Math.min(6, Math.max(1, Math.ceil((absSpeed / maxSpd) * 6))));
        rec.vis.cockpit.updateCockpit(e.vehicle.steer, speedKmh, gear, rpmRatio, e.vehicle.wrecked);
      }
      if (rec.vis.trailerPivot) {
        const ta = e.vehicle.trailerAngle ?? e.t.rot;
        rec.vis.trailerPivot.rotation.y = -wrapAngle(ta - e.t.rot);
      }
      if (rec.vis.trailerWheels && !e.vehicle.wrecked) {
        const sd = e.vehicle.speed * dt;
        if (sd !== 0) {
          for (const tw of rec.vis.trailerWheels) {
            tw.spinGroup.rotation.z -= sd / Math.max(0.1, tw.radius);
          }
        }
      }
      if (rec.vis.forkCarriage) {
        const targetY = 0.1 + (e.vehicle.forkHeight ?? 0.08) * 1.75;
        rec.vis.forkCarriage.position.y += (targetY - rec.vis.forkCarriage.position.y) * (1 - Math.exp(-12 * dt));
      }
      if (rec.vis.amberBar) {
        const amberOn =
          !e.vehicle.wrecked &&
          (!!e.vehicle.amberLights ||
            e.vehicle.towedVehicleId != null ||
            (rec.vis.def.model === "empilhadeira" && (absSpeed > 0.3 || e.vehicle.forkCargoId != null)));
        const pulse = Math.floor(this.elapsed * 7) % 2 === 0;
        const lm = rec.vis.amberBar.leftMesh.material as THREE.MeshStandardMaterial;
        const rm = rec.vis.amberBar.rightMesh.material as THREE.MeshStandardMaterial;
        if (rec.vis.amberBar.leftMesh === rec.vis.amberBar.rightMesh) {
          lm.emissiveIntensity = amberOn ? (pulse ? 1.8 : 0.25) : 0.15;
        } else {
          lm.emissiveIntensity = amberOn ? (pulse ? 1.8 : 0.2) : 0.15;
          rm.emissiveIntensity = amberOn ? (pulse ? 0.2 : 1.8) : 0.15;
        }
      }
      if (rec.vis.towBoomTip && e.vehicle.towedVehicleId != null) {
        const towedEnt = entById.get(e.vehicle.towedVehicleId);
        const towedRec = this.vehicles.get(e.vehicle.towedVehicleId);
        if (towedEnt?.vehicle && towedRec) {
          if (!rec.towCable) {
            rec.towCable = new THREE.Mesh(towCableGeo, towCableMat);
            this.scene.add(rec.towCable);
          }
          rec.vis.group.updateMatrixWorld();
          const tip = rec.vis.towBoomTip.clone().applyMatrix4(rec.vis.modelRoot.matrixWorld);
          const tDef = towedRec.vis.def;
          const fx = towedEnt.t.x + Math.cos(towedEnt.t.rot) * (tDef.length * 0.42);
          const fz = towedEnt.t.y + Math.sin(towedEnt.t.rot) * (tDef.length * 0.42);
          const fy = towedRec.vis.group.position.y + 0.42;
          const dist = Math.hypot(fx - tip.x, fy - tip.y, fz - tip.z);
          rec.towCable.visible = dist > 0.05;
          if (rec.towCable.visible) {
            rec.towCable.position.set((tip.x + fx) * 0.5, (tip.y + fy) * 0.5, (tip.z + fz) * 0.5);
            rec.towCable.scale.set(1, 1, dist);
            rec.towCable.lookAt(fx, fy, fz);
          }
        } else if (rec.towCable) {
          rec.towCable.visible = false;
        }
      } else if (rec.towCable) {
        rec.towCable.visible = false;
      }
      if (isBoat) {
        rec.vis.modelRoot.rotation.z = e.vehicle.wrecked
          ? 0
          : clamp(-speedRatio * 0.05 + Math.cos(this.elapsed * 2.1 + e.id) * 0.025, -0.09, 0.09);
      }

      rec.ring.visible = (!!e.tags.mission || !!e.tags.jobVehicle) && !e.vehicle.wrecked;
      if (rec.ring.visible) {
        const pulse = 1 + Math.sin(this.elapsed * 5) * 0.12;
        rec.ring.scale.setScalar(pulse);
      }
      rec.headlightBeam.visible =
        this.headlightBeamMat.opacity > 0.02 && !e.vehicle.wrecked && sinkT <= 0 && e.vehicle.seats[0] != null;

      if (rec.brakeLights) {
        rec.brakeLights.visible = !e.vehicle.wrecked && sinkT <= 0 && !!e.vehicle.braking;
      }
      if (rec.reverseLights) {
        rec.reverseLights.visible = !e.vehicle.wrecked && sinkT <= 0 && !!e.vehicle.reversing;
      }

      // Giroflex da Viatura PM
      if (rec.sirenBar) {
        const sirenOn = !!e.vehicle.siren && !e.vehicle.wrecked;
        if (sirenOn) {
          rec.sirenBar.redMesh.material = sirenFlashRed ? sirenRedOnMat : sirenRedOffMat;
          rec.sirenBar.blueMesh.material = sirenFlashRed ? sirenBlueOffMat : sirenBlueOnMat;
          const dSq = (e.t.x - this.camFocus.x) ** 2 + (e.t.y - this.camFocus.z) ** 2;
          if (dSq < nearestSirenDistSq) {
            nearestSirenDistSq = dSq;
            nearestSirenX = e.t.x;
            nearestSirenZ = e.t.y;
            nearestSirenY = rec.vis.group.position.y + rec.vis.def.height + 0.55;
          }
        } else {
          rec.sirenBar.redMesh.material = sirenRedOffMat;
          rec.sirenBar.blueMesh.material = sirenBlueOffMat;
        }
      }

      // Derrapagem / fumaça de pneu (terrestres) e esteira de espuma na água (lanchas)
      if (!e.vehicle.wrecked) {
        if (isBoat) {
          if (absSpeed > 2.2) {
            rec.wakeCd -= dt;
            if (rec.wakeCd <= 0) {
              rec.wakeCd = absSpeed > 12 ? 0.045 : 0.075;
              this.effects.addWaterWake(e.t.x, e.t.y, e.t.rot, absSpeed);
            }
          }
        } else {
          const latSpeed = Math.abs(-Math.sin(e.t.rot) * e.vel.x + Math.cos(e.t.rot) * e.vel.y);
          const brakingSlide = !!e.vehicle.braking && absSpeed > 6.5;
          const cornerSlide = absSpeed > 8 && (latSpeed > 2.4 || Math.abs(e.vehicle.steer) > 0.72);
          if (brakingSlide || cornerSlide) {
            const strength = clamp(Math.max(latSpeed / 6, brakingSlide ? absSpeed / 16 : 0.45), 0.3, 1);
            if (e.id === localVehicleId) {
              localSkid = Math.max(localSkid, strength);
            }
            rec.skidCd -= dt;
            if (rec.skidCd <= 0) {
              rec.skidCd = 0.042;
              const axleOff = rec.vis.def.length * 0.3;
              const sx = e.t.x - Math.cos(e.t.rot) * axleOff;
              const sy = e.t.y - Math.sin(e.t.rot) * axleOff;
              const trackW = rec.vis.kind === "moto" ? 0.24 : rec.vis.def.width * 0.68;
              this.effects.addSkidmark(sx, sy, e.t.rot, trackW, strength);
              if (Math.random() < 0.75) this.effects.addTireSmoke(sx, sy, strength);
            }
          }
          if (e.vehicle.boosting) {
            this.effects.addNitroFlame(e.t.x, e.t.y, e.t.rot, rec.vis.def.length);
          }
          if ((e.vehicle.flatTires ?? 0) > 0 && absSpeed > 3.5 && Math.random() < 0.45) {
            this.effects.addTireSparks(e.t.x, e.t.y);
          }
        }
      }

      // Fumaça / fogo em veículos avariados
      const hpRatio = e.health ? e.health.hp / e.health.max : 1;
      const burning = e.vehicle.burning > 0;
      if (!e.vehicle.wrecked && (burning || hpRatio < 0.45)) {
        rec.smokeCd -= dt;
        if (rec.smokeCd <= 0) {
          rec.smokeCd = burning ? 0.06 : 0.16;
          this.effects.addSmoke(e.t.x, e.t.y, burning);
        }
      }
    }

    // 1.5. Atualiza objetos 3D colocados no Modo Construtor Sandbox
    const seenProps = new Set<number>();
    for (const e of entities) {
      if (e.kind !== "prop" || !e.tags.sandboxKind) continue;
      seenProps.add(e.id);
      const sKind = String(e.tags.sandboxKind) as SandboxObjectKind;
      let rec = this.sandboxProps.get(e.id);
      if (!rec || rec.kind !== sKind) {
        if (rec) this.scene.remove(rec.group);
        const group = createSandboxObjectMesh(sKind, false);
        this.scene.add(group);
        rec = { kind: sKind, group };
        this.sandboxProps.set(e.id, rec);
      }
      rec.group.visible = !hideWorld;
      rec.group.position.set(e.t.x, this.groundY(e.t.x, e.t.y) + Number(e.tags.liftY ?? 0), e.t.y);
      rec.group.rotation.set(0, -e.t.rot, 0);
    }
    for (const [id, rec] of this.sandboxProps) {
      if (!seenProps.has(id)) {
        this.scene.remove(rec.group);
        this.sandboxProps.delete(id);
      }
    }

    // 2. Atualiza personagens 3D em Voxel
    for (const e of entities) {
      if (!e.character) continue;
      seenChars.add(e.id);
      const c = e.character;
      let vis = this.chars.get(e.id);
      if (!vis) {
        vis = this.createCharVisual(e, e.id === localEntityId);
        this.chars.set(e.id, vis);
      } else if (!vis.isHostile || c.appearance) {
        const nextApp =
          e.id === localEntityId && this.localAppearancePreview
            ? this.localAppearancePreview
            : (c.appearance ?? DEFAULT_APPEARANCE);
        const nextKey = appearanceKey(nextApp);
        if (nextKey !== vis.appearanceKey) {
          applyVoxelAppearance(vis.rig, nextApp);
          vis.appearance = nextApp;
          vis.appearanceKey = nextKey;
        }
      }

      if (inStudio || (c.interiorId ?? null) !== localInteriorId) {
        vis.group.visible = false;
        continue;
      }
      if (e.id !== localEntityId) {
        const cdx = e.t.x - this.camFocus.x;
        const cdz = e.t.y - this.camFocus.z;
        if (cdx * cdx + cdz * cdz > 110 * 110) {
          vis.group.visible = false;
          continue;
        }
      }

      const v = c.vehicleId != null ? entById.get(c.vehicleId) : undefined;
      let inMoto = false;
      let openPassengerCanAim = false;
      let faceAngle = c.aim;
      const dead = !!e.health?.dead;
      const isSwimming = !inInterior && !v?.vehicle && !!c.swimming;
      const rawAirY = c.airY ?? 0;
      const airY = !dead && !v?.vehicle && !isSwimming ? rawAirY : 0;

      if (v?.vehicle) {
        vis.rig.root.position.y = 0;
        const def = this.content.vehicle(v.vehicle.defId);
        const inPickupBed = def.id === "caminhonete" && c.seat >= 2;
        const openCabModel = def.model === "trator" || def.model === "empilhadeira";
        const vRec = this.vehicles.get(v.id);
        const hasCockpit = !!vRec?.vis.cockpit;
        if (def.kind === "car" && !inPickupBed && !openCabModel && !hasCockpit) {
          vis.group.visible = false;
          vis.wasAirborne = false;
          vis.peakAirY = 0;
          continue;
        }
        if (hasCockpit && def.kind === "car") {
          // Personagem visível dentro de carro com cockpit (GT-86)
          vis.group.visible = true;
          const vRot = wrapAngle(v.t.rot);
          const cockpit = vRec!.vis.cockpit!;
          const eyeLocal =
            c.seat === 1 && cockpit.passengerEyeLocal
              ? cockpit.passengerEyeLocal
              : c.seat === 2 && cockpit.rearLeftEyeLocal
                ? cockpit.rearLeftEyeLocal
                : c.seat === 3 && cockpit.rearRightEyeLocal
                  ? cockpit.rearRightEyeLocal
                  : cockpit.seatEyeLocal;
          vRec!.vis.group.updateMatrixWorld(true);
          // Converte a posição do olho no cockpit para mundo e desce ~1.18m para a cabeça não vazar pelo teto
          this._fpEyeScratch.set(eyeLocal.x - 0.06, eyeLocal.y - 1.18, eyeLocal.z);
          vRec!.vis.modelRoot.localToWorld(this._fpEyeScratch);
          vis.group.position.copy(this._fpEyeScratch);
          faceAngle = vRot;
        } else {
          inMoto = true;
          openPassengerCanAim = true;
          vis.group.visible = true;
          const vRot = wrapAngle(v.t.rot);
          let fwdOff = -0.1;
          let sideOff = 0;
          let seatY = 0.22;
          let extraZ = Math.abs(Math.cos(vRot)) * 0.08;
          const vehBaseY = this.vehicles.get(v.id)?.vis.group.position.y ?? (def.kind === "boat" ? 0.03 : this.groundY(v.t.x, v.t.y));
          if (def.kind === "boat") {
            const isFront = c.seat < 2;
            fwdOff = isFront ? 0.12 : -0.78;
            sideOff = c.seat % 2 === 0 ? -0.34 : 0.34;
            seatY = -0.06;
            extraZ = 0;
          } else if (inPickupBed) {
            fwdOff = c.seat === 2 ? -0.95 : -1.45;
            sideOff = c.seat === 2 ? -0.34 : 0.34;
            seatY = 0.56;
            extraZ = 0;
          } else if (def.model === "trator") {
            fwdOff = -0.52;
            sideOff = 0;
            seatY = 0.72;
            extraZ = 0;
          } else if (def.model === "empilhadeira") {
            fwdOff = -0.18;
            sideOff = 0;
            seatY = 0.56;
            extraZ = 0;
          } else {
            fwdOff = c.seat === 0 ? -0.1 : -0.44;
          }
          vis.group.position.set(
            v.t.x + Math.cos(vRot) * fwdOff - Math.sin(vRot) * sideOff,
            vehBaseY + seatY,
            v.t.y + Math.sin(vRot) * fwdOff + Math.cos(vRot) * sideOff + extraZ,
          );
          if (c.seat === 0 || !c.aiming) faceAngle = vRot;
        }
      } else {
        vis.group.visible = true;
        if (isSwimming) {
          vis.rig.root.position.y = 0;
          const swimBob = Math.sin(this.elapsed * 2.8 + vis.phaseOffset) * 0.035;
          const swimY = c.moving ? -0.52 : -0.64;
          vis.group.position.set(e.t.x, swimY + swimBob, e.t.y);
          if (c.moving ? Math.random() < 0.28 : Math.random() < 0.05) {
            this.effects.addWaterWake(e.t.x, e.t.y, faceAngle, c.running ? 6 : 2.5);
          }
        } else {
          vis.group.position.set(e.t.x, inInterior ? 0 : this.groundY(e.t.x, e.t.y), e.t.y);
          vis.rig.root.position.y = airY;
        }
      }

      const airNow = !v?.vehicle && !isSwimming && !dead && (airY > 0.04 || (c.airVelY ?? 0) > 0.35);
      if (airNow && !vis.wasAirborne) {
        vis.peakAirY = airY;
        this.effects.addJumpDust(e.t.x, e.t.y, 0.7);
        if (e.id === localEntityId) localJumped = true;
      } else if (airNow) {
        vis.peakAirY = Math.max(vis.peakAirY, airY);
      } else if (!airNow && vis.wasAirborne) {
        const landInt = clamp(0.6 + vis.peakAirY * 0.6, 0.6, 1.3);
        this.effects.addJumpDust(e.t.x, e.t.y, landInt);
        if (e.id === localEntityId) localLandIntensity = Math.max(localLandIntensity, landInt);
        vis.peakAirY = 0;
      }
      vis.wasAirborne = airNow;

      vis.lastDead = dead;
      const inVehicle = !!v?.vehicle;
      vis.shadow.visible = !dead && !inVehicle && !isSwimming;
      const shScale = clamp(1 - airY * 0.28, 0.5, 1);
      vis.shadow.scale.setScalar(shScale);
      (vis.shadow.material as THREE.MeshBasicMaterial).opacity = 0.32 * shScale;
      vis.hpBg.position.y = 1.98 + airY;
      if (vis.tag) vis.tag.position.y = 2.15 + airY;
      if (!inInterior && !inVehicle && !isSwimming && !dead) {
        const sl = terrainSlopeAt(this.map, e.t.x, e.t.y);
        const ny = Math.sqrt(Math.max(0.02, 1 - sl.nx * sl.nx - sl.nz * sl.nz));
        this._slopeNormal.set(sl.nx, ny, sl.nz).normalize();
        this._slopeQuat.setFromUnitVectors(this._upVec, this._slopeNormal);
        vis.shadow.quaternion.copy(this._slopeQuat);
        if (vis.ring) vis.ring.quaternion.copy(this._slopeQuat);
      } else if (inInterior) {
        vis.shadow.quaternion.identity();
        if (vis.ring) vis.ring.quaternion.identity();
      }
      if (vis.ring) vis.ring.visible = !dead && !inVehicle;

      const activeSlot = c.current >= 0 ? c.weapons[c.current] : undefined;
      const holdingWeapon = !dead && !isSwimming && !!activeSlot && (!inVehicle || (openPassengerCanAim && c.aiming));
      const weaponDef = holdingWeapon && activeSlot ? this.content.weapon(activeSlot.defId) : null;
      const charAimPitch =
        e.id === localEntityId && this.cameraMode === "tps" ? this.lastLocalAimPitch : (c.aimPitch ?? 0);

      updateVoxelCharacterPose(vis.rig, {
        faceAngle: wrapAngle(faceAngle),
        moving: c.moving,
        running: c.running,
        swimming: isSwimming,
        vx: e.vel.x,
        vz: e.vel.y,
        airY,
        airVelY: !dead && !inVehicle && !isSwimming ? (c.airVelY ?? 0) : 0,
        jumpKind: c.jumpKind,
        aimPitch: charAimPitch,
        inMoto,
        inCar: inVehicle && !!v?.vehicle && !!this.vehicles.get(v.id)?.vis.cockpit,
        isDriver: c.seat === 0,
        carSteer: v?.vehicle?.steer ?? 0,
        dead,
        deadRollSign: vis.deadRollSign,
        elapsed: this.elapsed,
        phaseOffset: vis.phaseOffset,
        weaponId: holdingWeapon && activeSlot ? activeSlot.defId : null,
        aiming: c.aiming,
        reloading: c.reloading,
        recoil: vis.recoil,
        meleeSwing: vis.meleeSwing,
        meleeDir: vis.meleeDir,
        meleeStyle: weaponDef?.meleeStyle,
        cooldown: c.cooldown,
        hasVest: c.armor > 0,
        bagId: c.bag ?? "none",
      });

      if (holdingWeapon) {
        vis.recoil = Math.max(0, vis.recoil - dt * 1.15);
        vis.meleeSwing = Math.max(0, vis.meleeSwing - dt * 4.5);
      } else {
        vis.recoil = 0;
        vis.meleeSwing = 0;
      }

      // Barra de vida flutuante para inimigos hostis ou feridos
      const hostile = e.ai?.kind === "hostile";
      const hpRatio = e.health ? e.health.hp / e.health.max : 1;
      const showHp = !dead && (hostile || (e.id !== localEntityId && hpRatio < 0.99));
      vis.hpBg.visible = showHp;
      if (showHp) {
        vis.hpFill.scale.x = Math.max(0.02, hpRatio);
        vis.hpFill.position.x = -0.52 * (1 - Math.max(0.02, hpRatio));
        vis.hpBg.quaternion.copy(this.camera.quaternion);
      }
      if (vis.tag) vis.tag.visible = !dead;
      if (e.id === localEntityId && !inVehicle && this.tpsBlend > 0.6) {
        this._tpsCharPos.set(e.t.x, vis.group.position.y + airY + 1.3, e.t.y);
        if (this.camera.position.distanceTo(this._tpsCharPos) < 0.75) {
          vis.group.visible = false;
        }
      }
      vis.rig.headGroup.visible = true;
      if (e.id === localEntityId && inVehicle && this.vehicleFirstPerson) {
        const vRecLocal = v?.vehicle ? this.vehicles.get(v.id) : undefined;
        if (vRecLocal?.vis.cockpit) {
          // Em cockpit FPS: esconde só a cabeça para não bloquear a câmera
          vis.rig.headGroup.visible = false;
        } else {
          vis.group.visible = false;
        }
      }
    }

    // Remove entidades que sumiram
    for (const [id, vis] of this.chars) {
      if (!seenChars.has(id)) {
        this.scene.remove(vis.group);
        vis.rig.charMat.dispose();
        vis.rig.equipMat.dispose();
        (vis.shadow.material as THREE.Material).dispose();
        if (vis.ring) (vis.ring.material as THREE.Material).dispose();
        vis.hpBg.geometry.dispose();
        (vis.hpBg.material as THREE.Material).dispose();
        vis.hpFill.geometry.dispose();
        (vis.hpFill.material as THREE.Material).dispose();
        if (vis.tag) vis.tag.material.dispose();
        this.chars.delete(id);
      }
    }
    for (const [id, rec] of this.vehicles) {
      if (!seenVehicles.has(id)) {
        this.scene.remove(rec.vis.group);
        if (rec.towCable) this.scene.remove(rec.towCable);
        disposeOwnedMaterials(rec.vis);
        (rec.ring.material as THREE.Material).dispose();
        this.vehicles.delete(id);
      }
    }
    for (const [id, mesh] of this.loots) {
      if (!seenLoots.has(id)) {
        this.scene.remove(mesh);
        mesh.geometry.dispose();
        (mesh.material as THREE.Material).dispose();
        this.loots.delete(id);
      }
    }
    for (const [id, heli] of this.policeHelis) {
      if (!seenHelis.has(id)) {
        this.scene.remove(heli.group, heli.spot);
        heli.spot.geometry.dispose();
        (heli.spot.material as THREE.Material).dispose();
        heli.group.traverse((obj) => {
          if (obj instanceof THREE.Mesh) {
            obj.geometry.dispose();
            (obj.material as THREE.Material).dispose();
          }
        });
        this.policeHelis.delete(id);
      }
    }

    // Mira laser tática ao mirar com botão direito (Sniper / Fuzis / Silenciada)
    const lc = localPre?.character;
    const lSlot = lc && lc.current >= 0 ? lc.weapons[lc.current] : undefined;
    const lWdef = lSlot ? this.content.weapons.get(lSlot.defId) : undefined;
    const showLaser =
      !!localPre &&
      !!lc &&
      !localPre.health?.dead &&
      !!lc.aiming &&
      lc.reloading <= 0 &&
      !!lWdef &&
      (lWdef.id === "sniper" || lWdef.id === "scar" || lWdef.id === "carabina" || lWdef.id === "silenciada" || lWdef.id === "ak47");
    if (showLaser && lWdef) {
      const ang = lc!.aim;
      const dist = Math.min(26, lWdef.range);
      let ox = localPre!.t.x + Math.cos(ang) * 0.55;
      let gy = this.groundY(localPre!.t.x, localPre!.t.y) + 0.96;
      let oz = localPre!.t.y + Math.sin(ang) * 0.55;
      const localVis = localEntityId != null ? this.chars.get(localEntityId) : undefined;
      if (localVis?.rig.weaponGroup && localVis.rig.weaponAsset) {
        localVis.group.updateMatrixWorld(true);
        const mPos = new THREE.Vector3(localVis.rig.weaponAsset.muzzleX, 0.06, 0);
        localVis.rig.weaponGroup.localToWorld(mPos);
        ox = mPos.x;
        gy = mPos.y;
        oz = mPos.z;
      }
      let ex: number;
      let ey: number;
      let ez: number;
      if (this.cameraMode === "tps" && this.hasTpsAimTarget) {
        const dx = this.lastTpsAimTarget.x - ox;
        const dy = this.lastTpsAimTarget.y - gy;
        const dz = this.lastTpsAimTarget.z - oz;
        const tLen = Math.hypot(dx, dy, dz);
        if (tLen > 0.05) {
          const rDist = Math.min(dist, tLen);
          ex = ox + (dx / tLen) * rDist;
          ey = gy + (dy / tLen) * rDist;
          ez = oz + (dz / tLen) * rDist;
        } else {
          ex = ox + Math.cos(ang) * dist;
          ey = gy;
          ez = oz + Math.sin(ang) * dist;
        }
      } else if (lc!.aimPitch !== undefined) {
        const cp = Math.cos(lc!.aimPitch);
        ex = ox + Math.cos(ang) * cp * dist;
        ey = gy + Math.sin(lc!.aimPitch) * dist;
        ez = oz + Math.sin(ang) * cp * dist;
      } else {
        ex = ox + Math.cos(ang) * dist;
        ez = oz + Math.sin(ang) * dist;
        ey = this.activeInteriorId ? gy : this.groundY(ex, ez) + 0.96;
      }
      const posAttr = this.aimLaser.geometry.attributes.position as THREE.BufferAttribute;
      posAttr.setXYZ(0, ox, gy, oz);
      posAttr.setXYZ(1, ex, ey, ez);
      posAttr.needsUpdate = true;
      this.aimLaser.visible = true;
    } else {
      this.aimLaser.visible = false;
    }

    // 3. Beacons de missão/trabalho e plantações 3D nos canteiros
    this.syncFarmPlots(farmPlots);
    this.syncBeacons(mission, job);
    for (const b of this.beacons) {
      const pulse = 0.92 + Math.sin(this.elapsed * 4) * 0.1;
      b.group.scale.set(pulse, 1, pulse);
    }
    for (let i = 0; i < this.shopMarkers.length; i++) {
      const pulse = 0.92 + Math.sin(this.elapsed * 3.5 + i * 0.9) * 0.1;
      this.shopMarkers[i].group.scale.set(pulse, 1, pulse);
    }
    for (let i = 0; i < this.pingMarkers.length; i++) {
      const pulse = 0.95 + Math.sin(this.elapsed * 6 + i) * 0.22;
      this.pingMarkers[i].group.scale.set(pulse, 1, pulse);
    }

    // 4. Câmera seguindo jogador local (com zoom out em veículos, tremor e modo 3ª pessoa opcional)
    this.tpsBlend += ((this.cameraMode === "tps" ? 1 : 0) - this.tpsBlend) * (1 - Math.exp(-8.5 * dt));

    const local = localEntityId != null ? entById.get(localEntityId) : undefined;
    const targetEnt = local?.character?.vehicleId != null
      ? entById.get(local.character.vehicleId) ?? local
      : local;

    if (targetEnt) {
      const spd = Math.hypot(targetEnt.vel.x, targetEnt.vel.y);
      const inCar = !!targetEnt.vehicle;
      const targetZoom = inCar ? Math.min(1, spd / 18) : 0;
      this.camZoom = lerp(this.camZoom, targetZoom, 1 - Math.exp(-3.5 * dt));

      let lx = targetEnt.vel.x * (inCar ? 0.34 : 0.14);
      let lz = targetEnt.vel.y * (inCar ? 0.34 : 0.14);
      const lLen = Math.hypot(lx, lz);
      if (lLen > 6.5) {
        lx = (lx / lLen) * 6.5;
        lz = (lz / lLen) * 6.5;
      }
      const kLead = 1 - Math.exp(-4.5 * dt);
      this.camLead.x += (lx - this.camLead.x) * kLead;
      this.camLead.y += (lz - this.camLead.y) * kLead;

      const leadScale = 1 - this.tpsBlend;
      const isShopInt = inInterior && !localInteriorId?.startsWith("casa_");
      const tx = isShopInt
        ? lerp(targetEnt.t.x, 0, 0.25)
        : targetEnt.t.x + (inInterior ? 0 : this.camLead.x * leadScale);
      const tz = isShopInt
        ? lerp(targetEnt.t.y, -0.35, 0.25)
        : targetEnt.t.y + (inInterior ? 0 : this.camLead.y * leadScale);
      const ty = inInterior
        ? 0
        : targetEnt.vehicle?.defId && this.content.vehicle(targetEnt.vehicle.defId).kind === "boat"
          ? 0.03
          : this.groundY(targetEnt.t.x, targetEnt.t.y) + (!targetEnt.vehicle ? (local?.character?.airY ?? 0) * 0.65 : 0);
      if (Math.hypot(tx - this.camFocus.x, tz - this.camFocus.z) > 24) {
        this.camFocus.set(tx, ty, tz);
      } else {
        const followRate = lerp(inCar ? 15 : 11, inCar ? 26 : 24, this.tpsBlend);
        const k = 1 - Math.exp(-followRate * dt);
        this.camFocus.x = lerp(this.camFocus.x, tx, k);
        this.camFocus.z = lerp(this.camFocus.z, tz, k);
        const ky = 1 - Math.exp(-lerp(9, 18, this.tpsBlend) * dt);
        this.camFocus.y = lerp(this.camFocus.y, ty, ky);
      }
    }

    const targetInspect = this.inventoryInspect ? 1 : 0;
    this.inspectBlend += (targetInspect - this.inspectBlend) * (1 - Math.exp(-9 * dt));
    const targetDlg = this.dialogueCam ? 1 : 0;
    this.dialogueBlend += (targetDlg - this.dialogueBlend) * (1 - Math.exp(-6.5 * dt));
    const targetWardrobe = this.wardrobeCamActive ? 1 : 0;
    this.wardrobeBlend += (targetWardrobe - this.wardrobeBlend) * (1 - Math.exp(-7.5 * dt));
    const targetWardrobeZoom = this.wardrobeCloseUp ? 1 : 0;
    this.wardrobeCloseUpBlend += (targetWardrobeZoom - this.wardrobeCloseUpBlend) * (1 - Math.exp(-7.5 * dt));

    const isShopInterior = inInterior && !localInteriorId?.startsWith("casa_");
    const normalCamH = isShopInterior ? 12.2 : inInterior ? 11.5 : lerp(26, 38, this.camZoom) * this.camScale;
    const normalCamZ = isShopInterior ? 11.0 : inInterior ? 9.5 : lerp(20, 28, this.camZoom) * this.camScale;
    const camH = lerp(normalCamH, 5.4, this.inspectBlend);
    const camZ = lerp(normalCamZ, 6.4, this.inspectBlend);
    const lookOffX = 2.35 * this.inspectBlend;
    let sx = 0;
    let sz = 0;
    if (this.shake > 0.01) {
      sx = (Math.random() - 0.5) * this.shake;
      sz = (Math.random() - 0.5) * this.shake;
      this.shake *= Math.exp(-8 * dt);
    } else {
      this.shake = 0;
    }

    let basePosX = this.camFocus.x + lookOffX + sx;
    let basePosY = this.camFocus.y + camH;
    let basePosZ = this.camFocus.z + camZ + sz;
    let baseLookX = this.camFocus.x + lookOffX;
    let baseLookY = this.camFocus.y + lerp(0.8, 1.05, this.inspectBlend);
    let baseLookZ = this.camFocus.z;

    const inCarNow = !!targetEnt?.vehicle;
    if (!inCarNow && this.vehicleFirstPerson) {
      this.vehicleFirstPerson = false;
    }
    const fpActive = this.vehicleFirstPerson && inCarNow && !!targetEnt?.vehicle;

    if (fpActive && targetEnt?.vehicle) {
      this.tpsIdleMouseTime += dt;
      if (Math.hypot(targetEnt.vel.x, targetEnt.vel.y) > 2.2 && this.tpsIdleMouseTime > 1.8) {
        this.fpLookYawOffset *= Math.exp(-3.0 * dt);
        this.fpLookPitch = lerp(this.fpLookPitch, 0.02, 1 - Math.exp(-2.5 * dt));
      }
      const vDef = this.content.vehicle(targetEnt.vehicle.defId);
      const vRec = this.vehicles.get(targetEnt.id);
      if (vRec) {
        vRec.vis.group.updateMatrixWorld(true);
        const seatIdx = local ? targetEnt.vehicle.seats.indexOf(local.id) : 0;
        const resolvedSeat = seatIdx >= 0 ? seatIdx : 0;
        if (vRec.vis.cockpit) {
          const c = vRec.vis.cockpit;
          const eye =
            resolvedSeat === 1 && c.passengerEyeLocal
              ? c.passengerEyeLocal
              : resolvedSeat === 2 && c.rearLeftEyeLocal
                ? c.rearLeftEyeLocal
                : resolvedSeat === 3 && c.rearRightEyeLocal
                  ? c.rearRightEyeLocal
                  : c.seatEyeLocal;
          this._fpEyeScratch.copy(eye);
        } else {
          const eyeY = Math.max(0.95, vDef.height * 0.78);
          const isRear = resolvedSeat >= 2 && vDef.seats >= 4;
          const eyeX = isRear ? -vDef.length * 0.22 : vDef.length * 0.04;
          const sideSign = resolvedSeat % 2 === 1 ? 1 : -1;
          const eyeZ = sideSign * vDef.width * 0.22;
          this._fpEyeScratch.set(eyeX, eyeY, eyeZ);
        }
        vRec.vis.modelRoot.localToWorld(this._fpEyeScratch);
        basePosX = this._fpEyeScratch.x;
        basePosY = this._fpEyeScratch.y;
        basePosZ = this._fpEyeScratch.z;
      } else {
        basePosX = targetEnt.t.x;
        basePosY = this.groundY(targetEnt.t.x, targetEnt.t.y) + vDef.height * 0.78;
        basePosZ = targetEnt.t.y;
      }
      const lookYaw = wrapAngle(targetEnt.t.rot + this.fpLookYawOffset);
      const cosP = Math.cos(this.fpLookPitch);
      const sinP = Math.sin(this.fpLookPitch);
      baseLookX = basePosX + Math.cos(lookYaw) * cosP * 20;
      baseLookY = basePosY - sinP * 20;
      baseLookZ = basePosZ + Math.sin(lookYaw) * cosP * 20;
    } else if (this.tpsBlend > 0.001) {
      if (!this.tpsAlignedOnce && targetEnt) {
        this.tpsAlignedOnce = true;
        this.tpsYaw = wrapAngle(targetEnt.t.rot);
        this.tpsPitch = 0.22;
      }
      this.tpsIdleMouseTime += dt;
      const isAimingNow = !!(local?.character?.aiming);
      const adsTarget = !inCarNow && isAimingNow ? 1 : 0;
      this.tpsAdsBlend += (adsTarget - this.tpsAdsBlend) * (1 - Math.exp(-12 * dt));

      if (
        inCarNow &&
        targetEnt &&
        Math.hypot(targetEnt.vel.x, targetEnt.vel.y) > 1.1 &&
        !isAimingNow &&
        this.tpsIdleMouseTime > 1.15
      ) {
        const diff = wrapAngle(targetEnt.t.rot - this.tpsYaw);
        this.tpsYaw = wrapAngle(this.tpsYaw + diff * (1 - Math.exp(-3.2 * dt)));
        this.tpsPitch = lerp(this.tpsPitch, 0.22, 1 - Math.exp(-1.8 * dt));
      }

      const fx = Math.cos(this.tpsYaw);
      const fz = Math.sin(this.tpsYaw);
      const rx = -fz;
      const rz = fx;
      const cosP = Math.cos(this.tpsPitch);
      const sinP = Math.sin(this.tpsPitch);

      let pivotY: number;
      let dist: number;
      let shoulder: number;
      if (inCarNow && targetEnt?.vehicle) {
        const vDef = this.content.vehicle(targetEnt.vehicle.defId);
        pivotY = this.camFocus.y + vDef.height * 0.72 + 0.58 + (targetEnt.vehicle.airY ?? 0);
        dist = (vDef.length * 0.92 + 3.8 + this.camZoom * 2.0) * this.camScale;
        shoulder = isAimingNow ? 0.48 : 0;
      } else {
        const swimOff = local?.character?.swimming ? -0.55 : 0;
        const jumpCamY = (local?.character?.airY ?? 0) * 0.35;
        pivotY = this.camFocus.y + lerp(1.36, 1.46, this.tpsAdsBlend) + swimOff + jumpCamY;
        dist = inInterior
          ? lerp(2.9, 2.0, this.tpsAdsBlend)
          : lerp(4.3, 2.5, this.tpsAdsBlend) * this.camScale;
        shoulder = lerp(0.38, 0.62, this.tpsAdsBlend);
      }

      const ax = this.camFocus.x + rx * shoulder;
      const ay = pivotY;
      const az = this.camFocus.z + rz * shoulder;
      if (!hideWorld && sinP < -0.05) {
        const estX = ax - fx * cosP * dist;
        const estZ = az - fz * cosP * dist;
        const hUnder = this.groundY(estX, estZ);
        const maxDistGround = (hUnder + 0.45 - ay) / sinP;
        if (maxDistGround > 0) {
          dist = Math.min(dist, Math.max(1.15, maxDistGround));
        }
      }
      const wantX = ax - fx * cosP * dist;
      const wantY = ay + sinP * dist;
      const wantZ = az - fz * cosP * dist;

      let tpsPosX = wantX;
      let tpsPosY = wantY;
      let tpsPosZ = wantZ;
      if (!hideWorld) {
        const tSafe = this.city.clampCameraSegment(ax, ay, az, wantX, wantY, wantZ);
        tpsPosX = lerp(ax, wantX, tSafe);
        tpsPosY = lerp(ay, wantY, tSafe);
        tpsPosZ = lerp(az, wantZ, tSafe);
        const hCam = this.groundY(tpsPosX, tpsPosZ);
        const hMid1 = this.groundY(lerp(ax, tpsPosX, 0.5), lerp(az, tpsPosZ, 0.5));
        const hMid2 = this.groundY(lerp(ax, tpsPosX, 0.75), lerp(az, tpsPosZ, 0.75));
        tpsPosY = Math.max(tpsPosY, hCam + 0.45, hMid1 + 0.45, hMid2 + 0.45);
      } else if (inInterior && localInteriorId) {
        const layout = getInteriorLayout(localInteriorId);
        tpsPosX = clamp(tpsPosX, -layout.halfW + 0.45, layout.halfW - 0.45);
        tpsPosZ = clamp(tpsPosZ, -layout.halfD + 0.45, layout.halfD - 0.45);
        tpsPosY = clamp(tpsPosY, 0.65, 3.3);
      }

      tpsPosX += sx * 0.35;
      tpsPosZ += sz * 0.35;
      const tpsLookX = ax + fx * cosP * 14;
      const tpsLookY = ay - sinP * 14;
      const tpsLookZ = az + fz * cosP * 14;

      basePosX = lerp(basePosX, tpsPosX, this.tpsBlend);
      basePosY = lerp(basePosY, tpsPosY, this.tpsBlend);
      basePosZ = lerp(basePosZ, tpsPosZ, this.tpsBlend);
      baseLookX = lerp(baseLookX, tpsLookX, this.tpsBlend);
      baseLookY = lerp(baseLookY, tpsLookY, this.tpsBlend);
      baseLookZ = lerp(baseLookZ, tpsLookZ, this.tpsBlend);
    }

    const tpsFov = inCarNow ? lerp(58, 66, this.camZoom) : lerp(58, 46, this.tpsAdsBlend);
    const wantFov = fpActive ? 68 : lerp(36, tpsFov, this.tpsBlend);
    const wantNear = fpActive ? 0.05 : lerp(0.5, 0.22, this.tpsBlend);
    const wantFar = fpActive ? 440 : lerp(280, 440, this.tpsBlend);
    if (
      Math.abs(this.camera.fov - wantFov) > 0.02 ||
      Math.abs(this.camera.near - wantNear) > 0.005 ||
      Math.abs(this.camera.far - wantFar) > 0.5
    ) {
      this.camera.fov = wantFov;
      this.camera.near = wantNear;
      this.camera.far = wantFar;
      this.camera.updateProjectionMatrix();
    }

    const dlgTarget = this.dialogueCam ?? this.lastDialogueCam;
    const studioEnt = inStudio && studioTargetId != null ? entById.get(studioTargetId) : undefined;
    if (inStudio && studioEnt?.vehicle) {
      const def = this.content.vehicle(studioEnt.vehicle.defId);
      const L = def.length;
      const W = def.width;
      const H = def.height;
      const focus = this.tuningStudio?.focus ?? "overview";

      const rawLook = new THREE.Vector3(0, H * 0.42, 0);
      const rawPos = new THREE.Vector3(L * 0.85 + 0.9, H * 0.88 + 0.45, W * 1.48 + 0.9);
      if (focus === "front") {
        rawLook.set(L * 0.44, 0.34, 0);
        rawPos.set(L * 0.72 + 1.45, 0.76, 1.35);
      } else if (focus === "hood") {
        rawLook.set(L * 0.24, H * 0.56, 0);
        rawPos.set(L * 0.65 + 1.05, H * 0.88 + 0.55, 1.42);
      } else if (focus === "side") {
        rawLook.set(0, 0.38, 0);
        rawPos.set(0.35, 0.78, W * 1.55 + 1.45);
      } else if (focus === "wheels") {
        rawLook.set(L * 0.28, 0.32, W * 0.36);
        rawPos.set(L * 0.42 + 0.78, 0.56, W * 1.15 + 1.18);
      } else if (focus === "rear") {
        rawLook.set(-L * 0.44, 0.36, 0);
        rawPos.set(-L * 0.74 - 1.35, 0.78, 1.32);
      } else if (focus === "roof_rear") {
        rawLook.set(-L * 0.36, H * 0.78, 0);
        rawPos.set(-L * 0.76 - 1.05, H * 1.02 + 0.52, 1.52);
      } else if (focus === "cabin") {
        rawLook.set(0.05, H * 0.68, 0);
        rawPos.set(0.85, H * 0.88 + 0.42, W * 1.35 + 1.15);
      } else if (focus === "underglow") {
        rawLook.set(0, 0.16, 0);
        rawPos.set(L * 0.62 + 0.95, 0.48, W * 1.25 + 1.35);
      }

      // Aplica rotação orbital e zoom manuais do jogador
      const rel = rawPos.clone().sub(rawLook);
      const orbitYaw = this.tuningStudio?.orbitOffsetYaw ?? 0;
      const zoomMul = clamp(1 + (this.tuningStudio?.zoomOffset ?? 0), 0.58, 1.48);
      if (Math.abs(orbitYaw) > 0.0001) {
        const cO = Math.cos(orbitYaw);
        const sO = Math.sin(orbitYaw);
        const rx = rel.x * cO - rel.z * sO;
        const rz = rel.x * sO + rel.z * cO;
        rel.x = rx;
        rel.z = rz;
      }
      rel.multiplyScalar(zoomMul);
      rawPos.copy(rawLook).add(rel);
      rawPos.y = Math.max(0.32, rawPos.y);

      // Desloca levemente para a esquerda na câmera para enquadrar o carro à direita (fora do painel lateral)
      const fwd = rawLook.clone().sub(rawPos);
      fwd.y = 0;
      if (fwd.lengthSq() > 0.001) {
        fwd.normalize();
        const right = new THREE.Vector3().crossVectors(fwd, new THREE.Vector3(0, 1, 0)).normalize();
        const sideShift = rawPos.distanceTo(rawLook) * 0.22;
        rawLook.addScaledVector(right, -sideShift);
        rawPos.addScaledVector(right, -sideShift);
      }

      // Clamping seguro dentro da oficina após a abertura da porta
      rawPos.x = clamp(rawPos.x, -6.2, 5.6);
      rawPos.z = clamp(rawPos.z, -5.2, 6.2);

      // Animação cinematográfica atravessando a porta de enrolar abrindo ao entrar na oficina
      const introT = clamp((this.studioIntroTimer - 0.12) / 0.92, 0, 1);
      const introEase = introT * introT * (3 - 2 * introT);
      const entryPos = new THREE.Vector3(8.8, 1.85, 1.15);
      const entryLook = new THREE.Vector3(0.4, 0.72, -0.3);
      const finalTargetPos = entryPos.lerp(rawPos, introEase);
      const finalTargetLook = entryLook.lerp(rawLook, introEase);

      if (!this.studioCamInit) {
        this.studioCamInit = true;
        this.studioCamPos.copy(finalTargetPos);
        this.studioCamLook.copy(finalTargetLook);
      } else {
        const ck = 1 - Math.exp(-(introT < 1 ? 14 : 8.5) * dt);
        this.studioCamPos.lerp(finalTargetPos, ck);
        this.studioCamLook.lerp(finalTargetLook, ck);
      }

      this.camFocus.copy(this.studioCamLook);
      this.camera.position.copy(this.studioCamPos);
      this.camera.lookAt(this.studioCamLook);
    } else if (this.wardrobeBlend > 0.001 && targetEnt) {
      // Close-up em tempo real no personagem enquanto edita o visual (painel fica à direita)
      const cx = targetEnt.t.x;
      const cz = targetEnt.t.y;
      const gY = this.groundY(cx, cz);
      const baseAngle = (targetEnt.character?.aim ?? Math.PI / 2) + this.wardrobeYaw;
      const dist = lerp(3.15, 2.05, this.wardrobeCloseUpBlend);
      const camH = lerp(1.55, 1.52, this.wardrobeCloseUpBlend);
      const lookH = lerp(1.02, 1.32, this.wardrobeCloseUpBlend);
      const sideOff = lerp(0.68, 0.44, this.wardrobeCloseUpBlend);
      const fx = Math.cos(baseAngle);
      const fz = Math.sin(baseAngle);
      // Vetor à direita da câmera para deslocar o enquadramento e deixar o personagem livre na esquerda/centro
      const rx = fz;
      const rz = -fx;

      const wPosX = cx + fx * dist + rx * sideOff;
      const wPosY = gY + camH;
      const wPosZ = cz + fz * dist + rz * sideOff;
      const wLookX = cx + rx * sideOff;
      const wLookY = gY + lookH;
      const wLookZ = cz + rz * sideOff;

      this.camera.position.set(
        lerp(basePosX, wPosX, this.wardrobeBlend),
        lerp(basePosY, wPosY, this.wardrobeBlend),
        lerp(basePosZ, wPosZ, this.wardrobeBlend),
      );
      this.camera.lookAt(
        lerp(baseLookX, wLookX, this.wardrobeBlend),
        lerp(baseLookY, wLookY, this.wardrobeBlend),
        lerp(baseLookZ, wLookZ, this.wardrobeBlend),
      );
    } else if (this.dialogueBlend > 0.001 && dlgTarget) {
      const midX = (dlgTarget.px + dlgTarget.nx) * 0.5;
      const midZ = (dlgTarget.py + dlgTarget.ny) * 0.5;
      const midGround = this.groundY(midX, midZ);
      let dx = dlgTarget.nx - dlgTarget.px;
      let dz = dlgTarget.ny - dlgTarget.py;
      const len = Math.hypot(dx, dz);
      if (len < 0.05) {
        dx = 1;
        dz = 0;
      } else {
        dx /= len;
        dz /= len;
      }
      // Vetor perpendicular escolhendo o lado com Z maior (mais próximo da orientação padrão da câmera)
      let px = -dz;
      let pz = dx;
      if (pz < 0) {
        px = -px;
        pz = -pz;
      }
      const dlgPosX = midX + px * 4.8;
      const dlgPosY = midGround + 2.75;
      const dlgPosZ = midZ + pz * 4.8;
      const dlgLookY = midGround + 1.1;

      this.camera.position.set(
        lerp(basePosX, dlgPosX, this.dialogueBlend),
        lerp(basePosY, dlgPosY, this.dialogueBlend),
        lerp(basePosZ, dlgPosZ, this.dialogueBlend),
      );
      this.camera.lookAt(
        lerp(baseLookX, midX, this.dialogueBlend),
        lerp(baseLookY, dlgLookY, this.dialogueBlend),
        lerp(baseLookZ, midZ, this.dialogueBlend),
      );
    } else {
      this.camera.position.set(basePosX, basePosY, basePosZ);
      this.camera.lookAt(baseLookX, baseLookY, baseLookZ);
    }

    this.camera.getWorldDirection(this._camDirScratch);
    if (Math.hypot(this._camDirScratch.x, this._camDirScratch.z) > 0.001) {
      this.currentCamHeading = Math.atan2(this._camDirScratch.z, this._camDirScratch.x);
    }

    if (targetEnt && !hideWorld) {
      this.city.updateBuildingOcclusion(
        dt,
        this.camera.position,
        targetEnt.t.x,
        this.groundY(targetEnt.t.x, targetEnt.t.y),
        targetEnt.t.y,
        !fpActive && this.tpsBlend < 0.5,
      );
    }

    // 5. Ciclo contínuo dia/noite (ou iluminação de estúdio controlada dentro de interiores/oficina)
    const day = computeDayState(worldTime, weather);
    this.rainWetnessSmooth += (day.rainWetness - this.rainWetnessSmooth) * (1 - Math.exp(-1.8 * dt));
    updateCloudShadows(dt, weather, day, hideWorld);

    this.gta4Blend += ((this.gta4Filter ? 1 : 0) - this.gta4Blend) * (1 - Math.exp(-7.5 * dt));
    this.gtavBlend += ((this.gtavFilter ? 1 : 0) - this.gtavBlend) * (1 - Math.exp(-7.5 * dt));
    const gf = this.gta4Blend;
    const v5f = this.gtavBlend;
    this.tiltPass.uniforms.uGta4.value = gf;
    this.tiltPass.uniforms.uGtav.value = v5f;
    this.tiltPass.uniforms.uTime.value = this.elapsed;
    this.tiltPass.uniforms.uTiltStrength.value = fpActive ? 0 : 1 - this.tpsBlend;
    this.bloomPass.radius = lerp(lerp(0.4, 0.68, gf), 0.74, v5f);

    if (hideWorld) {
      (this.scene.background as THREE.Color).setHex(inStudio ? 0x101622 : 0x0c111b);
      this.fog.density = 0;
      this.hemi.color.setHex(0xfff8ee);
      this.hemi.groundColor.setHex(inStudio ? 0x454a54 : 0x3a332e);
      this.hemi.intensity = inStudio ? 1.25 : 1.05;
      this.sun.color.setHex(0xfff8ee);
      this.sun.intensity = inStudio ? 1.48 : localInteriorId === "armas" ? 0.95 : 1.2;
      this.scene.environmentIntensity = inStudio ? 0.78 : 0.52;
      this.renderer.toneMappingExposure = (inStudio ? 1.08 : 1.04) * lerp(1.0, 0.94, gf) * lerp(1.0, 1.06, v5f);
      this.bloomPass.strength = (inStudio ? 0.28 : 0.22) + gf * 0.08 + v5f * 0.10;
      if (inStudio) setVehicleLightsNight(0.75);

      const shadowTexel = (56 * 2) / 2048;
      const snapX = Math.round(this.camFocus.x / shadowTexel) * shadowTexel;
      const snapZ = Math.round(this.camFocus.z / shadowTexel) * shadowTexel;
      this.sun.target.position.set(snapX, 0, snapZ);
      this.sun.target.updateMatrixWorld();
      this.sun.position.set(snapX + 8, 16, snapZ + 7);

      for (const pl of this.streetLights) pl.intensity = 0;
      this.headlightIntensity = 0;
      this.headlight.intensity = 0;
      this.sirenLight.intensity = 0;
    } else {
      (this.scene.background as THREE.Color).copy(day.skyColor);
      this.fog.color.copy(day.fogColor);
      this.fog.density = day.fogDensity;
      this.hemi.color.copy(day.hemiSky);
      this.hemi.groundColor.copy(day.hemiGround);
      this.hemi.intensity = day.hemiIntensity;
      this.sun.color.copy(day.sunColor);
      this.sun.intensity = day.sunIntensity;
      this.scene.environmentIntensity = day.environmentIntensity;
      this.renderer.toneMappingExposure = day.exposure;
      this.bloomPass.strength = lerp(0.18, 0.36, day.nightFactor) + day.lightningFlash * 0.14;

      if (gf > 0.001) {
        _gta4SkyScratch.setHex(0x737976).lerp(cDarkGtaNightSky, Math.min(1, day.nightFactor * 1.1));
        (this.scene.background as THREE.Color).lerp(_gta4SkyScratch, gf * 0.58);
        this.fog.color.lerp(_gta4SkyScratch, gf * 0.62);
        this.fog.density = lerp(day.fogDensity, day.fogDensity * 1.48 + 0.0018, gf);
        this.hemi.intensity *= lerp(1.0, 0.66, gf);
        this.sun.intensity *= lerp(1.0, 0.94, gf);
        this.sun.color.lerp(_gta4SunColor, gf * 0.48);
        this.scene.environmentIntensity *= lerp(1.0, 0.72, gf);
        this.renderer.toneMappingExposure *= lerp(1.0, 0.88, gf);
        this.bloomPass.strength += gf * lerp(0.08, 0.16, day.nightFactor);
      }

      if (v5f > 0.001) {
        const skyTarget = day.nightFactor > 0.45 ? _gtavSkyNightColor : _gtavSkyDayColor;
        (this.scene.background as THREE.Color).lerp(skyTarget, v5f * 0.32);
        this.fog.density = lerp(day.fogDensity, day.fogDensity * 0.84, v5f);
        this.hemi.intensity *= lerp(1.0, 1.12, v5f);
        this.sun.intensity *= lerp(1.0, 1.15, v5f);
        this.sun.color.lerp(_gtavSunColor, v5f * 0.45);
        this.scene.environmentIntensity *= lerp(1.0, 1.25, v5f);
        this.renderer.toneMappingExposure *= lerp(1.0, 1.08, v5f);
        this.bloomPass.strength += v5f * lerp(0.10, 0.22, day.nightFactor);
      }

      if (fpActive) {
        this.fog.density *= 0.52;
      } else if (this.tpsBlend > 0.001) {
        this.fog.density *= lerp(1.0, 0.52, this.tpsBlend);
      }

      this.city.setNight(day.nightFactor, this.rainWetnessSmooth);
      this.city.setWeather(this.rainWetnessSmooth);
      setVehicleLightsNight(day.nightFactor);

      this.headlightBeamMat.opacity = day.nightFactor * (0.34 + this.rainWetnessSmooth * 0.10);

      // Alinha o alvo das sombras em texels discretos para zero cintilação ao caminhar/dirigir
      const shadowTexel = (56 * 2) / 2048;
      const snapX = Math.round(this.camFocus.x / shadowTexel) * shadowTexel;
      const snapZ = Math.round(this.camFocus.z / shadowTexel) * shadowTexel;
      this.sun.target.position.set(snapX, this.camFocus.y, snapZ);
      this.sun.target.updateMatrixWorld();
      this.sun.position.set(snapX + day.sunOffset.x, this.camFocus.y + day.sunOffset.y, snapZ + day.sunOffset.z);

      // Pool com hysteresis e fade suave por poste (nunca apaga bruscamente postes visíveis)
      const lightSlots = this.streetLightPool.update(
        dt,
        this.camFocus.x,
        this.camFocus.z,
        day.nightFactor,
        this.city.poles,
      );
      for (let i = 0; i < this.streetLights.length; i++) {
        const slot = lightSlots[i];
        const pl = this.streetLights[i];
        const slotY = slot.poleIndex != null ? this.groundY(slot.x, slot.z) : 0;
        pl.position.set(slot.x, slotY + 4.9, slot.z);
        pl.intensity = slot.intensity;
      }

      const wantHeadlight =
        day.nightFactor > 0.04 && targetEnt?.vehicle && !targetEnt.vehicle.wrecked
          ? day.nightFactor * (28 + this.rainWetnessSmooth * 6)
          : 0;
      this.headlightIntensity += (wantHeadlight - this.headlightIntensity) * (1 - Math.exp(-9 * dt));
      if (this.headlightIntensity > 0.05 && targetEnt?.vehicle) {
        const def = this.content.vehicle(targetEnt.vehicle.defId);
        const anchor = getVehicleHeadlightAnchor(def);
        const cRot = Math.cos(targetEnt.t.rot);
        const sRot = Math.sin(targetEnt.t.rot);
        const vehBaseY = def.kind === "boat" ? 0.03 : this.groundY(targetEnt.t.x, targetEnt.t.y);
        const tgtX = targetEnt.t.x + cRot * (anchor.frontX + 12);
        const tgtZ = targetEnt.t.y + sRot * (anchor.frontX + 12);
        this.headlight.position.set(
          targetEnt.t.x + cRot * anchor.frontX,
          vehBaseY + anchor.lampY + 0.15,
          targetEnt.t.y + sRot * anchor.frontX,
        );
        this.headlightTarget.position.set(
          tgtX,
          def.kind === "boat" ? 0 : this.groundY(tgtX, tgtZ),
          tgtZ,
        );
        this.headlightTarget.updateMatrixWorld();
        this.headlight.intensity = this.headlightIntensity;
      } else {
        this.headlight.intensity = 0;
      }

      if (nearestSirenDistSq < 32 * 32) {
        this.sirenLight.position.set(nearestSirenX, nearestSirenY, nearestSirenZ);
        this.sirenLight.color.setHex(sirenFlashRed ? 0xff2828 : 0x2575ff);
        this.sirenLight.intensity = 9 + day.nightFactor * 7;
      } else {
        this.sirenLight.intensity = 0;
      }
    }

    const sirenDist = hideWorld ? 999 : nearestSirenDistSq < Infinity ? Math.sqrt(nearestSirenDistSq) : 999;
    this.weatherFx.group.position.y = Math.max(0, this.camFocus.y - 2);
    const weatherRes = this.weatherFx.update(dt, this.camFocus.x, this.camFocus.z, weather, worldTime);
    this.wildlife.update(dt, this.camFocus.x, this.camFocus.z, day.nightFactor, hideWorld);
    this.sky.update(
      dt,
      this.camera.position.x,
      this.camera.position.y,
      this.camera.position.z,
      day,
      weather,
      this.elapsed,
      hideWorld,
    );
    this.composer.render();
    return {
      ...weatherRes,
      localSkid,
      sirenSound: { active: sirenDist < 90, dist: sirenDist },
      garageDoorTriggered,
      localJumped,
      localLandIntensity,
    };
  }

  private raycastGround(ndcX: number, ndcY: number, fallbackY: number): THREE.Vector3 | null {
    this.raycaster.setFromCamera(new THREE.Vector2(ndcX, ndcY), this.camera);
    if (!this.activeInteriorId) {
      const hits = this.raycaster.intersectObjects(this.city.groundMeshes, false);
      if (hits.length > 0) return hits[0].point;
    }
    aimPlane.constant = -fallbackY;
    const hit = new THREE.Vector3();
    return this.raycaster.ray.intersectPlane(aimPlane, hit) ? hit : null;
  }

  screenToWorldAim(ndcX: number, ndcY: number, playerX: number, playerY: number): number {
    const baseY = this.activeInteriorId ? 0 : this.groundY(playerX, playerY);
    if (this.cameraMode === "tps") {
      this.raycaster.setFromCamera(new THREE.Vector2(ndcX, ndcY), this.camera);
      const ray = this.raycaster.ray;
      const planeY = baseY + 1.05;
      let dist = 28;
      if (ray.direction.y < -0.03) {
        const t = (planeY - ray.origin.y) / ray.direction.y;
        if (t > 1.2 && t < 65) dist = t;
      }
      const tx = ray.origin.x + ray.direction.x * dist;
      const tz = ray.origin.z + ray.direction.z * dist;
      return Math.atan2(tz - playerY, tx - playerX);
    }
    const hit = this.raycastGround(ndcX, ndcY, baseY + 1.0);
    if (!hit) return 0;
    return Math.atan2(hit.z - playerY, hit.x - playerX);
  }

  /**
   * Calcula mira 3D completa (yaw `aim` e pitch vertical `aimPitch`) a partir da retícula
   * na câmera de 3ª pessoa, convergindo no primeiro alvo real (terreno, prédio, NPC ou veículo).
   */
  screenToWorldAim3D(
    ndcX: number,
    ndcY: number,
    playerX: number,
    playerY: number,
    playerAirY: number,
    localEntityId: number | null,
    localVehicleId: number | null,
    entities: NetEntity[],
  ): { aim: number; aimPitch?: number } {
    if (this.cameraMode !== "tps") {
      this.hasTpsAimTarget = false;
      this.lastLocalAimPitch = 0;
      return { aim: this.screenToWorldAim(ndcX, ndcY, playerX, playerY) };
    }

    const baseY = this.activeInteriorId ? 0 : this.groundY(playerX, playerY);
    let originY = baseY + playerAirY + 1.15;
    if (localVehicleId != null) {
      const veh = entities.find((e) => e.id === localVehicleId);
      if (veh?.vehicle) {
        const vDef = this.content.vehicle(veh.vehicle.defId);
        const vGround = vDef.kind === "boat" ? 0.03 : baseY;
        originY = vGround + (veh.vehicle.airY ?? 0) + vDef.height * 0.65;
      }
    }

    this.raycaster.setFromCamera(new THREE.Vector2(ndcX, ndcY), this.camera);
    const ray = this.raycaster.ray;
    const proj =
      (playerX - ray.origin.x) * ray.direction.x +
      (originY - ray.origin.y) * ray.direction.y +
      (playerY - ray.origin.z) * ray.direction.z;
    const tMin = Math.max(0.5, proj + 0.35);

    let bestT = 85;
    let hitSomething = false;

    if (!this.activeInteriorId) {
      const gHits = this.raycaster.intersectObjects(this.city.groundMeshes, false);
      for (let i = 0; i < gHits.length; i++) {
        if (gHits[i].distance >= tMin && gHits[i].distance < bestT) {
          bestT = gHits[i].distance;
          hitSomething = true;
          break;
        }
      }

      const bDist = this.city.raycastBuildings(
        ray.origin.x,
        ray.origin.y,
        ray.origin.z,
        ray.direction.x,
        ray.direction.y,
        ray.direction.z,
        bestT,
        tMin,
      );
      if (bDist !== null && bDist < bestT) {
        bestT = bDist;
        hitSomething = true;
      }
    }

    for (let i = 0; i < entities.length; i++) {
      const e = entities[i];
      if (e.character) {
        if (e.id === localEntityId || e.health?.dead || e.character.vehicleId != null) continue;
        const eBase =
          (e.character.interiorId != null ? 0 : this.groundY(e.t.x, e.t.y)) + (e.character.airY ?? 0);
        const t = rayCylinder3D(
          ray.origin.x,
          ray.origin.z,
          ray.origin.y,
          ray.direction.x,
          ray.direction.z,
          ray.direction.y,
          e.t.x,
          e.t.y,
          0.5,
          eBase,
          eBase + 1.65,
          bestT,
          tMin,
        );
        if (t !== null && t < bestT) {
          bestT = t;
          hitSomething = true;
        }
      } else if (e.vehicle) {
        if (e.id === localVehicleId) continue;
        const vDef = this.content.vehicle(e.vehicle.defId);
        const vBase =
          (vDef.kind === "boat" ? 0.03 : this.groundY(e.t.x, e.t.y)) + (e.vehicle.airY ?? 0);
        const vTop = vBase + vDef.height;
        const circles = vehicleCircles(e, this.content);
        for (let k = 0; k < circles.length; k++) {
          const c = circles[k];
          const t = rayCylinder3D(
            ray.origin.x,
            ray.origin.z,
            ray.origin.y,
            ray.direction.x,
            ray.direction.z,
            ray.direction.y,
            c.x,
            c.y,
            c.r,
            vBase,
            vTop,
            bestT,
            tMin,
          );
          if (t !== null && t < bestT) {
            bestT = t;
            hitSomething = true;
          }
        }
      }
    }

    const targetDist = hitSomething ? bestT : 60;
    const tx = ray.origin.x + ray.direction.x * targetDist;
    const ty = ray.origin.y + ray.direction.y * targetDist;
    const tz = ray.origin.z + ray.direction.z * targetDist;
    this.lastTpsAimTarget.set(tx, ty, tz);
    this.hasTpsAimTarget = true;

    const dx = tx - playerX;
    const dy = ty - originY;
    const dz = tz - playerY;
    const horiz = Math.hypot(dx, dz);
    const aim = Math.atan2(dz, dx);
    const aimPitch = clamp(Math.atan2(dy, Math.max(0.15, horiz)), -1.15, 1.15);
    this.lastLocalAimPitch = aimPitch;
    return { aim, aimPitch };
  }

  /** Retorna a posição 3D mundial da ponta do cano da arma atual de um personagem visível. */
  getCharacterMuzzleWorldPos(entityId: number): { x: number; y: number; z: number } | null {
    const vis = this.chars.get(entityId);
    if (!vis || !vis.group.visible || !vis.rig.weaponGroup || !vis.rig.weaponAsset) return null;
    vis.group.updateMatrixWorld(true);
    this._tpsMuzzleScratch.set(vis.rig.weaponAsset.muzzleX, 0.06, 0);
    vis.rig.weaponGroup.localToWorld(this._tpsMuzzleScratch);
    return {
      x: this._tpsMuzzleScratch.x,
      y: this._tpsMuzzleScratch.y,
      z: this._tpsMuzzleScratch.z,
    };
  }

  get isThirdPerson(): boolean {
    return this.cameraMode === "tps" || this.vehicleFirstPerson;
  }

  get isVehicleFirstPerson(): boolean {
    return this.vehicleFirstPerson;
  }

  setVehicleFirstPerson(enabled: boolean) {
    this.vehicleFirstPerson = enabled;
    if (enabled) {
      this.fpLookYawOffset = 0;
      this.fpLookPitch = 0.02;
      this.tpsIdleMouseTime = 99;
    }
  }

  toggleVehicleFirstPerson(): boolean {
    this.setVehicleFirstPerson(!this.vehicleFirstPerson);
    return this.vehicleFirstPerson;
  }

  get cameraHeading(): number {
    return this.currentCamHeading;
  }

  addThirdPersonLook(dxRad: number, dyRad: number) {
    if (this.vehicleFirstPerson) {
      this.fpLookYawOffset = clamp(this.fpLookYawOffset + dxRad, -1.65, 1.65);
      this.fpLookPitch = clamp(this.fpLookPitch + dyRad, -0.45, 0.55);
      this.tpsIdleMouseTime = 0;
      return;
    }
    this.tpsYaw = wrapAngle(this.tpsYaw + dxRad);
    this.tpsPitch = clamp(this.tpsPitch + dyRad, -0.85, 0.92);
    this.tpsIdleMouseTime = 0;
  }

  setInventoryInspectMode(active: boolean) {
    this.inventoryInspect = active;
  }

  setDialogueCamera(target: { px: number; py: number; nx: number; ny: number } | null) {
    this.dialogueCam = target;
    if (target) this.lastDialogueCam = target;
  }

  setTuningStudio(state: TuningStudioState | null) {
    this.tuningStudio = state && state.active ? { ...state } : null;
  }

  setWardrobeCamera(active: boolean, yawOffset = 0, closeUp = false) {
    this.wardrobeCamActive = active;
    this.wardrobeYaw = yawOffset;
    this.wardrobeCloseUp = closeUp;
  }

  setLocalAppearancePreview(appearance: CharacterAppearance | null) {
    this.localAppearancePreview = appearance ? { ...appearance } : null;
  }

  triggerTuningCelebrate() {
    this.tuningBayHandle?.triggerCelebrate();
  }

  applyGameSettings(opts: {
    quality: "high" | "medium" | "low";
    shadows: boolean;
    bloom: boolean;
    camScale: number;
    visualFilter?: "default" | "gta4" | "gtav";
    cameraMode?: "topdown" | "tps";
    tpsSensitivity?: number;
  }) {
    const pr =
      opts.quality === "high"
        ? Math.min(window.devicePixelRatio, 1.5)
        : opts.quality === "medium"
          ? Math.min(window.devicePixelRatio, 1.15)
          : 0.85;
    this.renderer.setPixelRatio(pr);
    this.renderer.shadowMap.enabled = opts.shadows;
    this.bloomPass.enabled = opts.bloom;
    this.camScale = clamp(opts.camScale, 0.75, 1.35);
    this.gta4Filter = opts.visualFilter === "gta4";
    this.gtavFilter = opts.visualFilter === "gtav";
    const nextMode: "topdown" | "tps" = opts.cameraMode === "tps" ? "tps" : "topdown";
    if (nextMode === "tps" && this.cameraMode !== "tps") {
      this.tpsAlignedOnce = false;
    }
    this.cameraMode = nextMode;
    if (this.elapsed < 0.05) {
      this.gta4Blend = this.gta4Filter ? 1 : 0;
      this.gtavBlend = this.gtavFilter ? 1 : 0;
      this.tpsBlend = this.cameraMode === "tps" ? 1 : 0;
    }
  }

  screenToWorldPoint(ndcX: number, ndcY: number): { x: number; y: number } | null {
    const hit = this.raycastGround(ndcX, ndcY, this.camFocus.y);
    if (hit) {
      const dist = Math.hypot(hit.x - this.camFocus.x, hit.z - this.camFocus.z);
      if (this.cameraMode !== "tps" || dist <= 120) {
        return { x: hit.x, y: hit.z };
      }
    }
    if (this.cameraMode === "tps") {
      this.camera.getWorldDirection(this._camDirScratch);
      const hl = Math.hypot(this._camDirScratch.x, this._camDirScratch.z);
      if (hl > 0.001) {
        return {
          x: this.camFocus.x + (this._camDirScratch.x / hl) * 14,
          y: this.camFocus.z + (this._camDirScratch.z / hl) * 14,
        };
      }
    }
    return null;
  }

  setBuildPreview(preview: { itemId: string; x: number; y: number; rot: number; removeMode: boolean } | null) {
    if (!preview) {
      if (this.buildPreviewGroup) {
        this.scene.remove(this.buildPreviewGroup);
        this.buildPreviewGroup = null;
        this.buildPreviewKey = "";
      }
      return;
    }

    const key = preview.removeMode ? "__remove__" : preview.itemId;
    if (key !== this.buildPreviewKey || !this.buildPreviewGroup) {
      if (this.buildPreviewGroup) this.scene.remove(this.buildPreviewGroup);
      this.buildPreviewKey = key;
      const group = new THREE.Group();

      if (preview.removeMode) {
        const ring = new THREE.Mesh(
          new THREE.RingGeometry(1.1, 1.45, 24),
          new THREE.MeshBasicMaterial({ color: 0xef4444, side: THREE.DoubleSide, transparent: true, opacity: 0.85 }),
        );
        ring.rotation.x = -Math.PI / 2;
        ring.position.y = 0.08;
        group.add(ring);
      } else {
        const cat = SANDBOX_CATALOG_MAP.get(preview.itemId);
        if (cat?.kind === "prop" && cat.propKind) {
          group.add(createSandboxObjectMesh(cat.propKind, true));
        } else if (cat) {
          const box = new THREE.Mesh(
            new THREE.BoxGeometry(cat.w, cat.h, cat.d),
            new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.42, wireframe: false }),
          );
          box.position.y = cat.h * 0.5;
          group.add(box);
        }
        const ring = new THREE.Mesh(
          new THREE.RingGeometry(0.9, 1.15, 20),
          new THREE.MeshBasicMaterial({ color: 0x22c55e, side: THREE.DoubleSide, transparent: true, opacity: 0.75 }),
        );
        ring.rotation.x = -Math.PI / 2;
        ring.position.y = 0.06;
        group.add(ring);
      }

      this.buildPreviewGroup = group;
      this.scene.add(group);
    }

    this.buildPreviewGroup.position.set(preview.x, this.groundY(preview.x, preview.y), preview.y);
    this.buildPreviewGroup.rotation.set(0, -preview.rot, 0);
  }

  projectToScreen(wx: number, wy: number): { x: number; y: number; onScreen: boolean } {
    const v = new THREE.Vector3(wx, this.groundY(wx, wy) + 1.0, wy).project(this.camera);
    const behind = v.z > 1;
    const nx = behind ? -v.x : v.x;
    const ny = behind ? -v.y : v.y;
    const onScreen = !behind && Math.abs(nx) <= 0.9 && Math.abs(ny) <= 0.9;
    return {
      x: (nx * 0.5 + 0.5) * window.innerWidth,
      y: (-ny * 0.5 + 0.5) * window.innerHeight,
      onScreen,
    };
  }
}
