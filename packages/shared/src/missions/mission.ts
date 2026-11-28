import type { System } from "../ecs/simulation";
import type { GameWorld } from "../ecs/world";
import type { Entity } from "../ecs/components";
import type { CharacterAppearance } from "../content/appearance";
import { addItemToInventory, CONSUMABLE_ITEMS, getBagCapacity } from "../content/items";
import type { DialogueLine, MissionNpcState, MissionState } from "../net/protocol";
import { resolveCircleVsMap } from "../physics/collision";
import { findZone, TILE, type Zone } from "../world/cityGen";

/**
 * Framework de missões cooperativas e orientadas a scripts.
 *
 * Uma missão é uma lista de passos (objetivos). Cada passo tem `start`, `update`
 * (retorna "running" | "done" | "failed") e opcionalmente um marcador e tempo limite.
 * Use `compileMissionScript` em `scriptEngine.ts` para criar missões declarativas.
 */

export type StepResult = "running" | "done" | "failed";

export interface MissionNpcDef {
  id: string;
  name: string;
  role?: string;
  zoneId: string;
  offsetX?: number;
  offsetY?: number;
  rot?: number;
  color?: string;
  appearance?: CharacterAppearance;
  greeting: DialogueLine[];
  acceptLabel?: string;
  declineLabel?: string;
}

export interface MissionContext {
  world: GameWorld;
  /** variáveis da missão (ids de entidades criadas etc.) */
  vars: Record<string, unknown>;
  missionId: string;
  stepIndex: number;
  stepTime: number;
  failReason: string | null;
  players(): Entity[];
  zone(id: string): Zone;
  npcPos(npcId: string): { x: number; y: number } | null;
  spawnVehicle(defId: string, x: number, y: number, rot: number, color?: string): Entity;
  spawnNpc(x: number, y: number, opts?: { weapons?: string[]; hp?: number; name?: string }): Entity;
  fail(reason: string): "failed";
}

export interface MissionStep {
  text: string | ((ctx: MissionContext) => string);
  timeLimit?: number;
  talkNpcId?: string;
  talkLines?: DialogueLine[];
  talkButtonLabel?: string;
  start?(ctx: MissionContext): void;
  update(ctx: MissionContext, dt: number): StepResult;
  marker?(ctx: MissionContext): { x: number; y: number } | null;
}

export interface MissionDef {
  id: string;
  title: string;
  description?: string;
  /** Quando true, só inicia via app Bicos no celular (não dispara ao pisar na zona). */
  phoneOnly?: boolean;
  /** NPC que entrega a missão via diálogo com câmera cinematográfica */
  giver?: MissionNpcDef;
  /** NPCs adicionais envolvidos nos diálogos/passos da missão */
  extraNpcs?: MissionNpcDef[];
  /** zona onde a missão é iniciada/ancorada */
  startZone: string;
  steps: MissionStep[];
  reward: { money: number; items?: { itemId: string; count: number }[] };
  /** segundos até poder repetir */
  cooldown?: number;
}

export const defineMission = (def: MissionDef) => def;

const zoneCenter = (z: Zone) => ({ x: z.x + z.w / 2, y: z.y + z.h / 2 });
const inZone = (z: Zone, x: number, y: number) => x >= z.x && y >= z.y && x < z.x + z.w && y < z.y + z.h;

