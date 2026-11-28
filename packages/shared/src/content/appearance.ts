import type { Rng } from "../math";

export type SkinTone = "clara" | "dourada" | "parda" | "morena" | "retinta";
export type HairStyle = "curto" | "crespo" | "longo" | "coque" | "topete" | "careca";
export type TopStyle = "camiseta" | "regata" | "camisa" | "jaqueta";
export type BottomStyle = "bermuda" | "calca" | "saia";
export type ShoeStyle = "tenis" | "chinelo" | "bota";
export type AccessoryStyle = "nenhum" | "bone" | "oculos" | "chapeu" | "bandana";

export type Rgb = readonly [number, number, number];
export type ColorRamp4 = readonly [Rgb, Rgb, Rgb, Rgb];

export interface CharacterAppearance {
  skin: SkinTone;
  hairStyle: HairStyle;
  hairColor: string;
  topStyle: TopStyle;
  topColor: string;
  topAccent: string;
  bottomStyle: BottomStyle;
  bottomColor: string;
  shoeStyle: ShoeStyle;
  shoeColor: string;
  accessory: AccessoryStyle;
  accessoryColor: string;
}

export const SKIN_OPTIONS: readonly { id: SkinTone; label: string; swatch: string }[] = [
  { id: "clara", label: "Clara", swatch: "#f6cbb1" },
  { id: "dourada", label: "Dourada", swatch: "#e5af80" },
  { id: "parda", label: "Parda", swatch: "#c87b46" },
  { id: "morena", label: "Morena", swatch: "#945732" },
  { id: "retinta", label: "Retinta", swatch: "#5d3520" },
];

/** Rampas de 4 tons [escuro, sombra, base, brilho] por tom de pele. */
export const SKIN_RAMPS: Record<SkinTone, ColorRamp4> = {
  clara: [
    [138, 86, 68],
    [206, 152, 126],
    [246, 203, 177],
    [255, 229, 212],
  ],
  dourada: [
    [122, 72, 42],
    [186, 128, 82],
    [229, 175, 128],
    [248, 206, 166],
  ],
  parda: [
    [98, 52, 26],
    [158, 92, 48],
    [200, 123, 70],
    [228, 156, 102],
  ],
  morena: [
    [68, 36, 20],
    [114, 65, 36],
    [148, 87, 50],
    [180, 115, 74],
  ],
  retinta: [
    [40, 22, 14],
    [68, 38, 22],
    [93, 53, 32],
    [124, 76, 48],
  ],
};

export const HAIR_STYLE_OPTIONS: readonly { id: HairStyle; label: string }[] = [
  { id: "curto", label: "Curto" },
  { id: "crespo", label: "Black / Crespo" },
  { id: "topete", label: "Topete" },
  { id: "longo", label: "Longo" },
  { id: "coque", label: "Coque" },
  { id: "careca", label: "Careca" },
];

export const TOP_STYLE_OPTIONS: readonly { id: TopStyle; label: string }[] = [
  { id: "camiseta", label: "Camiseta" },
  { id: "regata", label: "Regata" },
  { id: "camisa", label: "Camisa" },
  { id: "jaqueta", label: "Jaqueta" },
];

export const BOTTOM_STYLE_OPTIONS: readonly { id: BottomStyle; label: string }[] = [
  { id: "bermuda", label: "Bermuda" },
  { id: "calca", label: "Calça" },
  { id: "saia", label: "Saia" },
];

export const SHOE_STYLE_OPTIONS: readonly { id: ShoeStyle; label: string }[] = [
  { id: "tenis", label: "Tênis" },
  { id: "chinelo", label: "Chinelo" },
  { id: "bota", label: "Bota" },
];

export const ACCESSORY_OPTIONS: readonly { id: AccessoryStyle; label: string }[] = [
  { id: "nenhum", label: "Nenhum" },
  { id: "bone", label: "Boné" },
  { id: "oculos", label: "Óculos" },
  { id: "chapeu", label: "Chapéu" },
  { id: "bandana", label: "Bandana" },
];

export const HAIR_COLORS: readonly string[] = [
  "#241c17", // preto
  "#4a2f1d", // castanho escuro
  "#7b4b2a", // castanho claro
  "#c69249", // loiro cerrado
  "#9b3a20", // ruivo
  "#9ea4ab", // grisalho / platinado
  "#b8294f", // vinho
  "#1e6e8c", // azulado
];

