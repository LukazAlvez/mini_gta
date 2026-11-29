import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import {
  T,
  TILE,
  elevationAt,
  getTrafficSignal,
  terrainSlopeAt,
  type CityMap,
  type SignalColor,
  type TrashKind,
  type TreeKind,
} from "@cc/shared";
import {
  buildGroundChunkTexture,
  getFacadeEmissiveTexture,
  getFacadeTexture,
  getGroundLitterTexture,
} from "./textures";
import {
  FLAT_BUMP_1X1_TEX,
  WHITE_1X1_TEX,
  texturePack,
  type RoofSlotId,
} from "./texturePack";
import { buildPowerNetwork, type StreetPole } from "./powerLines";
import { applyCloudShadowShader } from "./cloudShadows";
import { buildVectorRoadMeshes } from "./roadMesh";
import { VoxelGrid } from "./voxelEngine";

export interface CityMeshes {
  group: THREE.Group;
  groundMeshes: THREE.Mesh[];
  poles: StreetPole[];
  update(worldTime: number): void;
  updateBuildingOcclusion(
    dt: number,
    camPos: THREE.Vector3,
    targetX: number,
    targetY: number,
    targetZ: number,
    enableFade?: boolean,
  ): void;
  clampCameraSegment(ax: number, ay: number, az: number, bx: number, by: number, bz: number): number;
  raycastBuildings(
    ox: number,
    oy: number,
    oz: number,
    dx: number,
    dy: number,
    dz: number,
    maxDist: number,
    minDist?: number,
  ): number | null;
  setNight(nightFactor: number, rainWetness?: number): void;
  setWeather(rainWetness: number): void;
  hideTrashProp(propId: number): void;
}

const MAX_OCC_BOXES = 4;

const BILLBOARD_THEMES: Array<{ bg: string; accent: string; title: string; sub: string; badge: string }> = [
  { bg: "#0c4a6e", accent: "#facc15", title: "CAPIM MOTORS", sub: "Carros 0km · Registrados no seu nome", badge: "CONCESSIONÁRIA" },
  { bg: "#7f1d1d", accent: "#fbbf24", title: "POSTO CERRADO 24H", sub: "Combustível · Loja & Munições", badge: "BR-153 & CIDADE" },
  { bg: "#14532d", accent: "#bef264", title: "FEIRA COBERTA", sub: "Sementes, Pastel & Compra de Safra", badge: "AGRONEGÓCIO" },
  { bg: "#7c2d12", accent: "#fdba74", title: "OFICINA SEU RAIMUNDO", sub: "Turbo · Nitro · Blindagem & Pintura", badge: "TUNING 24H" },
  { bg: "#1e3a8a", accent: "#38bdf8", title: "PALMAS IMÓVEIS", sub: "Casas à Venda · Orla, Centro & Interior", badge: "MORADIA VIP" },
  { bg: "#4c1d95", accent: "#f472b6", title: "RÁDIO CERRADO 104.9", sub: "Modão, Rap & Electro nas Rodovias TO", badge: "NO AR (G)" },
];

function buildBillboardTexture(themeIdx: number): THREE.CanvasTexture {
  const th = BILLBOARD_THEMES[themeIdx % BILLBOARD_THEMES.length];
  const cv = document.createElement("canvas");
  cv.width = 512;
  cv.height = 256;
  const ctx = cv.getContext("2d")!;

  const grad = ctx.createLinearGradient(0, 0, 512, 256);
  grad.addColorStop(0, th.bg);
  grad.addColorStop(1, "#090d16");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 256);

  ctx.strokeStyle = th.accent;
  ctx.lineWidth = 10;
  ctx.strokeRect(10, 10, 492, 236);

  ctx.fillStyle = th.accent;
  ctx.fillRect(28, 28, 190, 32);
  ctx.fillStyle = "#090d16";
  ctx.font = '800 16px "Rubik", system-ui, sans-serif';
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(th.badge, 123, 44);

  ctx.fillStyle = "#ffffff";
  ctx.font = '900 40px "Rubik", system-ui, sans-serif';
  ctx.textAlign = "left";
  ctx.fillText(th.title, 28, 126);

  ctx.fillStyle = th.accent;
  ctx.font = '700 22px "Rubik", system-ui, sans-serif';
  ctx.fillText(th.sub, 28, 186);

  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function raySegmentAABBEntry(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  x0: number,
  y0: number,
  z0: number,
  x1: number,
  y1: number,
  z1: number,
): number | null {
  let tMin = 0;
  let tMax = 1;
  const checkAxis = (o: number, d: number, bMin: number, bMax: number): boolean => {
    if (Math.abs(d) < 1e-6) {
      return o >= bMin && o <= bMax;
    }
    const inv = 1 / d;
    let t1 = (bMin - o) * inv;
    let t2 = (bMax - o) * inv;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    return tMin <= tMax;
  };
  if (checkAxis(ox, dx, x0, x1) && checkAxis(oy, dy, y0, y1) && checkAxis(oz, dz, z0, z1) && tMin < tMax) {
    return tMin;
  }
  return null;
}

function rayIntersectsAABB(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  x0: number,
  y0: number,
  z0: number,
  x1: number,
  y1: number,
  z1: number,
): boolean {
  return raySegmentAABBEntry(ox, oy, oz, dx, dy, dz, x0, y0, z0, x1, y1, z1) !== null;
}

function makeBoxGeo(
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  ry = 0,
): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  if (ry !== 0) g.rotateY(ry);
  g.translate(x, y, z);
  return g;
}

function scaleBoxFaceUvs(
  g: THREE.BoxGeometry,
  faceScale: (faceIdx: number) => [number, number],
) {
  const uv = g.attributes.uv;
  for (let face = 0; face < 6; face++) {
    const [su, sv] = faceScale(face);
    for (let v = 0; v < 4; v++) {
      const idx = face * 4 + v;
      uv.setXY(idx, uv.getX(idx) * su, uv.getY(idx) * sv);
    }
  }
  uv.needsUpdate = true;
}

function makeTiledBoxGeo(
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  tileMeters: number,
): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  scaleBoxFaceUvs(g, (face) => {
    if (face < 2) return [d / tileMeters, h / tileMeters];
    if (face < 4) return [w / tileMeters, d / tileMeters];
    return [w / tileMeters, h / tileMeters];
  });
  g.translate(x, y, z);
  return g;
}

function makeWallBoxGeo(
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  style: CityMap["buildings"][number]["style"],
): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  scaleBoxFaceUvs(g, (face) => {
    if (face === 2 || face === 3) return [1, 1];
    const faceW = face < 2 ? d : w;
    if (style === "apartment" || style === "tower") {
      return [Math.max(1, Math.round(faceW / 10)), Math.max(1, Math.round(h / 10))];
    }
    if (style === "house") {
      return [Math.max(1, Math.round(faceW / 8.5)), 1];
    }
    return [1, 1];
  });
  g.translate(x, y, z);
  return g;
}

function tileToGroundSlot(t: T): number {
  switch (t) {
    case T.Grass:
    case T.Median:
    case T.Lot:
      return 0;
    case T.Dirt:
      return 1;
    case T.Sand:
      return 2;
    case T.Serra:
      return 3;
    case T.Sidewalk:
      return 4;
    case T.Plaza:
      return 5;
    case T.Road:
    case T.Bridge:
      return 6;
    case T.Water:
      return 7;
    default:
      return 15;
  }
}

function buildGroundSlotMapTexture(map: CityMap): THREE.DataTexture {
  const W = map.width;
  const H = map.height;
  const data = new Uint8Array(W * H * 4);
  const vMask = map.vectorRoadMask;
  const vUnder = map.underRoadTile;
  const elevArr = map.elevation;

  const effectiveAt = (tx: number, ty: number): T => {
    if (tx < 0 || ty < 0 || tx >= W || ty >= H) return T.Water;
    const idx = ty * W + tx;
    if (vMask && vMask[idx]) return vUnder[idx] as T;
    return map.tiles[idx] as T;
  };
  const elevAtTile = (tx: number, ty: number): number => {
    if (!elevArr) return 0;
    const cx = Math.max(0, Math.min(W - 1, tx));
    const cy = Math.max(0, Math.min(H - 1, ty));
    return elevArr[cy * W + cx] ?? 0;
  };

  for (let ty = 0; ty < H; ty++) {
    for (let tx = 0; tx < W; tx++) {
      const idx = ty * W + tx;
      const t = effectiveAt(tx, ty);
      const slot = tileToGroundSlot(t);
      let shade = 1.0;

      if (elevArr && t !== T.Water && t !== T.Bridge) {
        const gx = (elevAtTile(tx + 1, ty) - elevAtTile(tx - 1, ty)) / (2 * TILE);
        const gz = (elevAtTile(tx, ty + 1) - elevAtTile(tx, ty - 1)) / (2 * TILE);
        const slopeDot = -gx * 0.65 - gz * 0.65;
        shade = Math.max(0.72, Math.min(1.26, 1.0 + slopeDot * 0.44));
      }
      if (
        t === T.Sand &&
        (effectiveAt(tx - 1, ty) === T.Water ||
          effectiveAt(tx + 1, ty) === T.Water ||
          effectiveAt(tx, ty - 1) === T.Water ||
          effectiveAt(tx, ty + 1) === T.Water)
      ) {
        shade *= 0.84;
      }

      const off = idx * 4;
      data[off] = slot === 15 ? 250 : slot * 16 + 8;
      data[off + 1] = Math.max(0, Math.min(255, Math.round((shade - 0.5) * 255)));
      data[off + 2] = 0;
      data[off + 3] = 255;
    }
  }

  const tex = new THREE.DataTexture(data, W, H, THREE.RGBAFormat);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.flipY = false;
  tex.needsUpdate = true;
  return tex;
}

