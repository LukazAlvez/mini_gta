import * as THREE from "three";
import {
  appearanceKey,
  SKIN_RAMPS,
  type CharacterAppearance,
  type Rgb,
} from "@cc/shared";
import { VoxelGrid } from "./voxelEngine";
import { applyCloudShadowShader } from "./cloudShadows";
import {
  buildVoxelWeaponMesh,
  getVoxelWeapon,
  type VoxelWeaponAsset,
} from "./voxelWeapons";
import type { SpriteDir } from "./spriteSheet";

const VOX = 0.056; // ~29 voxels = 1.62m de altura
const KNEE_Y = -4.5 * VOX;
const ELBOW_Y = -4.3 * VOX;
const HAND_Y = -4.1 * VOX;
const SHOULDER_Y = 8.5 * VOX;
const SHOULDER_Z = 4.8 * VOX;
const ARM_L1 = 4.3 * VOX;
const ARM_L2 = 4.1 * VOX;

export interface VoxelCharRig {
  root: THREE.Group;
  facingRoot: THREE.Group;
  pelvis: THREE.Group;
  torsoGroup: THREE.Group;
  headGroup: THREE.Group;
  legL: THREE.Group;
  kneeL: THREE.Group;
  legR: THREE.Group;
  kneeR: THREE.Group;
  armL: THREE.Group;
  elbowL: THREE.Group;
  armR: THREE.Group;
  elbowR: THREE.Group;
  weaponMount: THREE.Group;
  weaponGroup: THREE.Group | null;
  weaponId: string | null;
  weaponAsset: VoxelWeaponAsset | null;
  vestMesh: THREE.Mesh;
  bags: {
    pouch: THREE.Mesh;
    backpack: THREE.Mesh;
    tactical: THREE.Mesh;
  };
  charMat: THREE.MeshStandardMaterial;
  equipMat: THREE.MeshStandardMaterial;
  key: string;
  aimBlend: number;
  moveBlend: number;
  runBlend: number;
  gaitPhase: number;
  turnLean: number;
  prevFaceAngle: number;
  reloadTotal: number;
  lastElapsed: number;
  airBlend: number;
  landSquash: number;
  wasAirborne: boolean;
  peakAirY: number;
  jumpLeadSign: number;
  lastJumpKind: "idle" | "walk" | "run";
}

export interface VoxelCharPoseState {
  faceAngle: number;
  moving: boolean;
  running: boolean;
  vx?: number;
  vz?: number;
  airY?: number;
  airVelY?: number;
  jumpKind?: "idle" | "walk" | "run";
  aimPitch?: number;
  inMoto: boolean;
  /** Sentado dentro de um carro com cockpit (GT-86 etc.) */
  inCar?: boolean;
  /** true = motorista (mãos no volante), false = passageiro (mãos no colo) */
  isDriver?: boolean;
  /** Valor de direção do volante (-1..1) para animar as mãos do motorista */
  carSteer?: number;
  dead: boolean;
  deadRollSign: number;
  swimming?: boolean;
  elapsed: number;
  phaseOffset: number;
  staticPhase?: number;
  weaponId: string | null;
  aiming: boolean;
  reloading: number;
  recoil: number;
  meleeSwing: number;
  meleeDir: number;
  meleeStyle?: string;
  cooldown: number;
  hasVest: boolean;
  bagId: string;
}

function rgbToHex(rgb: Rgb): number {
  return ((rgb[0] & 0xff) << 16) | ((rgb[1] & 0xff) << 8) | (rgb[2] & 0xff);
}

