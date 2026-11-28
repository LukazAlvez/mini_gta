import type { ContentRegistry } from "../content/registry";
import { getVehicleTrunkCapacity, type InvItem } from "../content/items";
import type { CharacterAppearance } from "../content/appearance";
import type { CityMap } from "../world/cityGen";
import type { NetEvent } from "../net/protocol";
import { EventBus, type DamageCause, type GameEvents } from "./events";
import { emptyInput, type Entity } from "./components";
import { makeRng } from "../math";

export interface WorldSettings {
  friendlyFire: boolean;
  maxVehicles: number;
}

/** Estado do mundo + utilidades comuns usadas pelos sistemas. */
export class GameWorld {
  readonly entities = new Map<number, Entity>();
  readonly events = new EventBus<GameEvents>();
  /** eventos visuais a enviar para os clientes neste tick */
  netEvents: NetEvent[] = [];
  nextId = 1;
  time = 0;
  tick = 0;
  wetness = 0;
  rng = makeRng(Date.now() & 0xffffffff);
  settings: WorldSettings = { friendlyFire: false, maxVehicles: 68 };

  constructor(public readonly map: CityMap, public readonly content: ContentRegistry) {}

  add(e: Omit<Entity, "id">): Entity {
    const ent = { ...e, id: this.nextId++ } as Entity;
    this.entities.set(ent.id, ent);
    this.events.emit("entitySpawned", { id: ent.id });
    return ent;
  }

  remove(id: number) {
    if (this.entities.delete(id)) this.events.emit("entityRemoved", { id });
  }

  get(id: number | null | undefined): Entity | undefined {
    return id == null ? undefined : this.entities.get(id);
  }

  *characters() { for (const e of this.entities.values()) if (e.character) yield e; }
  *vehicles() { for (const e of this.entities.values()) if (e.vehicle) yield e; }
  *props() { for (const e of this.entities.values()) if (e.kind === "prop") yield e; }
  *players() { for (const e of this.entities.values()) if (e.character?.playerId) yield e; }

  emitNet(ev: NetEvent) { this.netEvents.push(ev); }

  spawnCharacter(opts: {
    defId?: string; x: number; y: number; rot?: number; playerId?: string | null;
    name: string; color: string; appearance?: CharacterAppearance; weapons?: string[]; hp?: number;
  }): Entity {
    const def = this.content.character(opts.defId ?? "player");
    const weapons = (opts.weapons ?? def.startWeapons).map((id) => ({ defId: id, ammo: this.content.weapon(id).magazine }));
    const hp = opts.hp ?? def.hp;
    const inventory: InvItem[] = opts.playerId
      ? [
          { id: "ammo_pistol", kind: "ammo_box", qty: 1 },
          { id: "medkit", kind: "medkit", qty: 1 },
        ]
      : [];
    return this.add({
      kind: "character",
      t: { x: opts.x, y: opts.y, rot: opts.rot ?? 0 },
      vel: { x: 0, y: 0 },
      health: { hp, max: hp, dead: false, lastAttacker: null },
      character: {
        defId: def.id, playerId: opts.playerId ?? null, name: opts.name, color: opts.color,
        appearance: opts.appearance,
        vehicleId: null, seat: -1, aim: opts.rot ?? 0, weapons, current: opts.playerId || weapons.length === 0 ? -1 : 0, cooldown: 0, reloading: 0,
        moving: false, running: false, aiming: false, money: 0, armor: 0, wanted: 0, wantedCooldown: 0, wantedHidden: false,
        kills: 0, deaths: 0, respawnTimer: 0, prevFire: false,
        bag: "none",
        inventory,
        interiorId: null,
        swimming: false,
      },
      input: emptyInput(),
      tags: {},
    });
  }

  spawnVehicle(defId: string, x: number, y: number, rot: number, color?: string): Entity {
    const def = this.content.vehicle(defId);
    const trunkCapacity = getVehicleTrunkCapacity(def);
    const trunk: InvItem[] = [];
    if (def.hasSiren && this.rng.chance(0.55)) {
      trunk.push({ id: "ammo_pistol", kind: "ammo_box", qty: 1 });
      if (this.rng.chance(0.4)) trunk.push({ id: "armor_plate", kind: "armor_plate", qty: 1 });
    } else if (this.rng.chance(0.18)) {
      trunk.push({ id: this.rng.chance(0.5) ? "medkit" : "ammo_pistol", kind: this.rng.chance(0.5) ? "medkit" : "ammo_box", qty: 1 });
    }
    return this.add({
      kind: "vehicle",
      t: { x, y, rot },
      vel: { x: 0, y: 0 },
      health: { hp: def.hp, max: def.hp, dead: false, lastAttacker: null },
      vehicle: {
        defId, color: color ?? this.rng.pick(def.colors), seats: new Array(def.seats).fill(null),
        ownerId: null,
        speed: 0, steer: 0, burning: 0, wrecked: false, wreckTimer: 0,
        variant: this.rng.chance(0.15) ? 1 : 0,
        tuned: false, braking: false, reversing: false, siren: false, horn: false,
        fuel: Math.round(70 + this.rng.next() * 30),
        nitro: false,
        nitroCharge: 100,
        boosting: false,
        armored: false,
        offroad: false,
        flatTires: 0,
        trunk,
        trunkCapacity,
        airY: 0,
        airVelY: 0,
        airPitch: 0,
        sinking: 0,
        trailerAngle: def.model === "carreta" ? rot : undefined,
        towedVehicleId: null,
        forkHeight: def.model === "empilhadeira" ? 0.08 : undefined,
        forkCargoId: null,
        amberLights: false,
      },
      tags: {},
    });
  }

  /** Aplica dano respeitando invulnerabilidade, fogo amigo e absorção de colete. Retorna true se causou dano. */
  damage(targetId: number, amount: number, attackerId: number | null, cause: DamageCause, weaponId?: string): boolean {
    const target = this.entities.get(targetId);
    if (!target?.health || target.health.dead || target.tags.invulnerable) return false;
    const attacker = this.get(attackerId);
    const targetIsAlly = !!target.character?.playerId || target.ai?.kind === "ally";
    const attackerIsAlly = !!attacker?.character?.playerId || attacker?.ai?.kind === "ally";
    if (!this.settings.friendlyFire && targetIsAlly && attackerIsAlly && attacker?.id !== target.id) {
      return false;
    }
    let finalAmount = amount;
    if (target.vehicle) {
      // Resistência base reforçada para todos os veículos (lataria absorve mais danos gerais)
      finalAmount *= 0.65;
      if (target.vehicle.armored && cause === "bullet") {
        finalAmount *= 0.55;
      }
    }
    if (target.character && target.character.armor > 0 && cause !== "crash") {
      const absorbed = Math.min(target.character.armor, finalAmount * 0.7);
      target.character.armor = Math.max(0, target.character.armor - absorbed);
      finalAmount -= absorbed;
    }
    target.health.hp -= finalAmount;
    target.health.lastAttacker = attackerId;
    this.events.emit("damaged", { targetId, attackerId, amount, cause });
    if (target.health.hp <= 0) {
      target.health.hp = 0;
      if (target.character) {
        target.health.dead = true;
        this.events.emit("killed", { victimId: targetId, attackerId, cause, weaponId });
      }
      // veículos: o vehicleDamageSystem trata incêndio/explosão
    }
    return true;
  }

  /** Mundo -> estado de veículo ocupado por um personagem. */
  vehicleOf(e: Entity): Entity | undefined {
    return this.get(e.character?.vehicleId ?? null);
  }
}
