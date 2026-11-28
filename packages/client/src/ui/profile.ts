import { sanitizeAppearance, type CharacterAppearance } from "@cc/shared";

export interface SavedOutfit {
  id: string;
  name: string;
  appearance: CharacterAppearance;
}

export interface SavedPos {
  x: number;
  y: number;
  rot: number;
  seed: number;
}

export interface PlayerProfile {
  money: number;
  weapons: string[];
  armor: number;
  hp: number;
  bagId: string;
  inventory: { itemId: string; qty: number }[];
  weaponIdx: number;
  pos?: SavedPos;
  savedAt?: number;
  savedOutfits: SavedOutfit[];
}

const PROFILE_KEY = "cc_profile_v1";

const DEFAULT_PROFILE: PlayerProfile = {
  money: 200,
  weapons: [],
  armor: 0,
  hp: 100,
  bagId: "none",
  inventory: [],
  weaponIdx: 0,
  savedOutfits: [],
};

export function loadProfile(): PlayerProfile {
  try {
    const raw = localStorage.getItem(PROFILE_KEY);
    if (!raw) return { ...DEFAULT_PROFILE, weapons: [], inventory: [], savedOutfits: [] };
    const parsed = JSON.parse(raw) as Partial<PlayerProfile>;
    const money =
      typeof parsed.money === "number" && Number.isFinite(parsed.money)
        ? Math.max(0, Math.min(50_000, Math.floor(parsed.money)))
        : 200;
    const armor =
      typeof parsed.armor === "number" && Number.isFinite(parsed.armor)
        ? Math.max(0, Math.min(100, Math.floor(parsed.armor)))
        : 0;
    const hp =
      typeof parsed.hp === "number" && Number.isFinite(parsed.hp)
        ? Math.max(15, Math.min(100, Math.floor(parsed.hp)))
        : 100;
    const weapons = Array.isArray(parsed.weapons)
      ? parsed.weapons.filter((w): w is string => typeof w === "string").slice(0, 12)
      : [];
    const weaponIdx =
      typeof parsed.weaponIdx === "number" && Number.isFinite(parsed.weaponIdx)
        ? Math.max(0, Math.floor(parsed.weaponIdx))
        : 0;
    const bagId =
      typeof parsed.bagId === "string" && ["none", "bolsa", "duffle", "mochila"].includes(parsed.bagId)
        ? parsed.bagId
        : "none";
    const inventory = Array.isArray(parsed.inventory)
      ? parsed.inventory
          .filter((it): it is { itemId: string; qty: number } => !!it && typeof it.itemId === "string" && typeof it.qty === "number" && it.qty > 0)
          .slice(0, 16)
          .map((it) => ({ itemId: it.itemId, qty: Math.min(99, Math.floor(it.qty)) }))
      : [];
    const pos =
      parsed.pos &&
      typeof parsed.pos.x === "number" &&
      typeof parsed.pos.y === "number" &&
      typeof parsed.pos.rot === "number" &&
      typeof parsed.pos.seed === "number"
        ? parsed.pos
        : undefined;
    const savedAt = typeof parsed.savedAt === "number" ? parsed.savedAt : undefined;
    const savedOutfits = Array.isArray(parsed.savedOutfits)
      ? parsed.savedOutfits
          .filter((o): o is SavedOutfit => !!o && typeof o.id === "string" && typeof o.name === "string" && !!o.appearance)
          .slice(0, 6)
          .map((o) => ({
            id: o.id,
            name: o.name.slice(0, 18),
            appearance: sanitizeAppearance(o.appearance),
          }))
      : [];
    return { money, weapons, armor, hp, bagId, inventory, weaponIdx, pos, savedAt, savedOutfits };
  } catch {
    return { ...DEFAULT_PROFILE, weapons: [], inventory: [], savedOutfits: [] };
  }
}

export function saveProfile(partial: Partial<PlayerProfile>): PlayerProfile {
  const cur = loadProfile();
  const next: PlayerProfile = {
    money: partial.money !== undefined ? Math.max(0, Math.min(50_000, Math.floor(partial.money))) : cur.money,
    armor: partial.armor !== undefined ? Math.max(0, Math.min(100, Math.floor(partial.armor))) : cur.armor,
    hp: partial.hp !== undefined ? Math.max(15, Math.min(100, Math.floor(partial.hp))) : cur.hp,
    weapons: partial.weapons !== undefined ? [...new Set(partial.weapons)].slice(0, 12) : cur.weapons,
    weaponIdx: partial.weaponIdx !== undefined ? Math.max(0, Math.floor(partial.weaponIdx)) : cur.weaponIdx,
    bagId: partial.bagId !== undefined ? partial.bagId : cur.bagId,
    inventory: partial.inventory !== undefined ? partial.inventory.slice(0, 16) : cur.inventory,
    pos: partial.pos !== undefined ? partial.pos : cur.pos,
    savedAt: partial.savedAt !== undefined ? partial.savedAt : Date.now(),
    savedOutfits: partial.savedOutfits !== undefined ? partial.savedOutfits.slice(0, 6) : cur.savedOutfits,
  };
  try {
    localStorage.setItem(PROFILE_KEY, JSON.stringify(next));
  } catch {
    // modo privado
  }
  return next;
}

export function clearAutosave() {
  const cur = loadProfile();
  try {
    localStorage.setItem(
      PROFILE_KEY,
      JSON.stringify({
        ...DEFAULT_PROFILE,
        weapons: [],
        inventory: [],
        savedOutfits: cur.savedOutfits,
      }),
    );
  } catch {
    // modo privado
  }
}

export function loadSavedOutfits(): SavedOutfit[] {
  return loadProfile().savedOutfits;
}

export function saveOutfit(name: string, appearance: CharacterAppearance): SavedOutfit[] {
  const cur = loadSavedOutfits();
  const cleanName = name.trim().slice(0, 16) || `Visual ${cur.length + 1}`;
  const entry: SavedOutfit = {
    id: `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
    name: cleanName,
    appearance: sanitizeAppearance(appearance),
  };
  const next = [entry, ...cur].slice(0, 6);
  saveProfile({ savedOutfits: next });
  return next;
}

export function deleteOutfit(id: string): SavedOutfit[] {
  const next = loadSavedOutfits().filter((o) => o.id !== id);
  saveProfile({ savedOutfits: next });
  return next;
}
