import type { CharacterAppearance } from "../content/appearance";

export interface InteriorBox {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export type ShopInteriorId = "concessionaria" | "armas" | "mercado" | "boutique";
export type BarInteriorId = "bar_centro" | "bar_orla" | "bar_porto" | "bar_paraiso" | "bar_taquarucu";

export interface BarInteriorDef {
  id: BarInteriorId;
  name: string;
  district: string;
  accentHex: number;
  feltHex: number;
  signTitle: string;
  bartenderName: string;
}

export const BAR_INTERIOR_DEFS: readonly BarInteriorDef[] = [
  {
    id: "bar_centro",
    name: "Boteco do Cerrado",
    district: "Centro · Palmas",
    accentHex: 0xf59e0b,
    feltHex: 0x166534,
    signTitle: "BOTECO DO CERRADO",
    bartenderName: "Seu Tonho · Garçom",
  },
  {
    id: "bar_orla",
    name: "Bar da Orla Graciosa",
    district: "Orla · Praia da Graciosa",
    accentHex: 0x14b8a6,
    feltHex: 0x0f766e,
    signTitle: "BAR DA ORLA",
    bartenderName: "Marquinhos · Barman",
  },
  {
    id: "bar_porto",
    name: "Bar do Porto",
    district: "Porto Nacional",
    accentHex: 0xef4444,
    feltHex: 0x166534,
    signTitle: "BAR DO PORTO",
    bartenderName: "Dona Lúcia · Dona do Bar",
  },
  {
    id: "bar_paraiso",
    name: "Boteco Paraíso",
    district: "Paraíso do Cerrado",
    accentHex: 0xeab308,
    feltHex: 0x15803d,
    signTitle: "BOTECO PARAÍSO",
    bartenderName: "Zé Bigode · Garçom",
  },
  {
    id: "bar_taquarucu",
    name: "Bar da Serra",
    district: "Vila de Taquaruçu",
    accentHex: 0x22c55e,
    feltHex: 0x166534,
    signTitle: "BAR DA SERRA",
    bartenderName: "Chico da Serra · Garçom",
  },
];

const BAR_BY_ID = new Map<string, BarInteriorDef>(BAR_INTERIOR_DEFS.map((d) => [d.id, d]));

export function isBarInterior(interiorId: string | null | undefined): interiorId is BarInteriorId {
  return !!interiorId && BAR_BY_ID.has(interiorId);
}

export function getBarInteriorDef(interiorId: string): BarInteriorDef | undefined {
  return BAR_BY_ID.get(interiorId);
}

export interface ShopClerkDef {
  interiorId: ShopInteriorId | BarInteriorId;
  name: string;
  role: string;
  color: string;
  x: number;
  y: number;
  rot: number;
  armor?: number;
  appearance: CharacterAppearance;
}

export const SHOP_CLERK_DEFS: readonly ShopClerkDef[] = [
  {
    interiorId: "concessionaria",
    name: "Seu Valdir · Vendedor",
    role: "Vendedor",
    color: "#0ea5e9",
    x: 0,
    y: -3.75,
    rot: Math.PI / 2,
    appearance: {
      skin: "parda",
      hairStyle: "topete",
      hairColor: "#4a2f1d",
      topStyle: "camisa",
      topColor: "#0284c7",
      topAccent: "#f8fafc",
      bottomStyle: "calca",
      bottomColor: "#1d2c42",
      shoeStyle: "bota",
      shoeColor: "#1e2024",
      accessory: "oculos",
      accessoryColor: "#22252a",
    },
  },
  {
    interiorId: "armas",
    name: "Sargento Braga · Armeiro",
    role: "Armeiro",
    color: "#ef4444",
    x: 0,
    y: -3.75,
    rot: Math.PI / 2,
    armor: 100,
    appearance: {
      skin: "morena",
      hairStyle: "careca",
      hairColor: "#241c17",
      topStyle: "jaqueta",
      topColor: "#1f2937",
      topAccent: "#b91c1c",
      bottomStyle: "calca",
      bottomColor: "#365314",
      shoeStyle: "bota",
      shoeColor: "#1e2024",
      accessory: "oculos",
      accessoryColor: "#22252a",
    },
  },
  {
    interiorId: "mercado",
    name: "Dona Cida · Feirante",
    role: "Feirante",
    color: "#65a30d",
    x: 0,
    y: -3.75,
    rot: Math.PI / 2,
    appearance: {
      skin: "dourada",
      hairStyle: "coque",
      hairColor: "#4a2f1d",
      topStyle: "camisa",
      topColor: "#4d7c0f",
      topAccent: "#fef08a",
      bottomStyle: "saia",
      bottomColor: "#78350f",
      shoeStyle: "chinelo",
      shoeColor: "#edece6",
      accessory: "chapeu",
      accessoryColor: "#d8b878",
    },
  },
  {
    interiorId: "boutique",
    name: "Bia · Estilista",
    role: "Estilista",
    color: "#ec4899",
    x: 0,
    y: -3.75,
    rot: Math.PI / 2,
    appearance: {
      skin: "retinta",
      hairStyle: "crespo",
      hairColor: "#241c17",
      topStyle: "jaqueta",
      topColor: "#db2777",
      topAccent: "#fdf2f8",
      bottomStyle: "saia",
      bottomColor: "#18181b",
      shoeStyle: "tenis",
      shoeColor: "#edece6",
      accessory: "oculos",
      accessoryColor: "#f9c80e",
    },
  },
  {
    interiorId: "bar_centro",
    name: "Seu Tonho · Garçom",
    role: "Garçom",
    color: "#f59e0b",
    x: 0,
    y: -4.15,
    rot: Math.PI / 2,
    appearance: {
      skin: "parda",
      hairStyle: "curto",
      hairColor: "#64748b",
      topStyle: "camisa",
      topColor: "#78350f",
      topAccent: "#fef3c7",
      bottomStyle: "calca",
      bottomColor: "#1e293b",
      shoeStyle: "bota",
      shoeColor: "#111827",
      accessory: "nenhum",
      accessoryColor: "#64748b",
    },
  },
  {
    interiorId: "bar_orla",
    name: "Marquinhos · Barman",
    role: "Barman",
    color: "#14b8a6",
    x: 0,
    y: -4.15,
    rot: Math.PI / 2,
    appearance: {
      skin: "morena",
      hairStyle: "topete",
      hairColor: "#1c1917",
      topStyle: "camiseta",
      topColor: "#0f766e",
      topAccent: "#facc15",
      bottomStyle: "bermuda",
      bottomColor: "#1e293b",
      shoeStyle: "chinelo",
      shoeColor: "#f8fafc",
      accessory: "oculos",
      accessoryColor: "#14b8a6",
    },
  },
  {
    interiorId: "bar_porto",
    name: "Dona Lúcia · Dona do Bar",
    role: "Dona do Bar",
    color: "#ef4444",
    x: 0,
    y: -4.15,
    rot: Math.PI / 2,
    appearance: {
      skin: "retinta",
      hairStyle: "coque",
      hairColor: "#241c17",
      topStyle: "camisa",
      topColor: "#b91c1c",
      topAccent: "#fde68a",
      bottomStyle: "calca",
      bottomColor: "#18181b",
      shoeStyle: "tenis",
      shoeColor: "#f8fafc",
      accessory: "nenhum",
      accessoryColor: "#f59e0b",
    },
  },
  {
    interiorId: "bar_paraiso",
    name: "Zé Bigode · Garçom",
    role: "Garçom",
    color: "#eab308",
    x: 0,
    y: -4.15,
    rot: Math.PI / 2,
    appearance: {
      skin: "dourada",
      hairStyle: "careca",
      hairColor: "#3f2e21",
      topStyle: "camisa",
      topColor: "#854d0e",
      topAccent: "#fef08a",
      bottomStyle: "calca",
      bottomColor: "#27272a",
      shoeStyle: "bota",
      shoeColor: "#451a03",
      accessory: "chapeu",
      accessoryColor: "#d8b878",
    },
  },
  {
    interiorId: "bar_taquarucu",
    name: "Chico da Serra · Garçom",
    role: "Garçom",
    color: "#22c55e",
    x: 0,
    y: -4.15,
    rot: Math.PI / 2,
    appearance: {
      skin: "clara",
      hairStyle: "curto",
      hairColor: "#4a2f1d",
      topStyle: "jaqueta",
      topColor: "#15803d",
      topAccent: "#dcfce7",
      bottomStyle: "calca",
      bottomColor: "#1f2937",
      shoeStyle: "bota",
      shoeColor: "#292524",
      accessory: "bone",
      accessoryColor: "#16a34a",
    },
  },
];

const CLERK_BY_INTERIOR = new Map<string, ShopClerkDef>(
  SHOP_CLERK_DEFS.map((d) => [d.interiorId, d]),
);

export function isShopInterior(interiorId: string | null | undefined): interiorId is ShopInteriorId {
  return !!interiorId && !isBarInterior(interiorId) && CLERK_BY_INTERIOR.has(interiorId);
}

export function getShopClerkDef(interiorId: string): ShopClerkDef | undefined {
  return CLERK_BY_INTERIOR.get(interiorId);
}

export interface InteriorLayout {
  isHouse: boolean;
  isBar?: boolean;
  halfW: number;
  halfD: number;
  spawnX: number;
  spawnY: number;
  exitX: number;
  exitY: number;
  exitRadius: number;
  counterX: number;
  counterY: number;
  counterRadius: number;
  poolTableX?: number;
  poolTableY?: number;
  poolTableRadius?: number;
  obstacles: readonly InteriorBox[];
}

const HOUSE_LAYOUT: InteriorLayout = {
  isHouse: true,
  halfW: 6,
  halfD: 4.5,
  spawnX: 0,
  spawnY: 2.6,
  exitX: 0,
  exitY: 3.2,
  exitRadius: 2.3,
  counterX: 0,
  counterY: -2.0,
  counterRadius: 2.6,
  obstacles: [],
};

const BAR_LAYOUT: InteriorLayout = {
  isHouse: false,
  isBar: true,
  halfW: 7.5,
  halfD: 5.5,
  spawnX: 0,
  spawnY: 3.6,
  exitX: 0,
  exitY: 4.5,
  exitRadius: 2.1,
  counterX: 0,
  counterY: -2.9,
  counterRadius: 0,
  poolTableX: 0,
  poolTableY: 0.45,
  poolTableRadius: 2.85,
  obstacles: [
    { minX: -3.4, maxX: 3.4, minY: -3.75, maxY: -2.65 },
    { minX: -1.7, maxX: 1.7, minY: -0.4, maxY: 1.3 },
    { minX: -7.1, maxX: -5.3, minY: -2.2, maxY: 2.4 },
    { minX: 5.3, maxX: 7.1, minY: -2.2, maxY: 2.4 },
  ],
};

const COUNTER_BOX: InteriorBox = { minX: -2.75, maxX: 2.75, minY: -3.25, maxY: -2.15 };

const SHOP_OBSTACLES: Record<ShopInteriorId, readonly InteriorBox[]> = {
  concessionaria: [
    COUNTER_BOX,
    { minX: -5.9, maxX: -2.7, minY: -1.8, maxY: 1.4 },
    { minX: 2.7, maxX: 5.9, minY: -1.8, maxY: 1.4 },
    { minX: -6.5, maxX: -4.0, minY: 2.2, maxY: 3.9 },
    { minX: 4.9, maxX: 6.6, minY: 1.8, maxY: 3.8 },
  ],
  armas: [
    COUNTER_BOX,
    { minX: -5.4, maxX: -3.2, minY: -2.3, maxY: -0.9 },
    { minX: 3.2, maxX: 5.4, minY: -2.3, maxY: -0.9 },
    { minX: -6.8, maxX: -5.7, minY: -3.6, maxY: 2.8 },
    { minX: 5.7, maxX: 6.8, minY: -3.6, maxY: 2.8 },
    { minX: -6.6, maxX: -4.4, minY: -4.6, maxY: -3.2 },
    { minX: 4.4, maxX: 6.6, minY: -4.6, maxY: -3.2 },
  ],
  mercado: [
    COUNTER_BOX,
    { minX: -6.6, maxX: -3.8, minY: -2.6, maxY: 2.4 },
    { minX: 3.8, maxX: 6.6, minY: -2.6, maxY: 2.4 },
    { minX: -6.5, maxX: -4.2, minY: -4.6, maxY: -3.2 },
    { minX: 4.2, maxX: 6.5, minY: -4.6, maxY: -3.2 },
  ],
  boutique: [
    COUNTER_BOX,
    { minX: -5.3, maxX: -3.5, minY: -1.2, maxY: 0.6 },
    { minX: 3.5, maxX: 5.3, minY: -1.2, maxY: 0.6 },
    { minX: -6.7, maxX: -5.5, minY: -2.8, maxY: 3.0 },
    { minX: 5.5, maxX: 6.7, minY: -2.8, maxY: 3.0 },
    { minX: -6.6, maxX: -3.8, minY: -4.6, maxY: -3.0 },
  ],
};

const SHOP_LAYOUTS: Record<ShopInteriorId, InteriorLayout> = {
  concessionaria: makeShopLayout("concessionaria"),
  armas: makeShopLayout("armas"),
  mercado: makeShopLayout("mercado"),
  boutique: makeShopLayout("boutique"),
};

function makeShopLayout(id: ShopInteriorId): InteriorLayout {
  return {
    isHouse: false,
    halfW: 7,
    halfD: 5,
    spawnX: 0,
    spawnY: 3.0,
    exitX: 0,
    exitY: 3.9,
    exitRadius: 2.1,
    counterX: 0,
    counterY: -1.7,
    counterRadius: 2.6,
    obstacles: SHOP_OBSTACLES[id],
  };
}

export function getInteriorLayout(interiorId: string): InteriorLayout {
  if (interiorId.startsWith("casa_")) return HOUSE_LAYOUT;
  if (isBarInterior(interiorId)) return BAR_LAYOUT;
  if (isShopInterior(interiorId)) return SHOP_LAYOUTS[interiorId];
  return makeShopLayout("mercado");
}

function pushCircleOutOfBox(pos: { x: number; y: number }, r: number, box: InteriorBox) {
  const cx = Math.max(box.minX, Math.min(box.maxX, pos.x));
  const cy = Math.max(box.minY, Math.min(box.maxY, pos.y));
  const dx = pos.x - cx;
  const dy = pos.y - cy;
  const distSq = dx * dx + dy * dy;
  if (distSq >= r * r) return;

  if (distSq > 1e-6) {
    const dist = Math.sqrt(distSq);
    const push = r - dist;
    pos.x += (dx / dist) * push;
    pos.y += (dy / dist) * push;
    return;
  }

  // Centro dentro da AABB: empurra pela borda mais próxima
  const penLeft = pos.x - box.minX;
  const penRight = box.maxX - pos.x;
  const penTop = pos.y - box.minY;
  const penBottom = box.maxY - pos.y;
  const minPen = Math.min(penLeft, penRight, penTop, penBottom);
  if (minPen === penLeft) pos.x = box.minX - r;
  else if (minPen === penRight) pos.x = box.maxX + r;
  else if (minPen === penTop) pos.y = box.minY - r;
  else pos.y = box.maxY + r;
}

export function resolveInteriorCollision(
  interiorId: string,
  pos: { x: number; y: number },
  radius: number,
) {
  const layout = getInteriorLayout(interiorId);
  if (layout.isHouse) {
    pos.x = Math.max(-5.2, Math.min(5.2, pos.x));
    pos.y = Math.max(-3.6, Math.min(3.6, pos.y));
    return;
  }

  const minX = -layout.halfW + 0.55 + radius;
  const maxX = layout.halfW - 0.55 - radius;
  const minY = -layout.halfD + 0.55 + radius;
  const maxY = layout.halfD - 0.65 - radius;
  pos.x = Math.max(minX, Math.min(maxX, pos.x));
  pos.y = Math.max(minY, Math.min(maxY, pos.y));

  for (const box of layout.obstacles) {
    pushCircleOutOfBox(pos, radius, box);
  }

  pos.x = Math.max(minX, Math.min(maxX, pos.x));
  pos.y = Math.max(minY, Math.min(maxY, pos.y));
}