export const TOP_COLORS: readonly string[] = [
  "#f4f4f0", // branco
  "#222428", // preto
  "#f9c80e", // capim dourado
  "#d93829", // vermelho
  "#2e6fb8", // azul royal
  "#2d8c52", // verde cerrado
  "#ec7b2e", // laranja
  "#8239a8", // roxo
  "#e85d9e", // rosa
  "#189ab4", // turquesa
];

export const BOTTOM_COLORS: readonly string[] = [
  "#335c91", // jeans clássico
  "#1d2c42", // jeans escuro
  "#25272b", // preto
  "#6e695f", // grafite
  "#b89a6a", // cáqui / bege
  "#4c6b3f", // verde oliva
  "#963232", // bordô
  "#f0ede4", // claro
];

export const SHOE_COLORS: readonly string[] = [
  "#2c4e82", // azul
  "#1e2024", // preto
  "#edece6", // branco
  "#a63026", // vermelho
  "#7d4c29", // couro marrom
  "#eab308", // amarelo
];

export const ACCESSORY_COLORS: readonly string[] = [
  "#f9c80e", // dourado
  "#c0392b", // vermelho
  "#22252a", // preto
  "#2e6fb8", // azul
  "#2d8c52", // verde
  "#d8b878", // palha
  "#8e44ad", // roxo
  "#f2efe9", // branco
];

export const DEFAULT_APPEARANCE: CharacterAppearance = {
  skin: "parda",
  hairStyle: "curto",
  hairColor: "#241c17",
  topStyle: "camiseta",
  topColor: "#f4f4f0",
  topAccent: "#65b832",
  bottomStyle: "bermuda",
  bottomColor: "#335c91",
  shoeStyle: "tenis",
  shoeColor: "#2c4e82",
  accessory: "nenhum",
  accessoryColor: "#f9c80e",
};

const SKIN_SET = new Set<SkinTone>(SKIN_OPTIONS.map((o) => o.id));
const HAIR_SET = new Set<HairStyle>(HAIR_STYLE_OPTIONS.map((o) => o.id));
const TOP_SET = new Set<TopStyle>(TOP_STYLE_OPTIONS.map((o) => o.id));
const BOTTOM_SET = new Set<BottomStyle>(BOTTOM_STYLE_OPTIONS.map((o) => o.id));
const SHOE_SET = new Set<ShoeStyle>(SHOE_STYLE_OPTIONS.map((o) => o.id));
const ACC_SET = new Set<AccessoryStyle>(ACCESSORY_OPTIONS.map((o) => o.id));
const HEX_RE = /^#[0-9a-fA-F]{6}$/;

function pickValidEnum<T extends string>(val: unknown, valid: Set<T>, fallback: T): T {
  return typeof val === "string" && valid.has(val as T) ? (val as T) : fallback;
}

function pickValidHex(val: unknown, fallback: string): string {
  return typeof val === "string" && HEX_RE.test(val) ? val.toLowerCase() : fallback;
}

/** Valida e normaliza qualquer entrada externa de aparência com fallback seguro. */
export function sanitizeAppearance(raw: unknown): CharacterAppearance {
  const obj = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  return {
    skin: pickValidEnum(obj.skin, SKIN_SET, DEFAULT_APPEARANCE.skin),
    hairStyle: pickValidEnum(obj.hairStyle, HAIR_SET, DEFAULT_APPEARANCE.hairStyle),
    hairColor: pickValidHex(obj.hairColor, DEFAULT_APPEARANCE.hairColor),
    topStyle: pickValidEnum(obj.topStyle, TOP_SET, DEFAULT_APPEARANCE.topStyle),
    topColor: pickValidHex(obj.topColor, DEFAULT_APPEARANCE.topColor),
    topAccent: pickValidHex(obj.topAccent, DEFAULT_APPEARANCE.topAccent),
    bottomStyle: pickValidEnum(obj.bottomStyle, BOTTOM_SET, DEFAULT_APPEARANCE.bottomStyle),
    bottomColor: pickValidHex(obj.bottomColor, DEFAULT_APPEARANCE.bottomColor),
    shoeStyle: pickValidEnum(obj.shoeStyle, SHOE_SET, DEFAULT_APPEARANCE.shoeStyle),
    shoeColor: pickValidHex(obj.shoeColor, DEFAULT_APPEARANCE.shoeColor),
    accessory: pickValidEnum(obj.accessory, ACC_SET, DEFAULT_APPEARANCE.accessory),
    accessoryColor: pickValidHex(obj.accessoryColor, DEFAULT_APPEARANCE.accessoryColor),
  };
}

