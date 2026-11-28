import type { VehicleDef, WeaponDef } from "./types";

export type BagTier = "none" | "pouch" | "backpack" | "tactical";

export type AmmoGroup = "pistol" | "smg" | "shotgun" | "rifle" | "heavy";

export type InvItemKind =
  | "weapon"
  | "ammo_box"
  | "medkit"
  | "armor_plate"
  | "bag"
  | "fuel_can"
  | "seed"
  | "crop"
  | "illicit_raw"
  | "illicit_pack";

export interface InvItem {
  id: string;
  kind: InvItemKind;
  qty: number;
  ammo?: number;
}

export interface BagDef {
  tier: BagTier;
  id: string;
  name: string;
  slots: number;
  price: number;
  description: string;
  icon: string;
}

export const BAG_DEFS: Record<BagTier, BagDef> = {
  none: {
    tier: "none",
    id: "bag_none",
    name: "Sem Bolsa (Bolsos)",
    slots: 4,
    price: 0,
    description: "Capacidade básica de 4 slots nos bolsos.",
    icon: "👖",
  },
  pouch: {
    tier: "pouch",
    id: "bag_pouch",
    name: "Bolsa Lateral",
    slots: 9,
    price: 160,
    description: "Bolsa leve de ombro. Aumenta o inventário para 9 slots.",
    icon: "👜",
  },
  backpack: {
    tier: "backpack",
    id: "bag_backpack",
    name: "Mochila Urbana",
    slots: 12,
    price: 320,
    description: "Mochila espaçosa para carregar armas extras e munição (12 slots).",
    icon: "🎒",
  },
  tactical: {
    tier: "tactical",
    id: "bag_tactical",
    name: "Mochila Tática Militar",
    slots: 16,
    price: 580,
    description: "Mochila reforçada de operações especiais com 16 slots.",
    icon: "🪖",
  },
};

export interface ConsumableItemDef {
  id: string;
  name: string;
  kind: InvItemKind;
  price: number;
  sellPrice?: number;
  maxStack: number;
  icon: string;
  description: string;
  ammoGroup?: AmmoGroup | "universal";
}