function parseHex(hex: string, fallback = 0x888888): number {
  const clean = hex.trim().replace(/^#/, "");
  if (clean.length === 6) {
    const n = Number.parseInt(clean, 16);
    if (!Number.isNaN(n)) return n;
  }
  return fallback;
}

function shadeHex(hexNum: number, factor: number): number {
  const r = Math.max(0, Math.min(255, Math.round(((hexNum >> 16) & 0xff) * factor)));
  const g = Math.max(0, Math.min(255, Math.round(((hexNum >> 8) & 0xff) * factor)));
  const b = Math.max(0, Math.min(255, Math.round((hexNum & 0xff) * factor)));
  return (r << 16) | (g << 8) | b;
}

// ---------- Geometrias compartilhadas e cacheadas de Colete e Bolsas 3D ----------
let cachedVestGeo: THREE.BufferGeometry | null = null;
let cachedBagGeos: {
  pouch: THREE.BufferGeometry;
  backpack: THREE.BufferGeometry;
  tactical: THREE.BufferGeometry;
} | null = null;

function getVestGeometry(): THREE.BufferGeometry {
  if (cachedVestGeo) return cachedVestGeo;
  const g = new VoxelGrid();
  const base = 0x262f3a;
  const dark = 0x1a2129;
  const pouch = 0x354150;
  const badge = 0xd9a738;
  // Placa frontal e traseira cobrindo o tronco (mesma origem [-0.5, 0, -0.5] do tronco)
  // Tronco ocupa x=-2..2, y=2..9, z=-3..3; colete abraça x=-3..3, y=3..8, z=-4..4
  g.box(-3, 3, -3, 1, 5, 7, base); // Costas
  g.box(3, 3, -3, 1, 5, 7, base); // Peitoral
  // Ombros
  g.box(-2, 8, -3, 5, 2, 2, dark);
  g.box(-2, 8, 2, 5, 2, 2, dark);
  // Laterais / faixas abdominais
  g.box(-2, 4, -4, 5, 3, 1, dark);
  g.box(-2, 4, 4, 5, 3, 1, dark);
  // Bolsos frontais + distintivo
  g.box(4, 3, -2, 1, 2, 2, pouch);
  g.box(4, 3, 1, 1, 2, 2, pouch);
  g.box(4, 6, 1, 1, 1, 2, badge);
  // Painel MOLLE traseiro
  g.box(-4, 5, -2, 1, 2, 5, pouch);

  cachedVestGeo = g.build(VOX, [0.5, 0, 0.5]).solid;
  return cachedVestGeo;
}

function getBagGeometries(): {
  pouch: THREE.BufferGeometry;
  backpack: THREE.BufferGeometry;
  tactical: THREE.BufferGeometry;
} {
  if (cachedBagGeos) return cachedBagGeos;

  // 1) POUNCH: Bolsa transversal azul-marinho com fivela prateada (modelo inferior da referência)
  const pouchGrid = new VoxelGrid();
  const navy = 0x2a3b66;
  const navyDark = 0x1b2644;
  const navyLight = 0x3f548c;
  const silver = 0xdce3ee;
  // Alça diagonal cruzando o peito e costas (em grid VOX*0.65 para maior definição)
  const vsP = VOX * 0.52;
  for (let i = 0; i <= 14; i++) {
    const t = i / 14;
    const z = Math.round(-6 + t * 13);
    const y = Math.round(18 - t * 12);
    pouchGrid.set(5, y, z, navyDark);
    pouchGrid.set(-6, y, z, navyDark);
    if (i <= 2) {
      for (let x = -5; x <= 5; x++) pouchGrid.set(x, 19, z, navyDark);
    }
  }
  // Bolsa lateral apoiada no quadril direito/traseiro fora do tronco
  pouchGrid.box(-3, 1, 7, 6, 5, 5, navy);
  pouchGrid.box(-2, 6, 7, 4, 1, 5, navyLight); // Tampa arredondada
  pouchGrid.box(-2, 2, 12, 4, 3, 1, navyDark); // Bolso externo voltado para fora
  pouchGrid.box(0, 2, 12, 2, 1, 1, silver); // Fivela/etiqueta prateada no canto

  // 2) BACKPACK (Mala / Duffle Preta e Dourada - modelo do meio da referência)
  const duffleGrid = new VoxelGrid();
  const blk = 0x25272c;
  const blkDark = 0x18191d;
  const blkHi = 0x3b3f47;
  const gold = 0xf5a623;
  const goldHi = 0xffcf4a;
  // Corpo cilíndrico horizontal atrás das costas (em X negativo)
  duffleGrid.box(-11, 4, -6, 6, 6, 13, blk);
  duffleGrid.box(-11, 3, -5, 6, 1, 11, blkDark); // Base arredondada
  duffleGrid.box(-11, 10, -5, 6, 1, 11, blkHi); // Topo
  // Tiras douradas verticais ao redor + alças duplas no topo
  for (const tz of [-3, 3]) {
    duffleGrid.box(-12, 4, tz, 7, 7, 1, gold);
    duffleGrid.box(-10, 11, tz, 4, 2, 1, goldHi);
    duffleGrid.box(-9, 13, tz, 2, 1, 1, blk); // Pegador central das alças
  }
  // Logo dourado no centro da face traseira
  duffleGrid.box(-12, 6, -1, 1, 2, 3, goldHi);
  duffleGrid.set(-12, 7, 0, blkDark);

  // 3) TACTICAL: Mochila tática militar camuflada (modelo superior da referência)
  const tacGrid = new VoxelGrid();
  const olive = 0x556633;
  const oliveDark = 0x35421f;
  const tan = 0xc3ad79;
  // Corpo nas costas (x = -12..-6, y = 3..15, z = -5..5)
  for (let x = -12; x <= -6; x++) {
    for (let y = 3; y <= 15; y++) {
      for (let z = -5; z <= 5; z++) {
        // Borda arredondada superior
        if (y === 15 && (Math.abs(z) === 5 || x === -12)) continue;
        // Padrão camuflado determinístico em ondas
        const p = (x * 7 + y * 5 + z * 3) & 7;
        const col = p === 0 || p === 3 ? tan : p === 2 || p === 6 ? oliveDark : olive;
        tacGrid.set(x, y, z, col);
      }
    }
  }
  // Bolsos laterais e aba superior
  tacGrid.box(-13, 10, -5, 2, 5, 11, olive);
  // Alça de mão superior
  tacGrid.box(-10, 16, -1, 2, 2, 3, oliveDark);
  // Duas correias verticais com fivelas metálicas na frente da mochila (-X)
  for (const tz of [-3, 2]) {
    tacGrid.box(-14, 4, tz, 1, 9, 2, oliveDark);
    tacGrid.box(-14, 8, tz, 1, 2, 2, silver); // Fivela prateada
  }
  // Alças acolchoadas passando pelos ombros até o peito sem entrar na malha
  for (const tz of [-4, 3]) {
    tacGrid.box(-6, 18, tz, 11, 1, 2, olive);
    tacGrid.box(-6, 15, tz, 1, 3, 2, olive);
    tacGrid.box(5, 7, tz, 1, 11, 2, oliveDark);
  }

  cachedBagGeos = {
    pouch: pouchGrid.build(vsP, [0.5, 0, 0.5]).solid,
    backpack: duffleGrid.build(vsP, [0.5, 0, 0.5]).solid,
    tactical: tacGrid.build(vsP, [0.5, 0, 0.5]).solid,
  };
  return cachedBagGeos;
}

// ---------- Construtor das geometrias de cada parte do corpo em Voxel ----------
interface CharPartGeos {
  torso: THREE.BufferGeometry;
  head: THREE.BufferGeometry;
  thighL: THREE.BufferGeometry;
  shinL: THREE.BufferGeometry;
  thighR: THREE.BufferGeometry;
  shinR: THREE.BufferGeometry;
  upperArmL: THREE.BufferGeometry;
  forearmL: THREE.BufferGeometry;
  upperArmR: THREE.BufferGeometry;
  forearmR: THREE.BufferGeometry;
}

const partGeoCache = new Map<string, CharPartGeos>();

function buildCharPartGeos(app: CharacterAppearance): CharPartGeos {
  const key = appearanceKey(app);
  const hit = partGeoCache.get(key);
  if (hit) return hit;

  const skinRamp = SKIN_RAMPS[app.skin] ?? SKIN_RAMPS.clara;
  const skinBase = rgbToHex(skinRamp[2]);
  const skinShadow = rgbToHex(skinRamp[1]);
  const skinDark = rgbToHex(skinRamp[0]);

  const hairCol = parseHex(app.hairColor, 0x241914);
  const hairDark = shadeHex(hairCol, 0.72);
  const hairLight = shadeHex(hairCol, 1.18);

  const topCol = parseHex(app.topColor, 0x3b82f6);
  const topDark = shadeHex(topCol, 0.78);
  const topAcc = parseHex(app.topAccent, 0xffffff);

  const botCol = parseHex(app.bottomColor, 0x1e293b);
  const botDark = shadeHex(botCol, 0.76);

  const shoeCol = parseHex(app.shoeColor, 0xf1f5f9);
  const shoeDark = shadeHex(shoeCol, 0.72);

  const accCol = parseHex(app.accessoryColor, 0xdc2626);
  const accDark = shadeHex(accCol, 0.74);

  // 1) TORSO (eixo Y = 0..10 relativo à bacia)
  const torsoG = new VoxelGrid();
  // Quadril / cinto (y = 0..1)
  torsoG.box(-2, 0, -3, 5, 2, 7, botCol);
  torsoG.box(-2, 1, -3, 5, 1, 7, botDark);
  torsoG.set(2, 1, 0, 0xd6b04d); // Fivela
  if (app.bottomStyle === "saia") {
    torsoG.box(-3, -2, -4, 7, 3, 9, botCol);
    torsoG.box(-3, -2, -4, 7, 1, 9, botDark);
  }
  // Peitoral / camisa (y = 2..9)
  const torsoMainCol = app.topStyle === "regata" ? skinBase : topCol;
  torsoG.box(-2, 2, -3, 5, 8, 7, topCol);
  // Arredonda ombros e laterais sutis
  torsoG.clear(-2, 9, -3);
  torsoG.clear(-2, 9, 3);
  torsoG.clear(2, 9, -3);
  torsoG.clear(2, 9, 3);

  if (app.topStyle === "regata") {
    // Ombros e pescoço de fora
    torsoG.box(-2, 7, -3, 5, 3, 1, skinBase);
    torsoG.box(-2, 7, 3, 5, 3, 1, skinBase);
    torsoG.box(2, 8, -1, 1, 2, 3, skinBase);
    torsoG.box(-2, 8, -1, 1, 2, 3, skinBase);
    // Debrum na gola
    torsoG.box(2, 7, -1, 1, 1, 3, topAcc);
  } else if (app.topStyle === "jaqueta") {
    // Frente aberta com camisa interna (`topAcc`)
    torsoG.box(2, 2, -1, 1, 7, 3, topAcc);
    torsoG.box(2, 8, -2, 1, 2, 1, topDark);
    torsoG.box(2, 8, 2, 1, 2, 1, topDark);
    torsoG.box(-2, 2, -3, 1, 1, 7, topDark);
  } else if (app.topStyle === "camisa") {
    // Gola e botões centrais
    torsoG.box(2, 8, -1, 1, 2, 3, topAcc);
    for (let y = 3; y <= 7; y += 2) torsoG.set(2, y, 0, topAcc);
  } else {
    // Camiseta: gola simples
    torsoG.box(2, 9, -1, 1, 1, 3, topAcc);
    torsoG.box(-2, 2, -3, 5, 1, 7, topDark);
  }
  // Pescoço
  torsoG.box(-1, 10, -1, 3, 1, 3, skinShadow);
  void torsoMainCol;

  // 2) CABEÇA + CABELO + ACESSÓRIOS (Y = 0..7 relativo ao pescoço)
  const headG = new VoxelGrid();
  headG.box(-3, 0, -3, 7, 7, 7, skinBase);
  // Sombra sutil sob o queixo
  headG.box(2, 0, -2, 1, 1, 5, skinShadow);
  // Orelhas laterais
  headG.box(0, 2, -4, 2, 2, 1, skinShadow);
  headG.box(0, 2, 4, 2, 2, 1, skinShadow);
  // Olhos e sobrancelhas na face (+X)
  headG.set(3, 3, -2, 0x16161d);
  headG.set(3, 3, 2, 0x16161d);
  headG.set(3, 4, -2, hairDark);
  headG.set(3, 4, 2, hairDark);
  headG.set(3, 2, 0, skinShadow); // Nariz sutil
  headG.set(3, 1, 0, skinDark);

  // Cabelos
  if (app.hairStyle === "curto") {
    headG.box(-3, 6, -3, 7, 2, 7, hairCol);
    headG.box(-4, 3, -3, 1, 4, 7, hairCol);
    headG.box(-3, 4, -4, 4, 3, 1, hairDark);
    headG.box(-3, 4, 4, 4, 3, 1, hairDark);
    headG.box(3, 5, -3, 1, 2, 7, hairLight);
  } else if (app.hairStyle === "crespo") {
    headG.fillEllipsoid(-0.5, 6.5, 0, 4.4, 3.2, 4.4, (x, y) =>
      (x + y) % 3 === 0 ? hairDark : hairCol,
    );
    // Garante rosto frontal livre
    headG.box(3, 1, -2, 2, 4, 5, skinBase);
    headG.set(3, 3, -2, 0x16161d);
    headG.set(3, 3, 2, 0x16161d);
    headG.set(3, 2, 0, skinShadow);
  } else if (app.hairStyle === "longo") {
    headG.box(-3, 6, -3, 7, 2, 7, hairCol);
    headG.box(-4, -3, -4, 2, 10, 9, hairCol);
    headG.box(-4, -3, -3, 1, 9, 7, hairDark);
    headG.box(-2, 1, -4, 3, 6, 1, hairCol);
    headG.box(-2, 1, 4, 3, 6, 1, hairCol);
    headG.box(2, 6, -3, 2, 1, 7, hairLight);
  } else if (app.hairStyle === "coque") {
    headG.box(-3, 6, -3, 7, 2, 7, hairCol);
    headG.box(-4, 3, -3, 1, 4, 7, hairDark);
    headG.box(-6, 6, -2, 3, 3, 5, hairCol); // Coque alto atrás
    headG.box(-5, 9, -1, 2, 1, 3, hairLight);
  } else if (app.hairStyle === "topete") {
    headG.box(-3, 6, -3, 6, 1, 7, hairDark);
    headG.box(-4, 4, -3, 1, 3, 7, hairDark);
    headG.box(0, 7, -2, 5, 3, 5, hairCol); // Topete alto à frente
    headG.box(1, 9, -1, 4, 1, 3, hairLight);
  }

  // Acessórios
  if (app.accessory === "bone") {
    headG.box(-4, 6, -4, 8, 2, 9, accCol);
    headG.box(-3, 8, -3, 6, 1, 7, accCol);
    headG.box(4, 5, -3, 3, 1, 7, accDark); // Aba frontal larga
  } else if (app.accessory === "oculos") {
    headG.box(4, 3, -3, 1, 2, 3, 0x111318);
    headG.box(4, 3, 1, 1, 2, 3, 0x111318);
    headG.set(4, 3, 0, accCol); // Ponte colorida
    headG.set(4, 4, -2, accCol); // Reflexo na lente
    headG.set(4, 4, 2, accCol);
    headG.box(1, 3, -4, 3, 1, 1, accDark);
    headG.box(1, 3, 4, 3, 1, 1, accDark);
  } else if (app.accessory === "chapeu") {
    // Chapéu de aba larga estilo Cerrado / cowboy
    headG.box(-5, 6, -5, 11, 1, 11, accCol);
    headG.box(-3, 7, -3, 7, 1, 7, accDark); // Fita
    headG.box(-2, 8, -2, 5, 2, 5, accCol);
  } else if (app.accessory === "bandana") {
    headG.box(3, 0, -3, 2, 3, 7, accCol);
    headG.box(-3, 1, -4, 6, 2, 1, accCol);
    headG.box(-3, 1, 4, 6, 2, 1, accCol);
    headG.box(-4, 1, -3, 1, 2, 7, accDark);
    headG.box(-5, 0, -1, 1, 2, 3, accCol); // Nó atrás
  }

  // 3) PERNAS ARTICULADAS: Coxa (y=-5..0 no quadril) + Joelho (y=-4.5*VOX) + Canela/Pé (-6..0)
  const buildLegParts = (isRight: boolean): { thigh: THREE.BufferGeometry; shin: THREE.BufferGeometry } => {
    const legSampleColor = (worldY: number): number => {
      let col = botCol;
      if (app.bottomStyle === "bermuda" && worldY < -4) {
        col = worldY <= -7 && app.shoeStyle === "bota" ? shoeDark : skinBase;
      } else if (app.bottomStyle === "saia") {
        col = worldY <= -7 && app.shoeStyle === "bota" ? shoeDark : skinBase;
      } else if (worldY <= -8 && app.shoeStyle === "bota") {
        col = shoeDark;
      } else if (worldY === -1 || worldY === -4) {
        col = botDark;
      }
      return col;
    };

    const tg = new VoxelGrid();
    for (let y = -5; y <= 0; y++) {
      tg.box(-1, y, -1, 3, 1, 3, legSampleColor(y));
    }

    const sg = new VoxelGrid();
    for (let y = -4; y <= 0; y++) {
      sg.box(-1, y, -1, 3, 1, 3, legSampleColor(y - 5));
    }
    // Pés / calçados (y = -6..-5 local do joelho => -11..-10 do quadril)
    if (app.shoeStyle === "chinelo") {
      sg.box(-1, -6, -1, 4, 1, 3, shoeCol);
      sg.box(-1, -5, -1, 3, 1, 3, skinBase);
      sg.box(2, -5, -1, 1, 1, 3, skinShadow);
      sg.box(0, -5, 0, 2, 1, 1, shoeDark);
    } else if (app.shoeStyle === "bota") {
      sg.box(-1, -6, -1, 4, 2, 3, shoeDark);
      sg.box(-1, -4, -1, 3, 2, 3, shoeCol);
    } else {
      sg.box(-1, -6, -1, 4, 1, 3, 0xf3f4f6);
      sg.box(-1, -5, -1, 4, 1, 3, shoeCol);
      sg.set(2, -5, 0, 0xffffff);
    }
    void isRight;
    return {
      thigh: tg.build(VOX, [0.5, 0, 0.5]).solid,
      shin: sg.build(VOX, [0.5, 0.5, 0.5]).solid,
    };
  };

  // 4) BRAÇOS ARTICULADOS: Braço superior (ombro -> cotovelo) + Antebraço/Mão
  const buildArmParts = (): { upper: THREE.BufferGeometry; forearm: THREE.BufferGeometry } => {
    const isLong = app.topStyle === "camisa" || app.topStyle === "jaqueta";
    const isTank = app.topStyle === "regata";
    const sleeveEnd = isTank ? 1 : isLong ? -6 : -2;
    const armCol = (worldY: number) =>
      worldY >= sleeveEnd ? (worldY === sleeveEnd && isLong ? topAcc : topCol) : skinBase;

    const ug = new VoxelGrid();
    for (let y = -4; y <= 0; y++) {
      ug.box(-1, y, -1, 3, 1, 3, armCol(y));
    }
    ug.set(0, 1, 0, isTank ? skinBase : topCol);

    const fg = new VoxelGrid();
    for (let y = -4; y <= 0; y++) {
      const wy = y - 4;
      fg.box(-1, y, -1, 3, 1, 3, armCol(wy));
    }
    // Leve detalhe de mão/nós nos dedos na ponta
    fg.box(0, -4, -1, 2, 1, 3, isLong ? skinBase : skinShadow);

    return {
      upper: ug.build(VOX, [0.5, 0.5, 0.5]).solid,
      forearm: fg.build(VOX, [0.5, 0.5, 0.5]).solid,
    };
  };

  const legLParts = buildLegParts(false);
  const legRParts = buildLegParts(true);
  const armLParts = buildArmParts();
  const armRParts = buildArmParts();

  const parts: CharPartGeos = {
    torso: torsoG.build(VOX, [0.5, 0, 0.5]).solid,
    head: headG.build(VOX, [0.5, 0, 0.5]).solid,
    thighL: legLParts.thigh,
    shinL: legLParts.shin,
    thighR: legRParts.thigh,
    shinR: legRParts.shin,
    upperArmL: armLParts.upper,
    forearmL: armLParts.forearm,
    upperArmR: armRParts.upper,
    forearmR: armRParts.forearm,
  };
  partGeoCache.set(key, parts);
  return parts;
}

/** Constrói o rig articulado completo de um personagem 3D em Voxel. */
export function buildVoxelCharacter(
  appearance: CharacterAppearance,
  isHostile = false,
): VoxelCharRig {
  const parts = buildCharPartGeos(appearance);

  const charMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.72,
    metalness: 0.06,
  });
  const equipMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.64,
    metalness: 0.14,
  });
  applyCloudShadowShader(charMat);
  applyCloudShadowShader(equipMat);

  const root = new THREE.Group();
  const facingRoot = new THREE.Group();
  facingRoot.rotation.order = "YXZ";
  root.add(facingRoot);

  const pelvis = new THREE.Group();
  pelvis.rotation.order = "YXZ";
  pelvis.position.set(0, 11 * VOX, 0);
  facingRoot.add(pelvis);

  const torsoGroup = new THREE.Group();
  torsoGroup.rotation.order = "YXZ";
  pelvis.add(torsoGroup);

  const torsoMesh = new THREE.Mesh(parts.torso, charMat);
  torsoMesh.castShadow = true;
  torsoMesh.receiveShadow = false;
  torsoGroup.add(torsoMesh);

  const headGroup = new THREE.Group();
  headGroup.rotation.order = "YXZ";
  headGroup.position.set(0, 11 * VOX, 0);
  torsoGroup.add(headGroup);

  const headMesh = new THREE.Mesh(parts.head, charMat);
  headMesh.castShadow = true;
  headMesh.receiveShadow = false;
  headGroup.add(headMesh);

  // Braços articulados nos ombros (Z positivo = direito, Z negativo = esquerdo)
  const makeArmChain = (upperGeo: THREE.BufferGeometry, foreGeo: THREE.BufferGeometry, zPos: number) => {
    const upper = new THREE.Group();
    upper.rotation.order = "YXZ";
    upper.position.set(0, SHOULDER_Y, zPos);
    const upperMesh = new THREE.Mesh(upperGeo, charMat);
    upperMesh.castShadow = true;
    upperMesh.receiveShadow = false;
    upper.add(upperMesh);

    const elbow = new THREE.Group();
    elbow.rotation.order = "YXZ";
    elbow.position.set(0, ELBOW_Y, 0);
    const foreMesh = new THREE.Mesh(foreGeo, charMat);
    foreMesh.castShadow = true;
    foreMesh.receiveShadow = false;
    elbow.add(foreMesh);
    upper.add(elbow);
    return { upper, elbow };
  };

  const rArm = makeArmChain(parts.upperArmR, parts.forearmR, SHOULDER_Z);
  const lArm = makeArmChain(parts.upperArmL, parts.forearmL, -SHOULDER_Z);
  const armR = rArm.upper;
  const elbowR = rArm.elbow;
  const armL = lArm.upper;
  const elbowL = lArm.elbow;

  torsoGroup.add(armR, armL);

  // Suporte da arma acoplado na palma da mão direita (extremidade do antebraço direito)
  const weaponMount = new THREE.Group();
  weaponMount.rotation.order = "ZYX";
  weaponMount.position.set(0.38 * VOX, HAND_Y, 0);
  weaponMount.rotation.z = -Math.PI / 2;
  elbowR.add(weaponMount);

  // Pernas articuladas nos quadris + joelhos
  const makeLegChain = (thighGeo: THREE.BufferGeometry, shinGeo: THREE.BufferGeometry, zPos: number) => {
    const hip = new THREE.Group();
    hip.rotation.order = "YXZ";
    hip.position.set(0, 0, zPos);
    const thighMesh = new THREE.Mesh(thighGeo, charMat);
    thighMesh.castShadow = true;
    thighMesh.receiveShadow = false;
    hip.add(thighMesh);

    const knee = new THREE.Group();
    knee.rotation.order = "YXZ";
    knee.position.set(0, KNEE_Y, 0);
    const shinMesh = new THREE.Mesh(shinGeo, charMat);
    shinMesh.castShadow = true;
    shinMesh.receiveShadow = false;
    knee.add(shinMesh);
    hip.add(knee);
    return { hip, knee };
  };

  const rLeg = makeLegChain(parts.thighR, parts.shinR, 1.8 * VOX);
  const lLeg = makeLegChain(parts.thighL, parts.shinL, -1.8 * VOX);
  const legR = rLeg.hip;
  const kneeR = rLeg.knee;
  const legL = lLeg.hip;
  const kneeL = lLeg.knee;

  pelvis.add(legR, legL);

  // Equipamentos 3D acoplados diretamente ao tronco
  const vestMesh = new THREE.Mesh(getVestGeometry(), equipMat);
  vestMesh.castShadow = true;
  vestMesh.receiveShadow = false;
  vestMesh.visible = false;
  torsoGroup.add(vestMesh);

  const bagGeos = getBagGeometries();
  const pouch = new THREE.Mesh(bagGeos.pouch, equipMat);
  pouch.castShadow = true;
  pouch.receiveShadow = false;
  pouch.visible = false;

  const backpack = new THREE.Mesh(bagGeos.backpack, equipMat);
  backpack.castShadow = true;
  backpack.receiveShadow = false;
  backpack.visible = false;

  const tactical = new THREE.Mesh(bagGeos.tactical, equipMat);
  tactical.castShadow = true;
  tactical.receiveShadow = false;
  tactical.visible = false;

  torsoGroup.add(pouch, backpack, tactical);
  void isHostile;

  return {
    root,
    facingRoot,
    pelvis,
    torsoGroup,
    headGroup,
    legL,
    kneeL,
    legR,
    kneeR,
    armL,
    elbowL,
    armR,
    elbowR,
    weaponMount,
    weaponGroup: null,
    weaponId: null,
    weaponAsset: null,
    vestMesh,
    bags: { pouch, backpack, tactical },
    charMat,
    equipMat,
    key: appearanceKey(appearance),
    aimBlend: 0,
    moveBlend: 0,
    runBlend: 0,
    gaitPhase: 0,
    turnLean: 0,
    prevFaceAngle: 0,
    reloadTotal: 0,
    lastElapsed: 0,
    airBlend: 0,
    landSquash: 0,
    wasAirborne: false,
    peakAirY: 0,
    jumpLeadSign: 1,
    lastJumpKind: "idle",
  };
}