/** Biblioteca de objetivos reutilizáveis. */
export const step = {
  goTo(zoneId: string, text: string, opts: { timeLimit?: number } = {}): MissionStep {
    return {
      text,
      timeLimit: opts.timeLimit,
      marker: (ctx) => zoneCenter(ctx.zone(zoneId)),
      update: (ctx) =>
        ctx.players().some((p) => !p.health?.dead && inZone(ctx.zone(zoneId), p.t.x, p.t.y)) ? "done" : "running",
    };
  },

  /** Cria um veículo perto de uma zona e espera algum jogador entrar nele. */
  getVehicle(varName: string, defId: string, nearZone: string, text: string, color = "#d4a017"): MissionStep {
    return {
      text,
      start(ctx) {
        if (!ctx.world.content.vehicles.has(defId)) {
          ctx.fail("Veículo da missão indisponível");
          return;
        }
        const z = ctx.zone(nearZone);
        const spot = nearestSpawn(ctx.world, z.x + z.w / 2, z.y + z.h / 2);
        if (!spot) {
          ctx.fail("Veículo da missão indisponível");
          return;
        }
        const v = ctx.spawnVehicle(defId, spot.x, spot.y, spot.rot, color);
        ctx.vars[varName] = v.id;
      },
      marker(ctx) {
        const v = ctx.world.get(ctx.vars[varName] as number);
        return v ? { x: v.t.x, y: v.t.y } : null;
      },
      update(ctx) {
        if (ctx.failReason) return "failed";
        const v = ctx.world.get(ctx.vars[varName] as number);
        if (!v || !v.vehicle || v.vehicle.wrecked || v.vehicle.burning > 0) return ctx.fail("O veículo foi destruído!");
        const driver = ctx.world.get(v.vehicle.seats[0]);
        return driver?.character?.playerId ? "done" : "running";
      },
    };
  },

  deliverVehicle(varName: string, zoneId: string, text: string, timeLimit?: number): MissionStep {
    return {
      text,
      timeLimit,
      marker: (ctx) => zoneCenter(ctx.zone(zoneId)),
      update(ctx) {
        const v = ctx.world.get(ctx.vars[varName] as number);
        if (!v || v.vehicle!.wrecked || v.vehicle!.burning > 0) return ctx.fail("O veículo foi destruído!");
        return inZone(ctx.zone(zoneId), v.t.x, v.t.y) && Math.abs(v.vehicle!.speed) < 4 ? "done" : "running";
      },
    };
  },

  /** Cria inimigos em uma zona e espera todos morrerem. */
  eliminate(
    varName: string,
    zoneId: string,
    count: number,
    text: string,
    opts: { weapons?: string[]; hp?: number } = {},
  ): MissionStep {
    return {
      text: (ctx) => {
        const ids = (ctx.vars[varName] as number[]) ?? [];
        const alive = ids.filter((id) => {
          const e = ctx.world.get(id);
          return e && !e.health?.dead;
        }).length;
        return `${text} (${alive} restantes)`;
      },
      start(ctx) {
        const z = ctx.zone(zoneId);
        const ids: number[] = [];
        for (let i = 0; i < count; i++) {
          const a = (i / count) * Math.PI * 2;
          const x = z.x + z.w / 2 + Math.cos(a) * Math.min(z.w, z.h) * 0.35;
          const y = z.y + z.h - 3 + Math.sin(a) * 1.5;
          ids.push(ctx.spawnNpc(x, y, opts).id);
        }
        ctx.vars[varName] = ids;
      },
      marker(ctx) {
        const ids = (ctx.vars[varName] as number[]) ?? [];
        for (const id of ids) {
          const e = ctx.world.get(id);
          if (e && !e.health?.dead) return { x: e.t.x, y: e.t.y };
        }
        return null;
      },
      update(ctx) {
        const ids = (ctx.vars[varName] as number[]) ?? [];
        return ids.every((id) => {
          const e = ctx.world.get(id);
          return !e || e.health?.dead;
        })
          ? "done"
          : "running";
      },
    };
  },

  custom(s: MissionStep): MissionStep {
    return s;
  },
};

function nearestSpawn(w: GameWorld, x: number, y: number) {
  let best = w.map.vehicleSpawns[0];
  let bd = Infinity;
  for (const s of w.map.vehicleSpawns) {
    const d = Math.hypot(s.x - x, s.y - y);
    let occupied = false;
    for (const v of w.vehicles()) {
      if (Math.hypot(v.t.x - s.x, v.t.y - s.y) < 4) {
        occupied = true;
        break;
      }
    }
    if (!occupied && d < bd) {
      bd = d;
      best = s;
    }
  }
  return best;
}

/** Sistema que inicia, executa e encerra missões (uma por vez, compartilhada pelo grupo). */
export class MissionSystem implements System {
  name = "mission";
  private missions: MissionDef[] = [];
  private cooldowns = new Map<string, number>();
  private npcEntities = new Map<string, { def: MissionNpcDef; entityId: number; missionId?: string }>();
  private npcsInitialized = false;
  private active: { def: MissionDef; stepIndex: number; ctx: MissionContext; spawned: number[] } | null = null;

  register(def: MissionDef) {
    this.missions.push(def);
    return this;
  }