export const CONSUMABLE_ITEMS: Record<string, ConsumableItemDef> = {
  ammo_pistol: {
    id: "ammo_pistol",
    name: "Caixa 9mm / .38 / .44",
    kind: "ammo_box",
    price: 35,
    maxStack: 6,
    icon: "🟨",
    description: "Recarrega todas as pistolas, revólveres e garrucha equipadas.",
    ammoGroup: "pistol",
  },
  ammo_smg: {
    id: "ammo_smg",
    name: "Caixa de Munição SMG",
    kind: "ammo_box",
    price: 45,
    maxStack: 6,
    icon: "🟧",
    description: "Recarrega submetralhadoras instantaneamente.",
    ammoGroup: "smg",
  },
  ammo_shotgun: {
    id: "ammo_shotgun",
    name: "Caixa de Cartuchos Cal. 12",
    kind: "ammo_box",
    price: 50,
    maxStack: 6,
    icon: "🟥",
    description: "Recarrega espingardas e cartucheiras instantaneamente.",
    ammoGroup: "shotgun",
  },
  ammo_rifle: {
    id: "ammo_rifle",
    name: "Caixa 5.56 / 7.62",
    kind: "ammo_box",
    price: 65,
    maxStack: 6,
    icon: "🟩",
    description: "Recarrega fuzis (AK-47, M4, SCAR), LMG e Sniper.",
    ammoGroup: "rifle",
  },
  ammo_heavy: {
    id: "ammo_heavy",
    name: "Caixa de Foguetes RPG",
    kind: "ammo_box",
    price: 140,
    maxStack: 4,
    icon: "🚀",
    description: "Recarrega o Lança-Foguetes RPG com ogivas explosivas.",
    ammoGroup: "heavy",
  },
  ammo_universal: {
    id: "ammo_universal",
    name: "Caixa Tática Universal",
    kind: "ammo_box",
    price: 110,
    maxStack: 4,
    icon: "📦",
    description: "Reabastece 100% do pente de todas as armas equipadas.",
    ammoGroup: "universal",
  },
  medkit: {
    id: "medkit",
    name: "Kit Médico Portátil",
    kind: "medkit",
    price: 70,
    maxStack: 4,
    icon: "🩹",
    description: "Restaura +55 de vida instantaneamente.",
  },
  armor_plate: {
    id: "armor_plate",
    name: "Placa de Colete",
    kind: "armor_plate",
    price: 80,
    maxStack: 4,
    icon: "🦺",
    description: "Recupera +50 pontos de colete balístico.",
  },
  fuel_can: {
    id: "fuel_can",
    name: "Galão de Gasolina",
    kind: "fuel_can",
    price: 45,
    maxStack: 4,
    icon: "⛽",
    description: "Abastece +60% do tanque do veículo atual ou mais próximo.",
  },
  seed_milho: {
    id: "seed_milho",
    name: "Semente de Milho",
    kind: "seed",
    price: 20,
    maxStack: 12,
    icon: "🌽",
    description: "Plante em uma fazenda e colha em 28s.",
  },
  seed_tomate: {
    id: "seed_tomate",
    name: "Semente de Tomate",
    kind: "seed",
    price: 30,
    maxStack: 12,
    icon: "🍅",
    description: "Plante em uma fazenda e colha em 34s.",
  },
  seed_soja: {
    id: "seed_soja",
    name: "Semente de Soja",
    kind: "seed",
    price: 40,
    maxStack: 12,
    icon: "🌱",
    description: "Plante em uma fazenda e colha em 38s.",
  },
  seed_cafe: {
    id: "seed_cafe",
    name: "Semente de Café",
    kind: "seed",
    price: 55,
    maxStack: 10,
    icon: "☕",
    description: "Plante em uma fazenda para alta rentabilidade (45s).",
  },
  crop_milho: {
    id: "crop_milho",
    name: "Saca de Milho",
    kind: "crop",
    price: 65,
    sellPrice: 65,
    maxStack: 10,
    icon: "🌽",
    description: "Venda na Feira Central ou Feira de Paraíso.",
  },
  crop_tomate: {
    id: "crop_tomate",
    name: "Caixa de Tomate",
    kind: "crop",
    price: 95,
    sellPrice: 95,
    maxStack: 10,
    icon: "🍅",
    description: "Venda na Feira Central ou Feira de Paraíso.",
  },
  crop_soja: {
    id: "crop_soja",
    name: "Saca de Soja",
    kind: "crop",
    price: 130,
    sellPrice: 130,
    maxStack: 10,
    icon: "🌾",
    description: "Grão valorizado na Feira Central ou Feira de Paraíso.",
  },
  crop_cafe: {
    id: "crop_cafe",
    name: "Saca de Café",
    kind: "crop",
    price: 180,
    sellPrice: 180,
    maxStack: 8,
    icon: "☕",
    description: "Produto nobre da lavoura. Venda na Feira.",
  },
  seed_erva: {
    id: "seed_erva",
    name: "Semente Clandestina",
    kind: "seed",
    price: 80,
    maxStack: 10,
    icon: "🌿",
    description: "Plante escondido nas clareiras da mata (40s).",
  },
  raw_erva: {
    id: "raw_erva",
    name: "Folha Bruta",
    kind: "illicit_raw",
    price: 90,
    maxStack: 10,
    icon: "🍃",
    description: "Matéria-prima ilícita. Processe na bancada clandestina.",
  },
  pack_droga: {
    id: "pack_droga",
    name: "Pacote Embalado",
    kind: "illicit_pack",
    price: 360,
    sellPrice: 360,
    maxStack: 8,
    icon: "📦",
    description: "Mercadoria pronta. Venda para contatos ilícitos (risco policial).",
  },
};

