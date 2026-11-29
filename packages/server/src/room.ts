import type { WebSocket } from "ws";
import {
  addItemToInventory,
  AMMO_BOX_ROUNDS,
  BAG_DEFS,
  clamp,
  clearWanted,
  CONSUMABLE_ITEMS,
  createGame,
  DEALERSHIP_PRICES,
  exitVehicle,
  getAllServicePoints,
  getAmmoBoxRounds,
  getBagCapacity,
  getBoutiquePoint,
  getInteriorLayout,
  getWeaponAmmoGroup,
  isAtVehicleTrunk,
  isBarInterior,
  MAP_H,
  MAP_W,
  MAX_PLAYERS,
  NEON_SWATCHES,
  PAINT_FINISH_OPTIONS,
  PLAYER_COLORS,
  PROTOCOL_VERSION,
  randomCitySeed,
  resolveCircleVsMap,
  SANDBOX_CATALOG_MAP,
  SANDBOX_MAX_ITEMS,
  sanitizeAppearance,
  spawnAllyForPlayer,
  supportsFullBodyTuning,
  TICK_RATE,
  TILE,
  T,
  tileAt,
  isSolidTile,
  isWallTile,
  TUNING_CATEGORIES,
  TUNING_OPTIONS,
  type CharacterAppearance,
  type ClientMsg,
  type Entity,
  type GameInstance,
  type JoinProfile,
  type NetEntity,
  type NumericTuningKey,
  type PaintFinishKind,
  type PlayerInfo,
  type ServerMsg,
  type ShopKind,
  type WeatherKind,
} from "@cc/shared";
import { BilliardsManager } from "./billiardsManager";
import type { BarJukeboxState, JukeboxClientAction } from "../../shared/src/net/protocol";

const WEATHER_LABELS: Record<WeatherKind, string> = {
  clear: "Ensolarado",
  cloudy: "Nublado",
  rain: "Chuva",
  storm: "Temporal",
};

export interface RoomSocket {
  readonly readyState: number;
  readonly OPEN: number;
  readonly isRemoteSteam?: boolean;
  readonly ignoreRequestedSeed?: boolean;
  shouldSkipUnreliableSnapshot?(tick: number): boolean;
  getPingMs?(): number;
  sendPacket?(json: string, reliable: boolean): void;
  send(data: string): void;
  close(): void;
  on(event: "message", listener: (raw: Buffer | ArrayBuffer | Buffer[] | string) => void): unknown;
  on(event: "close", listener: () => void): unknown;
  on(event: "error", listener: (err: Error) => void): unknown;
}

interface Player {
  id: string;
  ws: RoomSocket;
  name: string;
  color: string;
  appearance: CharacterAppearance;
  entityId: number | null;
  lastSeq: number;
  ping: number;
}

const r2 = (n: number) => Math.round(n * 100) / 100;
const r3 = (n: number) => Math.round(n * 1000) / 1000;
const r4 = (n: number) => Math.round(n * 10000) / 10000;

function sanitizeSeed(raw: unknown): number | null {
  const n = Number(raw);
  if (!Number.isFinite(n)) return null;
  const s = Math.floor(n);
  if (s < 1 || s > 99_999_999) return null;
  return s;
}

/** Sala de jogo autoritativa: recebe inputs, simula a 30 Hz e transmite snapshots. */
export class GameRoom {
  public seed: number;
  public game: GameInstance;
  private friendlyFire: boolean;
  private onStateChange?: () => void;
  private players = new Map<string, Player>();
  private pingCooldown = new Map<string, number>();
  private ownedHouses = new Map<string, string>();
  private ownedVehicles = new Map<string, string[]>();
  private exteriorReturn = new Map<number, { x: number; y: number; rot: number }>();
  private billiards: BilliardsManager;
  private barJukeboxes = new Map<string, BarJukeboxState>();
  private timer: NodeJS.Timeout | null = null;
  private stopped = false;

  constructor(initialSeed: number, opts: { friendlyFire?: boolean; onStateChange?: () => void } = {}) {
    this.seed = initialSeed;
    this.friendlyFire = !!opts.friendlyFire;
    this.onStateChange = opts.onStateChange;
    this.game = this.buildGame(initialSeed);
    this.billiards = new BilliardsManager({
      sendToPlayer: (playerId, msg) => {
        const pl = this.players.get(playerId);
        if (pl) this.send(pl.ws, msg);
      },
      broadcastToast: (text, color) => {
        this.game.world.emitNet({ type: "toast", text, color });
      },
      getPlayerInfo: (playerId) => {
        const pl = this.players.get(playerId);
        if (!pl) return null;
        const ent = this.game.world.get(pl.entityId);
        if (!ent?.character || !ent.health) return null;
        return {
          name: pl.name,
          color: pl.color,
          money: ent.character.money,
          interiorId: ent.character.interiorId ?? null,
          alive: !ent.health.dead,
        };
      },
      adjustPlayerMoney: (playerId, delta) => {
        const pl = this.players.get(playerId);
        if (!pl) return false;
        const ent = this.game.world.get(pl.entityId);
        if (!ent?.character) return false;
        if (delta < 0 && ent.character.money < -delta) return false;
        ent.character.money = clamp(ent.character.money + Math.round(delta), 0, 1_000_000);
        return true;
      },
    });
  }

  private buildGame(seed: number): GameInstance {
    const game = createGame(seed);
    game.world.settings.friendlyFire = this.friendlyFire;
    // pré-simula 1 tick para estacionar os carros e lanchas iniciais
    game.sim.step(1 / TICK_RATE);
    return game;
  }

  start() {
    this.stopped = false;
    const stepMs = 1000 / TICK_RATE;
    const dt = 1 / TICK_RATE;
    let last = performance.now();
    let nextAt = last + stepMs;
    let acc = 0;

    const tick = () => {
      if (this.stopped) return;
      const now = performance.now();
      acc += (now - last) / 1000;
      last = now;
      acc = Math.min(acc, 0.25);
      let stepped = 0;
      while (acc >= dt) {
        try {
          this.game.sim.step(dt);
        } catch (err) {
          console.error("[room:tick]", err);
        }
        acc -= dt;
        stepped++;
      }
      if (stepped > 0) {
        try {
          this.billiards.checkPlayersPresence();
          this.broadcastSnapshot();
        } catch (err) {
          console.error("[room:snapshot]", err);
        }
      }
      while (nextAt <= now) nextAt += stepMs;
      this.timer = setTimeout(tick, Math.max(1, Math.round(nextAt - performance.now())));
    };

    this.timer = setTimeout(tick, Math.round(stepMs));
  }