  private ensureNpcs(w: GameWorld) {
    if (this.npcsInitialized) return;
    this.npcsInitialized = true;

    const defs: { def: MissionNpcDef; missionId?: string }[] = [];
    for (const m of this.missions) {
      if (m.giver) defs.push({ def: m.giver, missionId: m.id });
      if (m.extraNpcs) {
        for (const extra of m.extraNpcs) defs.push({ def: extra });
      }
    }

    for (const entry of defs) {
      const npcDef = entry.def;
      if (this.npcEntities.has(npcDef.id)) {
        const cur = this.npcEntities.get(npcDef.id)!;
        if (entry.missionId && !cur.missionId) cur.missionId = entry.missionId;
        continue;
      }
      const z = findZone(w.map, npcDef.zoneId) ?? w.map.zones[0];
      if (!z) continue;
      const x = z.x + z.w / 2 + (npcDef.offsetX ?? 0);
      const y = z.y + z.h / 2 + (npcDef.offsetY ?? 0);
      const rot = npcDef.rot ?? Math.PI * 0.5;
      const ent = w.spawnCharacter({
        x,
        y,
        rot,
        name: npcDef.name,
        color: npcDef.color ?? "#f9c80e",
        appearance: npcDef.appearance,
        weapons: [],
        hp: 500,
      });
      resolveCircleVsMap(w.map, ent.t, 0.45);
      // Fallback caso o ponto fique longe do spawn; mantém dentro de limites seguros
      ent.t.x = Math.max(TILE, Math.min(w.map.width * TILE - TILE, ent.t.x));
      ent.t.y = Math.max(TILE, Math.min(w.map.height * TILE - TILE, ent.t.y));
      ent.tags.missionNpc = npcDef.id;
      ent.tags.invulnerable = true;
      this.npcEntities.set(npcDef.id, { def: npcDef, entityId: ent.id, missionId: entry.missionId });
    }
  }

  getNpcPos(w: GameWorld, npcId: string): { x: number; y: number } | null {
    const rec = this.npcEntities.get(npcId);
    if (!rec) return null;
    const e = w.get(rec.entityId);
    if (e) return { x: e.t.x, y: e.t.y };
    const z = findZone(w.map, rec.def.zoneId);
    return z ? { x: z.x + z.w / 2 + (rec.def.offsetX ?? 0), y: z.y + z.h / 2 + (rec.def.offsetY ?? 0) } : null;
  }

  update(w: GameWorld, dt: number) {
    this.ensureNpcs(w);
    for (const [id, t] of this.cooldowns) this.cooldowns.set(id, t - dt);
    if (!this.active) {
      this.tryStart(w);
      return;
    }
    const a = this.active;
    const st = a.def.steps[a.stepIndex];
    if (!st) return this.finish(w, false, "Erro interno na missão");
    a.ctx.stepIndex = a.stepIndex;
    a.ctx.stepTime += dt;
    if (a.ctx.players().length === 0) return this.finish(w, false, "Todos saíram");
    let res: StepResult;
    try {
      res = st.update(a.ctx, dt);
    } catch (err) {
      console.error("[mission:update]", err);
      return this.finish(w, false, "Erro interno na missão");
    }
    if (st.timeLimit && a.ctx.stepTime > st.timeLimit && res === "running") res = a.ctx.fail("O tempo acabou!");
    if (res === "failed") return this.finish(w, false, a.ctx.failReason ?? "Missão falhou");
    if (res === "done") {
      a.stepIndex++;
      a.ctx.stepIndex = a.stepIndex;
      a.ctx.stepTime = 0;
      if (a.stepIndex >= a.def.steps.length) return this.finish(w, true);
      this.startStep(w);
    }
  }

  private tryStart(w: GameWorld) {
    for (const def of this.missions) {
      if (def.phoneOnly || def.giver) continue;
      if ((this.cooldowns.get(def.id) ?? 0) > 0) continue;
      const z = findZone(w.map, def.startZone);
      if (!z) continue;
      for (const p of w.players()) {
        if (!p.health?.dead && inZone(z, p.t.x, p.t.y)) return this.start(w, def, p.id);
      }
    }
  }