export const DEALERSHIP_PRICES: Record<string, number> = {
  motoca: 320,
  fuskinha: 420,
  uninho: 520,
  golzinho: 680,
  kombi: 780,
  empilhadeira: 850,
  chevettao: 950,
  caminhonete: 1150,
  guincho: 1250,
  trator: 1350,
  lancha: 1400,
  opala: 1480,
  caminhao: 1650,
  skyline: 2250,
  carreta: 2400,
};

export function getBagCapacity(bag: BagTier | undefined): number {
  return (BAG_DEFS[bag ?? "none"] ?? BAG_DEFS.none).slots;
}

export function getVehicleTrunkCapacity(def: VehicleDef): number {
  if (def.kind === "moto") return 2;
  if (def.model === "carreta") return 36;
  if (def.model === "caminhao") return 24;
  if (def.model === "caminhonete") return 16;
  if (def.model === "kombi") return 14;
  if (def.model === "trator") return 12;
  if (def.model === "viatura") return 11;
  if (def.model === "guincho") return 10;
  if (def.kind === "boat" || def.model === "lancha") return 10;
  if (def.model === "opala") return 10;
  if (def.model === "gol") return 8;
  if (def.model === "chevette") return 7;
  if (def.model === "uno") return 7;
  if (def.model === "skyline") return 6;
  if (def.model === "empilhadeira") return 6;
  if (def.model === "fusca") return 5;
  return 8;
}

/** Verifica se o jogador (a pé) está posicionado atrás do veículo para acessar o porta-malas. */
export function isAtVehicleTrunk(
  px: number,
  py: number,
  vehX: number,
  vehY: number,
  vehRot: number,
  def: VehicleDef,
): boolean {
  const rearDist = def.length * 0.52;
  const rx = vehX - Math.cos(vehRot) * rearDist;
  const ry = vehY - Math.sin(vehRot) * rearDist;
  return Math.hypot(px - rx, py - ry) <= 2.45;
}

export function getWeaponAmmoGroup(def: WeaponDef): AmmoGroup | null {
  if (def.ammoGroup) return def.ammoGroup;
  if (def.kind === "melee" || def.kind === "molotov") return null;
  if (def.id === "cartucheira" || def.id === "escopeta_tatica") return "shotgun";
  if (def.id === "submetralhadora") return "smg";
  if (def.id === "rpg") return "heavy";
  if (def.id === "ak47" || def.id === "carabina" || def.id === "scar" || def.id === "sniper" || def.id === "metralhadora") {
    return "rifle";
  }
  return "pistol";
}

export const AMMO_BOX_ROUNDS: Record<string, number> = {
  ammo_pistol: 30,
  ammo_smg: 60,
  ammo_shotgun: 16,
  ammo_rifle: 60,
  ammo_heavy: 3,
  ammo_universal: 45,
};

export function getAmmoBoxRounds(slot: InvItem): number {
  if (slot.kind !== "ammo_box" || slot.qty <= 0) return 0;
  const perBox = AMMO_BOX_ROUNDS[slot.id] ?? 30;
  return (slot.qty - 1) * perBox + Math.max(0, slot.ammo ?? perBox);
}

export function getInventoryAmmoCount(inv: InvItem[], def: WeaponDef): number {
  const grp = getWeaponAmmoGroup(def);
  if (!grp) return 0;
  let total = 0;
  for (const slot of inv) {
    if (slot.kind !== "ammo_box" || slot.qty <= 0) continue;
    const cdef = CONSUMABLE_ITEMS[slot.id];
    if (cdef?.ammoGroup === grp || cdef?.ammoGroup === "universal") {
      total += getAmmoBoxRounds(slot);
    }
  }
  return total;
}