  stop() {
    this.stopped = true;
    this.billiards.dispose();
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  get playerCount() {
    return this.players.size;
  }

  handleConnection(ws: RoomSocket) {
    let player: Player | null = null;
    ws.on("message", (raw) => {
      let msg: ClientMsg;
      try {
        const text = typeof raw === "string" ? raw : Array.isArray(raw) ? Buffer.concat(raw).toString("utf-8") : Buffer.from(raw as ArrayBuffer).toString("utf-8");
        msg = JSON.parse(text);
      } catch {
        return;
      }
      try {
        if (!player) {
          if (msg.t !== "join") return;
          if (msg.version !== PROTOCOL_VERSION) {
            return this.send(ws, { t: "reject", reason: "Versão diferente do servidor" });
          }
          if (this.players.size >= MAX_PLAYERS) {
            return this.send(ws, { t: "reject", reason: "Sala cheia (máx. 4 jogadores)" });
          }
          player = this.join(ws, msg.name, msg.appearance, msg.profile, msg.requestedSeed);
          return;
        }
        this.handleMessage(player, msg);
      } catch (err) {
        console.error("[room:msg]", err);
        if (player) {
          this.game.world.emitNet({ type: "toast", text: "Erro ao processar ação.", color: "#e74c3c" });
        }
      }
    });
    ws.on("close", () => {
      if (player) this.leave(player);
    });
    ws.on("error", () => ws.close());
  }

  private applyProfileToChar(ent: Entity, profile?: JoinProfile) {
    const c = ent.character;
    if (!c) return;
    const w = this.game.world;
    if (profile && typeof profile.money === "number" && Number.isFinite(profile.money)) {
      c.money = clamp(Math.floor(profile.money), 0, 1_000_000);
    }
    if (profile && typeof profile.armor === "number" && Number.isFinite(profile.armor)) {
      c.armor = clamp(Math.floor(profile.armor), 0, 100);
    }
    if (profile && Array.isArray(profile.weapons)) {
      if (profile.hasSave) {
        const replaced: typeof c.weapons = [];
        const owned = new Set<string>();
        for (const rawId of profile.weapons.slice(0, 12)) {
          if (typeof rawId !== "string" || owned.has(rawId)) continue;
          const wdef = w.content.weapons.get(rawId);
          if (!wdef) continue;
          owned.add(rawId);
          replaced.push({ defId: wdef.id, ammo: wdef.magazine });
        }
        c.weapons = replaced;
      } else {
        const owned = new Set(c.weapons.map((s) => s.defId));
        for (const rawId of profile.weapons.slice(0, 12)) {
          if (typeof rawId !== "string" || owned.has(rawId)) continue;
          const wdef = w.content.weapons.get(rawId);
          if (!wdef) continue;
          owned.add(rawId);
          c.weapons.push({ defId: wdef.id, ammo: wdef.magazine });
        }
      }
      if (typeof profile.weaponIdx === "number" && Number.isFinite(profile.weaponIdx)) {
        c.current = c.weapons.length > 0 ? clamp(Math.floor(profile.weaponIdx), -1, c.weapons.length - 1) : -1;
      }
    }
    if (profile && typeof profile.hp === "number" && Number.isFinite(profile.hp) && ent.health) {
      ent.health.hp = clamp(Math.floor(profile.hp), 15, ent.health.max);
    }
    if (profile && typeof profile.bagId === "string" && ["none", "pouch", "backpack", "tactical"].includes(profile.bagId)) {
      c.bag = profile.bagId as typeof c.bag;
    }
    if (profile && Array.isArray(profile.inventory) && (profile.hasSave || profile.inventory.length > 0)) {
      const restored: typeof c.inventory = [];
      for (const it of profile.inventory) {
        if (!it || typeof it.itemId !== "string" || typeof it.qty !== "number" || !Number.isFinite(it.qty) || it.qty <= 0) {
          continue;
        }
        const cdef = CONSUMABLE_ITEMS[it.itemId];
        if (cdef) {
          restored.push({
            id: cdef.id,
            kind: cdef.kind,
            qty: clamp(Math.floor(it.qty), 1, 99),
          });
        } else {
          const wdef = w.content.weapons.get(it.itemId);
          if (wdef) {
            const ammoVal = typeof it.ammo === "number" && Number.isFinite(it.ammo) ? it.ammo : wdef.magazine;
            restored.push({
              id: wdef.id,
              kind: "weapon",
              qty: 1,
              ammo: clamp(Math.floor(ammoVal), 0, wdef.magazine),
            });
          }
        }
        if (restored.length >= 16) break;
      }
      c.inventory = restored;
    }
    if (
      profile?.pos &&
      typeof profile.pos.x === "number" &&
      typeof profile.pos.y === "number" &&
      Number.isFinite(profile.pos.x) &&
      Number.isFinite(profile.pos.y)
    ) {
      const px = clamp(profile.pos.x, 8, w.map.width * TILE - 8);
      const py = clamp(profile.pos.y, 8, w.map.height * TILE - 8);
      const tt = tileAt(w.map, px, py);
      if (!isWallTile(tt) && tt !== T.Water) {
        ent.t.x = px;
        ent.t.y = py;
        resolveCircleVsMap(w.map, ent.t, 0.45);
        if (typeof profile.pos.rot === "number" && Number.isFinite(profile.pos.rot)) {
          ent.t.rot = profile.pos.rot;
          c.aim = profile.pos.rot;
        }
      }
    }
  }

  disconnectLocalSockets() {
    for (const p of [...this.players.values()]) {
      if (!p.ws.isRemoteSteam) {
        try {
          p.ws.close();
        } catch {
          // ignora
        }
      }
    }
  }

  private join(
    ws: RoomSocket,
    rawName: string,
    rawAppearance?: CharacterAppearance,
    profile?: JoinProfile,
    requestedSeed?: number,
  ): Player {
    // Se a sala estiver vazia e o primeiro jogador escolher uma seed customizada, gera a ilha pedida
    const reqSeed = sanitizeSeed(requestedSeed);
    if (!ws.ignoreRequestedSeed && this.players.size === 0 && reqSeed != null && reqSeed !== this.seed) {
      this.seed = reqSeed;
      this.game = this.buildGame(reqSeed);
    }

    const used = new Set([...this.players.values()].map((p) => p.color));
    const color = PLAYER_COLORS.find((c) => !used.has(c)) ?? PLAYER_COLORS[0];
    const name = (rawName || "Jogador").replace(/[^\p{L}\p{N} _-]/gu, "").slice(0, 16) || "Jogador";
    const appearance = sanitizeAppearance(rawAppearance);
    const id = Math.random().toString(36).slice(2, 10);
    const w = this.game.world;
    const slot = PLAYER_COLORS.indexOf(color);
    const sp = w.map.playerSpawns[slot % w.map.playerSpawns.length];
    const ent = w.spawnCharacter({ x: sp.x, y: sp.y, rot: sp.rot, playerId: id, name, color, appearance });
    ent.character!.money = 200;
    this.applyProfileToChar(ent, profile);

    if (profile && Array.isArray(profile.ownedHouses)) {
      const validHouses = new Set(w.map.houses.map((h) => h.id));
      for (const rawHid of profile.ownedHouses.slice(0, 24)) {
        if (typeof rawHid !== "string" || !validHouses.has(rawHid)) continue;
        const curOwner = this.ownedHouses.get(rawHid);
        if (!curOwner || !this.players.has(curOwner)) {
          this.ownedHouses.set(rawHid, id);
        }
      }
    }
    if (profile && Array.isArray(profile.ownedVehicles)) {
      const vehSet = new Set<string>();
      for (const rawVid of profile.ownedVehicles.slice(0, 32)) {
        if (typeof rawVid === "string" && w.content.vehicles.has(rawVid)) {
          vehSet.add(rawVid);
        }
      }
      if (vehSet.size > 0) {
        this.ownedVehicles.set(id, [...vehSet]);
      }
    }

    const p: Player = { id, ws, name, color, appearance, entityId: ent.id, lastSeq: 0, ping: 0 };
    this.players.set(id, p);
    this.send(ws, { t: "welcome", playerId: id, seed: this.seed, tickRate: TICK_RATE, color });
    this.send(ws, { t: "jukeboxSync", bars: Array.from(this.barJukeboxes.values()) });
    w.emitNet({ type: "toast", text: `${name} entrou no jogo`, color });
    console.log(`[+] ${name} entrou (${this.players.size}/${MAX_PLAYERS})`);
    this.onStateChange?.();
    return p;
  }

  private leave(p: Player) {
    this.billiards.handlePlayerDisconnect(p.id);
    const w = this.game.world;
    const e = w.get(p.entityId);
    if (e) {
      if (e.character?.vehicleId != null) exitVehicle(w, e);
      w.remove(e.id);
    }
    this.players.delete(p.id);
    this.pingCooldown.delete(p.id);
    w.emitNet({ type: "toast", text: `${p.name} saiu do jogo` });
    console.log(`[-] ${p.name} saiu (${this.players.size}/${MAX_PLAYERS})`);
    this.onStateChange?.();
  }

  /** Reinicia o mundo com nova seed mantendo todos os jogadores conectados, dinheiro e inventário. */
  resetWorld(newSeed: number, requestedBy?: string) {
    this.billiards.resetAll();
    const clean = sanitizeSeed(newSeed) ?? randomCitySeed();
    const oldWorld = this.game.world;
    const savedPlayers = [...this.players.values()].map((p) => {
      const oldEnt = oldWorld.get(p.entityId);
      const c = oldEnt?.character;
      return {
        player: p,
        appearance: c?.appearance ?? p.appearance,
        money: c?.money ?? 200,
        armor: c?.armor ?? 0,
        weapons: c ? c.weapons.map((s) => s.defId) : [],
        weaponIdx: c?.current ?? 0,
        bagId: c?.bag ?? "none",
        inventory: c
          ? c.inventory.map((it) => ({
              itemId: it.id,
              qty: it.qty,
              ...(it.ammo != null ? { ammo: it.ammo } : {}),
            }))
          : [],
        kills: c?.kills ?? 0,
        deaths: c?.deaths ?? 0,
      };
    });

    this.seed = clean;
    this.game = this.buildGame(clean);
    const w = this.game.world;

    for (const item of savedPlayers) {
      const slot = Math.max(0, PLAYER_COLORS.indexOf(item.player.color));
      const sp = w.map.playerSpawns[slot % w.map.playerSpawns.length];
      const ent = w.spawnCharacter({
        x: sp.x,
        y: sp.y,
        rot: sp.rot,
        playerId: item.player.id,
        name: item.player.name,
        color: item.player.color,
        appearance: item.appearance,
      });
      ent.character!.money = item.money;
      ent.character!.armor = item.armor;
      ent.character!.kills = item.kills;
      ent.character!.deaths = item.deaths;
      this.applyProfileToChar(ent, {
        hasSave: true,
        weapons: item.weapons,
        weaponIdx: item.weaponIdx,
        bagId: item.bagId,
        inventory: item.inventory,
      });
      item.player.appearance = item.appearance;
      item.player.entityId = ent.id;
      this.send(item.player.ws, { t: "world_reset", seed: clean });
    }

    w.emitNet({
      type: "toast",
      text: requestedBy
        ? `🗺️ ${requestedBy} gerou uma nova ilha (Seed #${clean})`
        : `🗺️ Nova ilha gerada (Seed #${clean})`,
      color: "#f9c80e",
    });
    console.log(`[MAP] Nova ilha gerada: seed ${clean}${requestedBy ? ` (por ${requestedBy})` : ""}`);
    this.onStateChange?.();
  }

  private handleMessage(p: Player, msg: ClientMsg) {
    const w = this.game.world;
    switch (msg.t) {
      case "input": {
        const e = w.get(p.entityId);
        if (!e?.input) return;
        const inp = e.input;
        inp.seq = msg.seq;
        inp.up = !!msg.up;
        inp.down = !!msg.down;
        inp.left = !!msg.left;
        inp.right = !!msg.right;
        if (
          typeof msg.moveX === "number" &&
          typeof msg.moveY === "number" &&
          Number.isFinite(msg.moveX) &&
          Number.isFinite(msg.moveY)
        ) {
          const mLen = Math.hypot(msg.moveX, msg.moveY);
          inp.moveX = mLen > 1 ? msg.moveX / mLen : msg.moveX;
          inp.moveY = mLen > 1 ? msg.moveY / mLen : msg.moveY;
        } else {
          inp.moveX = undefined;
          inp.moveY = undefined;
        }
        inp.fire = !!msg.fire;
        inp.handbrake = !!msg.handbrake;
        inp.run = !!msg.run;
        inp.aiming = !!msg.aiming;
        inp.horn = !!msg.horn;
        inp.aim = Number.isFinite(msg.aim) ? msg.aim : inp.aim;
        inp.aimPitch =
          typeof msg.aimPitch === "number" && Number.isFinite(msg.aimPitch)
            ? clamp(msg.aimPitch, -1.2, 1.2)
            : undefined;
        if (Array.isArray(msg.actions)) inp.actions.push(...msg.actions.slice(0, 8));
        p.lastSeq = msg.seq;
        break;
      }
      case "chat": {
        const text = String(msg.text ?? "").slice(0, 120).trim();
        if (text) w.emitNet({ type: "chat", from: p.name, text, color: p.color });
        break;
      }
      case "phone": {
        this.handlePhone(p, msg.action, msg.param);
        break;
      }
      case "shop": {
        this.handleShop(p, msg.shop, msg.item, msg.color);
        break;
      }
      case "inv": {
        this.handleInventory(p, msg);
        break;
      }
      case "ping": {
        const now = performance.now();
        const prev = this.pingCooldown.get(p.id);
        if (prev != null && now - prev < 750) return;
        if (!Number.isFinite(msg.x) || !Number.isFinite(msg.y)) return;
        this.pingCooldown.set(p.id, now);
        const maxW = MAP_W * TILE;
        const maxH = MAP_H * TILE;
        const px = r2(clamp(msg.x, 0, maxW));
        const py = r2(clamp(msg.y, 0, maxH));
        const label = String(msg.label ?? p.name).slice(0, 28).trim() || p.name;
        w.emitNet({ type: "mapPing", from: p.name, color: p.color, x: px, y: py, label });
        w.emitNet({ type: "toast", text: `📍 ${p.name} marcou: ${label}`, color: p.color });
        break;
      }
      case "change_seed": {
        const next = sanitizeSeed(msg.seed) ?? randomCitySeed();
        this.resetWorld(next, p.name);
        break;
      }
      case "appearance": {
        const e = w.get(p.entityId);
        if (!e?.character || e.health?.dead || e.character.vehicleId != null) return;
        const shop = getBoutiquePoint(w.map);
        const inCloset =
          e.character.interiorId === "boutique" || !!e.character.interiorId?.startsWith("casa_");
        if (!inCloset && (!shop || Math.hypot(e.t.x - shop.x, e.t.y - shop.y) > 18)) return;
        const app = sanitizeAppearance(msg.appearance);
        e.character.appearance = app;
        p.appearance = app;
        w.emitNet({ type: "toast", text: `${p.name} mudou o visual na Moda Cerrado!`, color: "#e879f9" });
        break;
      }
      case "sandbox_place": {
        this.handleSandboxPlace(p, msg.itemId, msg.x, msg.y, msg.rot);
        break;
      }
      case "sandbox_remove": {
        const target = w.get(msg.entityId);
        if (!target) return;
        if (target.kind === "prop" && target.tags.sandboxKind) {
          w.remove(target.id);
        } else if (target.kind === "vehicle" && target.vehicle) {
          for (const occId of target.vehicle.seats) {
            if (occId != null) {
              const occ = w.get(occId);
              if (occ) exitVehicle(w, occ);
            }
          }
          w.remove(target.id);
        }
        break;
      }
      case "sandbox_clear": {
        let removed = 0;
        for (const ent of [...w.entities.values()]) {
          if ((ent.kind === "prop" && ent.tags.sandboxKind) || (ent.kind === "vehicle" && ent.tags.sandbox)) {
            if (ent.vehicle) {
              for (const occId of ent.vehicle.seats) {
                if (occId != null) {
                  const occ = w.get(occId);
                  if (occ) exitVehicle(w, occ);
                }
              }
            }
            w.remove(ent.id);
            removed++;
          }
        }
        w.emitNet({ type: "toast", text: `🧹 ${p.name} limpou ${removed} item(ns) do mapa.`, color: "#f9c80e" });
        break;
      }
      case "sandbox_load": {
        if (!Array.isArray(msg.items)) return;
        for (const ent of [...w.entities.values()]) {
          if ((ent.kind === "prop" && ent.tags.sandboxKind) || (ent.kind === "vehicle" && ent.tags.sandbox)) {
            if (ent.vehicle) {
              for (const occId of ent.vehicle.seats) {
                if (occId != null) {
                  const occ = w.get(occId);
                  if (occ) exitVehicle(w, occ);
                }
              }
            }
            w.remove(ent.id);
          }
        }
        let count = 0;
        for (const entry of msg.items.slice(0, SANDBOX_MAX_ITEMS)) {
          if (!entry || !Number.isFinite(entry.x) || !Number.isFinite(entry.y)) continue;
          const rot = Number.isFinite(entry.rot) ? entry.rot : 0;
          const x = r2(clamp(entry.x, 4, MAP_W * TILE - 4));
          const y = r2(clamp(entry.y, 4, MAP_H * TILE - 4));
          if (entry.kind === "vehicle") {
            const def = w.content.vehicles.get(entry.id);
            if (!def) continue;
            const veh = w.spawnVehicle(def.id, x, y, rot, entry.color);
            veh.vehicle!.ownerId = p.id;
            veh.tags.sandbox = true;
            count++;
          } else if (entry.kind === "prop") {
            const cat = SANDBOX_CATALOG_MAP.get(entry.id);
            if (!cat || cat.kind !== "prop" || !cat.propKind) continue;
            w.add({
              kind: "prop",
              t: { x, y, rot },
              vel: { x: 0, y: 0 },
              tags: {
                sandboxKind: cat.propKind,
                solid: cat.solid,
                w: cat.w,
                d: cat.d,
                h: cat.h,
              },
            });
            count++;
          }
        }
        w.emitNet({
          type: "toast",
          text: `📂 ${p.name} carregou mapa customizado (${count} itens)!`,
          color: "#38bdf8",
        });
        break;
      }
      case "dialogue": {
        this.game.missions.handleDialogue(w, p.entityId, String(msg.npcId ?? ""), msg.action);
        break;
      }
      case "refuel": {
        this.handleRefuel(p, msg.vehicleId);
        break;
      }
      case "farm": {
        const playerEnt = w.get(p.entityId);
        if (msg.action === "interact_plot" && msg.plotId) {
          this.game.farming.interactPlot(w, playerEnt, String(msg.plotId));
        } else if (msg.action === "process_illicit") {
          this.game.farming.processIllicit(w, playerEnt);
        } else if (msg.action === "sell_crops") {
          this.game.farming.sellProducts(w, playerEnt, "legal");
        } else if (msg.action === "sell_illicit") {
          this.game.farming.sellProducts(w, playerEnt, "illicit");
        } else if (msg.action === "buy_seed" && msg.itemId) {
          this.game.farming.buySeed(w, playerEnt, String(msg.itemId));
        }
        break;
      }
      case "buy_vehicle": {
        this.handleBuyVehicle(p, msg.defId, msg.color);
        break;
      }
      case "buy_house": {
        this.handleBuyHouse(p, msg.houseId);
        break;
      }
      case "interior": {
        this.handleInterior(p, msg);
        break;
      }
      case "vehicle_action": {
        this.handleVehicleAction(p, msg.action);
        break;
      }
      case "tune_vehicle": {
        this.handleTuneVehicle(p, msg.part, msg.value);
        break;
      }
      case "billiards": {
        this.billiards.handleAction(p.id, msg.action);
        break;
      }
      case "jukebox": {
        this.handleJukeboxAction(p, msg.action);
        break;
      }
    }
  }

  private handleJukeboxAction(p: Player, action: JukeboxClientAction) {
    const barId = action.barId;
    if (!barId) return;
    let state = this.barJukeboxes.get(barId);
    if (!state) {
      state = { barId, current: null, queue: [], playing: false, startedAt: Date.now(), pausedAtSec: 0 };
      this.barJukeboxes.set(barId, state);
    }
    const now = Date.now();
    switch (action.kind) {
      case "play": {
        const videoId = action.videoId.trim();
        if (!videoId) return;
        state.current = {
          videoId,
          title: (action.title ?? "Vídeo do YouTube").slice(0, 80),
          addedBy: p.name,
        };
        state.playing = true;
        state.startedAt = now;
        state.pausedAtSec = 0;
        break;
      }
      case "queue": {
        const videoId = action.videoId.trim();
        if (!videoId) return;
        const track = {
          videoId,
          title: (action.title ?? "Vídeo do YouTube").slice(0, 80),
          addedBy: p.name,
        };
        if (!state.current) {
          state.current = track;
          state.playing = true;
          state.startedAt = now;
          state.pausedAtSec = 0;
        } else if (state.queue.length < 20) {
          state.queue.push(track);
        }
        break;
      }
      case "toggle": {
        if (!state.current) return;
        if (state.playing) {
          state.pausedAtSec = Math.max(0, (now - state.startedAt) / 1000);
          state.playing = false;
        } else {
          state.startedAt = now - state.pausedAtSec * 1000;
          state.playing = true;
        }
        break;
      }
      case "skip": {
        if (state.queue.length > 0) {
          state.current = state.queue.shift()!;
          state.playing = true;
          state.startedAt = now;
          state.pausedAtSec = 0;
        } else {
          state.current = null;
          state.playing = false;
          state.pausedAtSec = 0;
        }
        break;
      }
      case "stop": {
        state.current = null;
        state.queue = [];
        state.playing = false;
        state.pausedAtSec = 0;
        break;
      }
    }
    const syncMsg = { t: "jukeboxSync" as const, bars: Array.from(this.barJukeboxes.values()) };
    for (const pl of this.players.values()) {
      this.send(pl.ws, syncMsg);
    }
  }

  private handleVehicleAction(
    p: Player,
    action: "tow_toggle" | "fork_grab" | "fork_up" | "fork_down" | "tractor_farm",
  ) {
    const w = this.game.world;
    const e = w.get(p.entityId);
    if (!e?.character || e.health?.dead || e.character.vehicleId == null) return;
    const veh = w.get(e.character.vehicleId);
    if (!veh?.vehicle || veh.vehicle.wrecked || veh.vehicle.seats[0] !== e.id) return;

    const v = veh.vehicle;
    const def = w.content.vehicle(v.defId);

    if (action === "tractor_farm" && def.model === "trator") {
      this.game.farming.interactWithTractor(w, e);
      return;
    }

    if (action === "tow_toggle" && def.model === "guincho") {
      if (v.towedVehicleId != null) {
        const towed = w.get(v.towedVehicleId);
        v.towedVehicleId = null;
        v.amberLights = false;
        const nearOficina = getAllServicePoints(w.map).some(
          (s) => s.id === "oficina" && Math.hypot(veh.t.x - s.x, veh.t.y - s.y) <= 16,
        );
        if (
          nearOficina &&
          towed?.vehicle &&
          (towed.vehicle.wrecked || (towed.health && towed.health.hp < towed.health.max * 0.85))
        ) {
          if (towed.vehicle.wrecked) {
            w.remove(towed.id);
          } else if (towed.health) {
            towed.health.hp = towed.health.max;
            towed.vehicle.burning = 0;
            towed.vehicle.flatTires = 0;
          }
          e.character.money += 160;
          w.emitNet({
            type: "toast",
            text: "🪝 Resgate concluído na oficina! +R$ 160",
            color: "#2ecc71",
          });
        } else {
          w.emitNet({ type: "toast", text: "🪝 Veículo solto do guincho.", color: "#f59e0b" });
        }
        return;
      }

      let best: Entity | null = null;
      let bestDist = 8.0;
      for (const cand of w.vehicles()) {
        if (cand.id === veh.id || !cand.vehicle) continue;
        const cDef = w.content.vehicle(cand.vehicle.defId);
        if (cDef.kind === "boat" || cDef.model === "carreta") continue;
        if (cand.vehicle.seats.some((s) => s != null)) continue;
        const d = Math.hypot(cand.t.x - veh.t.x, cand.t.y - veh.t.y);
        if (d < bestDist) {
          bestDist = d;
          best = cand;
        }
      }
      if (!best) {
        w.emitNet({ type: "toast", text: "🪝 Aproxime o guincho de um veículo para rebocar!", color: "#f9c80e" });
        return;
      }
      v.towedVehicleId = best.id;
      v.amberLights = true;
      w.emitNet({
        type: "toast",
        text: `🪝 Rebocando ${w.content.vehicle(best.vehicle!.defId).name}! Leve avariado à oficina para +R$ 160.`,
        color: "#f59e0b",
      });
      return;
    }

    if (def.model === "empilhadeira") {
      if (action === "fork_up" || action === "fork_down") {
        v.forkHeight = clamp((v.forkHeight ?? 0.08) + (action === "fork_up" ? 0.18 : -0.18), 0.05, 1.0);
        return;
      }
      if (action === "fork_grab") {
        if (v.forkCargoId != null) {
          const cur = w.get(v.forkCargoId);
          if (cur?.kind === "prop") {
            delete cur.tags.liftY;
          } else if (cur?.vehicle) {
            cur.vehicle.airY = (v.forkHeight ?? 0.08) * 1.75;
            cur.vehicle.airVelY = 0;
          }
          v.forkCargoId = null;
          w.emitNet({ type: "toast", text: "📦 Carga liberada dos garfos.", color: "#f59e0b" });
          return;
        }

        const fx = veh.t.x + Math.cos(veh.t.rot) * 1.9;
        const fy = veh.t.y + Math.sin(veh.t.rot) * 1.9;
        let bestProp: Entity | null = null;
        let bestPropD = 2.7;
        for (const prop of w.props()) {
          if (!prop.tags.sandboxKind) continue;
          const d = Math.hypot(prop.t.x - fx, prop.t.y - fy);
          if (d < bestPropD) {
            bestPropD = d;
            bestProp = prop;
          }
        }
        if (bestProp) {
          v.forkCargoId = bestProp.id;
          w.emitNet({ type: "toast", text: "📦 Objeto engatado nos garfos! Use R/Q para altura.", color: "#2ecc71" });
          return;
        }

        let bestCar: Entity | null = null;
        let bestCarD = 3.2;
        for (const cand of w.vehicles()) {
          if (cand.id === veh.id || !cand.vehicle || cand.vehicle.wrecked) continue;
          const cDef = w.content.vehicle(cand.vehicle.defId);
          if (cDef.mass > 1.2 || cand.vehicle.seats.some((s) => s != null)) continue;
          const d = Math.hypot(cand.t.x - fx, cand.t.y - fy);
          if (d < bestCarD) {
            bestCarD = d;
            bestCar = cand;
          }
        }
        if (bestCar) {
          v.forkCargoId = bestCar.id;
          w.emitNet({
            type: "toast",
            text: `📦 ${w.content.vehicle(bestCar.vehicle!.defId).name} nos garfos! Use R/Q para erguer.`,
            color: "#2ecc71",
          });
          return;
        }
        w.emitNet({
          type: "toast",
          text: "📦 Nenhuma carga sandbox ou veículo leve na frente dos garfos.",
          color: "#f9c80e",
        });
      }
    }
  }

  private handleBuyVehicle(p: Player, defId: string, rawColor?: string) {
    const w = this.game.world;
    const e = w.get(p.entityId);
    if (!e?.character || e.health?.dead) return;
    const c = e.character;

    const dealPt = getAllServicePoints(w.map).find((s) => s.id === "concessionaria");
    const nearDeal =
      c.interiorId === "concessionaria" ||
      (!!dealPt && Math.hypot(e.t.x - dealPt.x, e.t.y - dealPt.y) <= 10);
    if (!nearDeal) {
      w.emitNet({ type: "toast", text: "🚗 Vá até a Concessionária Capim Motors!", color: "#0ea5e9" });
      return;
    }

    const price = DEALERSHIP_PRICES[defId];
    const vdef = w.content.vehicles.get(defId);
    if (!price || !vdef) return;

    if (c.money < price) {
      w.emitNet({ type: "toast", text: `Precisa de R$ ${price} para comprar ${vdef.name}.`, color: "#e74c3c" });
      return;
    }

    c.money -= price;
    const list = this.ownedVehicles.get(p.id) ?? [];
    if (!list.includes(defId)) list.push(defId);
    this.ownedVehicles.set(p.id, list);

    const color =
      typeof rawColor === "string" && /^#[0-9a-fA-F]{6}$/.test(rawColor) ? rawColor : vdef.colors[0];

    let sx = 189 * TILE;
    let sy = 552.5 * TILE;
    let rot = 0;
    if (vdef.kind === "boat" && w.map.boatSpawns.length > 0) {
      sx = w.map.boatSpawns[0].x;
      sy = w.map.boatSpawns[0].y;
      rot = w.map.boatSpawns[0].rot;
    }
    const veh = w.spawnVehicle(defId, sx, sy, rot, color);
    veh.vehicle!.ownerId = p.id;

    w.emitNet({
      type: "toast",
      text: `🚗 Comprou ${vdef.name} (R$ ${price})! Entregue lá fora registrado em seu nome.`,
      color: "#2ecc71",
    });
  }

  private handleBuyHouse(p: Player, houseId: string) {
    const w = this.game.world;
    const e = w.get(p.entityId);
    if (!e?.character || e.health?.dead) return;
    const house = (w.map.houses ?? []).find((h) => h.id === houseId);
    if (!house) return;
    if (Math.hypot(e.t.x - house.doorX, e.t.y - house.doorY) > 8) {
      w.emitNet({ type: "toast", text: "🏠 Aproxime-se da porta do imóvel para comprar.", color: "#facc15" });
      return;
    }
    const currentOwner = this.ownedHouses.get(house.id);
    if (currentOwner) {
      w.emitNet({
        type: "toast",
        text: currentOwner === p.id ? "🏠 Esta casa já é sua!" : "🏠 Este imóvel já pertence a outro jogador.",
        color: "#f9c80e",
      });
      return;
    }
    if (e.character.money < house.price) {
      w.emitNet({ type: "toast", text: `Precisa de R$ ${house.price} para comprar ${house.name}.`, color: "#e74c3c" });
      return;
    }
    e.character.money -= house.price;
    this.ownedHouses.set(house.id, p.id);
    w.emitNet({
      type: "toast",
      text: `🏠 Parabéns! Você comprou ${house.name}!`,
      big: true,
      color: "#2ecc71",
    });
  }

  private handleInterior(
    p: Player,
    msg: { action: "enter" | "exit" | "rest" | "spawn_garage_car"; interiorId?: string; defId?: string },
  ) {
    const w = this.game.world;
    const e = w.get(p.entityId);
    if (!e?.character || e.health?.dead) return;
    const c = e.character;

    if (msg.action === "enter") {
      if (c.vehicleId != null) {
        w.emitNet({ type: "toast", text: "Saia do veículo (F) antes de entrar!", color: "#facc15" });
        return;
      }
      const targetId = String(msg.interiorId ?? "");
      const allowedShops = new Set(["concessionaria", "armas", "boutique", "mercado"]);
      const house = (w.map.houses ?? []).find((h) => h.id === targetId);
      if (house) {
        if (this.ownedHouses.get(house.id) !== p.id) {
          w.emitNet({ type: "toast", text: "🔒 Você precisa comprar esta casa para entrar.", color: "#ef4444" });
          return;
        }
        if (Math.hypot(e.t.x - house.doorX, e.t.y - house.doorY) > 6.5) return;
      } else if (allowedShops.has(targetId)) {
        const spId = targetId === "mercado" ? "mercado_agricola" : targetId;
        const pts = getAllServicePoints(w.map).filter((s) => s.id === spId);
        if (!pts.some((s) => Math.hypot(e.t.x - s.x, e.t.y - s.y) <= 8.5)) return;
      } else if (isBarInterior(targetId)) {
        const pts = getAllServicePoints(w.map).filter((s) => s.id === "bar" && s.interiorId === targetId);
        if (!pts.some((s) => Math.hypot(e.t.x - s.x, e.t.y - s.y) <= 8.5)) return;
      } else {
        return;
      }

      const layout = getInteriorLayout(targetId);
      this.exteriorReturn.set(e.id, { x: e.t.x, y: e.t.y, rot: e.t.rot });
      c.interiorId = targetId;
      e.t.x = layout.spawnX;
      e.t.y = layout.spawnY;
      e.t.rot = -Math.PI / 2;
      c.aim = e.t.rot;
      e.vel.x = 0;
      e.vel.y = 0;
      return;
    }

    if (msg.action === "exit") {
      if (c.interiorId == null) return;
      this.billiards.handlePlayerLeave(p.id);
      const ret = this.exteriorReturn.get(e.id);
      this.exteriorReturn.delete(e.id);
      c.interiorId = null;
      if (ret) {
        e.t.x = ret.x;
        e.t.y = ret.y;
        e.t.rot = ret.rot;
      }
      e.vel.x = 0;
      e.vel.y = 0;
      return;
    }

    if (msg.action === "rest") {
      if (!c.interiorId?.startsWith("casa_")) return;
      if (e.health) e.health.hp = e.health.max;
      clearWanted(w, e, true);
      w.emitNet({ type: "toast", text: "🛏️ Você descansou em casa! Vida 100% restaurada.", color: "#2ecc71" });
      return;
    }

    if (msg.action === "spawn_garage_car") {
      if (!c.interiorId?.startsWith("casa_")) return;
      const house = (w.map.houses ?? []).find((h) => h.id === c.interiorId);
      if (!house) return;
      const owned = this.ownedVehicles.get(p.id) ?? [];
      if (owned.length === 0) {
        w.emitNet({
          type: "toast",
          text: "🚗 Compre veículos na Concessionária Capim Motors primeiro!",
          color: "#f9c80e",
        });
        return;
      }
      const chosenId = msg.defId && owned.includes(msg.defId) ? msg.defId : owned[owned.length - 1];
      const vdef = w.content.vehicles.get(chosenId);
      if (!vdef) return;
      const veh = w.spawnVehicle(chosenId, house.garageX, house.garageY, house.garageRot);
      veh.vehicle!.ownerId = p.id;
      w.emitNet({
        type: "toast",
        text: `🚗 ${vdef.name} estacionado na garagem da ${house.name}!`,
        color: "#2ecc71",
      });
    }
  }

  private handleRefuel(p: Player, vehicleId?: number) {
    const w = this.game.world;
    const e = w.get(p.entityId);
    if (!e?.character || !e.health || e.health.dead) return;
    const c = e.character;
    if (c.vehicleId != null) {
      w.emitNet({ type: "toast", text: "⛽ Desça do veículo (F) para abastecer na bomba!", color: "#facc15" });
      return;
    }

    const station = (w.map.gasStations ?? []).find((gs) => Math.hypot(e.t.x - gs.x, e.t.y - gs.y) <= 8.0);
    if (!station) {
      w.emitNet({ type: "toast", text: "⛽ Aproxime-se de uma bomba de combustível!", color: "#ef4444" });
      return;
    }

    let target = vehicleId != null ? w.get(vehicleId) : undefined;
    if (!target?.vehicle || target.vehicle.wrecked || target.vehicle.burning > 0) target = undefined;
    if (target && Math.hypot(target.t.x - e.t.x, target.t.y - e.t.y) > 9.5 && Math.hypot(target.t.x - station.x, target.t.y - station.y) > 9.5) {
      target = undefined;
    }

    if (!target) {
      let bestDist = 9.5;
      for (const v of w.vehicles()) {
        if (v.vehicle!.wrecked || v.vehicle!.burning > 0) continue;
        const d = Math.min(
          Math.hypot(v.t.x - e.t.x, v.t.y - e.t.y),
          Math.hypot(v.t.x - station.x, v.t.y - station.y),
        );
        if (d < bestDist) {
          bestDist = d;
          target = v;
        }
      }
    }

    if (!target?.vehicle) {
      w.emitNet({ type: "toast", text: "⛽ Estacione um veículo próximo à bomba!", color: "#facc15" });
      return;
    }

    const veh = target.vehicle;
    if (veh.fuel >= 99.5) {
      w.emitNet({ type: "toast", text: "⛽ O tanque deste veículo já está cheio!", color: "#f9c80e" });
      return;
    }

    const missing = Math.max(0, 100 - veh.fuel);
    const fullCost = Math.max(5, Math.ceil(missing * 0.8));
    let paid = fullCost;
    let added = missing;

    if (c.money < 5) {
      w.emitNet({ type: "toast", text: "⛽ Você precisa de pelo menos R$ 5 para abastecer!", color: "#e74c3c" });
      return;
    }
    if (c.money < fullCost) {
      paid = Math.floor(c.money);
      added = Math.min(missing, paid / 0.8);
    }

    c.money -= paid;
    veh.fuel = Math.min(100, veh.fuel + added);
    const vdef = w.content.vehicle(veh.defId);
    w.emitNet({
      type: "toast",
      text: `⛽ ${vdef.name} abastecido (${Math.round(veh.fuel)}%) · -R$ ${paid}`,
      color: "#2ecc71",
    });
  }

  private handleSandboxPlace(p: Player, itemId: string, rawX: number, rawY: number, rawRot: number) {
    const w = this.game.world;
    const cat = SANDBOX_CATALOG_MAP.get(itemId);
    if (!cat) return;
    if (!Number.isFinite(rawX) || !Number.isFinite(rawY)) return;
    const x = r2(clamp(rawX, 4, MAP_W * TILE - 4));
    const y = r2(clamp(rawY, 4, MAP_H * TILE - 4));
    const rot = Number.isFinite(rawRot) ? r4(rawRot) : 0;

    let sandboxCount = 0;
    for (const ent of w.entities.values()) {
      if ((ent.kind === "prop" && ent.tags.sandboxKind) || (ent.kind === "vehicle" && ent.tags.sandbox)) {
        sandboxCount++;
      }
    }
    if (sandboxCount >= SANDBOX_MAX_ITEMS) {
      w.emitNet({ type: "toast", text: `Limite de ${SANDBOX_MAX_ITEMS} objetos no mapa atingido!`, color: "#ef4444" });
      return;
    }

    if (cat.kind === "vehicle" && cat.vehicleDefId) {
      const veh = w.spawnVehicle(cat.vehicleDefId, x, y, rot);
      veh.vehicle!.ownerId = p.id;
      veh.tags.sandbox = true;
    } else if (cat.kind === "prop" && cat.propKind) {
      w.add({
        kind: "prop",
        t: { x, y, rot },
        vel: { x: 0, y: 0 },
        tags: {
          sandboxKind: cat.propKind,
          solid: cat.solid,
          w: cat.w,
          d: cat.d,
          h: cat.h,
        },
      });
    }
  }

  private findOficinaContext(p: Player): { playerEnt: Entity; targetVeh: Entity } | null {
    const w = this.game.world;
    const e = w.get(p.entityId);
    if (!e?.character || !e.health || e.health.dead) return null;
    const points = getAllServicePoints(w.map);
    const oficinas = points.filter((s) => s.id === "oficina");
    const pt = oficinas.find((s) => Math.hypot(e.t.x - s.x, e.t.y - s.y) <= 16);
    if (!pt) {
      w.emitNet({ type: "toast", text: "Aproxime-se de uma Oficina!", color: "#f97316" });
      return null;
    }
    let targetVeh = w.vehicleOf(e);
    if (!targetVeh) {
      let bestScore = Infinity;
      for (const v of w.vehicles()) {
        if (v.vehicle!.wrecked) continue;
        const dPt = Math.hypot(v.t.x - pt.x, v.t.y - pt.y);
        const dPl = Math.hypot(v.t.x - e.t.x, v.t.y - e.t.y);
        if (dPt > 18 && dPl > 12) continue;
        const score = Math.min(dPt, dPl);
        if (score < bestScore) {
          bestScore = score;
          targetVeh = v;
        }
      }
    }
    if (!targetVeh?.vehicle || targetVeh.vehicle.wrecked) {
      w.emitNet({ type: "toast", text: "Seu Raimundo: traga um veículo inteiro até a oficina!", color: "#f9c80e" });
      return null;
    }
    return { playerEnt: e, targetVeh };
  }

  private handleTuneVehicle(p: Player, part: string, value: number | string | null) {
    const ctx = this.findOficinaContext(p);
    if (!ctx) return;
    const w = this.game.world;
    const { playerEnt: e, targetVeh } = ctx;
    const c = e.character!;
    const veh = targetVeh.vehicle!;
    const def = w.content.vehicle(veh.defId);
    veh.tuning = { ...(veh.tuning ?? {}) };

    if (part === "color") {
      const cleanColor = typeof value === "string" && /^#[0-9a-fA-F]{6}$/.test(value) ? value.toLowerCase() : null;
      if (!cleanColor) return;
      if (veh.color.toLowerCase() === cleanColor) {
        w.emitNet({ type: "toast", text: "O veículo já está com essa cor!", color: "#f9c80e" });
        return;
      }
      if (c.money < 90) {
        w.emitNet({ type: "toast", text: "Você precisa de R$ 90 para repintar o veículo.", color: "#e74c3c" });
        return;
      }
      c.money -= 90;
      veh.color = cleanColor;
      clearWanted(w, e, true);
      w.emitNet({ type: "toast", text: "🎨 Pintura nova aplicada! A polícia perdeu o rastro.", color: "#2ecc71" });
      return;
    }

    if (part === "paintFinish") {
      const finishOpt = PAINT_FINISH_OPTIONS.find((o) => o.value === value);
      if (!finishOpt) return;
      const cur = veh.tuning.paintFinish ?? "solid";
      if (cur === finishOpt.value) {
        w.emitNet({ type: "toast", text: "Esse acabamento já está aplicado!", color: "#f9c80e" });
        return;
      }
      if (c.money < finishOpt.price) {
        w.emitNet({ type: "toast", text: `Você precisa de R$ ${finishOpt.price} para ${finishOpt.label}.`, color: "#e74c3c" });
        return;
      }
      c.money -= finishOpt.price;
      veh.tuning.paintFinish = finishOpt.value as PaintFinishKind;
      w.emitNet({ type: "toast", text: `✨ Seu Raimundo aplicou: ${finishOpt.label}!`, color: "#2ecc71" });
      return;
    }

    if (part === "neonColor") {
      const targetNeon =
        value === null || value === ""
          ? null
          : typeof value === "string" && NEON_SWATCHES.some((s) => s.hex.toLowerCase() === value.toLowerCase())
            ? value.toLowerCase()
            : null;
      if (value !== null && value !== "" && !targetNeon) return;
      if ((veh.tuning.neonColor ?? null) === targetNeon) {
        w.emitNet({ type: "toast", text: targetNeon ? "Esse neon já está ligado!" : "O neon já está desligado.", color: "#f9c80e" });
        return;
      }
      const price = targetNeon ? 160 : 0;
      if (c.money < price) {
        w.emitNet({ type: "toast", text: `Você precisa de R$ ${price} para instalar o Neon inferior.`, color: "#e74c3c" });
        return;
      }
      c.money -= price;
      veh.tuning.neonColor = targetNeon;
      w.emitNet({
        type: "toast",
        text: targetNeon ? "💜 Kit Neon instalado sob o chassi!" : "Neon removido do chassi.",
        color: targetNeon ? "#c084fc" : "#cbd5e1",
      });
      return;
    }

    if (!(part in TUNING_OPTIONS)) return;
    const key = part as NumericTuningKey;
    const cat = TUNING_CATEGORIES.find((ct) => ct.id === part);
    if (cat?.bodyKitOnly && !supportsFullBodyTuning(def)) {
      w.emitNet({ type: "toast", text: `${def.name} não aceita kits estéticos de carroceria.`, color: "#f9c80e" });
      return;
    }
    if (key === "windowTint" && def.kind !== "car") {
      w.emitNet({ type: "toast", text: `${def.name} não possui vidros fechados para insulfilm.`, color: "#f9c80e" });
      return;
    }
    const opts = TUNING_OPTIONS[key];
    const numVal = typeof value === "number" ? value : Number(value);
    const chosen = opts.find((o) => o.value === numVal);
    if (!chosen) return;
    const curVal = veh.tuning[key] ?? 0;
    if (curVal === chosen.value) {
      w.emitNet({ type: "toast", text: "Essa peça já está instalada no veículo!", color: "#f9c80e" });
      return;
    }
    if (c.money < chosen.price) {
      w.emitNet({ type: "toast", text: `Você precisa de R$ ${chosen.price} para ${chosen.label}.`, color: "#e74c3c" });
      return;
    }
    c.money -= chosen.price;
    veh.tuning[key] = chosen.value;

    if (key === "engine") {
      veh.tuned = chosen.value > 0;
    } else if (key === "suspension" && chosen.value === 3) {
      veh.offroad = true;
    } else if (key === "windowTint" && chosen.value >= 2 && c.wanted > 0 && c.wanted <= 2) {
      clearWanted(w, e, true);
    }

    w.emitNet({
      type: "toast",
      text: `🔧 Seu Raimundo instalou: ${chosen.label}!`,
      color: "#2ecc71",
    });
  }

  private handleShop(p: Player, shop: ShopKind, item: string, rawColor?: string) {
    const w = this.game.world;
    const e = w.get(p.entityId);
    if (!e?.character || !e.health || e.health.dead) return;
    const c = e.character;
    const points = getAllServicePoints(w.map);

    if (shop === "oficina") {
      const ctx = this.findOficinaContext(p);
      if (!ctx) return;
      const targetVeh = ctx.targetVeh;
      const veh = targetVeh.vehicle!;
      const vhp = targetVeh.health!;

      if (item === "repair") {
        if (vhp.hp >= vhp.max && veh.burning <= 0 && veh.flatTires <= 0) {
          w.emitNet({ type: "toast", text: "Seu Raimundo: esse carro já está zero bala!", color: "#f9c80e" });
          return;
        }
        if (c.money < 60) {
          w.emitNet({ type: "toast", text: "Você precisa de R$ 60 para consertar a lataria.", color: "#e74c3c" });
          return;
        }
        c.money -= 60;
        vhp.hp = vhp.max;
        veh.burning = 0;
        veh.flatTires = 0;
        w.emitNet({ type: "toast", text: "🔧 Seu Raimundo: veículo 100% consertado!", color: "#2ecc71" });
      } else if (item === "refuel") {
        if (veh.fuel >= 99) {
          w.emitNet({ type: "toast", text: "O tanque deste veículo já está cheio!", color: "#f9c80e" });
          return;
        }
        if (c.money < 40) {
          w.emitNet({ type: "toast", text: "Você precisa de R$ 40 para abastecer o tanque.", color: "#e74c3c" });
          return;
        }
        c.money -= 40;
        veh.fuel = 100;
        w.emitNet({ type: "toast", text: "⛽ Tanque 100% abastecido!", color: "#2ecc71" });
      } else if (item === "nitro") {
        if (veh.nitro) {
          w.emitNet({ type: "toast", text: "Este veículo já está equipado com Nitro!", color: "#f9c80e" });
          return;
        }
        if (c.money < 220) {
          w.emitNet({ type: "toast", text: "Você precisa de R$ 220 para instalar o Kit Nitro.", color: "#e74c3c" });
          return;
        }
        c.money -= 220;
        veh.nitro = true;
        veh.nitroCharge = 100;
        w.emitNet({ type: "toast", text: "🔥 Kit Nitro instalado! Segure SHIFT para acelerar.", color: "#38bdf8" });
      } else if (item === "armor_veh") {
        if (veh.armored) {
          w.emitNet({ type: "toast", text: "Este veículo já possui Blindagem Pesada!", color: "#f9c80e" });
          return;
        }
        if (c.money < 280) {
          w.emitNet({ type: "toast", text: "Você precisa de R$ 280 para blindar o veículo.", color: "#e74c3c" });
          return;
        }
        c.money -= 280;
        veh.armored = true;
        vhp.max = Math.round(vhp.max * 1.8);
        vhp.hp = vhp.max;
        w.emitNet({ type: "toast", text: "🛡️ Blindagem Pesada instalada (+80% HP e resistência a tiros)!", color: "#60a5fa" });
      } else if (item === "offroad") {
        if (veh.offroad) {
          w.emitNet({ type: "toast", text: "Este veículo já está com Pneus Off-Road!", color: "#f9c80e" });
          return;
        }
        if (c.money < 180) {
          w.emitNet({ type: "toast", text: "Você precisa de R$ 180 para Pneus Off-Road.", color: "#e74c3c" });
          return;
        }
        c.money -= 180;
        veh.offroad = true;
        veh.flatTires = 0;
        w.emitNet({ type: "toast", text: "🛞 Pneus Off-Road instalados! Sem perda de velocidade na terra/areia.", color: "#2ecc71" });
      } else if (item === "repaint") {
        const cleanColor = typeof rawColor === "string" && /^#[0-9a-fA-F]{6}$/.test(rawColor) ? rawColor : "#f9c80e";
        if (c.money < 90) {
          w.emitNet({ type: "toast", text: "Você precisa de R$ 90 para repintar o veículo.", color: "#e74c3c" });
          return;
        }
        c.money -= 90;
        veh.color = cleanColor;
        clearWanted(w, e, true);
        w.emitNet({
          type: "toast",
          text: "🎨 Pintura nova feita! A polícia perdeu o seu rastro.",
          color: "#2ecc71",
        });
      } else if (item === "tune") {
        if (veh.tuned) {
          w.emitNet({ type: "toast", text: "Este veículo já está com kit turbo instalado!", color: "#f9c80e" });
          return;
        }
        if (c.money < 150) {
          w.emitNet({ type: "toast", text: "Você precisa de R$ 150 para turbinar o veículo.", color: "#e74c3c" });
          return;
        }
        c.money -= 150;
        veh.tuned = true;
        veh.tuning = { ...(veh.tuning ?? {}), engine: Math.max(veh.tuning?.engine ?? 0, 2) };
        w.emitNet({ type: "toast", text: "⚡ Turbo & freios instalados! (+20% a +24% de potência)", color: "#2ecc71" });
      } else if (item === "variant") {
        if (c.money < 40) {
          w.emitNet({ type: "toast", text: "Você precisa de R$ 40 para trocar o acessório.", color: "#e74c3c" });
          return;
        }
        c.money -= 40;
        veh.variant = veh.variant ? 0 : 1;
        w.emitNet({ type: "toast", text: "🪜 Acessório de teto atualizado!", color: "#2ecc71" });
      }
      return;
    }

    if (shop === "armas") {
      const armasPts = points.filter((s) => s.id === "armas");
      const pt = c.interiorId === "armas" ? true : armasPts.find((s) => Math.hypot(e.t.x - s.x, e.t.y - s.y) <= 9.5);
      if (!pt) {
        w.emitNet({ type: "toast", text: "Aproxime-se de um Posto / Banca Tática!", color: "#ef4444" });
        return;
      }
      if (item === "armor") {
        if (c.armor >= 100) {
          w.emitNet({ type: "toast", text: "Seu colete balístico já está completo!", color: "#f9c80e" });
          return;
        }
        if (c.money < 120) {
          w.emitNet({ type: "toast", text: "Você precisa de R$ 120 pelo colete balístico.", color: "#e74c3c" });
          return;
        }
        c.money -= 120;
        c.armor = 100;
        w.emitNet({ type: "toast", text: "🦺 Colete balístico equipado!", color: "#60a5fa" });
        return;
      }
      if (item === "ammo") {
        if (c.money < 50) {
          w.emitNet({ type: "toast", text: "Você precisa de R$ 50 para recarregar munição.", color: "#e74c3c" });
          return;
        }
        c.money -= 50;
        for (const sl of c.weapons) sl.ammo = w.content.weapon(sl.defId).magazine;
        c.reloading = 0;
        w.emitNet({ type: "toast", text: "🔫 Munições recarregadas!", color: "#2ecc71" });
        return;
      }

      // Compra de Bolsas / Mochilas
      const bagDef = Object.values(BAG_DEFS).find((b) => b.id === item);
      if (bagDef && bagDef.tier !== "none") {
        const curCap = getBagCapacity(c.bag);
        if (bagDef.slots <= curCap) {
          w.emitNet({ type: "toast", text: `Você já possui bolsa de ${curCap} slots ou maior!`, color: "#f9c80e" });
          return;
        }
        if (c.money < bagDef.price) {
          w.emitNet({ type: "toast", text: `Precisa de R$ ${bagDef.price} para ${bagDef.name}.`, color: "#e74c3c" });
          return;
        }
        c.money -= bagDef.price;
        c.bag = bagDef.tier;
        w.emitNet({ type: "toast", text: `${bagDef.icon} Equipou ${bagDef.name} (${bagDef.slots} slots)!`, color: "#2ecc71" });
        return;
      }

      // Compra de Caixas de Munição / Consumíveis para o Inventário
      const itemDef = CONSUMABLE_ITEMS[item];
      if (
        itemDef &&
        itemDef.kind !== "seed" &&
        itemDef.kind !== "crop" &&
        itemDef.kind !== "illicit_raw" &&
        itemDef.kind !== "illicit_pack"
      ) {
        if (c.money < itemDef.price) {
          w.emitNet({ type: "toast", text: `Precisa de R$ ${itemDef.price} para ${itemDef.name}.`, color: "#e74c3c" });
          return;
        }
        const ok = addItemToInventory(c.inventory, getBagCapacity(c.bag), {
          id: itemDef.id,
          kind: itemDef.kind,
          qty: 1,
        });
        if (!ok) {
          w.emitNet({ type: "toast", text: "Mochila cheia! Compre uma bolsa maior ou guarde itens no carro.", color: "#ef4444" });
          return;
        }
        c.money -= itemDef.price;
        w.emitNet({ type: "toast", text: `${itemDef.icon} ${itemDef.name} adicionado ao inventário!`, color: "#2ecc71" });
        return;
      }
      const wdef = w.content.weapons.get(item);
      if (!wdef || !wdef.price) return;
      const existingIdx = c.weapons.findIndex((s) => s.defId === item);
      if (existingIdx >= 0) {
        c.current = existingIdx;
        if (c.weapons[existingIdx].ammo < wdef.magazine && wdef.kind !== "melee") {
          if (c.money >= 50) {
            c.money -= 50;
            c.weapons[existingIdx].ammo = wdef.magazine;
            w.emitNet({ type: "toast", text: `Estoque de ${wdef.name} reabastecido!`, color: "#2ecc71" });
          } else {
            w.emitNet({ type: "toast", text: `Você já tem ${wdef.name}. (R$ 50 recarrega)`, color: "#f9c80e" });
          }
        } else {
          w.emitNet({ type: "toast", text: `Você já possui ${wdef.name}!`, color: "#f9c80e" });
        }
        return;
      }
      if (wdef.kind !== "molotov" && c.inventory.some((it) => it.kind === "weapon" && it.id === item)) {
        w.emitNet({ type: "toast", text: `Você já possui ${wdef.name} na mochila!`, color: "#f9c80e" });
        return;
      }
      if (c.money < wdef.price) {
        w.emitNet({ type: "toast", text: `Precisa de R$ ${wdef.price} para ${wdef.name}.`, color: "#e74c3c" });
        return;
      }
      if (c.weapons.length >= 3) {
        const cap = getBagCapacity(c.bag);
        if (!addItemToInventory(c.inventory, cap, { id: wdef.id, kind: "weapon", qty: 1, ammo: wdef.magazine })) {
          w.emitNet({ type: "toast", text: "Arsenal e mochila lotados! Guarde itens ou troque de mochila.", color: "#f97316" });
          return;
        }
        c.money -= wdef.price;
        w.emitNet({ type: "toast", text: `🎒 Comprou ${wdef.name} (guardada na mochila)!`, color: "#2ecc71" });
        return;
      }
      c.money -= wdef.price;
      c.weapons.push({ defId: wdef.id, ammo: wdef.magazine });
      c.current = c.weapons.length - 1;
      c.reloading = 0;
      w.emitNet({ type: "toast", text: `🔫 Comprou: ${wdef.name}!`, color: "#2ecc71" });
      return;
    }

    if (shop === "comida") {
      const foodPts = points.filter(
        (s) => s.id === "comida_feira" || s.id === "comida_orla" || s.id === "mercado_agricola",
      );
      if (c.interiorId !== "mercado" && !foodPts.some((pt) => Math.hypot(e.t.x - pt.x, e.t.y - pt.y) <= 8.5)) {
        w.emitNet({ type: "toast", text: "Aproxime-se da Feira Central ou Quiosque da Orla!", color: "#22c55e" });
        return;
      }
      const isPastel = item === "pastel";
      const cost = isPastel ? 35 : 25;
      const heal = isPastel ? 60 : 40;
      const label = isPastel ? "Pastel com Caldo de Cana" : "Água de Coco Gelada";
      if (e.health.hp >= e.health.max) {
        w.emitNet({ type: "toast", text: "Sua vida já está cheia!", color: "#f9c80e" });
        return;
      }
      if (c.money < cost) {
        w.emitNet({ type: "toast", text: `Precisa de R$ ${cost} para ${label}.`, color: "#e74c3c" });
        return;
      }
      c.money -= cost;
      e.health.hp = Math.min(e.health.max, e.health.hp + heal);
      w.emitNet({ type: "toast", text: `🥟 ${label}: +${heal} HP!`, color: "#2ecc71" });
    }
  }

  private handleInventory(
    p: Player,
    msg: { action: "use" | "drop" | "to_trunk" | "from_trunk" | "equip_weapon" | "store_weapon"; index: number; vehicleId?: number },
  ) {
    const w = this.game.world;
    const e = w.get(p.entityId);
    if (!e?.character || !e.health || e.health.dead) return;
    const c = e.character;
    const bagCap = getBagCapacity(c.bag);

    const resolveNearbyVehicle = () => {
      if (c.vehicleId != null) {
        w.emitNet({ type: "toast", text: "Saia e vá atrás do veículo para abrir o porta-malas!", color: "#f9c80e" });
        return null;
      }
      const vid = msg.vehicleId;
      if (vid == null) return null;
      const veh = w.get(vid);
      if (!veh?.vehicle || veh.vehicle.wrecked) return null;
      const vDef = w.content.vehicle(veh.vehicle.defId);
      if (!isAtVehicleTrunk(e.t.x, e.t.y, veh.t.x, veh.t.y, veh.t.rot, vDef)) {
        w.emitNet({ type: "toast", text: "Vá atrás do veículo para acessar o porta-malas!", color: "#f9c80e" });
        return null;
      }
      return veh;
    };

    const consumeInv = (idx: number, amount = 1) => {
      const slot = c.inventory[idx];
      if (!slot) return;
      slot.qty -= amount;
      if (slot.qty <= 0) c.inventory.splice(idx, 1);
    };

    switch (msg.action) {
      case "use": {
        const item = c.inventory[msg.index];
        if (!item) return;
        if (item.kind === "weapon") {
          this.handleInventory(p, { action: "equip_weapon", index: msg.index });
          return;
        }
        if (item.kind === "medkit") {
          if (e.health.hp >= e.health.max) {
            w.emitNet({ type: "toast", text: "Sua vida já está cheia!", color: "#f9c80e" });
            return;
          }
          e.health.hp = Math.min(e.health.max, e.health.hp + 55);
          consumeInv(msg.index, 1);
          w.emitNet({ type: "toast", text: "🩹 Kit Médico usado: +55 HP!", color: "#2ecc71" });
          return;
        }
        if (item.kind === "armor_plate") {
          if (c.armor >= 100) {
            w.emitNet({ type: "toast", text: "Seu colete já está em 100%!", color: "#f9c80e" });
            return;
          }
          c.armor = Math.min(100, c.armor + 50);
          consumeInv(msg.index, 1);
          w.emitNet({ type: "toast", text: "🦺 Placa de Colete equipada!", color: "#60a5fa" });
          return;
        }
        if (item.kind === "ammo_box") {
          const def = CONSUMABLE_ITEMS[item.id];
          if (!def?.ammoGroup) return;
          const perBox = AMMO_BOX_ROUNDS[item.id] ?? 30;
          let avail = getAmmoBoxRounds(item);
          let loadedTotal = 0;
          let reloadedCount = 0;
          for (const sl of c.weapons) {
            if (avail <= 0) break;
            const wdef = w.content.weapon(sl.defId);
            const grp = getWeaponAmmoGroup(wdef);
            if (!grp) continue;
            if ((def.ammoGroup === "universal" || def.ammoGroup === grp) && sl.ammo < wdef.magazine) {
              const take = Math.min(avail, wdef.magazine - sl.ammo);
              sl.ammo += take;
              avail -= take;
              loadedTotal += take;
              reloadedCount++;
            }
          }
          if (loadedTotal === 0) {
            w.emitNet({ type: "toast", text: "Nenhuma arma compatível precisa de munição agora.", color: "#f9c80e" });
            return;
          }
          c.reloading = 0;
          if (avail <= 0) {
            c.inventory.splice(msg.index, 1);
          } else {
            item.qty = Math.ceil(avail / perBox);
            const mod = avail % perBox;
            if (mod === 0) delete item.ammo;
            else item.ammo = mod;
          }
          w.emitNet({
            type: "toast",
            text: `${def.icon} +${loadedTotal} bal. carregadas (${reloadedCount} arma(s))!`,
            color: "#2ecc71",
          });
          return;
        }
        if (item.kind === "fuel_can") {
          let targetVeh = w.vehicleOf(e);
          if (!targetVeh) {
            let bestDist = 5.0;
            for (const cand of w.vehicles()) {
              if (cand.vehicle!.wrecked) continue;
              const d = Math.hypot(cand.t.x - e.t.x, cand.t.y - e.t.y);
              if (d < bestDist) {
                bestDist = d;
                targetVeh = cand;
              }
            }
          }
          if (!targetVeh?.vehicle || targetVeh.vehicle.wrecked) {
            w.emitNet({ type: "toast", text: "Chegue perto ou entre em um veículo para usar o galão!", color: "#f9c80e" });
            return;
          }
          if (targetVeh.vehicle.fuel >= 99) {
            w.emitNet({ type: "toast", text: "O tanque deste veículo já está cheio!", color: "#f9c80e" });
            return;
          }
          targetVeh.vehicle.fuel = Math.min(100, targetVeh.vehicle.fuel + 60);
          consumeInv(msg.index, 1);
          w.emitNet({ type: "toast", text: "⛽ Galão usado! Combustível +60%.", color: "#2ecc71" });
          return;
        }
        break;
      }
      case "equip_weapon": {
        const item = c.inventory[msg.index];
        if (!item || item.kind !== "weapon") return;
        const wdef = w.content.weapons.get(item.id);
        if (!wdef) return;
        const existingIdx = c.weapons.findIndex((s) => s.defId === item.id);
        if (existingIdx >= 0) {
          c.current = existingIdx;
          w.emitNet({ type: "toast", text: `${wdef.name} já está na sua barra rápida!`, color: "#f9c80e" });
          return;
        }
        if (c.weapons.length >= 3) {
          w.emitNet({ type: "toast", text: "Limite de 3 armas equipadas! Guarde uma na mochila.", color: "#ef4444" });
          return;
        }
        c.weapons.push({ defId: wdef.id, ammo: item.ammo ?? wdef.magazine });
        c.current = c.weapons.length - 1;
        c.reloading = 0;
        c.inventory.splice(msg.index, 1);
        w.emitNet({ type: "toast", text: `🔫 Equipou ${wdef.name}!`, color: "#2ecc71" });
        return;
      }
      case "store_weapon": {
        const sl = c.weapons[msg.index];
        if (!sl) return;
        if (c.inventory.length >= bagCap) {
          w.emitNet({ type: "toast", text: "Mochila cheia! Compre uma bolsa maior ou use o porta-malas.", color: "#ef4444" });
          return;
        }
        const wdef = w.content.weapon(sl.defId);
        c.inventory.push({ id: sl.defId, kind: "weapon", qty: 1, ammo: sl.ammo });
        c.weapons.splice(msg.index, 1);
        if (c.current >= c.weapons.length) c.current = c.weapons.length - 1;
        c.reloading = 0;
        w.emitNet({ type: "toast", text: `📦 Guardou ${wdef.name} na mochila.`, color: "#94a3b8" });
        return;
      }
      case "to_trunk": {
        const veh = resolveNearbyVehicle();
        if (!veh) return;
        const item = c.inventory[msg.index];
        if (!item) return;
        const ok = addItemToInventory(veh.vehicle!.trunk, veh.vehicle!.trunkCapacity, {
          id: item.id,
          kind: item.kind,
          qty: 1,
          ...(item.ammo !== undefined ? { ammo: item.ammo } : {}),
        });
        if (!ok) {
          w.emitNet({ type: "toast", text: "Porta-malas do veículo está cheio!", color: "#ef4444" });
          return;
        }
        consumeInv(msg.index, 1);
        return;
      }
      case "from_trunk": {
        const veh = resolveNearbyVehicle();
        if (!veh) return;
        const trunk = veh.vehicle!.trunk;
        const item = trunk[msg.index];
        if (!item) return;
        const ok = addItemToInventory(c.inventory, bagCap, {
          id: item.id,
          kind: item.kind,
          qty: 1,
          ...(item.ammo !== undefined ? { ammo: item.ammo } : {}),
        });
        if (!ok) {
          w.emitNet({ type: "toast", text: "Sua mochila está cheia!", color: "#ef4444" });
          return;
        }
        item.qty -= 1;
        if (item.qty <= 0) trunk.splice(msg.index, 1);
        return;
      }
      case "drop": {
        const item = c.inventory[msg.index];
        if (!item) return;
        c.inventory.splice(msg.index, 1);
        return;
      }
    }
  }

  private handlePhone(
    p: Player,
    action:
      | "call_car"
      | "call_medic"
      | "set_weather"
      | "start_mission"
      | "cancel_mission"
      | "start_job"
      | "cancel_job"
      | "cheat_vehicle"
      | "cheat_weapon"
      | "cheat_item"
      | "cheat_money"
      | "cheat_heal"
      | "cheat_wanted"
      | "call_ally"
      | "cheat_ally",
    param?: string,
  ) {
    const w = this.game.world;
    const e = w.get(p.entityId);
    switch (action) {
      case "call_car": {
        if (!e?.character || e.health?.dead) return;
        if (e.character.money < 50) {
          w.emitNet({ type: "toast", text: "Você precisa de R$ 50 para chamar um veículo", color: "#e74c3c" });
          return;
        }
        const defId = param && w.content.vehicles.has(param) ? param : "uninho";
        const def = w.content.vehicle(defId);
        const spawnPool = def.kind === "boat" && w.map.boatSpawns.length > 0 ? w.map.boatSpawns : w.map.vehicleSpawns;
        let best = spawnPool[0];
        let bestDist = Infinity;
        for (const sp of spawnPool) {
          const d = Math.hypot(sp.x - e.t.x, sp.y - e.t.y);
          if (d >= bestDist) continue;
          let occupied = false;
          for (const v of w.vehicles()) {
            if (Math.hypot(v.t.x - sp.x, v.t.y - sp.y) < 4.5) {
              occupied = true;
              break;
            }
          }
          if (!occupied) {
            bestDist = d;
            best = sp;
          }
        }
        if (!best) return;
        e.character.money -= 50;
        const spawned = w.spawnVehicle(defId, best.x, best.y, best.rot);
        spawned.vehicle!.ownerId = p.id;
        w.emitNet({
          type: "toast",
          text:
            def.kind === "boat"
              ? `Zé Guincho atracou sua ${def.name} na água mais próxima!`
              : `Zé Guincho entregou seu ${def.name} por perto!`,
          color: "#2ecc71",
        });
        break;
      }
      case "call_medic": {
        if (!e?.character || !e.health || e.health.dead) return;
        if (e.health.hp >= e.health.max) {
          w.emitNet({ type: "toast", text: "SAMU 192: sua saúde já está cheia!", color: "#f9c80e" });
          return;
        }
        if (e.character.money < 80) {
          w.emitNet({ type: "toast", text: "Você precisa de R$ 80 para chamar o SAMU 192", color: "#e74c3c" });
          return;
        }
        e.character.money -= 80;
        e.health.hp = e.health.max;
        w.emitNet({ type: "toast", text: "SAMU 192: saúde restaurada!", color: "#2ecc71" });
        break;
      }
      case "set_weather": {
        if (param === "clear" || param === "cloudy" || param === "rain" || param === "storm") {
          this.game.weather.setWeather(param);
          w.emitNet({ type: "toast", text: `Previsão atualizada: ${WEATHER_LABELS[param]}`, color: "#74b9ff" });
        }
        break;
      }
      case "start_mission": {
        if (!param) return;
        const res = this.game.missions.startById(w, param, e?.id);
        if (!res.ok && res.reason) {
          w.emitNet({ type: "toast", text: res.reason, color: "#e74c3c" });
        }
        break;
      }
      case "cancel_mission": {
        this.game.missions.cancel(w);
        break;
      }
      case "start_job": {
        if (!param) return;
        const res = this.game.jobs.startJob(w, e, param);
        if (!res.ok && res.reason) {
          w.emitNet({ type: "toast", text: res.reason, color: "#ef4444" });
        }
        break;
      }
      case "cancel_job": {
        this.game.jobs.cancelJob(w, p.id);
        break;
      }
      case "cheat_vehicle": {
        if (!e?.character || e.health?.dead) return;
        const defId = param && w.content.vehicles.has(param) ? param : "uninho";
        const def = w.content.vehicle(defId);
        if (def.kind === "boat" && w.map.boatSpawns.length > 0) {
          let best = w.map.boatSpawns[0];
          let bestDist = Infinity;
          for (const sp of w.map.boatSpawns) {
            const d = Math.hypot(sp.x - e.t.x, sp.y - e.t.y);
            if (d < bestDist) { bestDist = d; best = sp; }
          }
          const bVeh = w.spawnVehicle(defId, best.x, best.y, best.rot);
          bVeh.vehicle!.ownerId = p.id;
          w.emitNet({ type: "toast", text: `⚡ Spawnou ${def.name} na água mais próxima!`, color: "#a855f7" });
          return;
        }
        const ang = e.character.aim;
        const sx = clamp(e.t.x + Math.cos(ang) * 4.5, 6, MAP_W * TILE - 6);
        const sy = clamp(e.t.y + Math.sin(ang) * 4.5, 6, MAP_H * TILE - 6);
        const cVeh = w.spawnVehicle(defId, sx, sy, ang + Math.PI / 2);
        cVeh.vehicle!.ownerId = p.id;
        w.emitNet({ type: "toast", text: `⚡ Spawnou: ${def.name}!`, color: "#a855f7" });
        break;
      }
      case "cheat_weapon": {
        if (!e?.character || e.health?.dead || !param) return;
        const wdef = w.content.weapons.get(param);
        if (!wdef) return;
        const c = e.character;
        const existingIdx = c.weapons.findIndex((s) => s.defId === wdef.id);
        if (existingIdx >= 0) {
          c.weapons[existingIdx].ammo = wdef.magazine;
          c.current = existingIdx;
          c.reloading = 0;
          w.emitNet({ type: "toast", text: `⚡ ${wdef.name} recarregada!`, color: "#a855f7" });
          return;
        }
        if (c.weapons.length < 9) {
          c.weapons.push({ defId: wdef.id, ammo: wdef.magazine });
          c.current = c.weapons.length - 1;
          c.reloading = 0;
          w.emitNet({ type: "toast", text: `⚡ Pegou: ${wdef.name}!`, color: "#a855f7" });
          return;
        }
        const ok = addItemToInventory(c.inventory, getBagCapacity(c.bag), {
          id: wdef.id,
          kind: "weapon",
          qty: 1,
          ammo: wdef.magazine,
        });
        w.emitNet({
          type: "toast",
          text: ok ? `⚡ ${wdef.name} guardada na mochila!` : "Mochila e barra rápida cheias!",
          color: ok ? "#a855f7" : "#ef4444",
        });
        break;
      }
      case "cheat_item": {
        if (!e?.character || e.health?.dead || !param) return;
        const c = e.character;
        const bagDef = Object.values(BAG_DEFS).find((b) => b.id === param);
        if (bagDef && bagDef.tier !== "none") {
          c.bag = bagDef.tier;
          w.emitNet({ type: "toast", text: `⚡ Equipou ${bagDef.name} (${bagDef.slots} slots)!`, color: "#a855f7" });
          return;
        }
        const itemDef = CONSUMABLE_ITEMS[param];
        if (!itemDef) return;
        const ok = addItemToInventory(c.inventory, getBagCapacity(c.bag), {
          id: itemDef.id,
          kind: itemDef.kind,
          qty: 1,
        });
        w.emitNet({
          type: "toast",
          text: ok ? `⚡ Adicionou ${itemDef.name}!` : "Mochila cheia!",
          color: ok ? "#a855f7" : "#ef4444",
        });
        break;
      }
      case "cheat_money": {
        if (!e?.character) return;
        e.character.money += 1000;
        w.emitNet({ type: "toast", text: "⚡ +R$ 1.000 adicionados!", color: "#a855f7" });
        break;
      }
      case "cheat_heal": {
        if (!e?.character || !e.health || e.health.dead) return;
        e.health.hp = e.health.max;
        e.character.armor = 100;
        w.emitNet({ type: "toast", text: "⚡ Vida e Colete em 100%!", color: "#a855f7" });
        break;
      }
      case "cheat_wanted": {
        if (!e?.character) return;
        clearWanted(w, e);
        w.emitNet({ type: "toast", text: "⚡ Nível de procurado zerado!", color: "#a855f7" });
        break;
      }
      case "call_ally": {
        if (!e?.character || e.health?.dead) return;
        if (e.character.money < 250) {
          w.emitNet({ type: "toast", text: "Você precisa de R$ 250 para contratar um Capanga Aliado.", color: "#e74c3c" });
          return;
        }
        const ally = spawnAllyForPlayer(w, e);
        if (!ally) {
          w.emitNet({ type: "toast", text: "Você já está com o máximo de 2 Capangas Aliados!", color: "#f9c80e" });
          return;
        }
        e.character.money -= 250;
        w.emitNet({
          type: "toast",
          text: "🕶️ Capanga Aliado contratado! Ele te segue e entra no seu carro.",
          color: "#2ecc71",
        });
        break;
      }
      case "cheat_ally": {
        if (!e?.character || e.health?.dead) return;
        const ally = spawnAllyForPlayer(w, e);
        w.emitNet({
          type: "toast",
          text: ally ? "⚡ Capanga Aliado spawnado!" : "Máximo de 2 aliados ativos atingido.",
          color: ally ? "#a855f7" : "#f9c80e",
        });
        break;
      }
    }
  }

  private serialize(e: Entity): NetEntity {
    const out: NetEntity = {
      id: e.id,
      kind: e.kind,
      t: { x: r3(e.t.x), y: r3(e.t.y), rot: r4(e.t.rot) },
      vel: { x: r3(e.vel.x), y: r3(e.vel.y) },
      tags: e.tags,
    };
    if (e.health) out.health = { ...e.health, hp: Math.ceil(e.health.hp) };
    if (e.character) {
      const { prevFire: _ignored, ...c } = e.character;
      out.character = {
        ...c,
        aim: r4(c.aim),
        cooldown: r2(c.cooldown),
        reloading: r2(c.reloading),
        wantedCooldown: r2(c.wantedCooldown),
        respawnTimer: r2(c.respawnTimer),
        airY: c.airY ? r3(c.airY) : 0,
        airVelY: c.airVelY ? r2(c.airVelY) : 0,
        ...(c.jumpKind ? { jumpKind: c.jumpKind } : {}),
        ...(c.aimPitch !== undefined ? { aimPitch: r4(c.aimPitch) } : {}),
      };
    }
    if (e.vehicle) {
      out.vehicle = {
        ...e.vehicle,
        speed: r3(e.vehicle.speed),
        steer: r4(e.vehicle.steer),
        fuel: r2(e.vehicle.fuel),
        nitroCharge: r2(e.vehicle.nitroCharge),
        airY: r2(e.vehicle.airY ?? 0),
        airPitch: r3(e.vehicle.airPitch ?? 0),
        ...(e.vehicle.sinking ? { sinking: r2(e.vehicle.sinking) } : {}),
        ...(e.vehicle.trailerAngle !== undefined ? { trailerAngle: r4(e.vehicle.trailerAngle) } : {}),
        ...(e.vehicle.forkHeight !== undefined ? { forkHeight: r2(e.vehicle.forkHeight) } : {}),
      };
    }
    if (e.ai) out.ai = { kind: e.ai.kind };
    return out;
  }

  private broadcastSnapshot() {
    const { world, missions, jobs, farming, weather } = this.game;
    const entities = [...world.entities.values()].map((e) => this.serialize(e));
    const players: PlayerInfo[] = [...this.players.values()].map((p) => {
      const e = world.get(p.entityId);
      return {
        id: p.id,
        name: p.name,
        color: p.color,
        entityId: p.entityId,
        money: e?.character?.money ?? 0,
        wanted: e?.character?.wanted ?? 0,
        kills: e?.character?.kills ?? 0,
        deaths: e?.character?.deaths ?? 0,
        ping: p.ws.getPingMs ? p.ws.getPingMs() : p.ping,
      };
    });
    const mission = missions.getState(world);
    const weatherState = weather.getState();
    const farmPlots = farming.getActivePlotsState();
    const properties = {
      ownedHouses: Object.fromEntries(this.ownedHouses),
      ownedVehicles: Object.fromEntries(this.ownedVehicles),
    };
    const events = world.netEvents;
    world.netEvents = [];
    for (const p of this.players.values()) {
      this.send(p.ws, {
        t: "snapshot",
        tick: world.tick,
        time: r3(world.time),
        ackSeq: p.lastSeq,
        entities,
        events,
        players,
        mission,
        weather: weatherState,
        job: jobs.getStateForPlayer(p.id),
        farmPlots,
        properties,
      });
    }
  }

  private send(ws: RoomSocket, msg: ServerMsg) {
    if (ws.readyState !== ws.OPEN) return;
    if (msg.t === "snapshot" && msg.events.length === 0 && ws.shouldSkipUnreliableSnapshot?.(msg.tick)) {
      return;
    }
    const reliable = msg.t !== "snapshot" || msg.events.length > 0;
    const json = JSON.stringify(msg);
    if (ws.sendPacket) ws.sendPacket(json, reliable);
    else ws.send(json);
  }
}