  /** Processa diálogo entre jogador e NPC de missão. */
  handleDialogue(
    w: GameWorld,
    playerEntityId: number | null | undefined,
    npcId: string,
    action: "accept" | "continue" | "decline",
  ): { ok: boolean; reason?: string } {
    this.ensureNpcs(w);
    const player = w.get(playerEntityId);
    if (!player?.character || player.health?.dead) return { ok: false, reason: "Jogador indisponível" };
    const rec = this.npcEntities.get(npcId);
    const npcEnt = rec ? w.get(rec.entityId) : undefined;
    if (!rec || !npcEnt) return { ok: false, reason: "NPC não encontrado" };
    if (Math.hypot(player.t.x - npcEnt.t.x, player.t.y - npcEnt.t.y) > 6.5) {
      return { ok: false, reason: "Aproxime-se do NPC para conversar" };
    }

    // Gira o NPC suavemente para encarar o jogador
    const ang = Math.atan2(player.t.y - npcEnt.t.y, player.t.x - npcEnt.t.x);
    npcEnt.t.rot = ang;
    if (npcEnt.character) npcEnt.character.aim = ang;

    if (action === "decline") return { ok: true };

    if (!this.active && action === "accept") {
      const def = this.missions.find((m) => m.giver?.id === npcId && (this.cooldowns.get(m.id) ?? 0) <= 0);
      if (!def) return { ok: false, reason: "Nenhuma missão disponível com este NPC agora" };
      this.start(w, def, player.id);
      return { ok: true };
    }

    if (this.active && action === "continue") {
      const st = this.active.def.steps[this.active.stepIndex];
      if (st?.talkNpcId === npcId) {
        this.active.ctx.vars[`__talk_${this.active.stepIndex}`] = true;
        return { ok: true };
      }
    }
    return { ok: false };
  }

  /** Inicia uma missão ou bico diretamente (ex.: via app Bicos no celular). */
  startById(w: GameWorld, missionId: string, initiatorId?: number): { ok: boolean; reason?: string } {
    if (this.active) return { ok: false, reason: "Já existe uma missão em andamento" };
    const def = this.missions.find((m) => m.id === missionId);
    if (!def) return { ok: false, reason: "Missão não encontrada" };
    const cd = this.cooldowns.get(def.id) ?? 0;
    if (cd > 0) return { ok: false, reason: `Aguarde ${Math.ceil(cd)}s para repetir este serviço` };
    this.start(w, def, initiatorId);
    return { ok: true };
  }

  /** Cancela a missão/bico ativo. */
  cancel(w: GameWorld): boolean {
    if (!this.active) return false;
    this.finish(w, false, "Missão cancelada");
    return true;
  }

  private start(w: GameWorld, def: MissionDef, initiatorId?: number) {
    this.ensureNpcs(w);
    const spawned: number[] = [];
    const ctx: MissionContext = {
      world: w,
      vars: initiatorId != null ? { initiatorId } : {},
      missionId: def.id,
      stepIndex: 0,
      stepTime: 0,
      failReason: null,
      players: () => [...w.players()],
      zone: (id) => {
        const z = findZone(w.map, id);
        if (z) return z;
        console.warn(`[mission] Zona inexistente: ${id}`);
        return w.map.zones[0] ?? { id, name: id, x: 300, y: 1000, w: 20, h: 20 };
      },
      npcPos: (npcId) => this.getNpcPos(w, npcId),
      spawnVehicle: (defId, x, y, rot, color) => {
        const v = w.spawnVehicle(defId, x, y, rot, color);
        v.tags.mission = def.id;
        spawned.push(v.id);
        return v;
      },
      spawnNpc: (x, y, opts = {}) => {
        const npc = w.spawnCharacter({
          x,
          y,
          name: opts.name ?? "Capanga",
          color: "#444444",
          weapons: opts.weapons ?? ["revolver38"],
          hp: opts.hp ?? 60,
        });
        resolveCircleVsMap(w.map, npc.t, 0.4);
        npc.ai = { kind: "hostile", targetId: null, think: 0, strafe: 1 };
        npc.tags.mission = def.id;
        spawned.push(npc.id);
        return npc;
      },
      fail(reason) {
        ctx.failReason = reason;
        return "failed";
      },
    };
    this.active = { def, stepIndex: 0, ctx, spawned };
    w.emitNet({ type: "toast", text: def.title, big: true, color: "#f9c80e" });
    this.startStep(w);
  }

  private startStep(w: GameWorld) {
    const a = this.active!;
    const st = a.def.steps[a.stepIndex];
    a.ctx.stepIndex = a.stepIndex;
    try {
      st.start?.(a.ctx);
    } catch (err) {
      console.error("[mission:startStep]", err);
      this.finish(w, false, "Erro interno na missão");
      return;
    }
    if (a.ctx.failReason) {
      this.finish(w, false, a.ctx.failReason);
      return;
    }
    try {
      w.emitNet({ type: "toast", text: typeof st.text === "string" ? st.text : st.text(a.ctx) });
    } catch (err) {
      console.error("[mission:startStep:text]", err);
    }
  }