/** Troca a aparência do rig reconstruindo/reatribuindo geometrias cacheadas sem recriar o grupo raiz. */
export function applyVoxelAppearance(rig: VoxelCharRig, appearance: CharacterAppearance) {
  const nextKey = appearanceKey(appearance);
  if (nextKey === rig.key) return;
  const parts = buildCharPartGeos(appearance);
  (rig.torsoGroup.children[0] as THREE.Mesh).geometry = parts.torso;
  (rig.headGroup.children[0] as THREE.Mesh).geometry = parts.head;
  (rig.armL.children[0] as THREE.Mesh).geometry = parts.upperArmL;
  (rig.elbowL.children[0] as THREE.Mesh).geometry = parts.forearmL;
  (rig.armR.children[0] as THREE.Mesh).geometry = parts.upperArmR;
  (rig.elbowR.children[0] as THREE.Mesh).geometry = parts.forearmR;
  (rig.legL.children[0] as THREE.Mesh).geometry = parts.thighL;
  (rig.kneeL.children[0] as THREE.Mesh).geometry = parts.shinL;
  (rig.legR.children[0] as THREE.Mesh).geometry = parts.thighR;
  (rig.kneeR.children[0] as THREE.Mesh).geometry = parts.shinR;
  rig.key = nextKey;
}

function setRigWeapon(rig: VoxelCharRig, weaponId: string | null) {
  if (rig.weaponId === weaponId) return;
  if (rig.weaponGroup) {
    rig.weaponMount.remove(rig.weaponGroup);
    rig.weaponGroup = null;
    rig.weaponAsset = null;
  }
  rig.weaponId = weaponId;
  if (!weaponId) return;
  const { group, asset } = buildVoxelWeaponMesh(weaponId);
  rig.weaponGroup = group;
  rig.weaponAsset = asset;
  rig.weaponMount.add(group);
}

const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);