function applyGroundCustomTexShader(
  mat: THREE.MeshStandardMaterial,
  slotMapTex: THREE.DataTexture,
  worldW: number,
  worldH: number,
) {
  const prevCompile = mat.onBeforeCompile;
  const prevCacheKey = mat.customProgramCacheKey?.bind(mat);

  mat.customProgramCacheKey = () => {
    const base = prevCacheKey ? prevCacheKey() : "";
    return base ? `${base}|ground_pack_v1` : "ground_pack_v1";
  };

  mat.onBeforeCompile = (shader, renderer) => {
    if (prevCompile) prevCompile.call(mat, shader, renderer);

    shader.uniforms.uGroundSlotMap = { value: slotMapTex };
    shader.uniforms.uGroundWorldSize = { value: new THREE.Vector2(worldW, worldH) };
    shader.uniforms.uTexGrass = texturePack.groundUniforms.uTexGrass;
    shader.uniforms.uTexDirt = texturePack.groundUniforms.uTexDirt;
    shader.uniforms.uTexSand = texturePack.groundUniforms.uTexSand;
    shader.uniforms.uTexRock = texturePack.groundUniforms.uTexRock;
    shader.uniforms.uTexSidewalk = texturePack.groundUniforms.uTexSidewalk;
    shader.uniforms.uTexPlaza = texturePack.groundUniforms.uTexPlaza;
    shader.uniforms.uTexAsphalt = texturePack.groundUniforms.uTexAsphalt;
    shader.uniforms.uTexWater = texturePack.groundUniforms.uTexWater;
    shader.uniforms.uGroundActiveA = texturePack.groundUniforms.uGroundActiveA;
    shader.uniforms.uGroundActiveB = texturePack.groundUniforms.uGroundActiveB;

    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec2 vGroundWorldXZ;")
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
vec4 gWp = modelMatrix * vec4( transformed, 1.0 );
vGroundWorldXZ = gWp.xz;`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
varying vec2 vGroundWorldXZ;
uniform sampler2D uGroundSlotMap;
uniform vec2 uGroundWorldSize;
uniform vec4 uGroundActiveA;
uniform vec4 uGroundActiveB;
uniform sampler2D uTexGrass;
uniform sampler2D uTexDirt;
uniform sampler2D uTexSand;
uniform sampler2D uTexRock;
uniform sampler2D uTexSidewalk;
uniform sampler2D uTexPlaza;
uniform sampler2D uTexAsphalt;
uniform sampler2D uTexWater;`,
      )
      .replace(
        "#include <map_fragment>",
        `#include <map_fragment>
vec2 gCellUv = clamp( vGroundWorldXZ / uGroundWorldSize, 0.0, 0.99999 );
vec4 gInfo = texture2D( uGroundSlotMap, gCellUv );
int gSlot = int( floor( gInfo.r * 16.0 ) );
float gShade = 0.5 + gInfo.g;
vec2 gdx = dFdx( vGroundWorldXZ );
vec2 gdy = dFdy( vGroundWorldXZ );
bool gKeepRoadMark = ( gSlot == 6 && max( diffuseColor.r, diffuseColor.g ) > 0.36 );
bool gKeepFoam = ( gSlot == 7 && diffuseColor.r > 0.50 && diffuseColor.b > 0.65 );
if ( !gKeepRoadMark && !gKeepFoam ) {
  vec4 cTex = vec4( 0.0 );
  bool hasCustom = false;
  if ( gSlot == 0 && uGroundActiveA.x > 0.5 ) { cTex = textureGrad( uTexGrass, vGroundWorldXZ / 4.0, gdx / 4.0, gdy / 4.0 ); hasCustom = true; }
  else if ( gSlot == 1 && uGroundActiveA.y > 0.5 ) { cTex = textureGrad( uTexDirt, vGroundWorldXZ / 4.0, gdx / 4.0, gdy / 4.0 ); hasCustom = true; }
  else if ( gSlot == 2 && uGroundActiveA.z > 0.5 ) { cTex = textureGrad( uTexSand, vGroundWorldXZ / 4.0, gdx / 4.0, gdy / 4.0 ); hasCustom = true; }
  else if ( gSlot == 3 && uGroundActiveA.w > 0.5 ) { cTex = textureGrad( uTexRock, vGroundWorldXZ / 6.0, gdx / 6.0, gdy / 6.0 ); hasCustom = true; }
  else if ( gSlot == 4 && uGroundActiveB.x > 0.5 ) { cTex = textureGrad( uTexSidewalk, vGroundWorldXZ / 2.0, gdx / 2.0, gdy / 2.0 ); hasCustom = true; }
  else if ( gSlot == 5 && uGroundActiveB.y > 0.5 ) { cTex = textureGrad( uTexPlaza, vGroundWorldXZ / 2.0, gdx / 2.0, gdy / 2.0 ); hasCustom = true; }
  else if ( gSlot == 6 && uGroundActiveB.z > 0.5 ) { cTex = textureGrad( uTexAsphalt, vGroundWorldXZ / 4.0, gdx / 4.0, gdy / 4.0 ); hasCustom = true; }
  else if ( gSlot == 7 && uGroundActiveB.w > 0.5 ) { cTex = textureGrad( uTexWater, vGroundWorldXZ / 8.0, gdx / 8.0, gdy / 8.0 ); hasCustom = true; }
  if ( hasCustom ) {
    diffuseColor.rgb = cTex.rgb * gShade;
  }
}`,
      );
  };
}

function makeCylGeo(
  rt: number,
  rb: number,
  h: number,
  seg: number,
  x: number,
  y: number,
  z: number,
  rx = 0,
  rz = 0,
): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(rt, rb, h, seg);
  if (rx !== 0) g.rotateX(rx);
  if (rz !== 0) g.rotateZ(rz);
  g.translate(x, y, z);
  return g;
}

