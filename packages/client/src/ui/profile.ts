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
  inventory: { itemId: string; qty: number; ammo?: number }[];
  weaponIdx: number;
  pos?: SavedPos;
  savedAt?: number;
  savedOutfits: SavedOutfit[];
  ownedHouses: string[];
  ownedVehicles: string[];
}

const PROFILE_KEY = "cc_profile_v1";

const DEFAULT_PROFILE: PlayerProfile = {
  money: 200,
  weapons: [],
  armor: 0,
  hp: 100,
  bagId: "none",
  inventory: [],
  weaponIdx: -1,
  savedOutfits: [],
  ownedHouses: [],
  ownedVehicles: [],
};

function createEmptyProfile(): PlayerProfile {
  return {
    ...DEFAULT_PROFILE,
    weapons: [],
    inventory: [],
    savedOutfits: [],
    ownedHouses: [],
    ownedVehicles: [],
  };
}

function parseProfileData(parsed: Partial<PlayerProfile> | null | undefined): PlayerProfile {
  if (!parsed || typeof parsed !== "object") return createEmptyProfile();
  const money =
    typeof parsed.money === "number" && Number.isFinite(parsed.money)
      ? Math.max(0, Math.min(1_000_000, Math.floor(parsed.money)))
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
    ? [...new Set(parsed.weapons.filter((w): w is string => typeof w === "string"))].slice(0, 12)
    : [];
  const weaponIdx =
    typeof parsed.weaponIdx === "number" && Number.isFinite(parsed.weaponIdx)
      ? Math.max(-1, Math.floor(parsed.weaponIdx))
      : -1;
  const bagId =
    typeof parsed.bagId === "string" && ["none", "pouch", "backpack", "tactical"].includes(parsed.bagId)
      ? parsed.bagId
      : "none";
  const inventory = Array.isArray(parsed.inventory)
    ? parsed.inventory
        .filter(
          (it): it is { itemId: string; qty: number; ammo?: number } =>
            !!it && typeof it.itemId === "string" && typeof it.qty === "number" && Number.isFinite(it.qty) && it.qty > 0,
        )
        .slice(0, 16)
        .map((it) => ({
          itemId: it.itemId,
          qty: Math.min(99, Math.floor(it.qty)),
          ...(typeof it.ammo === "number" && Number.isFinite(it.ammo) ? { ammo: Math.max(0, Math.floor(it.ammo)) } : {}),
        }))
    : [];
  const pos =
    parsed.pos &&
    typeof parsed.pos.x === "number" &&
    typeof parsed.pos.y === "number" &&
    typeof parsed.pos.rot === "number" &&
    typeof parsed.pos.seed === "number" &&
    Number.isFinite(parsed.pos.x) &&
    Number.isFinite(parsed.pos.y) &&
    Number.isFinite(parsed.pos.rot) &&
    Number.isFinite(parsed.pos.seed)
      ? parsed.pos
      : undefined;
  const savedAt = typeof parsed.savedAt === "number" && Number.isFinite(parsed.savedAt) ? parsed.savedAt : undefined;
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
  const ownedHouses = Array.isArray(parsed.ownedHouses)
    ? [...new Set(parsed.ownedHouses.filter((h): h is string => typeof h === "string"))].slice(0, 24)
    : [];
  const ownedVehicles = Array.isArray(parsed.ownedVehicles)
    ? [...new Set(parsed.ownedVehicles.filter((v): v is string => typeof v === "string"))].slice(0, 32)
    : [];
  return {
    money,
    weapons,
    armor,
    hp,
    bagId,
    inventory,
    weaponIdx,
    pos,
    savedAt,
    savedOutfits,
    ownedHouses,
    ownedVehicles,
  };
}

export function loadProfile(): PlayerProfile {
  try {
    const raw = localStorage.getItem(PROFILE_KEY);
    if (!raw) return createEmptyProfile();
    return parseProfileData(JSON.parse(raw) as Partial<PlayerProfile>);
  } catch {
    return createEmptyProfile();
  }
}