function shortestAngleDiff(from: number, to: number): number {
  let d = (to - from) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

// Vetores e matrizes temporários reutilizados a cada quadro (0 alocações por personagem)
const _vShoulder = new THREE.Vector3();
const _vTarget = new THREE.Vector3();
const _vDiff = new THREE.Vector3();
const _vFwd = new THREE.Vector3();
const _vPole = new THREE.Vector3();
const _vRight = new THREE.Vector3();
const _vElbowOut = new THREE.Vector3();
const _vUpperDir = new THREE.Vector3();
const _vElbowPos = new THREE.Vector3();
const _vLowerDir = new THREE.Vector3();
const _vAxX = new THREE.Vector3();
const _vAxY = new THREE.Vector3();
const _vAxZ = new THREE.Vector3();
const _mChain = new THREE.Matrix4();
const _mBasis = new THREE.Matrix4();
const _qTorso = new THREE.Quaternion();
const _qArmR = new THREE.Quaternion();
const _qElbowR = new THREE.Quaternion();
const _qMount = new THREE.Quaternion();
const _qMountFacing = new THREE.Quaternion();
const _qCarry = new THREE.Quaternion();
const _qAimBase = new THREE.Quaternion();
const _qRecoil = new THREE.Quaternion();
const _qFinalWeapon = new THREE.Quaternion();
const _qArmL_FK = new THREE.Quaternion();
const _qArmL_IK = new THREE.Quaternion();
const _eTmp = new THREE.Euler(0, 0, 0, "YXZ");

function solveLeftArmTwoBoneIK(
  rig: VoxelCharRig,
  offHand: readonly [number, number, number],
  poleX: number,
  poleY: number,
  poleZ: number,
  ikWeight: number,
  fkX: number,
  fkY: number,
  fkZ: number,
  fkElbowZ: number,
) {
  _eTmp.set(fkX, fkY, fkZ, "YXZ");
  _qArmL_FK.setFromEuler(_eTmp);

  if (ikWeight <= 0.002 || !rig.weaponGroup) {
    rig.armL.quaternion.copy(_qArmL_FK);
    rig.elbowL.rotation.set(0, 0, fkElbowZ);
    return;
  }

  rig.armR.updateMatrix();
  rig.elbowR.updateMatrix();
  rig.weaponMount.updateMatrix();
  rig.weaponGroup.updateMatrix();

  _mChain.multiplyMatrices(rig.armR.matrix, rig.elbowR.matrix);
  _mChain.multiply(rig.weaponMount.matrix);
  _mChain.multiply(rig.weaponGroup.matrix);

  _vTarget.set(offHand[0], offHand[1], offHand[2]).applyMatrix4(_mChain);
  _vShoulder.set(0, SHOULDER_Y, -SHOULDER_Z);

  _vDiff.subVectors(_vTarget, _vShoulder);
  const rawDist = _vDiff.length();
  const minDist = Math.abs(ARM_L1 - ARM_L2) + 0.02;
  const maxDist = ARM_L1 + ARM_L2 - 0.004;
  const dist = clamp(rawDist, minDist, maxDist);

  if (rawDist > 1e-5) {
    _vFwd.copy(_vDiff).divideScalar(rawDist);
  } else {
    _vFwd.set(1, 0, 0);
  }

  _vPole.set(poleX, poleY, poleZ).normalize();
  _vRight.crossVectors(_vFwd, _vPole);
  if (_vRight.lengthSq() < 1e-5) {
    _vRight.set(0, 0, -1).cross(_vFwd);
  }
  _vRight.normalize();
  _vElbowOut.crossVectors(_vRight, _vFwd).normalize();

  const cosS = clamp((ARM_L1 * ARM_L1 + dist * dist - ARM_L2 * ARM_L2) / (2 * ARM_L1 * dist), -1, 1);
  const sinS = Math.sqrt(Math.max(0, 1 - cosS * cosS));
  const cosE = clamp((ARM_L1 * ARM_L1 + ARM_L2 * ARM_L2 - dist * dist) / (2 * ARM_L1 * ARM_L2), -1, 1);
  const elbowBend = Math.max(0.06, Math.PI - Math.acos(cosE));

  _vUpperDir
    .copy(_vFwd)
    .multiplyScalar(cosS)
    .addScaledVector(_vElbowOut, sinS)
    .normalize();
  _vElbowPos.copy(_vShoulder).addScaledVector(_vUpperDir, ARM_L1);
  _vTarget.copy(_vShoulder).addScaledVector(_vFwd, dist);
  _vLowerDir.subVectors(_vTarget, _vElbowPos);
  if (_vLowerDir.lengthSq() > 1e-6) _vLowerDir.normalize();
  else _vLowerDir.copy(_vFwd);

  _vAxY.copy(_vUpperDir).negate();
  const dotUL = _vLowerDir.dot(_vUpperDir);
  _vAxX.copy(_vLowerDir).addScaledVector(_vUpperDir, -dotUL);
  if (_vAxX.lengthSq() < 1e-6) {
    _vAxX.crossVectors(_vPole, _vAxY);
    if (_vAxX.lengthSq() < 1e-6) _vAxX.set(1, 0, 0);
  }
  _vAxX.normalize();
  _vAxZ.crossVectors(_vAxX, _vAxY).normalize();

  _mBasis.makeBasis(_vAxX, _vAxY, _vAxZ);
  _qArmL_IK.setFromRotationMatrix(_mBasis);

  if (ikWeight >= 0.998) {
    rig.armL.quaternion.copy(_qArmL_IK);
    rig.elbowL.rotation.set(0, 0, elbowBend);
  } else {
    rig.armL.quaternion.slerpQuaternions(_qArmL_FK, _qArmL_IK, ikWeight);
    rig.elbowL.rotation.set(0, 0, mix(fkElbowZ, elbowBend, ikWeight));
  }
}

/**
 * Anima todo o corpo em camadas biomecânicas contínuas:
 * marcha com dobra de joelhos/cotovelos, strafe/recuo, inclinação em curvas,
 * respiração viva no idle, estabilização de mira e Two-Bone IK na mão de apoio.
 */
export function updateVoxelCharacterPose(rig: VoxelCharRig, s: VoxelCharPoseState) {
  rig.facingRoot.rotation.y = -s.faceAngle;

  const isStaticPreview = s.staticPhase != null;
  const dt = isStaticPreview
    ? 0.016
    : rig.lastElapsed > 0
      ? clamp(s.elapsed - rig.lastElapsed, 0.001, 0.08)
      : 0.016;
  rig.lastElapsed = s.elapsed;

  // Equipamentos
  rig.vestMesh.visible = !s.dead && s.hasVest;
  rig.bags.pouch.visible = !s.dead && s.bagId === "pouch";
  rig.bags.backpack.visible = !s.dead && s.bagId === "backpack";
  rig.bags.tactical.visible = !s.dead && s.bagId === "tactical";

  // Arma na mão (oculta quando morto ou nadando)
  setRigWeapon(rig, !s.dead && !s.swimming ? s.weaponId : null);

  if (s.dead) {
    rig.aimBlend = 0;
    rig.moveBlend = 0;
    rig.runBlend = 0;
    rig.turnLean = 0;
    rig.reloadTotal = 0;
    rig.airBlend = 0;
    rig.landSquash = 0;
    rig.wasAirborne = false;
    rig.peakAirY = 0;
    rig.prevFaceAngle = s.faceAngle;
    rig.facingRoot.rotation.x = 0;
    rig.facingRoot.rotation.z = (Math.PI / 2) * (s.deadRollSign || 1);
    rig.pelvis.position.set(0, 0.22, 0);
    rig.pelvis.rotation.set(0, 0, 0);
    rig.torsoGroup.rotation.set(0, 0, 0);
    rig.headGroup.rotation.set(0, 0, 0);
    rig.legL.rotation.set(0, 0, 0);
    rig.kneeL.rotation.set(0, 0, 0);
    rig.legR.rotation.set(0, 0, 0);
    rig.kneeR.rotation.set(0, 0, 0);
    rig.armL.rotation.set(0, 0, -0.35);
    rig.elbowL.rotation.set(0, 0, 0.2);
    rig.armR.rotation.set(0, 0, 0.35);
    rig.elbowR.rotation.set(0, 0, 0.2);
    rig.charMat.color.setHex(0x9a8888);
    rig.equipMat.color.setHex(0x9a8888);
    return;
  }

  rig.charMat.color.setHex(0xffffff);
  rig.equipMat.color.setHex(0xffffff);
  rig.facingRoot.rotation.z = 0;

  const wAsset = rig.weaponAsset ?? (rig.weaponId ? getVoxelWeapon(rig.weaponId) : null);
  const hasWeapon = !!(wAsset && rig.weaponGroup);
  const aimPitch = clamp(s.aimPitch ?? 0, -1.15, 1.15);
  const wantAim = hasWeapon && (s.aiming || s.recoil > 0.01 || s.cooldown > 0.01) && s.reloading <= 0;
  const aimRate = s.recoil > 0.01 ? 24 : wantAim ? 18 : 10.5;
  rig.aimBlend = hasWeapon ? mix(rig.aimBlend, wantAim ? 1 : 0, 1 - Math.exp(-aimRate * dt)) : 0;
  const ab = rig.aimBlend;

  // Rastreia progresso normalizado (0..1) da recarga para coreografar a troca de carregador
  if (s.reloading > 0) {
    if (s.reloading > rig.reloadTotal) rig.reloadTotal = s.reloading;
  } else {
    rig.reloadTotal = 0;
  }

  // Velocidade real no plano local do personagem (+X = frente, +Z = direita) para strafe & marcha contínua
  const hasVel = s.vx != null && s.vz != null;
  const cosF = Math.cos(s.faceAngle);
  const sinF = Math.sin(s.faceAngle);
  const vx = hasVel ? s.vx! : s.moving ? cosF * (s.running ? 7.4 : 4.6) : 0;
  const vz = hasVel ? s.vz! : s.moving ? sinF * (s.running ? 7.4 : 4.6) : 0;
  const horizSpeed = Math.hypot(vx, vz);
  const fwdVel = vx * cosF + vz * sinF;
  const rightVel = -vx * sinF + vz * cosF;

  const targetMove = !s.inMoto && (s.moving || horizSpeed > 0.45) ? 1 : 0;
  const targetRun = targetMove > 0.5 && (s.running || horizSpeed > 5.8) && ab < 0.72 ? 1 : 0;

  // Estado aéreo dinâmico para pulo (parado / andando / correndo) + amortecimento no pouso
  const airY = s.airY ?? 0;
  const airVelY = s.airVelY ?? 0;
  const isAirborne = !isStaticPreview && !s.inMoto && !s.swimming && (airY > 0.03 || airVelY > 0.35);

  if (isStaticPreview) {
    rig.moveBlend = targetMove;
    rig.runBlend = targetRun;
    rig.gaitPhase = s.staticPhase!;
    rig.turnLean = 0;
    rig.airBlend = 0;
    rig.landSquash = 0;
    rig.wasAirborne = false;
  } else {
    rig.moveBlend = mix(rig.moveBlend, targetMove, 1 - Math.exp(-(targetMove > 0 ? 13 : 11) * dt));
    rig.runBlend = mix(rig.runBlend, targetRun, 1 - Math.exp(-(targetRun > 0 ? 10 : 8.5) * dt));
    if (isAirborne && !rig.wasAirborne) {
      rig.jumpLeadSign = Math.sin(rig.gaitPhase) >= 0 ? 1 : -1;
      rig.lastJumpKind = s.jumpKind ?? (rig.runBlend > 0.45 ? "run" : rig.moveBlend > 0.35 ? "walk" : "idle");
      rig.peakAirY = airY;
    }
    if (isAirborne) {
      rig.peakAirY = Math.max(rig.peakAirY, airY);
    } else if (rig.wasAirborne) {
      rig.landSquash = clamp(0.45 + rig.peakAirY * 0.45, 0.45, 1.0);
    }
    rig.wasAirborne = isAirborne;
    rig.airBlend = mix(rig.airBlend, isAirborne ? 1 : 0, 1 - Math.exp(-(isAirborne ? 16 : 18) * dt));
    if (!isAirborne) {
      rig.landSquash = Math.max(0, rig.landSquash - dt * 5.2);
    }

    const angularVel = clamp(shortestAngleDiff(rig.prevFaceAngle, s.faceAngle) / dt, -7, 7);
    rig.prevFaceAngle = s.faceAngle;

    const targetTurnLean = targetMove * angularVel * mix(0.015, 0.036, rig.runBlend) * (1 - ab * 0.75);
    rig.turnLean = mix(rig.turnLean, clamp(targetTurnLean, -0.22, 0.22), 1 - Math.exp(-9 * dt));

    // Avança a fase continuamente conforme a velocidade real para zero saltos entre andar <-> correr
    // Congela a passada enquanto estiver claramente no ar para as pernas não pedalarem
    if (rig.airBlend <= 0.55) {
      const speedRatio = clamp(horizSpeed / 4.8, 0.42, 1.85);
      const freq = mix(7.8, 12.6, rig.runBlend) * mix(1.0, speedRatio, 0.45);
      const dirSign = fwdVel < -0.5 ? -1 : 1;
      if (rig.moveBlend > 0.02) {
        rig.gaitPhase += dirSign * freq * rig.moveBlend * dt;
      } else {
        rig.gaitPhase = s.phaseOffset;
      }
    }
  }

  const mb = rig.moveBlend;
  const rb = rig.runBlend;
  const airB = rig.airBlend;
  const phase = rig.gaitPhase;

  // Componentes de strafe (andar lateral/diagonal quando mirando com botão direito)
  const lateralRatio = horizSpeed > 0.4 ? clamp(rightVel / Math.max(2.2, horizSpeed), -1, 1) : 0;
  const fwdRatioAbs = horizSpeed > 0.4 ? Math.abs(fwdVel) / horizSpeed : 1;
  const strafeAmt = clamp(Math.abs(lateralRatio) * (1 - fwdRatioAbs * 0.55), 0, 1) * mb;

  let pelvisY = 11 * VOX;
  let pelvisRotX = 0;
  let pelvisRotY = 0;
  let torsoRotX = 0;
  let torsoRotY = 0;
  let torsoRotZ = 0;
  let headRotX = 0;
  let headRotY = 0;
  let headRotZ = 0;

  let legLZ = 0;
  let legLX = 0;
  let legLY = 0;
  let kneeLZ = -0.05;
  let legRZ = 0;
  let legRX = 0;
  let legRY = 0;
  let kneeRZ = -0.05;

  const breathT = s.elapsed * 2.1 + s.phaseOffset;
  const breath = Math.sin(breathT);
  const idleLook = Math.sin(s.elapsed * 0.72 + s.phaseOffset * 1.9);
  const weightShift = Math.sin(s.elapsed * 0.95 + s.phaseOffset);

  if (s.inMoto) {
    rig.facingRoot.rotation.x = 0;
    pelvisY = 7.6 * VOX;
    torsoRotZ = -0.20;
    headRotZ = 0.16;
    legLZ = 1.30;
    legRZ = 1.30;
    legLX = 0.10;
    legRX = -0.10;
    kneeLZ = -1.16;
    kneeRZ = -1.16;
  } else if (s.inCar) {
    // Pose sentada dentro de carro: pernas para frente, joelhos dobrados ~90°
    rig.facingRoot.rotation.x = 0;
    pelvisY = 7.0 * VOX;
    torsoRotZ = -0.06;       // levemente reclinado
    headRotZ = 0.04;
    legLZ = 1.68;            // coxa esticada para frente em direção aos pedais
    legRZ = 1.68;
    legLX = 0.06;            // pernas levemente abertas
    legRX = -0.06;
    kneeLZ = -0.28;          // joelho levemente dobrado (~16°), mantendo os pés acima do assoalho
    kneeRZ = -0.28;
  } else if (s.swimming) {
    const swimPhase = s.elapsed * (s.running ? 7.5 : 5.2) + s.phaseOffset;
    rig.facingRoot.rotation.x = 0;
    pelvisY = 11 * VOX + Math.sin(s.elapsed * 2.6 + s.phaseOffset) * 0.03;
    torsoRotZ = mix(-0.14, -1.08, mb);
    torsoRotY = Math.sin(swimPhase) * 0.14 * mb;
    headRotZ = mix(0.10, 0.92, mb);
    const kick = Math.sin(swimPhase * 1.5);
    legLZ = mix(0.22, -0.35, mb) + kick * mix(0.22, 0.42, mb);
    legRZ = mix(-0.22, -0.35, mb) - kick * mix(0.22, 0.42, mb);
    legLX = 0.08;
    legRX = -0.08;
    kneeLZ = -0.35 - Math.max(0, Math.cos(swimPhase * 1.5)) * 0.45;
    kneeRZ = -0.35 - Math.max(0, -Math.cos(swimPhase * 1.5)) * 0.45;
  } else {
    // 1) Camada Idle viva (respiração + leve balanço de peso no quadril)
    const idlePelvisY = 11 * VOX + breath * 0.008 - ab * 0.026;
    const idlePelvisRotX = weightShift * 0.024 * (1 - ab * 0.7);
    const idleLegLZ = mix(0.04 + weightShift * 0.02, 0.22, ab);
    const idleLegRZ = mix(-0.04 + weightShift * 0.02, -0.26, ab);
    const idleLegLX = mix(0.04, 0.11, ab);
    const idleLegRX = mix(-0.04, -0.11, ab);
    const idleKneeLZ = -mix(0.05, 0.26, ab);
    const idleKneeRZ = -mix(0.05, 0.20, ab);
    const idleTorsoZ = mix(-0.015 + breath * 0.012, -0.07, ab);
    const idleHeadX = idleLook * 0.035 * (1 - ab);
    const idleHeadY = idleLook * 0.07 * (1 - ab);

    // 2) Camada Locomoção Biomecânica (andar -> correr + strafe + flexão real de joelho)
    const solveStrideLeg = (p: number, sideSign: number) => {
      const sinP = Math.sin(p);
      const fwdBias = mix(0.05, 0.15, rb) * (fwdVel < -0.5 ? -0.4 : 1);
      const rawStride = mix(0.50, 0.86, rb);
      const stride = mix(rawStride, rawStride * 0.74, ab);
      // Quando está fazendo strafe puro, reduz balanço Z e aumenta abdução X
      const zAmp = stride * mix(1.0, 0.38, strafeAmt);
      const hipZ = sinP * zAmp + fwdBias * (1 - strafeAmt * 0.65);

      const swingFlex = Math.pow(Math.max(0, Math.cos(p - 0.34)), 1.35);
      const stanceAbsorb = Math.pow(Math.max(0, Math.sin(p - 0.85)), 2.0) * 0.30;
      const kneeAmp = mix(0.76, 1.46, rb) * mix(1.0, 0.65, strafeAmt * 0.5);
      const kneeZ = -(mix(0.06, 0.12, rb) + swingFlex * kneeAmp + stanceAbsorb * mix(0.28, 0.48, rb) + ab * 0.12);

      // Passo lateral para strafing (abdução natural para longe do eixo)
      const hipX = sideSign * (0.04 + strafeAmt * Math.max(0, sinP) * 0.34 * Math.sign(lateralRatio || 1));
      const hipY = strafeAmt * lateralRatio * 0.22;
      return { hipZ, kneeZ, hipX, hipY };
    };

    const lRes = solveStrideLeg(phase, 1);
    const rRes = solveStrideLeg(phase + Math.PI, -1);

    // Oscilação vertical de peso: desce na recepção do pé, sobe na passagem vertical (2x por ciclo)
    const verticalBounce = -Math.cos(phase * 2) * mix(0.020, 0.046, rb) * mix(1.0, 0.45, ab);
    const stanceDrop = mix(0.008, 0.032, rb);
    const walkPelvisY = 11 * VOX - stanceDrop - ab * 0.026 + verticalBounce;

    // Rotação e gingado natural de quadril + contra-rotação dos ombros
    const hipYawWave = -Math.sin(phase) * mix(0.08, 0.14, rb) * (1 - ab * 0.55);
    const hipStrafeYaw = lateralRatio * strafeAmt * 0.36;
    const walkPelvisRotY = hipYawWave + hipStrafeYaw;
    const walkPelvisRotX = Math.sin(phase) * mix(0.035, 0.058, rb);

    const counterTorsoY = Math.sin(phase) * mix(0.11, 0.18, rb) * (1 - ab * 0.72) - hipStrafeYaw * 0.85;
    const leanForward = mix(-0.055, -0.22, rb);
    const walkTorsoZ = mix(leanForward, -0.09, ab);

    // Combina Idle <-> Locomoção continuamente por `mb`
    pelvisY = mix(idlePelvisY, walkPelvisY, mb);
    pelvisRotX = mix(idlePelvisRotX, walkPelvisRotX, mb);
    pelvisRotY = walkPelvisRotY * mb;

    torsoRotX = rig.turnLean + lateralRatio * strafeAmt * 0.07;
    torsoRotY = counterTorsoY * mb;
    torsoRotZ = mix(idleTorsoZ, walkTorsoZ, mb);

    legLZ = mix(idleLegLZ, lRes.hipZ, mb);
    legLX = mix(idleLegLX, lRes.hipX, mb);
    legLY = lRes.hipY * mb;
    kneeLZ = mix(idleKneeLZ, lRes.kneeZ, mb);

    legRZ = mix(idleLegRZ, rRes.hipZ, mb);
    legRX = mix(idleLegRX, rRes.hipX, mb);
    legRY = rRes.hipY * mb;
    kneeRZ = mix(idleKneeRZ, rRes.kneeZ, mb);

    headRotX = mix(idleHeadX, -torsoRotX * 0.65, mb);
    headRotY = mix(idleHeadY, -(pelvisRotY + torsoRotY) * 0.82, mb);
    headRotZ = -torsoRotZ * 0.72 + Math.cos(phase * 2) * 0.022 * mb * (1 - ab * 0.7);
  }

  // 2b) Camada Aérea Dinâmica de Pulo (parado / andando / correndo) + amortecimento no pouso
  const velNorm = clamp(airVelY / 6.5, -1.2, 1.2);
  const rise = clamp(velNorm, 0, 1);
  const fall = clamp(-velNorm, 0, 1);
  const apex = clamp(1 - Math.abs(velNorm) * 1.35, 0, 1);
  const lead = rig.jumpLeadSign || 1;
  const jKind = rig.lastJumpKind;

  if (!s.inMoto && !s.swimming && airB > 0.005) {
    let jPelvisY = 11 * VOX;
    let jPelvisRotY = 0;
    let jTorsoRotY = 0;
    let jTorsoRotZ = 0;
    let jLegLZ = 0;
    let jLegLX = 0.05;
    let jKneeLZ = -0.15;
    let jLegRZ = 0;
    let jLegRX = -0.05;
    let jKneeRZ = -0.15;

    if (jKind === "idle") {
      jPelvisY = 11 * VOX + apex * 0.022 - fall * 0.015;
      jTorsoRotZ = -0.06 * rise + 0.04 * apex - 0.10 * fall;
      const pushOrTuckZ = -0.18 * rise + 0.52 * apex + 0.24 * fall;
      const tuckKnee = -(0.22 * rise + 0.92 * apex + 0.34 * fall);
      jLegLZ = pushOrTuckZ;
      jLegRZ = pushOrTuckZ;
      jLegLX = 0.07;
      jLegRX = -0.07;
      jKneeLZ = tuckKnee;
      jKneeRZ = tuckKnee;
    } else if (jKind === "walk") {
      jPelvisY = 11 * VOX + apex * 0.025;
      jPelvisRotY = -lead * (0.09 * rise + 0.06 * apex);
      jTorsoRotY = lead * (0.11 * rise + 0.08 * apex);
      jTorsoRotZ = -0.14 * rise - 0.16 * apex - 0.10 * fall;
      const leadHip = 0.58 * rise + 0.78 * apex + 0.44 * fall;
      const leadKnee = -(0.72 * rise + 0.96 * apex + 0.38 * fall);
      const trailHip = -0.34 * rise - 0.28 * apex + 0.18 * fall;
      const trailKnee = -(0.46 * rise + 0.52 * apex + 0.28 * fall);
      jLegLZ = lead > 0 ? leadHip : trailHip;
      jKneeLZ = lead > 0 ? leadKnee : trailKnee;
      jLegRZ = lead > 0 ? trailHip : leadHip;
      jKneeRZ = lead > 0 ? trailKnee : leadKnee;
    } else {
      // Pulo correndo (salto atlético longo)
      jPelvisY = 11 * VOX + apex * 0.032;
      jPelvisRotY = -lead * (0.18 * rise + 0.14 * apex);
      jTorsoRotY = lead * (0.22 * rise + 0.16 * apex);
      jTorsoRotZ = -(0.30 * rise + 0.20 * apex + 0.12 * fall);
      const leadHip = 1.05 * rise + 0.92 * apex + 0.52 * fall;
      const leadKnee = -(1.25 * rise + 1.10 * apex + 0.45 * fall);
      const trailHip = -0.78 * rise - 0.55 * apex + 0.15 * fall;
      const trailKnee = -(0.95 * rise + 0.80 * apex + 0.30 * fall);
      jLegLZ = lead > 0 ? leadHip : trailHip;
      jKneeLZ = lead > 0 ? leadKnee : trailKnee;
      jLegRZ = lead > 0 ? trailHip : leadHip;
      jKneeRZ = lead > 0 ? trailKnee : leadKnee;
      jLegLX = 0.08;
      jLegRX = -0.08;
    }

    pelvisY = mix(pelvisY, jPelvisY, airB);
    pelvisRotY = mix(pelvisRotY, jPelvisRotY, airB);
    torsoRotY = mix(torsoRotY, jTorsoRotY, airB);
    torsoRotZ = mix(torsoRotZ, jTorsoRotZ, airB);
    legLZ = mix(legLZ, jLegLZ, airB);
    legLX = mix(legLX, jLegLX, airB);
    kneeLZ = mix(kneeLZ, jKneeLZ, airB);
    legRZ = mix(legRZ, jLegRZ, airB);
    legRX = mix(legRX, jLegRX, airB);
    kneeRZ = mix(kneeRZ, jKneeRZ, airB);
    headRotZ = mix(headRotZ, -torsoRotZ * 0.7, airB);
    headRotY = mix(headRotY, -(pelvisRotY + torsoRotY) * 0.78, airB);
  }

  if (!s.inMoto && !s.swimming && rig.landSquash > 0.005) {
    const sq = Math.sin(rig.landSquash * Math.PI) * (1 - airB);
    pelvisY -= sq * 0.11;
    kneeLZ -= sq * 0.58;
    kneeRZ -= sq * 0.58;
    legLZ += sq * 0.32;
    legRZ += sq * 0.32;
    torsoRotZ -= sq * 0.14 * (1 - ab * 0.6);
  }

  rig.pelvis.position.set(0, pelvisY, 0);
  rig.pelvis.rotation.set(pelvisRotX, pelvisRotY, 0);
  rig.legL.rotation.set(legLX, legLY, legLZ);
  rig.kneeL.rotation.set(0, 0, kneeLZ);
  rig.legR.rotation.set(legRX, legRY, legRZ);
  rig.kneeR.rotation.set(0, 0, kneeRZ);

  // 3) Camada Superior: Braços, Cotovelos, Empunhadura & Two-Bone IK da Mão de Apoio
  const armPendL = Math.sin(phase) * mb;
  const armPendR = Math.sin(phase + Math.PI) * mb;
  const freeArmAmp = mix(0.42, 0.90, rb);
  let freeFkLZ = armPendL * freeArmAmp + breath * 0.018 * (1 - mb);
  let freeFkRZ = armPendR * freeArmAmp - breath * 0.018 * (1 - mb);
  let freeFkElbowL = mix(0.16 + Math.max(0, freeFkLZ) * 0.42, 1.38 + armPendL * 0.18, rb * mb);
  let freeFkElbowR = mix(0.16 + Math.max(0, freeFkRZ) * 0.42, 1.38 + armPendR * 0.18, rb * mb);
  let freeFkLY = -mix(0.0, 0.24 * Math.max(0, armPendL), rb * mb);
  let freeFkRY = mix(0.0, 0.24 * Math.max(0, armPendR), rb * mb);
  let freeFkLX = mix(0.05, 0.10, rb * mb);
  let freeFkRX = -mix(0.05, 0.10, rb * mb);

  if (!s.inMoto && !s.swimming && airB > 0.005) {
    let jArmLZ = 0;
    let jArmRZ = 0;
    let jArmLX = 0.15;
    let jArmRX = -0.15;
    let jElbowL = 0.65;
    let jElbowR = 0.65;
    if (jKind === "idle") {
      const lift = 0.68 * rise + 0.88 * apex + 0.48 * fall;
      jArmLZ = lift;
      jArmRZ = lift;
      jArmLX = 0.26 * (rise + apex * 0.8 + fall * 0.5);
      jArmRX = -0.26 * (rise + apex * 0.8 + fall * 0.5);
      jElbowL = 0.72 + apex * 0.25;
      jElbowR = 0.72 + apex * 0.25;
    } else if (jKind === "walk") {
      // Braço acompanha em oposição à perna da frente
      const leadArm = -0.45 * (rise + apex * 0.8) + 0.15 * fall;
      const oppArm = 0.65 * (rise + apex * 0.8) + 0.25 * fall;
      jArmLZ = lead > 0 ? leadArm : oppArm;
      jArmRZ = lead > 0 ? oppArm : leadArm;
      jElbowL = 0.85;
      jElbowR = 0.85;
    } else {
      const leadArm = -0.62 * (rise + apex * 0.9) + 0.2 * fall;
      const oppArm = 1.05 * (rise + apex * 0.9) + 0.35 * fall;
      jArmLZ = lead > 0 ? leadArm : oppArm;
      jArmRZ = lead > 0 ? oppArm : leadArm;
      jArmLX = 0.22;
      jArmRX = -0.22;
      jElbowL = 1.25;
      jElbowR = 1.25;
    }
    freeFkLZ = mix(freeFkLZ, jArmLZ, airB);
    freeFkRZ = mix(freeFkRZ, jArmRZ, airB);
    freeFkLX = mix(freeFkLX, jArmLX, airB);
    freeFkRX = mix(freeFkRX, jArmRX, airB);
    freeFkElbowL = mix(freeFkElbowL, jElbowL, airB);
    freeFkElbowR = mix(freeFkElbowR, jElbowR, airB);
  }

  if (hasWeapon && wAsset && rig.weaponGroup) {
    rig.weaponGroup.rotation.order = "YXZ";
    const grip = wAsset.gripKind;
    const isLong = grip === "rifle" || grip === "heavy";
    const isHeavy = grip === "heavy";
    const isRpg = grip === "rpg";
    const isPistol = grip === "pistol";
    const isChainsaw = grip === "chainsaw";
    const isBat = grip === "melee_bat";
    const isSword = grip === "melee_sword";
    const isBottle = grip === "bottle";
    const isMelee = !isLong && !isRpg && !isPistol && !isChainsaw && !isBottle;

    const recoilNorm = Math.min(1, s.recoil / 0.14);
    const recoilSnap = Math.pow(recoilNorm, 0.72);
    const runPace = rb * mb;
    const stepBob = (Math.cos(phase * 2) * 0.045 - 0.015) * mb * mix(0.75, 1.35, rb);
    const stepSway = Math.sin(phase) * 0.045 * mb;

    // 3a) Postura Sem Mirar (GTA V / RDR2 natural carry: 1 mão relaxada p/ pistola, Low-Ready/High-Port p/ fuzil)
    let rX0 = -0.05, rY0 = 0.08, rZ0 = 0.35;
    let eR0 = 0.40;
    let wPitch0 = -0.25, wYaw0 = 0.08, wRoll0 = 0.06;
    let wOffX0 = 0.0, wOffY0 = 0.0, wOffZ0 = 0.0;
    let torsoY0 = 0;
    let ikWeight0 = 0;
    let fkL0_x = freeFkLX, fkL0_y = freeFkLY, fkL0_z = freeFkLZ, fkElbowL0 = freeFkElbowL;

    if (isLong) {
      // Parado/Andando: Low-Ready tranquilo cruzando o peito; Correndo: High-Port firme
      torsoY0 = s.inMoto ? 0 : mix(0.20, 0.14, runPace);
      rZ0 = mix(0.64, 0.78, runPace) + stepBob * 0.9;
      rY0 = mix(0.58, 0.72, runPace) + stepSway * 0.4;
      rX0 = mix(-0.08, -0.14, runPace);
      eR0 = mix(0.52, 0.76, runPace);
      wPitch0 = mix(isHeavy ? -0.22 : -0.14, 0.16, runPace) + breath * 0.014 * (1 - mb);
      wYaw0 = mix(-0.18, 0.18, runPace);
      wRoll0 = mix(0.20, 0.30, runPace);
      wOffX0 = -0.02;
      wOffY0 = 0.012;
      wOffZ0 = -0.045;
      ikWeight0 = 1.0;
    } else if (isRpg) {
      torsoY0 = s.inMoto ? 0 : 0.18;
      rZ0 = 1.08 + stepBob * 0.7;
      rY0 = 0.18;
      rX0 = -0.04;
      eR0 = 0.56;
      wPitch0 = 0.32;
      wYaw0 = -0.10;
      wRoll0 = 0.05;
      wOffX0 = -0.03;
      wOffY0 = 0.03;
      wOffZ0 = -0.03;
      ikWeight0 = 1.0;
    } else if (isPistol) {
      // Andando devagar/parado: pistola solta ao lado do quadril direito; Correndo: cotovelo dobrado estilo GTA V
      torsoY0 = 0;
      rZ0 = mix(0.26 + armPendR * 0.34, 0.38 + armPendR * 0.58, runPace);
      rY0 = mix(0.06, 0.22, runPace);
      rX0 = mix(-0.05, -0.08, runPace);
      eR0 = mix(0.46, 1.38 + armPendR * 0.18, runPace);
      wPitch0 = mix(0.14, 0.08, runPace) + breath * 0.016 * (1 - mb);
      wYaw0 = -0.06;
      wRoll0 = 0.04;
      wOffX0 = 0.005;
      wOffY0 = 0.004;
      wOffZ0 = 0;
      ikWeight0 = 0; // Braço esquerdo balança livre até mirar!
    } else if (isChainsaw) {
      torsoY0 = 0.12;
      rZ0 = 0.42 + stepBob * 0.7;
      rY0 = 0.22;
      rX0 = -0.08;
      eR0 = 0.44;
      wPitch0 = -0.18;
      wOffZ0 = -0.04;
      ikWeight0 = 1.0;
    } else if (isBat) {
      // Taco apoiado casualmente perto do ombro direito quando anda/parado (clássico GTA!)
      torsoY0 = 0.06;
      rZ0 = mix(0.76 + breath * 0.02, 0.62 + armPendR * 0.38, runPace);
      rY0 = mix(0.14, 0.18, runPace);
      rX0 = -0.08;
      eR0 = mix(1.48, 1.32, runPace);
      wPitch0 = mix(-0.82, -0.45, runPace);
      wRoll0 = 0.14;
      ikWeight0 = 0;
    } else if (isSword) {
      // Katana/Facão lateral ágil
      torsoY0 = 0.12;
      rZ0 = mix(0.32 + armPendR * 0.26, -0.22 + armPendR * 0.35, runPace);
      rY0 = 0.14;
      rX0 = -0.06;
      eR0 = mix(0.42, 0.78, runPace);
      wPitch0 = mix(wAsset.basePitch - 0.20, wAsset.basePitch - 0.55, runPace);
      wRoll0 = wAsset.baseRoll;
      ikWeight0 = wAsset.twoHanded ? mix(0.85, 0, runPace) : 0;
    } else if (isBottle) {
      // Molotov seguro à frente para o fogo não pegar na roupa
      rZ0 = mix(0.56 + armPendR * 0.22, 0.72 + armPendR * 0.38, runPace);
      rY0 = 0.18;
      rX0 = -0.08;
      eR0 = mix(0.68, 1.05, runPace);
      wPitch0 = mix(-0.18, -0.35, runPace);
      ikWeight0 = 0;
    } else {
      // Faca em posição baixa pronta
      rZ0 = mix(0.30 + armPendR * 0.28, 0.12 + armPendR * 0.45, runPace);
      rY0 = 0.12;
      rX0 = -0.06;
      eR0 = mix(0.46, 1.08, runPace);
      wPitch0 = wAsset.basePitch - 0.15;
      wRoll0 = wAsset.baseRoll;
      ikWeight0 = 0;
    }

    // 3b) Postura Mirando (Tactical Weaver / Cheek-Weld / Isósceles)
    let rX1 = 0, rY1 = 0.40, rZ1 = 1.12;
    let eR1 = 0.45;
    let wPitchAim = 0;
    let wOffX1 = -0.03, wOffY1 = 0.012, wOffZ1 = -0.04;
    let torsoY1 = 0.20, torsoZ1 = -0.07, headX1 = 0.04, headZ1 = 0.07;
    let ikWeight1 = wAsset.twoHanded || isPistol ? 1.0 : 0.0;

    if (isLong) {
      torsoY1 = s.inMoto ? 0 : 0.24;
      torsoZ1 = -0.08;
      rX1 = -0.04;
      rY1 = 0.44;
      rZ1 = 1.06;
      eR1 = 0.51;
      wOffX1 = -0.05;
      wOffY1 = 0.016;
      wOffZ1 = -0.055;
      headX1 = 0.06;
      headZ1 = 0.08;
      ikWeight1 = 1.0;
    } else if (isRpg) {
      torsoY1 = s.inMoto ? 0 : 0.14;
      torsoZ1 = -0.04;
      rY1 = 0.16;
      rZ1 = 1.24;
      eR1 = 0.36;
      wPitchAim = 0.02;
      wOffX1 = -0.04;
      wOffY1 = 0.032;
      wOffZ1 = -0.035;
      headX1 = 0.04;
      headZ1 = 0.05;
      ikWeight1 = 1.0;
    } else if (isPistol) {
      // Isósceles moderno com leve flexão dos cotovelos para absorver recuo
      torsoY1 = s.inMoto ? 0 : 0.10;
      torsoZ1 = -0.06;
      rY1 = 0.54;
      rZ1 = 1.16;
      eR1 = 0.41;
      wOffX1 = 0.01;
      wOffY1 = 0.008;
      wOffZ1 = -0.02;
      headZ1 = 0.06;
      ikWeight1 = 1.0;
    } else if (isChainsaw) {
      torsoY1 = 0.16;
      torsoZ1 = -0.14;
      rY1 = 0.30;
      rZ1 = 0.88;
      eR1 = 0.50;
      wOffZ1 = -0.04;
      ikWeight1 = 1.0;
    } else {
      // Guarda de combate corpo-a-corpo / molotov
      torsoY1 = 0.26;
      torsoZ1 = -0.09;
      rY1 = 0.28;
      rZ1 = 0.92;
      eR1 = 0.58;
      wPitchAim = wAsset.basePitch;
      ikWeight1 = isBat || (isSword && wAsset.twoHanded) ? 0.95 : 0;
      if (ikWeight1 === 0) {
        // Guarda com mão esquerda à frente equilibrando faca/garrafa
        fkL0_z = 0.78;
        fkL0_y = -0.25;
        fkElbowL0 = 0.95;
      }
    }

    // Mistura suave Sem Mirar <-> Mirando
    let rX = mix(rX0, rX1, ab);
    let rY = mix(rY0, rY1, ab);
    let rZ = mix(rZ0, rZ1, ab);
    let eR = mix(eR0, eR1, ab);
    let wPitch = mix(wPitch0, wPitchAim, ab);
    let wYaw = mix(wYaw0, 0, ab);
    let wRoll = mix(wRoll0, wAsset.baseRoll, ab);
    let wOffX = mix(wOffX0, wOffX1, ab);
    let wOffY = mix(wOffY0, wOffY1, ab);
    const wOffZ = mix(wOffZ0, wOffZ1, ab);
    let ikWeight = mix(ikWeight0, ikWeight1, ab);
    let fkLx = mix(freeFkLX, fkL0_x, ab);
    let fkLy = mix(freeFkLY, fkL0_y, ab);
    let fkLz = mix(freeFkLZ, fkL0_z, ab);
    let fkElbowL = mix(freeFkElbowL, fkElbowL0, ab);

    if (!s.inMoto) {
      torsoRotY = mix(torsoRotY + torsoY0, torsoRotY * 0.25 + torsoY1, ab);
      torsoRotZ = mix(torsoRotZ, torsoZ1 + (mb > 0.1 ? mix(-0.04, -0.14, rb) * mb : 0), ab) + aimPitch * 0.26 * ab;
      headRotX += mix(0, headX1, ab);
      headRotY = -(pelvisRotY + torsoRotY) * 0.84;
      headRotZ = mix(headRotZ, headZ1 - torsoRotZ * 0.55, ab) + aimPitch * mix(0.32, 0.55, ab);
    } else {
      headRotZ += aimPitch * mix(0.25, 0.5, ab);
    }
    rZ += aimPitch * 0.78 * ab;
    wOffY += aimPitch * 0.04 * ab;

    // 3c) Recarga coreografada / Golpe melee articulado / Coice no ombro + antebraço
    let vibY = 0;
    let vibZ = 0;
    let forceCarryPose = false;

    if (s.reloading > 0) {
      forceCarryPose = true;
      const total = Math.max(0.4, rig.reloadTotal);
      const prog = clamp(1 - s.reloading / total, 0, 1);
      // 0..0.18 inclina p/ revelar pente; 0.18..0.78 mão desce ao cinto e volta suave; 0.78..1 trava ferrolho
      const tiltEnv = Math.sin(Math.min(1, prog / 0.92) * Math.PI);
      const insertWave = prog > 0.16 && prog < 0.78 ? Math.sin(((prog - 0.16) / 0.62) * Math.PI) : 0;
      const tapBump = prog >= 0.74 && prog < 0.90 ? Math.sin(((prog - 0.74) / 0.16) * Math.PI) : 0;

      rX = -0.12;
      rY = 0.54 + tapBump * 0.08;
      rZ = 0.82 + tapBump * 0.09;
      eR = 0.68 - tapBump * 0.06;
      wPitch = -0.24 * tiltEnv + tapBump * 0.12;
      wRoll = 0.52 * tiltEnv;
      wYaw = 0.18 * tiltEnv;
      torsoRotY += 0.20 * tiltEnv;

      // Mão esquerda desce continuamente para pegar o pente e retorna ao guarda-mão sem saltos
      ikWeight = 1 - insertWave * 0.94;
      fkLx = 0.18;
      fkLy = -0.32 * insertWave;
      fkLz = 0.08 + 0.75 * (1 - insertWave);
      fkElbowL = 0.45 + insertWave * 0.35 + tapBump * 0.22;
    } else if (isMelee && s.meleeSwing > 0) {
      forceCarryPose = true;
      const p = 1 - s.meleeSwing;
      // Curva com antecipação rápida (0..0.2) e golpe cortante rápido (0.2..0.7) + acompanhamento
      const swingCurve = p < 0.22 ? -(p / 0.22) * 0.35 : Math.sin(((p - 0.22) / 0.78) * Math.PI * 0.85) * 1.15 - 0.35;
      const arc = s.meleeDir * (-1.05 + (swingCurve + 0.35) * 1.55);
      const slashArc = Math.sin(p * Math.PI);
      torsoRotY += -arc * 0.38;
      torsoRotZ -= slashArc * 0.14;
      rZ = isBat ? 1.18 + slashArc * 0.34 : 1.05 + slashArc * 0.42;
      rY = -arc * 0.65 + (isBat ? 0.22 : 0.1);
      rX = -s.meleeDir * 0.25 * slashArc;
      eR = isBat ? 0.34 + (1 - slashArc) * 0.55 : 0.28 + (1 - slashArc) * 0.45;
      wPitch = wAsset.basePitch + arc * 0.45;
      wRoll = wAsset.baseRoll + s.meleeDir * 0.35 * slashArc;
      wOffX += slashArc * 0.06;
      ikWeight = wAsset.twoHanded ? 0.92 : 0;
    } else if (isChainsaw && (s.recoil > 0.01 || s.cooldown > 0)) {
      vibY = (Math.random() - 0.5) * 0.022;
      vibZ = (Math.random() - 0.5) * 0.022;
      wOffX += 0.05;
      torsoRotZ -= 0.08;
    } else if (recoilSnap > 0) {
      const kick = isRpg ? 0.34 : isPistol ? 0.32 : isHeavy ? 0.18 : 0.24;
      rZ += recoilSnap * kick * 0.45;
      eR += recoilSnap * kick * 0.55;
      wPitch += recoilSnap * kick * 0.85;
      wOffX -= recoilSnap * 0.048;
      torsoRotZ += recoilSnap * 0.055;
    }

    // Aplica tronco e braço direito para que a cadeia FK esteja pronta
    rig.torsoGroup.rotation.set(torsoRotX, torsoRotY, torsoRotZ);
    rig.headGroup.rotation.set(headRotX, headRotY, headRotZ);
    rig.armR.rotation.set(rX, rY, rZ);
    rig.elbowR.rotation.set(0, 0, eR);

    // Orientação da arma: suaviza entre postura natural de transporte (qCarry) e mira estabilizada no eixo (qAimBase)
    _eTmp.set(wRoll, wYaw, wPitch, "YXZ");
    _qCarry.setFromEuler(_eTmp);

    if (ab > 0.01 && !forceCarryPose) {
      _qTorso.setFromEuler(rig.torsoGroup.rotation);
      _qArmR.setFromEuler(rig.armR.rotation);
      _qElbowR.setFromEuler(rig.elbowR.rotation);
      _qMount.copy(rig.weaponMount.quaternion);

      _qMountFacing
        .copy(rig.pelvis.quaternion)
        .multiply(_qTorso)
        .multiply(_qArmR)
        .multiply(_qElbowR)
        .multiply(_qMount);
      _qAimBase.copy(_qMountFacing).invert();

      const recoilDeg = recoilSnap * (isRpg ? 0.28 : isPistol ? 0.26 : 0.17);
      const aimPitchOffset = (isMelee ? wAsset.basePitch * 0.7 : isRpg ? 0.02 : 0) + aimPitch + recoilDeg;
      _eTmp.set(wAsset.baseRoll, 0, aimPitchOffset, "YXZ");
      _qRecoil.setFromEuler(_eTmp);
      _qAimBase.multiply(_qRecoil);

      _qFinalWeapon.slerpQuaternions(_qCarry, _qAimBase, ab);
      rig.weaponGroup.quaternion.copy(_qFinalWeapon);
    } else {
      rig.weaponGroup.quaternion.copy(_qCarry);
    }
    rig.weaponGroup.position.set(wOffX + vibY, wOffY + vibZ, wOffZ);

    // Soluciona braço esquerdo (Two-Bone IK para segurar guarda-mão / cabo, ou guidão na moto!)
    if (s.inMoto) {
      rig.armL.rotation.set(-0.08, -0.18, 0.72);
      rig.elbowL.rotation.set(0, 0, 0.56);
    } else {
      const poleY = isLong || isPistol ? -0.78 : -0.82;
      const poleZ = isLong ? -0.58 : -0.52;
      solveLeftArmTwoBoneIK(
        rig,
        wAsset.offHandOffset,
        -0.24,
        poleY,
        poleZ,
        ikWeight,
        fkLx,
        fkLy,
        fkLz,
        fkElbowL,
      );
    }
  } else if (s.inMoto) {
    rig.torsoGroup.rotation.set(torsoRotX, torsoRotY, torsoRotZ);
    rig.headGroup.rotation.set(headRotX, headRotY, headRotZ);
    rig.armL.rotation.set(-0.08, -0.18, 0.72);
    rig.elbowL.rotation.set(0, 0, 0.56);
    rig.armR.rotation.set(0.08, 0.18, 0.72);
    rig.elbowR.rotation.set(0, 0, 0.56);
  } else if (s.inCar) {
    rig.torsoGroup.rotation.set(torsoRotX, torsoRotY, torsoRotZ);
    rig.headGroup.rotation.set(headRotX, headRotY, headRotZ);
    if (s.isDriver) {
      // Motorista: mãos ao volante — braços à frente acompanhando a direção
      const st = s.carSteer ?? 0;
      // Rotação dos braços simulando segurar o volante com steering
      rig.armL.rotation.set(-0.12 - st * 0.18, -0.22, 0.82 + st * 0.12);
      rig.elbowL.rotation.set(0, 0, 0.72 - st * 0.08);
      rig.armR.rotation.set(0.12 - st * 0.18, 0.22, 0.82 - st * 0.12);
      rig.elbowR.rotation.set(0, 0, 0.72 + st * 0.08);
    } else {
      // Passageiro: mãos no colo (pose relaxada)
      rig.armL.rotation.set(0.08, -0.12, 0.38);
      rig.elbowL.rotation.set(0, 0, 1.12);
      rig.armR.rotation.set(-0.08, 0.12, 0.38);
      rig.elbowR.rotation.set(0, 0, 1.12);
    }
  } else if (s.swimming) {
    const swimPhase = s.elapsed * (s.running ? 7.5 : 5.2) + s.phaseOffset;
    rig.torsoGroup.rotation.set(torsoRotX, torsoRotY, torsoRotZ);
    rig.headGroup.rotation.set(headRotX, headRotY, headRotZ);
    if (mb > 0.1) {
      // Braçadas alternadas ao nadar para frente
      const stL = Math.sin(swimPhase);
      const stR = Math.sin(swimPhase + Math.PI);
      rig.armL.rotation.set(0.45, -0.38 - Math.cos(swimPhase) * 0.25, 1.35 + stL * 0.95);
      rig.elbowL.rotation.set(0, 0, 0.32 + Math.max(0, -stL) * 0.65);
      rig.armR.rotation.set(-0.45, 0.38 - Math.cos(swimPhase + Math.PI) * 0.25, 1.35 + stR * 0.95);
      rig.elbowR.rotation.set(0, 0, 0.32 + Math.max(0, -stR) * 0.65);
    } else {
      // Boiando / batendo braços suavemente para manter-se à tona
      const scull = Math.sin(s.elapsed * 3.1 + s.phaseOffset);
      rig.armL.rotation.set(0.55 + scull * 0.22, -0.18, 0.72 + scull * 0.18);
      rig.elbowL.rotation.set(0, 0, 0.52);
      rig.armR.rotation.set(-0.55 - scull * 0.22, 0.18, 0.72 - scull * 0.18);
      rig.elbowR.rotation.set(0, 0, 0.52);
    }
  } else {
    // Desarmado: balanço natural oposto às pernas com cotovelos dobrando na corrida!
    rig.torsoGroup.rotation.set(torsoRotX, torsoRotY, torsoRotZ);
    rig.headGroup.rotation.set(headRotX, headRotY, headRotZ + aimPitch * 0.42);
    rig.armL.rotation.set(freeFkLX, freeFkLY, freeFkLZ);
    rig.elbowL.rotation.set(0, 0, freeFkElbowL);
    rig.armR.rotation.set(freeFkRX, freeFkRY, freeFkRZ);
    rig.elbowR.rotation.set(0, 0, freeFkElbowR);
  }
}

// ---------- Renderer WebGL offscreen para o preview 3D no Customizer / Loja ----------
interface PreviewCtx {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.OrthographicCamera;
  rig: VoxelCharRig | null;
}

let previewCtx: PreviewCtx | null = null;
const DIR_ANGLES: Record<SpriteDir, number> = {
  south: Math.PI / 2,
  north: -Math.PI / 2,
  east: 0,
  west: Math.PI,
};

function getPreviewCtx(): PreviewCtx {
  if (previewCtx) return previewCtx;
  const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
  renderer.setSize(224, 224, false);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.setClearColor(0x000000, 0);

  const scene = new THREE.Scene();
  const hemi = new THREE.HemisphereLight(0xfef9e7, 0x3b4860, 1.15);
  const key = new THREE.DirectionalLight(0xfff1d6, 1.65);
  key.position.set(2.5, 4.0, 3.2);
  const rim = new THREE.DirectionalLight(0x7ec4ff, 0.65);
  rim.position.set(-2.5, 2.5, -2.5);
  scene.add(hemi, key, rim);

  const camera = new THREE.OrthographicCamera(-0.82, 0.82, 1.05, -0.59, 0.1, 20);
  camera.position.set(2.1, 1.45, 3.3);
  camera.lookAt(0, 0.82, 0);

  previewCtx = { renderer, scene, camera, rig: null };
  return previewCtx;
}

/** Renderiza uma prévia 3D em tempo real do personagem Voxel com opção de close-up no Customizer / Loja. */
export function renderVoxelCharPreview(
  targetCanvas: HTMLCanvasElement,
  appearance: CharacterAppearance,
  dir: SpriteDir,
  animCol: number,
  yawOffsetRad = 0,
  elapsedSec?: number,
  closeUpBlend = 0,
) {
  const ctx2d = targetCanvas.getContext("2d");
  if (!ctx2d) return;

  const p = getPreviewCtx();
  if (!p.rig) {
    p.rig = buildVoxelCharacter(appearance, false);
    p.scene.add(p.rig.root);
  } else {
    applyVoxelAppearance(p.rig, appearance);
  }

  // Câmera com close-up suave: corpo inteiro aproximado (0) até close no rosto/tronco (1)
  const z = Math.max(0, Math.min(1, closeUpBlend));
  const halfH = 0.84 - z * 0.34;
  const centerY = 0.78 + z * 0.34;
  p.camera.left = -halfH;
  p.camera.right = halfH;
  p.camera.top = halfH;
  p.camera.bottom = -halfH;
  p.camera.position.set(1.9, 1.32 + z * 0.22, 3.0);
  p.camera.lookAt(0, centerY, 0);
  p.camera.updateProjectionMatrix();

  // O visualizador olha aproximadamente da diagonal frontal (+Z/+X), alinhamos `south` para olhar de frente à câmera
  const baseCamFace = Math.atan2(3.0, 1.9);
  const relOffset = (DIR_ANGLES[dir] ?? Math.PI / 2) - Math.PI / 2;
  const faceAngle = baseCamFace + relOffset + yawOffsetRad;

  const isMoto = animCol === 5;
  const isRun = animCol === 3 || animCol === 4;
  const isWalk = animCol === 0 || animCol === 2 || isRun;
  const liveTime = elapsedSec !== undefined;
  const staticPhase = liveTime
    ? undefined
    : animCol === 0
      ? 1.15
      : animCol === 2
        ? 4.3
        : animCol === 3
          ? 1.1
          : animCol === 4
            ? 4.2
            : 0;

  updateVoxelCharacterPose(p.rig, {
    faceAngle,
    moving: isWalk,
    running: isRun,
    inMoto: isMoto,
    dead: false,
    deadRollSign: 1,
    elapsed: elapsedSec ?? 0.4,
    phaseOffset: 0,
    staticPhase,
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

  p.renderer.render(p.scene, p.camera);
  ctx2d.clearRect(0, 0, targetCanvas.width, targetCanvas.height);
  ctx2d.drawImage(p.renderer.domElement, 0, 0, targetCanvas.width, targetCanvas.height);
}