function buildWaterMaskTexture(map: CityMap): THREE.CanvasTexture {
  const W = map.width;
  const H = map.height;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d")!;
  const img = ctx.createImageData(W, H);
  const u32 = new Uint32Array(img.data.buffer);
  for (let i = 0; i < W * H; i++) {
    u32[i] = map.tiles[i] === T.Water ? 0xffffffff : 0xff000000;
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

export function buildCityMeshes(map: CityMap): CityMeshes {
  const group = new THREE.Group();
  const W = map.width;
  const H = map.height;
  const worldW = W * TILE;
  const worldH = H * TILE;

  // 1. Chão dividido em chunks espaciais 8×8 com malha 1:1 por tile e normais analíticas sem emendas
  const GROUND_CHUNKS = 8;
  const BUILD_SECTORS = 4;
  const chunkTilesW = Math.ceil(W / GROUND_CHUNKS);
  const chunkTilesH = Math.ceil(H / GROUND_CHUNKS);
  const sectorTilesW = Math.ceil(W / BUILD_SECTORS);
  const sectorTilesH = Math.ceil(H / BUILD_SECTORS);
  const groundSlotMap = buildGroundSlotMapTexture(map);
  const groundMats: THREE.MeshStandardMaterial[] = [];
  const groundMeshes: THREE.Mesh[] = [];

  for (let cy = 0; cy < GROUND_CHUNKS; cy++) {
    for (let cx = 0; cx < GROUND_CHUNKS; cx++) {
      const tx0 = cx * chunkTilesW;
      const ty0 = cy * chunkTilesH;
      const tw = Math.min(chunkTilesW, W - tx0);
      const th = Math.min(chunkTilesH, H - ty0);
      if (tw <= 0 || th <= 0) continue;

      const chunkTex = buildGroundChunkTexture(map, tx0, ty0, tw, th);
      const mat = new THREE.MeshStandardMaterial({
        map: chunkTex,
        roughness: 0.92,
        metalness: 0.0,
      });
      applyGroundCustomTexShader(mat, groundSlotMap, worldW, worldH);
      applyCloudShadowShader(mat);
      groundMats.push(mat);

      const cw = tw * TILE;
      const ch = th * TILE;
      const segX = tw;
      const segZ = th;
      const groundGeo = new THREE.PlaneGeometry(cw, ch, segX, segZ);
      groundGeo.rotateX(-Math.PI / 2);

      const cxWorld = tx0 * TILE + cw / 2;
      const czWorld = ty0 * TILE + ch / 2;
      const posAttr = groundGeo.attributes.position;
      const normAttr = groundGeo.attributes.normal;
      for (let vi = 0; vi < posAttr.count; vi++) {
        const wx = cxWorld + posAttr.getX(vi);
        const wz = czWorld + posAttr.getZ(vi);
        posAttr.setY(vi, elevationAt(map, wx, wz));
        const sl = terrainSlopeAt(map, wx, wz);
        const ny = Math.sqrt(Math.max(0.02, 1 - sl.nx * sl.nx - sl.nz * sl.nz));
        normAttr.setXYZ(vi, sl.nx, ny, sl.nz);
      }
      posAttr.needsUpdate = true;
      normAttr.needsUpdate = true;
      groundGeo.computeBoundingBox();
      groundGeo.computeBoundingSphere();

      const groundChunk = new THREE.Mesh(groundGeo, mat);
      groundChunk.position.set(cxWorld, 0, czWorld);
      groundChunk.receiveShadow = true;
      group.add(groundChunk);
      groundMeshes.push(groundChunk);
    }
  }

  // 2. Reflexo animado da água (oceano e Rio/Lago Tocantins alinhados em y = 0.03)
  const waterMask = buildWaterMaskTexture(map);
  const waterMat = new THREE.MeshStandardMaterial({
    map: WHITE_1X1_TEX,
    color: 0x58c4dc,
    alphaMap: waterMask,
    transparent: true,
    opacity: 0.16,
    roughness: 0.18,
    metalness: 0.38,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
  });
  const waterSheen = new THREE.Mesh(new THREE.PlaneGeometry(worldW, worldH), waterMat);
  waterSheen.rotation.x = -Math.PI / 2;
  waterSheen.position.set(worldW / 2, 0.03, worldH / 2);
  waterSheen.renderOrder = 1;
  group.add(waterSheen);

  // 2b. Malhas 3D vetoriais contínuas (rodovias/ruas curvas, rotatórias circulares e esquinas arredondadas)
  const vectorRoads = buildVectorRoadMeshes(map);
  group.add(vectorRoads.group);

  // 3. Prédios agrupados por (setor espacial, estilo, cor) com transparência automática por oclusão
  const occMinUniforms = Array.from({ length: MAX_OCC_BOXES }, () => new THREE.Vector4(1e9, 1e9, 1e9, 0));
  const occMaxUniforms = Array.from({ length: MAX_OCC_BOXES }, () => new THREE.Vector4(-1e9, -1e9, -1e9, 0));
  const buildingBoxes: Array<{ x0: number; y0: number; z0: number; x1: number; y1: number; z1: number }> = [];

  const applyBuildingOcclusionShader = (mat: THREE.MeshStandardMaterial) => {
    mat.customProgramCacheKey = () => "building_occ_v1";
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uOccMin = { value: occMinUniforms };
      shader.uniforms.uOccMax = { value: occMaxUniforms };
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", "#include <common>\nvarying vec3 vOccWorldPos;")
        .replace(
          "#include <begin_vertex>",
          "#include <begin_vertex>\nvOccWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;",
        );
      shader.fragmentShader = shader.fragmentShader
        .replace(
          "#include <common>",
          `#include <common>
varying vec3 vOccWorldPos;
uniform vec4 uOccMin[4];
uniform vec4 uOccMax[4];
float occBayer4x4(vec2 pos) {
  int ix = int(mod(floor(pos.x), 4.0));
  int iy = int(mod(floor(pos.y), 4.0));
  int idx = iy * 4 + ix;
  if (idx == 0) return 0.5 / 16.0;
  if (idx == 1) return 8.5 / 16.0;
  if (idx == 2) return 2.5 / 16.0;
  if (idx == 3) return 10.5 / 16.0;
  if (idx == 4) return 12.5 / 16.0;
  if (idx == 5) return 4.5 / 16.0;
  if (idx == 6) return 14.5 / 16.0;
  if (idx == 7) return 6.5 / 16.0;
  if (idx == 8) return 3.5 / 16.0;
  if (idx == 9) return 11.5 / 16.0;
  if (idx == 10) return 1.5 / 16.0;
  if (idx == 11) return 9.5 / 16.0;
  if (idx == 12) return 15.5 / 16.0;
  if (idx == 13) return 7.5 / 16.0;
  if (idx == 14) return 13.5 / 16.0;
  return 5.5 / 16.0;
}`,
        )
        .replace(
          "#include <clipping_planes_fragment>",
          `#include <clipping_planes_fragment>
float occFade = 0.0;
for (int i = 0; i < 4; i++) {
  float a = uOccMin[i].w;
  if (a > 0.001) {
    if (all(greaterThanEqual(vOccWorldPos, uOccMin[i].xyz)) && all(lessThanEqual(vOccWorldPos, uOccMax[i].xyz))) {
      occFade = max(occFade, a);
    }
  }
}
if (occFade > 0.001 && occBayer4x4(gl_FragCoord.xy) < occFade) {
  discard;
}`,
        );
    };
  };

  const wallBuckets = new Map<
    string,
    { style: CityMap["buildings"][0]["style"]; color: string; geos: THREE.BufferGeometry[] }
  >();
  const roofSurfaceBuckets = new Map<
    string,
    { slot: RoofSlotId; color: string; geos: THREE.BufferGeometry[] }
  >();
  const roofPropBuckets = new Map<string, { color: string; geos: THREE.BufferGeometry[] }>();

  const addRoofSurfaceGeo = (sec: number, slot: RoofSlotId, color: string, geo: THREE.BufferGeometry) => {
    const key = `${sec}:${slot}:${color}`;
    let b = roofSurfaceBuckets.get(key);
    if (!b) roofSurfaceBuckets.set(key, (b = { slot, color, geos: [] }));
    b.geos.push(geo);
  };
  const addRoofGeo = (sec: number, color: string, geo: THREE.BufferGeometry) => {
    const key = `${sec}:${color}`;
    let b = roofPropBuckets.get(key);
    if (!b) roofPropBuckets.set(key, (b = { color, geos: [] }));
    b.geos.push(geo);
  };

  const pickRoofSlot = (style: CityMap["buildings"][0]["style"], roofHex: string): RoofSlotId => {
    if (style === "apartment" || style === "tower" || style === "hospital" || style === "posto" || style === "landmark") {
      return "telhado_laje";
    }
    if (style === "industrial" || style === "shop") {
      return "telhado_zinco";
    }
    const v = parseInt(roofHex.replace("#", ""), 16);
    if (Number.isFinite(v)) {
      const r = (v >> 16) & 255;
      const b = v & 255;
      if (r - b < 22) return "telhado_zinco";
    }
    return "telhado_barro";
  };

  const districtInfoAtTile = (tx: number, ty: number) => {
    let bestArea = Infinity;
    let best: (typeof map.districts)[number] | null = null;
    for (let i = 0; i < map.districts.length; i++) {
      const d = map.districts[i];
      if (d.kind === "oceano") continue;
      if (tx >= d.x0 && tx < d.x1 && ty >= d.y0 && ty < d.y1) {
        const area = (d.x1 - d.x0) * (d.y1 - d.y0);
        if (area < bestArea) {
          bestArea = area;
          best = d;
        }
      }
    }
    return best;
  };

  for (const b of map.buildings) {
    const bw = b.w * TILE;
    const bd = b.h * TILE;
    const cx = (b.x + b.w / 2) * TILE;
    const cz = (b.y + b.h / 2) * TILE;
    const sec = Math.floor(b.y / sectorTilesH) * BUILD_SECTORS + Math.floor(b.x / sectorTilesW);

    const baseY = elevationAt(map, cx, cz);
    const x0 = b.x * TILE;
    const z0 = b.y * TILE;
    const x1 = (b.x + b.w) * TILE;
    const z1 = (b.y + b.h) * TILE;
    buildingBoxes.push({
      x0: x0 - 0.45,
      y0: baseY + 0.22,
      z0: z0 - 0.45,
      x1: x1 + 0.45,
      y1: baseY + b.height + 5.0,
      z1: z1 + 0.45,
    });
    const minCornerY = Math.min(
      baseY,
      elevationAt(map, x0, z0),
      elevationAt(map, x1, z0),
      elevationAt(map, x0, z1),
      elevationAt(map, x1, z1),
      elevationAt(map, cx, z0),
      elevationAt(map, cx, z1),
      elevationAt(map, x0, cz),
      elevationAt(map, x1, cz),
    );
    const skirtDepth = Math.max(2.5, baseY - minCornerY + 1.0);

    const dist = districtInfoAtTile(b.x + b.w * 0.5, b.y + b.h * 0.5);
    const dKind = dist?.kind ?? "residencial";
    const isRich = dKind === "nobre" || dKind === "centro" || dKind === "orla";
    const isPoor = dKind === "periferia" || (dist?.grime ?? 0) > 0.48;

    // Alicerce / muro de arrimo para nenhum prédio flutuar em morros
    const plinthColor = isPoor ? "#6e5141" : isRich ? "#9a958b" : "#6b675f";
    addRoofSurfaceGeo(
      sec,
      "muro_concreto",
      plinthColor,
      makeTiledBoxGeo(bw + 0.14, skirtDepth + 0.12, bd + 0.14, cx, baseY - skirtDepth / 2 + 0.06, cz, 3),
    );

    const wKey = `${sec}:${b.style}:${b.color}`;
    let wb = wallBuckets.get(wKey);
    if (!wb) wallBuckets.set(wKey, (wb = { style: b.style, color: b.color, geos: [] }));
    wb.geos.push(makeWallBoxGeo(bw, b.height, bd, cx, baseY + b.height / 2, cz, b.style));

    const overhang = b.style === "house" || b.style === "feira" ? 0.35 : 0.1;
    const roofH = b.style === "house" ? 0.55 : 0.28;
    const roofSlot = pickRoofSlot(b.style, b.roof);
    const roofTileMeters = roofSlot === "telhado_laje" ? 4 : 3;
    addRoofSurfaceGeo(
      sec,
      roofSlot,
      b.roof,
      makeTiledBoxGeo(bw + overhang, roofH, bd + overhang, cx, baseY + b.height + roofH / 2, cz, roofTileMeters),
    );
    const roofTopY = baseY + b.height + roofH;

    if (b.style === "landmark") {
      addRoofSurfaceGeo(sec, "telhado_laje", b.roof, makeTiledBoxGeo(bw * 0.65, 1.8, bd * 0.65, cx, baseY + b.height + 1.1, cz, 4));
      addRoofGeo(sec, "#e0b238", makeBoxGeo(bw * 0.3, 1.4, bd * 0.3, cx, baseY + b.height + 2.7, cz));
    } else if (b.style === "tower") {
      addRoofSurfaceGeo(sec, "telhado_laje", "#525e68", makeTiledBoxGeo(bw * 0.46, 1.6, bd * 0.46, cx, baseY + b.height + 0.9, cz, 4));
      // Unidades de ar-condicionado e platibanda de luxo
      addRoofGeo(sec, "#cfd6dc", makeBoxGeo(bw * 0.18, 0.7, bd * 0.18, cx + bw * 0.28, roofTopY + 0.35, cz - bd * 0.22));
      addRoofGeo(sec, "#cfd6dc", makeBoxGeo(bw * 0.16, 0.55, bd * 0.16, cx - bw * 0.28, roofTopY + 0.27, cz + bd * 0.22));
    } else if (b.style === "industrial") {
      addRoofSurfaceGeo(sec, "telhado_zinco", "#464c52", makeTiledBoxGeo(bw * 0.62, 0.55, bd * 0.24, cx, baseY + b.height + 0.48, cz, 3));
    } else if (b.style === "hospital") {
      addRoofGeo(sec, "#d62828", makeBoxGeo(3.2, 0.2, 1.0, cx, baseY + b.height + 0.38, cz));
      addRoofGeo(sec, "#d62828", makeBoxGeo(1.0, 0.2, 3.2, cx, baseY + b.height + 0.38, cz));
    } else if (b.style === "boutique") {
      addRoofSurfaceGeo(sec, roofSlot, b.roof, makeTiledBoxGeo(bw * 0.6, 0.7, 0.45, cx, baseY + b.height + 0.55, cz + bd * 0.45, 3));
      addRoofGeo(sec, "#f9c80e", makeBoxGeo(bw * 0.48, 0.28, 0.52, cx, baseY + b.height + 0.58, cz + bd * 0.45));
    } else if (b.style === "bar") {
      // Letreiro de Boteco & Bola 8 no telhado
      addRoofGeo(sec, "#1c1917", makeBoxGeo(bw * 0.62, 0.9, 0.4, cx, baseY + b.height + 0.7, cz + bd * 0.42));
      addRoofGeo(sec, "#f59e0b", makeBoxGeo(bw * 0.52, 0.52, 0.48, cx, baseY + b.height + 0.72, cz + bd * 0.42));
      addRoofGeo(sec, "#14532d", makeBoxGeo(bw * 0.36, 0.3, 0.52, cx, baseY + b.height + 0.72, cz + bd * 0.42));
      addRoofGeo(sec, "#111827", makeBoxGeo(1.05, 1.05, 1.05, cx - bw * 0.32, baseY + b.height + 0.78, cz + bd * 0.35));
      addRoofGeo(sec, "#f8fafc", makeBoxGeo(0.45, 0.45, 1.1, cx - bw * 0.32, baseY + b.height + 0.82, cz + bd * 0.35));
    } else if (b.style === "house") {
      if (isRich) {
        // Cobertura nobre: piscina no terraço ou pérgola de madeira
        if (bw >= 6.4 && bd >= 6.4 && b.seed % 3 === 0) {
          addRoofGeo(sec, "#ebe4d5", makeBoxGeo(bw * 0.66, 0.26, bd * 0.6, cx, roofTopY + 0.13, cz));
          addRoofGeo(sec, "#29b6f6", makeBoxGeo(bw * 0.48, 0.3, bd * 0.42, cx, roofTopY + 0.15, cz));
        } else if (bw >= 4.2 && bd >= 4.2 && b.seed % 2 === 0) {
          addRoofGeo(sec, "#8c6239", makeBoxGeo(bw * 0.58, 0.14, 0.18, cx, roofTopY + 0.55, cz - bd * 0.15));
          addRoofGeo(sec, "#8c6239", makeBoxGeo(bw * 0.58, 0.14, 0.18, cx, roofTopY + 0.55, cz + bd * 0.15));
          addRoofGeo(sec, "#e6dfd1", makeBoxGeo(0.18, 0.55, 0.18, cx - bw * 0.24, roofTopY + 0.27, cz - bd * 0.15));
          addRoofGeo(sec, "#e6dfd1", makeBoxGeo(0.18, 0.55, 0.18, cx + bw * 0.24, roofTopY + 0.27, cz - bd * 0.15));
        }
      } else if (bw >= 3.0 && bd >= 3.0 && (isPoor || b.seed % 3 !== 0)) {
        // Clássica caixa d'água azul brasileira em estilo Voxel no telhado + antena
        const tx = cx + ((b.seed % 2 === 0 ? 1 : -1) * bw * 0.22);
        const tz = cz + ((b.seed % 3 === 0 ? 1 : -1) * bd * 0.2);
        addRoofGeo(sec, "#7d776f", makeBoxGeo(0.92, 0.16, 0.92, tx, roofTopY + 0.08, tz));
        addRoofGeo(sec, "#1d74b8", makeBoxGeo(0.72, 0.14, 0.72, tx, roofTopY + 0.23, tz));
        addRoofGeo(sec, "#1d74b8", makeBoxGeo(0.84, 0.54, 0.84, tx, roofTopY + 0.57, tz));
        addRoofGeo(sec, "#155a91", makeBoxGeo(0.92, 0.10, 0.92, tx, roofTopY + 0.89, tz));
        if (isPoor && b.seed % 3 === 0) {
          addRoofGeo(sec, "#9aa3ab", makeBoxGeo(0.06, 1.35, 0.06, cx - bw * 0.25, roofTopY + 0.67, cz + bd * 0.2));
          addRoofGeo(sec, "#9aa3ab", makeBoxGeo(0.75, 0.05, 0.05, cx - bw * 0.25, roofTopY + 1.25, cz + bd * 0.2));
        }
      }
    } else if (b.style === "apartment") {
      if (isRich && bw >= 6.0 && bd >= 6.0) {
        addRoofGeo(sec, "#dfe5ea", makeBoxGeo(bw * 0.35, 0.65, bd * 0.28, cx - bw * 0.2, roofTopY + 0.32, cz));
        addRoofGeo(sec, "#8c6239", makeBoxGeo(bw * 0.32, 0.22, bd * 0.32, cx + bw * 0.22, roofTopY + 0.28, cz));
      } else {
        addRoofGeo(sec, "#1d74b8", makeBoxGeo(0.96, 0.76, 0.96, cx + bw * 0.22, roofTopY + 0.38, cz - bd * 0.18));
        addRoofGeo(sec, "#155a91", makeBoxGeo(1.06, 0.12, 1.06, cx + bw * 0.22, roofTopY + 0.82, cz - bd * 0.18));
      }
    }
  }

  const wallMatCache = new Map<string, THREE.MeshStandardMaterial>();
  const wallMats: THREE.MeshStandardMaterial[] = [];
  const wallMatEntries: Array<{ style: CityMap["buildings"][0]["style"]; color: string; mat: THREE.MeshStandardMaterial }> = [];

  for (const wb of wallBuckets.values()) {
    const merged = mergeGeometries(wb.geos, false);
    if (!merged) continue;
    const matKey = `${wb.style}:${wb.color}`;
    let mat = wallMatCache.get(matKey);
    if (!mat) {
      mat = new THREE.MeshStandardMaterial({
        map: getFacadeTexture(wb.style, wb.color),
        bumpMap: FLAT_BUMP_1X1_TEX,
        bumpScale: 0,
        emissive: new THREE.Color(0xffffff),
        emissiveMap: getFacadeEmissiveTexture(wb.style, wb.color),
        emissiveIntensity: 0,
        roughness: wb.style === "tower" ? 0.34 : 0.85,
        metalness: wb.style === "tower" ? 0.35 : 0.0,
      });
      applyBuildingOcclusionShader(mat);
      applyCloudShadowShader(mat);
      wallMatCache.set(matKey, mat);
      wallMats.push(mat);
      wallMatEntries.push({ style: wb.style, color: wb.color, mat });
    }
    const mesh = new THREE.Mesh(merged, mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  }

  const roofSurfaceMatCache = new Map<string, THREE.MeshStandardMaterial>();
  const roofSurfaceEntries: Array<{ slot: RoofSlotId; origColor: number; mat: THREE.MeshStandardMaterial }> = [];
  for (const rb of roofSurfaceBuckets.values()) {
    const merged = mergeGeometries(rb.geos, false);
    if (!merged) continue;
    const matKey = `${rb.slot}:${rb.color}`;
    let mat = roofSurfaceMatCache.get(matKey);
    if (!mat) {
      mat = new THREE.MeshStandardMaterial({
        map: WHITE_1X1_TEX,
        bumpMap: FLAT_BUMP_1X1_TEX,
        bumpScale: 0,
        color: rb.color,
        roughness: 0.82,
      });
      applyBuildingOcclusionShader(mat);
      applyCloudShadowShader(mat);
      roofSurfaceMatCache.set(matKey, mat);
      roofSurfaceEntries.push({
        slot: rb.slot,
        origColor: new THREE.Color(rb.color).getHex(),
        mat,
      });
    }
    const mesh = new THREE.Mesh(merged, mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  }

  const roofPropMatCache = new Map<string, THREE.MeshStandardMaterial>();
  for (const rb of roofPropBuckets.values()) {
    const merged = mergeGeometries(rb.geos, false);
    if (!merged) continue;
    let mat = roofPropMatCache.get(rb.color);
    if (!mat) {
      mat = new THREE.MeshStandardMaterial({ color: rb.color, roughness: 0.8 });
      applyBuildingOcclusionShader(mat);
      applyCloudShadowShader(mat);
      roofPropMatCache.set(rb.color, mat);
    }
    const mesh = new THREE.Mesh(merged, mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  }

  // 4. Muretas dinâmicas de Pontes Rodoviárias e Píeres (tiles T.Bridge junto à água)
  const railGeos: THREE.BufferGeometry[] = [];
  const tileAtGrid = (tx: number, ty: number): T =>
    tx < 0 || ty < 0 || tx >= W || ty >= H ? T.Water : (map.tiles[ty * W + tx] as T);
  for (let ty = 1; ty < H - 1; ty++) {
    for (let tx = 1; tx < W - 1; tx++) {
      if (map.vectorRoadMask?.[ty * W + tx]) continue;
      if (tileAtGrid(tx, ty) !== T.Bridge) continue;
      const by = elevationAt(map, (tx + 0.5) * TILE, (ty + 0.5) * TILE);
      if (tileAtGrid(tx, ty - 1) === T.Water) {
        railGeos.push(makeTiledBoxGeo(TILE, 1.05, 0.24, (tx + 0.5) * TILE, by + 0.18, ty * TILE + 0.12, 3));
      }
      if (tileAtGrid(tx, ty + 1) === T.Water) {
        railGeos.push(makeTiledBoxGeo(TILE, 1.05, 0.24, (tx + 0.5) * TILE, by + 0.18, (ty + 1) * TILE - 0.12, 3));
      }
      if (tileAtGrid(tx - 1, ty) === T.Water) {
        railGeos.push(makeTiledBoxGeo(0.24, 1.05, TILE, tx * TILE + 0.12, by + 0.18, (ty + 0.5) * TILE, 3));
      }
      if (tileAtGrid(tx + 1, ty) === T.Water) {
        railGeos.push(makeTiledBoxGeo(0.24, 1.05, TILE, (tx + 1) * TILE - 0.12, by + 0.18, (ty + 0.5) * TILE, 3));
      }
    }
  }
  let railsMat: THREE.MeshStandardMaterial | null = null;
  if (railGeos.length > 0) {
    const railMerged = mergeGeometries(railGeos, false);
    if (railMerged) {
      railsMat = new THREE.MeshStandardMaterial({
        map: WHITE_1X1_TEX,
        bumpMap: FLAT_BUMP_1X1_TEX,
        bumpScale: 0,
        color: 0xc2beb4,
        roughness: 0.85,
      });
      applyCloudShadowShader(railsMat);
      const rails = new THREE.Mesh(railMerged, railsMat);
      rails.castShadow = true;
      rails.receiveShadow = true;
      group.add(rails);
    }
  }

  // 5. Flora urbana, matas densas e cerrado (InstancedMeshes com variação orgânica de copa e relevo)
  const treesByKind = new Map<TreeKind, CityMap["trees"]>();
  for (const t of map.trees) {
    let list = treesByKind.get(t.kind);
    if (!list) treesByKind.set(t.kind, (list = []));
    list.push(t);
  }

  const TREE_SIZE: Record<TreeKind, [number, number]> = {
    ipe_amarelo: [3.4, 4.8],
    ipe_roxo: [3.4, 4.8],
    cerrado: [3.0, 4.0],
    buriti: [3.1, 5.8],
    girassol: [1.3, 1.5],
    capim: [1.4, 1.5],
  };

  const buildVoxelTreeGeo = (kind: TreeKind): THREE.BufferGeometry => {
    const g = new VoxelGrid();
    const vs = 1 / 16; // Normalizado para altura ~1.0 e largura ~1.0 antes da escala por instância

    if (kind === "ipe_amarelo" || kind === "ipe_roxo") {
      const bark = 0x5c422c;
      const barkDark = 0x45301f;
      const c1 = kind === "ipe_amarelo" ? 0xfacc15 : 0xc026d3;
      const c2 = kind === "ipe_amarelo" ? 0xeab308 : 0xa855f7;
      const c3 = kind === "ipe_amarelo" ? 0xfde047 : 0xe879f9;
      g.box(-1, 0, -1, 2, 10, 2, bark);
      g.box(-1, 0, -1, 1, 7, 1, barkDark);
      // Galhos
      g.box(1, 8, 0, 3, 1, 1, bark);
      g.box(-3, 9, -1, 3, 1, 1, bark);
      g.box(0, 9, 1, 1, 1, 3, barkDark);
      // Copa frondosa em múltiplos blocos/puffs floridos
      const pick = (x: number, y: number, z: number) =>
        (x * 5 + y * 3 + z * 7) % 4 === 0 ? c3 : (x + y + z) % 3 === 0 ? c2 : c1;
      g.fillEllipsoid(0, 13, 0, 5.2, 3.2, 5.2, pick);
      g.fillEllipsoid(3.5, 11, 1, 3.2, 2.4, 3.2, pick);
      g.fillEllipsoid(-3.2, 11.5, -1.5, 3.2, 2.4, 3.2, pick);
      g.fillEllipsoid(0.5, 11.5, 3.2, 3.0, 2.3, 3.0, pick);
    } else if (kind === "cerrado") {
      const bark = 0x563d28;
      // Tronco retorcido característico do Cerrado
      g.box(-1, 0, -1, 2, 4, 2, bark);
      g.box(0, 4, -1, 2, 4, 2, bark);
      g.box(1, 7, 0, 2, 3, 2, bark);
      g.box(-3, 6, -1, 4, 1, 1, bark);
      g.box(-3, 7, -1, 1, 3, 1, bark);
      const l1 = 0x3f7d3a;
      const l2 = 0x4d9244;
      const l3 = 0x2f632b;
      const pick = (x: number, y: number, z: number) =>
        (x + y * 2 + z) % 4 === 0 ? l2 : (x + z) % 3 === 0 ? l3 : l1;
      g.fillEllipsoid(2, 12, 0.5, 4.6, 2.3, 4.4, pick);
      g.fillEllipsoid(-2.8, 11, -1, 4.0, 2.2, 3.8, pick);
    } else if (kind === "buriti") {
      const trunk1 = 0x7c5c3e;
      const trunk2 = 0x62462d;
      for (let y = 0; y < 13; y++) {
        g.box(-1, y, -1, 2, 1, 2, y % 2 === 0 ? trunk1 : trunk2);
      }
      g.box(-1, 13, -1, 2, 1, 2, 0x3b7a35);
      // Cacho de frutos alaranjados do buriti
      g.box(1, 12, 0, 1, 2, 1, 0xd97706);
      // Palmas radiantes em leque
      const dirs: Array<[number, number]> = [
        [1, 0], [-1, 0], [0, 1], [0, -1], [0.75, 0.75], [-0.75, -0.75], [0.75, -0.75], [-0.75, 0.75],
      ];
      for (const [dx, dz] of dirs) {
        for (let r = 1; r <= 7; r++) {
          const px = Math.round(dx * r);
          const pz = Math.round(dz * r);
          const py = Math.round(14 + Math.sin((r / 7) * Math.PI) * 2 - (r > 5 ? r - 5 : 0));
          const leafCol = r > 5 ? 0x65b84d : r % 2 === 0 ? 0x2f7a38 : 0x449e48;
          g.set(px, py, pz, leafCol);
          if (r >= 2 && r <= 6) {
            g.set(px + (dz !== 0 ? 1 : 0), py, pz + (dx !== 0 ? 1 : 0), leafCol);
          }
        }
      }
    } else if (kind === "girassol") {
      const stem = 0x3d7a32;
      const leaf = 0x4d943c;
      const petal = 0xfacc15;
      const center = 0x4a2c16;
      const heads: Array<[number, number, number]> = [[-3, 12, -1], [3, 11, 2], [0, 14, -2]];
      for (const [hx, hy, hz] of heads) {
        for (let y = 0; y < hy; y++) g.set(hx, y, hz, stem);
        g.set(hx + 1, Math.floor(hy * 0.5), hz, leaf);
        g.box(hx - 1, hy, hz - 1, 3, 2, 3, petal);
        g.set(hx, hy + 1, hz, center);
      }
      g.box(-3, 0, -3, 7, 2, 7, leaf);
    } else {
      // Capim dourado: touceira verde na base e hastes douradas reluzentes
      const base = 0x5c8432;
      g.box(-4, 0, -4, 9, 3, 9, base);
      const golds = [0xd4a438, 0xf2ca52, 0xe6b842];
      for (let hx = -4; hx <= 4; hx += 2) {
        for (let hz = -4; hz <= 4; hz += 2) {
          if ((hx + hz) % 3 === 0) continue;
          const hTop = 10 + ((Math.abs(hx * 3 + hz * 5)) % 6);
          const gCol = golds[Math.abs(hx + hz) % golds.length];
          for (let y = 3; y <= hTop; y++) {
            g.set(hx, y, hz, y < 6 ? base : gCol);
          }
          g.set(hx, hTop + 1, hz, 0xfef08a);
        }
      }
    }

    return g.build(vs, [0.5, 0, 0.5]).solid;
  };

  const treeMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.88,
    metalness: 0.02,
  });
  applyCloudShadowShader(treeMat);

  const dummy = new THREE.Object3D();
  const instTint = new THREE.Color();
  for (const [kind, list] of treesByKind) {
    const geo = buildVoxelTreeGeo(kind);
    const inst = new THREE.InstancedMesh(geo, treeMat, list.length);
    inst.castShadow = kind !== "capim" && kind !== "girassol";
    inst.receiveShadow = true;
    inst.frustumCulled = false;
    const [w, h] = TREE_SIZE[kind];
    list.forEach((t, i) => {
      const ty = elevationAt(map, t.x, t.y);
      const h1 = Math.sin(t.x * 12.9898 + t.y * 78.233) * 43758.5453;
      const frac = h1 - Math.floor(h1);
      const h2 = Math.sin(t.x * 39.346 + t.y * 11.135) * 24634.6345;
      const frac2 = h2 - Math.floor(h2);
      const widthVar = 0.92 + frac * 0.2;
      const heightVar = 0.92 + frac2 * 0.18;

      dummy.position.set(t.x, ty - 0.04, t.y);
      dummy.rotation.set((frac - 0.5) * 0.06, (t.x * 1.7 + t.y * 2.3) % (Math.PI * 2), (frac2 - 0.5) * 0.06);
      dummy.scale.set(w * t.scale * widthVar, h * t.scale * heightVar, w * t.scale * widthVar);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);

      const shade = 0.9 + frac * 0.2;
      instTint.setRGB(shade, shade * (0.98 + frac2 * 0.05), shade * 0.97);
      inst.setColorAt(i, instTint);
    });
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    group.add(inst);
  }

  // 6. Lixo urbano nas ruas externas, hidrantes e lixeiras no Centro (InstancedMeshes)
  const propLookup = new Map<number, { inst: THREE.InstancedMesh; index: number }>();
  const hideMatrix = new THREE.Matrix4().compose(
    new THREE.Vector3(0, -40, 0),
    new THREE.Quaternion(),
    new THREE.Vector3(0.0001, 0.0001, 0.0001),
  );

  const trashByKind = new Map<TrashKind, CityMap["trash"]>();
  for (const tp of map.trash ?? []) {
    let list = trashByKind.get(tp.kind);
    if (!list) trashByKind.set(tp.kind, (list = []));
    list.push(tp);
  }

  const addTrashInstanced = (
    kind: TrashKind,
    geo: THREE.BufferGeometry,
    mat: THREE.Material | THREE.Material[],
    opts: { y?: number; castShadow?: boolean; receiveShadow?: boolean; alignSlope?: boolean } = {},
  ) => {
    const list = trashByKind.get(kind);
    if (!list || list.length === 0) return;
    const inst = new THREE.InstancedMesh(geo, mat, list.length);
    inst.castShadow = opts.castShadow ?? true;
    inst.receiveShadow = opts.receiveShadow ?? true;
    inst.frustumCulled = false;
    const baseY = opts.y ?? 0;
    const upVec = new THREE.Vector3(0, 1, 0);
    const nVec = new THREE.Vector3();
    const qRot = new THREE.Quaternion();
    const qSlope = new THREE.Quaternion();
    for (let i = 0; i < list.length; i++) {
      const tp = list[i];
      const groundY = elevationAt(map, tp.x, tp.y);
      dummy.position.set(tp.x, groundY + baseY, tp.y);
      if (opts.alignSlope) {
        const sl = terrainSlopeAt(map, tp.x, tp.y);
        const ny = Math.sqrt(Math.max(0.02, 1 - sl.nx * sl.nx - sl.nz * sl.nz));
        nVec.set(sl.nx, ny, sl.nz).normalize();
        qSlope.setFromUnitVectors(upVec, nVec);
        qRot.setFromAxisAngle(upVec, tp.rot);
        dummy.quaternion.copy(qSlope).multiply(qRot);
      } else {
        dummy.rotation.set(0, tp.rot, 0);
      }
      dummy.scale.setScalar(tp.scale);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
      propLookup.set(tp.id, { inst, index: i });
    }
    inst.instanceMatrix.needsUpdate = true;
    group.add(inst);
  };

  // Sacos de lixo pretos e azuis em blocos Voxel empilhados
  const sacosGeo = mergeGeometries(
    [
      makeBoxGeo(0.42, 0.36, 0.42, -0.14, 0.18, 0.05, 0.2),
      makeBoxGeo(0.18, 0.12, 0.18, -0.14, 0.40, 0.05, 0.2),
      makeBoxGeo(0.36, 0.30, 0.36, 0.17, 0.15, -0.09, -0.35),
      makeBoxGeo(0.14, 0.10, 0.14, 0.17, 0.34, -0.09, -0.35),
    ],
    true,
  );
  if (sacosGeo) {
    const blackMat = new THREE.MeshStandardMaterial({ color: 0x1d2126, roughness: 0.45 });
    const blueMat = new THREE.MeshStandardMaterial({ color: 0x24405c, roughness: 0.45 });
    addTrashInstanced("saco_lixo", sacosGeo, [blackMat, blackMat, blueMat, blueMat]);
  }

  // Caçambas metálicas verdes gastas com tampa e monte de lixo
  const cacambaGeo = mergeGeometries(
    [
      makeBoxGeo(1.22, 0.72, 0.82, 0, 0.36, 0),
      makeBoxGeo(1.3, 0.1, 0.9, 0, 0.74, 0),
      makeBoxGeo(1.12, 0.18, 0.72, 0, 0.82, 0),
    ],
    true,
  );
  if (cacambaGeo) {
    const binBodyMat = new THREE.MeshStandardMaterial({ color: 0x3b593c, roughness: 0.78, metalness: 0.2 });
    const binTrimMat = new THREE.MeshStandardMaterial({ color: 0x2c422e, roughness: 0.75, metalness: 0.25 });
    const binTopMat = new THREE.MeshStandardMaterial({ color: 0x23272b, roughness: 0.9 });
    addTrashInstanced("cacamba", cacambaGeo, [binBodyMat, binTrimMat, binTopMat]);
  }

  // Caixas de papelão empilhadas
  const caixaGeo = mergeGeometries(
    [
      makeBoxGeo(0.56, 0.44, 0.48, -0.06, 0.22, 0.02, 0.1),
      makeBoxGeo(0.42, 0.34, 0.38, 0.12, 0.56, -0.04, -0.35),
    ],
    false,
  );
  if (caixaGeo) {
    addTrashInstanced(
      "caixa",
      caixaGeo,
      new THREE.MeshStandardMaterial({ color: 0xba8b57, roughness: 0.94 }),
    );
  }

  // Entulho (lascas de concreto e tijolos quebrados)
  const entulhoGeo = mergeGeometries(
    [
      makeBoxGeo(0.54, 0.14, 0.44, -0.08, 0.07, 0.04, 0.3),
      makeBoxGeo(0.32, 0.2, 0.26, 0.18, 0.1, -0.08, -0.4),
      makeBoxGeo(0.24, 0.12, 0.14, -0.04, 0.19, 0.05, 0.8),
      makeBoxGeo(0.22, 0.11, 0.13, 0.15, 0.24, -0.06, 0.2),
    ],
    true,
  );
  if (entulhoGeo) {
    const concreteMat = new THREE.MeshStandardMaterial({ color: 0x7d7870, roughness: 0.96 });
    const brickMat = new THREE.MeshStandardMaterial({ color: 0xa34c33, roughness: 0.92 });
    addTrashInstanced("entulho", entulhoGeo, [concreteMat, concreteMat, brickMat, brickMat]);
  }

  // Lixeiras públicas em estilo Voxel no Centro
  const lixeiraGeo = mergeGeometries(
    [
      makeBoxGeo(0.36, 0.76, 0.36, 0, 0.38, 0),
      makeBoxGeo(0.42, 0.14, 0.42, 0, 0.82, 0),
    ],
    true,
  );
  if (lixeiraGeo) {
    const greenBinMat = new THREE.MeshStandardMaterial({ color: 0x27694f, roughness: 0.55, metalness: 0.2 });
    const steelMat = new THREE.MeshStandardMaterial({ color: 0xd0d8de, roughness: 0.35, metalness: 0.65 });
    addTrashInstanced("lixeira", lixeiraGeo, [greenBinMat, steelMat]);
  }

  // Folhas e papéis soltos rentes ao chão (sem sombra dura, atravessável)
  const papelGeo = new THREE.PlaneGeometry(1.4, 1.4);
  papelGeo.rotateX(-Math.PI / 2);
  addTrashInstanced(
    "papel",
    papelGeo,
    new THREE.MeshStandardMaterial({
      map: getGroundLitterTexture(),
      alphaTest: 0.35,
      roughness: 0.95,
    }),
    { y: 0.045, castShadow: false, receiveShadow: true, alignSlope: true },
  );

  // Hidrantes vermelhos Voxel quebráveis nas esquinas das calçadas
  const hidranteGeo = mergeGeometries(
    [
      makeBoxGeo(0.42, 0.08, 0.42, 0, 0.04, 0),
      makeBoxGeo(0.28, 0.56, 0.28, 0, 0.36, 0),
      makeBoxGeo(0.36, 0.10, 0.36, 0, 0.66, 0),
      makeBoxGeo(0.14, 0.10, 0.14, 0, 0.74, 0),
      makeBoxGeo(0.44, 0.12, 0.12, 0, 0.48, 0),
      makeBoxGeo(0.12, 0.12, 0.22, 0, 0.48, 0.11),
    ],
    true,
  );
  if (hidranteGeo) {
    const hydrantRedMat = new THREE.MeshStandardMaterial({ color: 0xd92626, roughness: 0.48, metalness: 0.25 });
    const hydrantBaseMat = new THREE.MeshStandardMaterial({ color: 0x3f434a, roughness: 0.7, metalness: 0.55 });
    const hydrantSilverMat = new THREE.MeshStandardMaterial({ color: 0xd1d5db, roughness: 0.35, metalness: 0.75 });
    addTrashInstanced("hidrante", hidranteGeo, [
      hydrantBaseMat,
      hydrantRedMat,
      hydrantRedMat,
      hydrantSilverMat,
      hydrantSilverMat,
      hydrantBaseMat,
    ]);
  }

  // 6b. Coberturas e bombas 3D em Voxel dos Postos de Gasolina
  if ((map.gasStations?.length ?? 0) > 0) {
    const canopyTopMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.55, metalness: 0.1 });
    const canopyRedMat = new THREE.MeshStandardMaterial({ color: 0xd62828, roughness: 0.5, metalness: 0.15 });
    const canopyGoldMat = new THREE.MeshStandardMaterial({
      color: 0xfacc15,
      emissive: 0xf59e0b,
      emissiveIntensity: 0.35,
      roughness: 0.4,
    });
    const pillarMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.65, metalness: 0.25 });
    const islandMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.85 });
    const pumpBodyMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.45, metalness: 0.2 });
    const pumpHeadMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.4 });
    const pumpScreenMat = new THREE.MeshStandardMaterial({
      color: 0x0f172a,
      emissive: 0x38bdf8,
      emissiveIntensity: 0.85,
      roughness: 0.2,
    });
    const nozzleMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.6, metalness: 0.5 });

    const canopyTopGeo = new THREE.BoxGeometry(8.6, 0.42, 5.2);
    const canopyTrimGeo = new THREE.BoxGeometry(8.75, 0.24, 5.35);
    const canopyLightGeo = new THREE.BoxGeometry(8.82, 0.1, 5.42);
    const pillarGeo = new THREE.BoxGeometry(0.45, 3.85, 0.45);
    const islandGeo = new THREE.BoxGeometry(4.6, 0.16, 0.95);
    const pumpBaseGeo = new THREE.BoxGeometry(0.68, 1.35, 0.52);
    const pumpCapGeo = new THREE.BoxGeometry(0.74, 0.26, 0.58);
    const pumpScreenGeo = new THREE.BoxGeometry(0.48, 0.32, 0.56);
    const hoseGeo = new THREE.BoxGeometry(0.12, 0.62, 0.12);

    const stationGroup = new THREE.Group();
    for (const gs of map.gasStations) {
      const sy = elevationAt(map, gs.x, gs.y);
      const sg = new THREE.Group();
      sg.position.set(gs.x, sy, gs.y);
      sg.rotation.y = -gs.rot;

      const roof = new THREE.Mesh(canopyTopGeo, canopyTopMat);
      roof.position.y = 3.95;
      roof.castShadow = true;
      roof.receiveShadow = true;

      const trim = new THREE.Mesh(canopyTrimGeo, canopyRedMat);
      trim.position.y = 4.18;

      const neon = new THREE.Mesh(canopyLightGeo, canopyGoldMat);
      neon.position.y = 3.74;

      sg.add(roof, trim, neon);

      // 4 pilares nas bordas extremas (deixa pistas de rolagem centrais 100% livres)
      for (const px of [-3.65, 3.65]) {
        for (const pz of [-2.1, 2.1]) {
          const pil = new THREE.Mesh(pillarGeo, pillarMat);
          pil.position.set(px, 1.92, pz);
          pil.castShadow = true;
          sg.add(pil);
        }
      }

      const island = new THREE.Mesh(islandGeo, islandMat);
      island.position.y = 0.08;
      island.receiveShadow = true;
      sg.add(island);

      for (const bx of [-1.35, 1.35]) {
        const body = new THREE.Mesh(pumpBaseGeo, pumpBodyMat);
        body.position.set(bx, 0.82, 0);
        body.castShadow = true;
        const cap = new THREE.Mesh(pumpCapGeo, pumpHeadMat);
        cap.position.set(bx, 1.56, 0);
        const scr = new THREE.Mesh(pumpScreenGeo, pumpScreenMat);
        scr.position.set(bx, 1.15, 0);
        const hose = new THREE.Mesh(hoseGeo, nozzleMat);
        hose.position.set(bx + 0.38, 0.96, 0);
        sg.add(body, cap, scr, hose);
      }

      stationGroup.add(sg);
    }
    group.add(stationGroup);
  }

  // 6c. Canteiros das Fazendas / Clareiras, Cercas, Gado e Bancada Clandestina
  if ((map.farmFields?.length ?? 0) > 0) {
    const soilGeo = new THREE.BoxGeometry(2.2, 0.14, 2.2);
    const frameGeo = new THREE.BoxGeometry(2.42, 0.1, 2.42);
    const soilMat = new THREE.MeshStandardMaterial({ color: 0x3b2618, roughness: 0.96 });
    const frameMat = new THREE.MeshStandardMaterial({ color: 0x7c4a24, roughness: 0.88 });
    const illicitSoilMat = new THREE.MeshStandardMaterial({ color: 0x2a241b, roughness: 0.96 });
    const cowWhiteMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.8 });
    const cowSpotMat = new THREE.MeshStandardMaterial({ color: 0x27272a, roughness: 0.85 });
    const cowHornMat = new THREE.MeshStandardMaterial({ color: 0xd6d3d1, roughness: 0.6 });
    const fencePostG = new THREE.BoxGeometry(0.16, 0.95, 0.16);
    const fenceRailG = new THREE.BoxGeometry(2.4, 0.12, 0.1);
    const cowBodyG = new THREE.BoxGeometry(1.35, 0.72, 0.68);
    const cowHeadG = new THREE.BoxGeometry(0.45, 0.45, 0.48);
    const cowLegG = new THREE.BoxGeometry(0.18, 0.45, 0.18);
    const cowHornG = new THREE.BoxGeometry(0.08, 0.22, 0.08);
    const plotGroup = new THREE.Group();
    for (const field of map.farmFields) {
      for (const spot of field.plots) {
        const sy = elevationAt(map, spot.x, spot.y);
        if (!spot.illicit) {
          const frame = new THREE.Mesh(frameGeo, frameMat);
          frame.position.set(spot.x, sy + 0.05, spot.y);
          frame.receiveShadow = true;
          plotGroup.add(frame);
        }
        const soil = new THREE.Mesh(soilGeo, spot.illicit ? illicitSoilMat : soilMat);
        soil.position.set(spot.x, sy + 0.08, spot.y);
        soil.receiveShadow = true;
        plotGroup.add(soil);
      }

      if (!field.illicit) {
        // Cerca rústica norte/leste/oeste e boi/vaca voxel pastando nas fazendas
        const sy = elevationAt(map, field.x, field.y);
        for (let fi = -2; fi <= 2; fi++) {
          const px = field.x + fi * 2.4;
          const postN = new THREE.Mesh(fencePostG, frameMat);
          postN.position.set(px, sy + 0.47, field.y - 4.4);
          plotGroup.add(postN);
          if (fi < 2) {
            const railTop = new THREE.Mesh(fenceRailG, frameMat);
            railTop.position.set(px + 1.2, sy + 0.78, field.y - 4.4);
            const railMid = new THREE.Mesh(fenceRailG, frameMat);
            railMid.position.set(px + 1.2, sy + 0.45, field.y - 4.4);
            plotGroup.add(railTop, railMid);
          }
        }
        for (let ci = 0; ci < 3; ci++) {
          const cow = new THREE.Group();
          const cx = field.x - 5.5 + ci * 5.2;
          const cz = field.y - 6.4 - (ci % 2) * 1.4;
          const cy = elevationAt(map, cx, cz);
          cow.position.set(cx, cy, cz);
          cow.rotation.y = ci * 1.3 + 0.4;

          const body = new THREE.Mesh(cowBodyG, cowWhiteMat);
          body.position.y = 0.68;
          body.castShadow = true;
          const patch = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.5, 0.7), cowSpotMat);
          patch.position.set(-0.1, 0.72, 0);
          const head = new THREE.Mesh(cowHeadG, cowSpotMat);
          head.position.set(0.75, 0.88, 0);
          const hornL = new THREE.Mesh(cowHornG, cowHornMat);
          hornL.position.set(0.78, 1.15, -0.18);
          const hornR = new THREE.Mesh(cowHornG, cowHornMat);
          hornR.position.set(0.78, 1.15, 0.18);
          cow.add(body, patch, head, hornL, hornR);
          for (const [lx, lz] of [[-0.45, -0.22], [0.45, -0.22], [-0.45, 0.22], [0.45, 0.22]] as const) {
            const leg = new THREE.Mesh(cowLegG, cowWhiteMat);
            leg.position.set(lx, 0.22, lz);
            cow.add(leg);
          }
          plotGroup.add(cow);
        }
      }
    }
    group.add(plotGroup);
  }

  // Outdoors 3D nas rodovias e avenidas principais (Etapa 8)
  const billboardMats: THREE.MeshStandardMaterial[] = [];
  if ((map.billboards?.length ?? 0) > 0) {
    const texCache = new Map<number, THREE.CanvasTexture>();
    const bbPostMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.6, metalness: 0.55 });
    const bbFrameMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.7 });
    const bbLampMat = new THREE.MeshStandardMaterial({
      color: 0xfef9c3,
      emissive: 0xfef08a,
      emissiveIntensity: 0.7,
    });
    const bbPostG = new THREE.BoxGeometry(0.32, 4.6, 0.32);
    const bbBoardG = new THREE.BoxGeometry(7.6, 3.6, 0.28);
    const bbFaceG = new THREE.PlaneGeometry(7.2, 3.25);
    const bbLampG = new THREE.BoxGeometry(0.45, 0.14, 0.35);

    const bbGroup = new THREE.Group();
    for (const bb of map.billboards) {
      let tex = texCache.get(bb.theme);
      if (!tex) {
        tex = buildBillboardTexture(bb.theme);
        texCache.set(bb.theme, tex);
      }
      let faceMat = billboardMats[bb.theme];
      if (!faceMat) {
        faceMat = new THREE.MeshStandardMaterial({
          map: tex,
          emissiveMap: tex,
          emissive: new THREE.Color(0xffffff),
          emissiveIntensity: 0.18,
          roughness: 0.5,
        });
        billboardMats[bb.theme] = faceMat;
      }

      const bby = elevationAt(map, bb.x, bb.y);
      const bbg = new THREE.Group();
      bbg.position.set(bb.x, bby, bb.y);
      bbg.rotation.y = -bb.rot;

      const postL = new THREE.Mesh(bbPostG, bbPostMat);
      postL.position.set(-2.2, 2.3, 0);
      postL.castShadow = true;
      const postR = new THREE.Mesh(bbPostG, bbPostMat);
      postR.position.set(2.2, 2.3, 0);
      postR.castShadow = true;
      const board = new THREE.Mesh(bbBoardG, bbFrameMat);
      board.position.set(0, 5.2, 0);
      board.castShadow = true;

      const frontFace = new THREE.Mesh(bbFaceG, faceMat);
      frontFace.position.set(0, 5.2, 0.15);
      const backFace = new THREE.Mesh(bbFaceG, faceMat);
      backFace.position.set(0, 5.2, -0.15);
      backFace.rotation.y = Math.PI;

      bbg.add(postL, postR, board, frontFace, backFace);
      for (const lx of [-2.3, 0, 2.3]) {
        const lamp = new THREE.Mesh(bbLampG, bbLampMat);
        lamp.position.set(lx, 7.12, 0.35);
        bbg.add(lamp);
      }
      bbGroup.add(bbg);
    }
    group.add(bbGroup);
  }

  for (const sp of map.zones) {
    void sp;
  }
  // Placas 3D de casas à venda e fachada Concessionária
  if ((map.houses?.length ?? 0) > 0) {
    const signPostMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.7 });
    const signBoardMat = new THREE.MeshStandardMaterial({
      color: 0x16a34a,
      emissive: 0x15803d,
      emissiveIntensity: 0.35,
      roughness: 0.45,
    });
    const signStripeMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.4 });
    const postG = new THREE.BoxGeometry(0.14, 1.3, 0.14);
    const boardG = new THREE.BoxGeometry(1.15, 0.62, 0.12);
    const stripeG = new THREE.BoxGeometry(0.95, 0.18, 0.14);
    for (const h of map.houses) {
      const hy = elevationAt(map, h.doorX, h.doorY);
      const p1 = new THREE.Mesh(postG, signPostMat);
      p1.position.set(h.doorX + 1.4, hy + 0.65, h.doorY);
      const b = new THREE.Mesh(boardG, signBoardMat);
      b.position.set(h.doorX + 1.4, hy + 1.15, h.doorY);
      const s = new THREE.Mesh(stripeG, signStripeMat);
      s.position.set(h.doorX + 1.4, hy + 1.15, h.doorY);
      group.add(p1, b, s);
    }
  }

  // Bancada clandestina
  {
    const benchMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.55, metalness: 0.45 });
    const labGlassMat = new THREE.MeshStandardMaterial({
      color: 0xa855f7,
      emissive: 0x9333ea,
      emissiveIntensity: 0.65,
      roughness: 0.25,
    });
    const lx = 154 * 4;
    const lz = 757 * 4;
    const ly = elevationAt(map, lx, lz);
    const table = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.9, 1.1), benchMat);
    table.position.set(lx, ly + 0.45, lz);
    table.castShadow = true;
    const flask = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.45, 0.42), labGlassMat);
    flask.position.set(lx - 0.5, ly + 1.12, lz);
    const box = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.35, 0.5), labGlassMat);
    box.position.set(lx + 0.5, ly + 1.07, lz);
    group.add(table, flask, box);
  }

  // 7. Postes de luz brasileiros e cabos elétricos pelas ruas e casas
  const power = buildPowerNetwork(map);
  group.add(power.group);

  // 8. Semáforos sincronizados nos cruzamentos das avenidas
  interface SignalController {
    phaseOffset: number;
    lastNs?: SignalColor;
    lastEw?: SignalColor;
    nsMats: { red: THREE.MeshStandardMaterial; yellow: THREE.MeshStandardMaterial; green: THREE.MeshStandardMaterial };
    ewMats: { red: THREE.MeshStandardMaterial; yellow: THREE.MeshStandardMaterial; green: THREE.MeshStandardMaterial };
  }
  const signalControllers: SignalController[] = [];
  if ((map.trafficLights?.length ?? 0) > 0) {
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x262a31, roughness: 0.65, metalness: 0.65 });
    const housingMat = new THREE.MeshStandardMaterial({ color: 0x16181d, roughness: 0.75, metalness: 0.3 });
    const postGeo = new THREE.CylinderGeometry(0.1, 0.13, 4.8, 8);
    const armGeo = new THREE.CylinderGeometry(0.065, 0.085, 3.4, 8);
    const headBoxGeo = new THREE.BoxGeometry(0.38, 0.92, 0.38);
    const lensGeo = new THREE.SphereGeometry(0.125, 8, 8);

    const makeLensMats = () => ({
      red: new THREE.MeshStandardMaterial({
        color: 0x551212,
        emissive: 0xff2222,
        emissiveIntensity: 0.08,
        roughness: 0.35,
      }),
      yellow: new THREE.MeshStandardMaterial({
        color: 0x554410,
        emissive: 0xffb800,
        emissiveIntensity: 0.08,
        roughness: 0.35,
      }),
      green: new THREE.MeshStandardMaterial({
        color: 0x104422,
        emissive: 0x18f26a,
        emissiveIntensity: 0.08,
        roughness: 0.35,
      }),
    });

    const addTrafficArm = (
      parent: THREE.Group,
      px: number,
      pz: number,
      armDirX: number,
      armDirZ: number,
      mats: { red: THREE.MeshStandardMaterial; yellow: THREE.MeshStandardMaterial; green: THREE.MeshStandardMaterial },
    ) => {
      const py = elevationAt(map, px, pz);
      const pole = new THREE.Mesh(postGeo, poleMat);
      pole.position.set(px, py + 2.1, pz);
      pole.castShadow = true;
      parent.add(pole);

      const arm = new THREE.Mesh(armGeo, poleMat);
      if (armDirX !== 0) {
        arm.rotation.z = Math.PI / 2;
        arm.position.set(px + armDirX * 1.6, py + 4.38, pz);
      } else {
        arm.rotation.x = Math.PI / 2;
        arm.position.set(px, py + 4.38, pz + armDirZ * 1.6);
      }
      parent.add(arm);

      const hx = px + armDirX * 2.85;
      const hz = pz + armDirZ * 2.85;
      const head = new THREE.Mesh(headBoxGeo, housingMat);
      head.position.set(hx, py + 4.18, hz);
      parent.add(head);

      const rMesh = new THREE.Mesh(lensGeo, mats.red);
      rMesh.position.set(hx, py + 4.45, hz);
      const yMesh = new THREE.Mesh(lensGeo, mats.yellow);
      yMesh.position.set(hx, py + 4.18, hz);
      const gMesh = new THREE.Mesh(lensGeo, mats.green);
      gMesh.position.set(hx, py + 3.91, hz);
      parent.add(rMesh, yMesh, gMesh);
    };

    const sigGroup = new THREE.Group();
    for (const tl of map.trafficLights) {
      const off = tl.halfW + 1.05;
      const nsMats = makeLensMats();
      const ewMats = makeLensMats();
      // Cantos NE e SO cobrem tráfego N-S; cantos NO e SE cobrem tráfego L-O
      addTrafficArm(sigGroup, tl.x + off, tl.y - off, -1, 0, nsMats);
      addTrafficArm(sigGroup, tl.x - off, tl.y + off, 1, 0, nsMats);
      addTrafficArm(sigGroup, tl.x - off, tl.y - off, 0, 1, ewMats);
      addTrafficArm(sigGroup, tl.x + off, tl.y + off, 0, -1, ewMats);
      signalControllers.push({ phaseOffset: tl.phaseOffset, nsMats, ewMats });
    }
    group.add(sigGroup);
  }

  const applySignalColor = (
    mats: { red: THREE.MeshStandardMaterial; yellow: THREE.MeshStandardMaterial; green: THREE.MeshStandardMaterial },
    color: SignalColor,
  ) => {
    mats.red.emissiveIntensity = color === "red" ? 2.6 : 0.06;
    mats.yellow.emissiveIntensity = color === "yellow" ? 2.5 : 0.06;
    mats.green.emissiveIntensity = color === "green" ? 2.4 : 0.06;
  };

  const activeOccluded = new Map<number, number>();
  let waterCustomTex: THREE.Texture | null = null;
  let waterCustomActive = false;

  const syncTexturePack = () => {
    for (const w of wallMatEntries) {
      const custom = texturePack.getFacadeMaps(w.style, w.color);
      if (custom) {
        w.mat.map = custom.map;
        w.mat.bumpMap = custom.bumpMap;
        w.mat.bumpScale = 0.035;
        w.mat.emissiveMap = custom.emissiveMap;
      } else {
        w.mat.map = getFacadeTexture(w.style, w.color);
        w.mat.bumpMap = FLAT_BUMP_1X1_TEX;
        w.mat.bumpScale = 0;
        w.mat.emissiveMap = getFacadeEmissiveTexture(w.style, w.color);
      }
    }

    const white = new THREE.Color(0xffffff);
    for (const r of roofSurfaceEntries) {
      const asset = texturePack.get(r.slot);
      if (asset) {
        r.mat.map = asset.tex;
        r.mat.bumpMap = asset.bumpTex;
        r.mat.bumpScale = 0.04;
        r.mat.color.setHex(r.origColor).lerp(white, r.slot === "telhado_barro" ? 0.8 : 0.88);
      } else {
        r.mat.map = WHITE_1X1_TEX;
        r.mat.bumpMap = FLAT_BUMP_1X1_TEX;
        r.mat.bumpScale = 0;
        r.mat.color.setHex(r.origColor);
      }
    }

    if (railsMat) {
      const concrete = texturePack.get("muro_concreto");
      if (concrete) {
        railsMat.map = concrete.tex;
        railsMat.bumpMap = concrete.bumpTex;
        railsMat.bumpScale = 0.04;
        railsMat.color.setHex(0xffffff);
      } else {
        railsMat.map = WHITE_1X1_TEX;
        railsMat.bumpMap = FLAT_BUMP_1X1_TEX;
        railsMat.bumpScale = 0;
        railsMat.color.setHex(0xc2beb4);
      }
    }

    const waterAsset = texturePack.get("chao_agua");
    if (waterCustomTex) {
      waterCustomTex.dispose();
      waterCustomTex = null;
    }
    if (waterAsset) {
      const wt = new THREE.Texture(waterAsset.image);
      wt.wrapS = THREE.RepeatWrapping;
      wt.wrapT = THREE.RepeatWrapping;
      wt.magFilter = THREE.LinearFilter;
      wt.minFilter = THREE.LinearMipmapLinearFilter;
      wt.generateMipmaps = true;
      wt.anisotropy = 16;
      wt.repeat.set(worldW / 8, worldH / 8);
      wt.colorSpace = THREE.SRGBColorSpace;
      wt.needsUpdate = true;
      waterCustomTex = wt;
      waterMat.map = wt;
      waterMat.color.setHex(0xffffff);
      waterCustomActive = true;
    } else {
      waterMat.map = WHITE_1X1_TEX;
      waterMat.color.setHex(0x58c4dc);
      waterCustomActive = false;
    }
  };

  syncTexturePack();
  texturePack.onChange(syncTexturePack);

  return {
    group,
    groundMeshes,
    poles: power.poles,
    hideTrashProp(propId: number) {
      const entry = propLookup.get(propId);
      if (!entry) return;
      entry.inst.setMatrixAt(entry.index, hideMatrix);
      entry.inst.instanceMatrix.needsUpdate = true;
      propLookup.delete(propId);
    },
    update(worldTime: number) {
      if (waterCustomActive && waterCustomTex) {
        waterCustomTex.offset.set((worldTime * 0.012) % 1, (worldTime * 0.008) % 1);
        waterMat.opacity = 0.54 + Math.sin(worldTime * 1.45) * 0.05;
      } else {
        waterMat.opacity = 0.13 + Math.sin(worldTime * 1.45) * 0.04;
      }
      for (let i = 0; i < signalControllers.length; i++) {
        const sc = signalControllers[i];
        const ns = getTrafficSignal(worldTime, sc.phaseOffset, "ns");
        const ew = getTrafficSignal(worldTime, sc.phaseOffset, "ew");
        if (sc.lastNs !== ns) {
          sc.lastNs = ns;
          applySignalColor(sc.nsMats, ns);
        }
        if (sc.lastEw !== ew) {
          sc.lastEw = ew;
          applySignalColor(sc.ewMats, ew);
        }
      }
    },
    updateBuildingOcclusion(
      dt: number,
      camPos: THREE.Vector3,
      targetX: number,
      targetY: number,
      targetZ: number,
      enableFade = true,
    ) {
      const aimY = targetY + 0.9;
      const dx = targetX - camPos.x;
      const dy = aimY - camPos.y;
      const dz = targetZ - camPos.z;
      const minX = Math.min(targetX, camPos.x) - 6.0;
      const maxX = Math.max(targetX, camPos.x) + 6.0;
      const minZ = Math.min(targetZ, camPos.z) - 6.0;
      const maxZ = Math.max(targetZ, camPos.z) + 6.0;

      const hitIndices = new Set<number>();
      if (enableFade) {
        for (let i = 0; i < buildingBoxes.length; i++) {
          const box = buildingBoxes[i];
          if (box.z1 < minZ || box.z0 > maxZ || box.x1 < minX || box.x0 > maxX) continue;
          if (
            rayIntersectsAABB(
              camPos.x,
              camPos.y,
              camPos.z,
              dx,
              dy,
              dz,
              box.x0 - 1.35,
              box.y0,
              box.z0 - 1.0,
              box.x1 + 1.35,
              box.y1,
              box.z1 + 1.0,
            )
          ) {
            hitIndices.add(i);
            if (!activeOccluded.has(i)) activeOccluded.set(i, 0);
          }
        }
      }

      const fadeInK = 1 - Math.exp(-11 * dt);
      const fadeOutK = 1 - Math.exp(-9 * dt);
      for (const [idx, alpha] of activeOccluded) {
        if (hitIndices.has(idx)) {
          activeOccluded.set(idx, alpha + (0.74 - alpha) * fadeInK);
        } else {
          const next = alpha * (1 - fadeOutK);
          if (next < 0.01) activeOccluded.delete(idx);
          else activeOccluded.set(idx, next);
        }
      }

      const sorted = Array.from(activeOccluded.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, MAX_OCC_BOXES);

      for (let s = 0; s < MAX_OCC_BOXES; s++) {
        if (s < sorted.length) {
          const [idx, alpha] = sorted[s];
          const box = buildingBoxes[idx];
          occMinUniforms[s].set(box.x0, box.y0, box.z0, alpha);
          occMaxUniforms[s].set(box.x1, box.y1, box.z1, 0);
        } else {
          occMinUniforms[s].set(1e9, 1e9, 1e9, 0);
          occMaxUniforms[s].set(-1e9, -1e9, -1e9, 0);
        }
      }
    },
    clampCameraSegment(ax: number, ay: number, az: number, bx: number, by: number, bz: number): number {
      const dx = bx - ax;
      const dy = by - ay;
      const dz = bz - az;
      const pad = 0.34;
      const minX = Math.min(ax, bx) - pad;
      const maxX = Math.max(ax, bx) + pad;
      const minZ = Math.min(az, bz) - pad;
      const maxZ = Math.max(az, bz) + pad;
      let bestT = 1;
      for (let i = 0; i < buildingBoxes.length; i++) {
        const box = buildingBoxes[i];
        if (box.x1 < minX || box.x0 > maxX || box.z1 < minZ || box.z0 > maxZ) continue;
        const x0 = box.x0 - pad;
        const x1 = box.x1 + pad;
        const y0 = box.y0;
        const y1 = box.y1 + 0.25;
        const z0 = box.z0 - pad;
        const z1 = box.z1 + pad;
        if (ax >= x0 && ax <= x1 && ay >= y0 && ay <= y1 && az >= z0 && az <= z1) continue;
        const tEnter = raySegmentAABBEntry(ax, ay, az, dx, dy, dz, x0, y0, z0, x1, y1, z1);
        if (tEnter !== null && tEnter > 0 && tEnter < bestT) {
          bestT = tEnter;
        }
      }
      return bestT < 1 ? Math.max(0.16, bestT - 0.02) : 1;
    },
    raycastBuildings(
      ox: number,
      oy: number,
      oz: number,
      dx: number,
      dy: number,
      dz: number,
      maxDist: number,
      minDist = 0,
    ): number | null {
      const sdx = dx * maxDist;
      const sdy = dy * maxDist;
      const sdz = dz * maxDist;
      const bx = ox + sdx;
      const bz = oz + sdz;
      const minX = Math.min(ox, bx);
      const maxX = Math.max(ox, bx);
      const minZ = Math.min(oz, bz);
      const maxZ = Math.max(oz, bz);
      let bestDist = maxDist;
      let hit = false;
      for (let i = 0; i < buildingBoxes.length; i++) {
        const box = buildingBoxes[i];
        if (box.x1 < minX || box.x0 > maxX || box.z1 < minZ || box.z0 > maxZ) continue;
        const tNorm = raySegmentAABBEntry(ox, oy, oz, sdx, sdy, sdz, box.x0, box.y0, box.z0, box.x1, box.y1, box.z1);
        if (tNorm !== null) {
          const hitDist = tNorm * maxDist;
          if (hitDist >= minDist && hitDist < bestDist) {
            bestDist = hitDist;
            hit = true;
          }
        }
      }
      return hit ? bestDist : null;
    },
    setNight(nightFactor: number, rainWetness = 0) {
      const nf = Math.max(0, Math.min(1, nightFactor));
      const winGlow = Math.max(0, Math.min(1, (nf - 0.12) / 0.78)) * 1.15;
      for (const m of wallMats) {
        m.emissiveIntensity = winGlow;
      }
      const bbGlow = 0.14 + nf * 0.75;
      for (const bm of billboardMats) {
        if (bm) bm.emissiveIntensity = bbGlow;
      }
      power.setNight(nf, rainWetness);
    },
    setWeather(rainWetness: number) {
      const wet = Math.max(0, Math.min(1, rainWetness));
      const rough = 0.92 - wet * 0.48;
      const metal = wet * 0.14;
      for (const gm of groundMats) {
        gm.roughness = rough;
        gm.metalness = metal;
      }
      vectorRoads.setWeather(rainWetness);
    },
  };
}