export function consumeInventoryAmmo(
  inv: InvItem[],
  def: WeaponDef,
  needed: number,
): { loaded: number; usedUniversal: boolean } {
  const grp = getWeaponAmmoGroup(def);
  if (!grp || needed <= 0) return { loaded: 0, usedUniversal: false };
  let remaining = needed;
  let loaded = 0;
  let usedUniversal = false;

  const consumePass = (matchFn: (slot: InvItem, cdef: ConsumableItemDef | undefined) => boolean, isUni: boolean) => {
    for (let i = 0; i < inv.length && remaining > 0; i++) {
      const slot = inv[i];
      if (slot.kind !== "ammo_box" || slot.qty <= 0) continue;
      const cdef = CONSUMABLE_ITEMS[slot.id];
      if (!matchFn(slot, cdef)) continue;
      const perBox = AMMO_BOX_ROUNDS[slot.id] ?? 30;
      const curRounds = getAmmoBoxRounds(slot);
      if (curRounds <= 0) {
        inv.splice(i, 1);
        i--;
        continue;
      }
      const take = Math.min(remaining, curRounds);
      const left = curRounds - take;
      if (left <= 0) {
        inv.splice(i, 1);
        i--;
      } else {
        slot.qty = Math.ceil(left / perBox);
        const mod = left % perBox;
        if (mod === 0) delete slot.ammo;
        else slot.ammo = mod;
      }
      remaining -= take;
      loaded += take;
      if (isUni) usedUniversal = true;
    }
  };

  // Consome caixas especificas abertas primeiro, depois inteiras, e so entao universais
  consumePass((s, d) => d?.ammoGroup === grp && s.ammo !== undefined, false);
  consumePass((_, d) => d?.ammoGroup === grp, false);
  consumePass((s, d) => d?.ammoGroup === "universal" && s.ammo !== undefined, true);
  consumePass((_, d) => d?.ammoGroup === "universal", true);

  return { loaded, usedUniversal };
}

export function addItemToInventory(
  inv: InvItem[],
  capacity: number,
  item: InvItem,
): boolean {
  const def = CONSUMABLE_ITEMS[item.id];
  const maxStack = item.kind === "weapon" ? 1 : (def?.maxStack ?? 5);

  if (item.kind === "ammo_box" && AMMO_BOX_ROUNDS[item.id]) {
    const perBox = AMMO_BOX_ROUNDS[item.id];
    let remRounds = Math.max(0, (item.qty - 1) * perBox + (item.ammo ?? perBox));
    if (remRounds === 0) return true;
    const capRounds = maxStack * perBox;

    for (const slot of inv) {
      if (slot.id === item.id && slot.kind === "ammo_box") {
        const curRounds = getAmmoBoxRounds(slot);
        if (curRounds < capRounds) {
          const take = Math.min(remRounds, capRounds - curRounds);
          const next = curRounds + take;
          slot.qty = Math.ceil(next / perBox);
          const mod = next % perBox;
          if (mod === 0) delete slot.ammo;
          else slot.ammo = mod;
          remRounds -= take;
          if (remRounds <= 0) return true;
        }
      }
    }

    while (remRounds > 0) {
      if (inv.length >= capacity) return false;
      const take = Math.min(remRounds, capRounds);
      const qty = Math.ceil(take / perBox);
      const mod = take % perBox;
      inv.push({
        id: item.id,
        kind: item.kind,
        qty,
        ...(mod !== 0 ? { ammo: mod } : {}),
      });
      remRounds -= take;
    }
    return true;
  }

  let remaining = item.qty;

  if (maxStack > 1) {
    for (const slot of inv) {
      if (slot.id === item.id && slot.kind === item.kind && slot.qty < maxStack) {
        const add = Math.min(remaining, maxStack - slot.qty);
        slot.qty += add;
        remaining -= add;
        if (remaining <= 0) return true;
      }
    }
  }

  while (remaining > 0) {
    if (inv.length >= capacity) return false;
    const take = Math.min(remaining, maxStack);
    inv.push({
      id: item.id,
      kind: item.kind,
      qty: take,
      ...(item.ammo !== undefined ? { ammo: item.ammo } : {}),
    });
    remaining -= take;
  }
  return true;
}