  private finish(w: GameWorld, success: boolean, reason?: string) {
    const a = this.active!;
    this.active = null;
    this.cooldowns.set(a.def.id, a.def.cooldown ?? 30);
    if (success) {
      for (const p of w.players()) {
        const c = p.character!;
        c.money += a.def.reward.money;
        if (a.def.reward.items) {
          for (const rew of a.def.reward.items) {
            const def = CONSUMABLE_ITEMS[rew.itemId];
            if (!def) continue;
            addItemToInventory(c.inventory, getBagCapacity(c.bag), {
              id: def.id,
              kind: def.kind,
              qty: Math.max(1, rew.count),
            });
          }
        }
      }
      w.emitNet({
        type: "toast",
        text: `MISSÃO CUMPRIDA! +R$ ${a.def.reward.money} para cada um`,
        big: true,
        color: "#2ecc71",
      });
    } else {
      w.emitNet({ type: "toast", text: `MISSÃO FALHOU: ${reason}`, big: true, color: "#e74c3c" });
    }
    // remove NPCs hostis da missão; veículos ficam se alguém estiver dentro
    for (const id of a.spawned) {
      const e = w.get(id);
      if (!e) continue;
      if (e.character && (success ? e.health?.dead : true)) w.remove(id);
      else if (e.vehicle && e.vehicle.seats.every((s) => s == null)) w.remove(id);
      else delete e.tags.mission;
    }
  }

  getState(w: GameWorld): MissionState {
    this.ensureNpcs(w);

    const available = this.active
      ? []
      : this.missions
          .filter((m) => (this.cooldowns.get(m.id) ?? 0) <= 0)
          .map((m) => {
            if (m.giver) {
              const pos = this.getNpcPos(w, m.giver.id);
              if (pos) {
                return {
                  id: m.id,
                  title: m.title,
                  x: pos.x,
                  y: pos.y,
                  reward: m.reward.money,
                  description: m.description,
                  phoneOnly: m.phoneOnly,
                };
              }
            }
            const z = findZone(w.map, m.startZone);
            if (!z) return null;
            return {
              id: m.id,
              title: m.title,
              ...zoneCenter(z),
              reward: m.reward.money,
              description: m.description,
              phoneOnly: m.phoneOnly,
            };
          })
          .filter((m): m is NonNullable<typeof m> => !!m);

    const currentStep = this.active ? this.active.def.steps[this.active.stepIndex] : undefined;
    const npcs: MissionNpcState[] = [];

    for (const rec of this.npcEntities.values()) {
      const ent = w.get(rec.entityId);
      if (!ent) continue;

      const offerMission = !this.active
        ? this.missions.find((m) => m.giver?.id === rec.def.id && (this.cooldowns.get(m.id) ?? 0) <= 0)
        : undefined;
      const isStepTalk = !!this.active && currentStep?.talkNpcId === rec.def.id;

      let dialogue: MissionNpcState["dialogue"];
      if (offerMission) {
        dialogue = {
          title: offerMission.title,
          lines: rec.def.greeting,
          mode: "offer",
          acceptLabel: rec.def.acceptLabel ?? "Aceitar Missão",
          declineLabel: rec.def.declineLabel ?? "Agora não",
          reward: offerMission.reward.money,
        };
      } else if (isStepTalk && currentStep) {
        dialogue = {
          title: this.active!.def.title,
          lines: currentStep.talkLines ?? [],
          mode: "step",
          continueLabel: currentStep.talkButtonLabel ?? "Continuar",
        };
      }

      npcs.push({
        id: rec.def.id,
        entityId: rec.entityId,
        name: rec.def.name,
        role: rec.def.role,
        x: ent.t.x,
        y: ent.t.y,
        missionId: offerMission?.id ?? rec.missionId,
        hasAvailableMission: !!offerMission,
        isCurrentObjective: isStepTalk,
        dialogue,
      });
    }

    if (!this.active) return { active: null, available, npcs };
    const a = this.active;
    const st = a.def.steps[a.stepIndex];
    let stepText = "";
    let stepMarker: { x: number; y: number } | null = null;
    try {
      stepText = st ? (typeof st.text === "string" ? st.text : st.text(a.ctx)) : "";
    } catch (err) {
      console.error("[mission:getState:text]", err);
    }
    try {
      stepMarker = st?.marker?.(a.ctx) ?? null;
    } catch (err) {
      console.error("[mission:getState:marker]", err);
    }
    return {
      active: {
        id: a.def.id,
        title: a.def.title,
        text: stepText,
        step: a.stepIndex + 1,
        steps: a.def.steps.length,
        timeLeft: st?.timeLimit ? Math.max(0, st.timeLimit - a.ctx.stepTime) : null,
        marker: stepMarker,
      },
      available,
      npcs,
    };
  }
}