/** Chave determinística curta usada para cache de texturas e detecção de alteração. */
export function appearanceKey(raw?: CharacterAppearance | null): string {
  const a = raw ? sanitizeAppearance(raw) : DEFAULT_APPEARANCE;
  return [
    a.skin,
    a.hairStyle,
    a.hairColor,
    a.topStyle,
    a.topColor,
    a.topAccent,
    a.bottomStyle,
    a.bottomColor,
    a.shoeStyle,
    a.shoeColor,
    a.accessory,
    a.accessoryColor,
  ].join("|");
}

/** Gera uma combinação aleatória completa para o botão de sortear no customizador. */
export function randomAppearance(rng: Rng): CharacterAppearance {
  const hairStyle = rng.pick(HAIR_STYLE_OPTIONS).id;
  const topStyle = rng.pick(TOP_STYLE_OPTIONS).id;
  const bottomStyle = rng.pick(BOTTOM_STYLE_OPTIONS).id;
  const shoeStyle = rng.pick(SHOE_STYLE_OPTIONS).id;
  const accessory: AccessoryStyle = rng.chance(0.45)
    ? rng.pick(["bone", "oculos", "chapeu", "bandana"] as const)
    : "nenhum";

  const topColor = rng.pick(TOP_COLORS);
  let topAccent = rng.pick(TOP_COLORS);
  if (topAccent === topColor) {
    topAccent = topColor === "#f9c80e" ? "#222428" : "#f9c80e";
  }

  return {
    skin: rng.pick(SKIN_OPTIONS).id,
    hairStyle,
    hairColor: rng.pick(HAIR_COLORS.slice(0, 6)),
    topStyle,
    topColor,
    topAccent,
    bottomStyle,
    bottomColor: rng.pick(BOTTOM_COLORS),
    shoeStyle,
    shoeColor: rng.pick(SHOE_COLORS),
    accessory,
    accessoryColor: rng.pick(ACCESSORY_COLORS),
  };
}

/** Sorteia cidadãos variados com o clima de Palmas (estilos masculinos, femininos e praia). */
export function generateCivilianAppearance(
  rng: Rng,
  opts?: { nearBeach?: boolean },
): CharacterAppearance {
  const nearBeach = !!opts?.nearBeach;
  const feminine = rng.chance(0.48);

  const skin = rng.pick(["clara", "dourada", "parda", "parda", "morena", "retinta"] as const);
  const hairStyle: HairStyle = feminine
    ? rng.pick(["longo", "longo", "coque", "crespo", "curto"] as const)
    : rng.pick(["curto", "curto", "crespo", "topete", "careca"] as const);
  const hairColor = rng.pick(HAIR_COLORS.slice(0, 6));

  let topStyle: TopStyle;
  let bottomStyle: BottomStyle;
  let shoeStyle: ShoeStyle;

  if (nearBeach) {
    topStyle = rng.chance(0.65) ? "regata" : "camiseta";
    bottomStyle = feminine && rng.chance(0.55) ? "saia" : "bermuda";
    shoeStyle = rng.chance(0.75) ? "chinelo" : "tenis";
  } else {
    topStyle = rng.pick(
      feminine
        ? (["camiseta", "regata", "camisa", "jaqueta"] as const)
        : (["camiseta", "camiseta", "regata", "camisa", "jaqueta"] as const),
    );
    bottomStyle = feminine
      ? rng.pick(["calca", "bermuda", "saia", "saia"] as const)
      : rng.pick(["bermuda", "calca", "calca"] as const);
    shoeStyle =
      bottomStyle === "calca" && rng.chance(0.25)
        ? "bota"
        : rng.chance(0.38)
          ? "chinelo"
          : "tenis";
  }

  let accessory: AccessoryStyle = "nenhum";
  if (nearBeach && rng.chance(0.48)) {
    accessory = rng.pick(["oculos", "bone", "chapeu"] as const);
  } else if (rng.chance(0.32)) {
    accessory = rng.pick(["bone", "oculos", "chapeu"] as const);
  }

  const topColor = rng.pick(TOP_COLORS);
  let topAccent = rng.pick(TOP_COLORS);
  if (topAccent === topColor) {
    topAccent = topColor === "#222428" ? "#f9c80e" : "#222428";
  }

  return {
    skin,
    hairStyle,
    hairColor,
    topStyle,
    topColor,
    topAccent,
    bottomStyle,
    bottomColor: rng.pick(BOTTOM_COLORS),
    shoeStyle,
    shoeColor: rng.pick(SHOE_COLORS),
    accessory,
    accessoryColor:
      accessory === "chapeu"
        ? rng.pick(["#d8b878", "#22252a", "#7d4c29"] as const)
        : rng.pick(ACCESSORY_COLORS),
  };
}