export function pushProfileToServer(profile: PlayerProfile, useBeacon = false): void {
  const payload = JSON.stringify({ profile });
  try {
    if (useBeacon && typeof navigator !== "undefined" && typeof navigator.sendBeacon === "function") {
      const ok = navigator.sendBeacon("/api/save", new Blob([payload], { type: "application/json" }));
      if (ok) return;
    }
    void fetch("/api/save", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: payload,
      keepalive: true,
    }).catch(() => {});
  } catch {
    // ignora falha de rede
  }
}

export async function syncProfileFromServer(): Promise<PlayerProfile> {
  const local = loadProfile();
  try {
    const res = await fetch("/api/save", { cache: "no-store" });
    if (!res.ok) return local;
    const data = (await res.json()) as { profile?: Partial<PlayerProfile> | null; local?: boolean };
    if (data.local === false) return local;
    if (data.profile && typeof data.profile === "object") {
      const serverProfile = parseProfileData(data.profile);
      const serverTs = serverProfile.savedAt ?? 0;
      const localTs = local.savedAt ?? 0;
      if (serverTs > localTs || (!local.savedAt && serverProfile.savedAt != null)) {
        try {
          localStorage.setItem(PROFILE_KEY, JSON.stringify(serverProfile));
        } catch {
          // modo privado
        }
        return serverProfile;
      }
      if (localTs > serverTs) {
        pushProfileToServer(local);
      }
    } else if (local.savedAt != null) {
      pushProfileToServer(local);
    }
  } catch {
    // ignora erro de conexão inicial
  }
  return local;
}

export function saveProfile(
  partial: Partial<PlayerProfile>,
  opts?: { syncServer?: boolean; useBeacon?: boolean },
): PlayerProfile {
  const cur = loadProfile();
  const next: PlayerProfile = {
    money: partial.money !== undefined ? Math.max(0, Math.min(1_000_000, Math.floor(partial.money))) : cur.money,
    armor: partial.armor !== undefined ? Math.max(0, Math.min(100, Math.floor(partial.armor))) : cur.armor,
    hp: partial.hp !== undefined ? Math.max(15, Math.min(100, Math.floor(partial.hp))) : cur.hp,
    weapons: partial.weapons !== undefined ? [...new Set(partial.weapons)].slice(0, 12) : cur.weapons,
    weaponIdx: partial.weaponIdx !== undefined ? Math.max(-1, Math.floor(partial.weaponIdx)) : cur.weaponIdx,
    bagId: partial.bagId !== undefined ? partial.bagId : cur.bagId,
    inventory: partial.inventory !== undefined ? partial.inventory.slice(0, 16) : cur.inventory,
    pos: partial.pos !== undefined ? partial.pos : cur.pos,
    savedAt: partial.savedAt !== undefined ? partial.savedAt : Date.now(),
    savedOutfits: partial.savedOutfits !== undefined ? partial.savedOutfits.slice(0, 6) : cur.savedOutfits,
    ownedHouses: partial.ownedHouses !== undefined ? [...new Set(partial.ownedHouses)].slice(0, 24) : cur.ownedHouses,
    ownedVehicles:
      partial.ownedVehicles !== undefined ? [...new Set(partial.ownedVehicles)].slice(0, 32) : cur.ownedVehicles,
  };
  try {
    localStorage.setItem(PROFILE_KEY, JSON.stringify(next));
  } catch {
    // modo privado
  }
  if (opts?.syncServer !== false) {
    pushProfileToServer(next, !!opts?.useBeacon);
  }
  return next;
}

export function clearAutosave() {
  const cur = loadProfile();
  try {
    localStorage.setItem(
      PROFILE_KEY,
      JSON.stringify({
        ...createEmptyProfile(),
        savedAt: undefined,
        savedOutfits: cur.savedOutfits,
      }),
    );
  } catch {
    // modo privado
  }
  try {
    void fetch("/api/save", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ clear: true }),
    }).catch(() => {});
  } catch {
    // ignora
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
