import { CONSUMABLE_ITEMS, getBagCapacity } from "../content/items";
import { step, type MissionDef, type MissionNpcDef, type MissionStep } from "./mission";
import type { DialogueLine } from "../net/protocol";

export type { DialogueLine, MissionNpcDef };

export type MissionScriptStep =
  | {
      kind: "talk";
      npcId: string;
      text: string;
      lines: DialogueLine[];
      buttonLabel?: string;
      timeLimit?: number;
    }
  | {
      kind: "go_to";
      zoneId: string;
      text: string;
      timeLimit?: number;
    }
  | {
      kind: "spawn_vehicle";
      varName: string;
      defId: string;
      zoneId: string;
      color?: string;
      text: string;
    }
  | {
      kind: "deliver_vehicle";
      varName: string;
      zoneId: string;
      text: string;
      timeLimit?: number;
    }
  | {
      kind: "eliminate";
      varName: string;
      zoneId: string;
      count: number;
      weapons?: string[];
      hp?: number;
      text: string;
    }
  | {
      kind: "wait";
      seconds: number;
      zoneId?: string;
      text: string;
    }
  | {
      kind: "deliver_item";
      itemId: string;
      count: number;
      npcId?: string;
      zoneId?: string;
      text: string;
    };

export interface MissionScript {
  id: string;
  title: string;
  description: string;
  giver?: MissionNpcDef;
  extraNpcs?: MissionNpcDef[];
  phoneOnly?: boolean;
  startZone?: string;
  steps: MissionScriptStep[];
  reward: {
    money: number;
    items?: { itemId: string; count: number }[];
  };
  cooldown?: number;
}

function compileScriptStep(s: MissionScriptStep): MissionStep {
  switch (s.kind) {
    case "talk":
      return {
        text: s.text,
        timeLimit: s.timeLimit,
        talkNpcId: s.npcId,
        talkLines: s.lines,
        talkButtonLabel: s.buttonLabel,
        marker: (ctx) => ctx.npcPos(s.npcId),
        update: (ctx) => (ctx.vars[`__talk_${ctx.stepIndex}`] === true ? "done" : "running"),
      };

    case "go_to":
      return step.goTo(s.zoneId, s.text, { timeLimit: s.timeLimit });

    case "spawn_vehicle":
      return step.getVehicle(s.varName, s.defId, s.zoneId, s.text, s.color);

    case "deliver_vehicle":
      return step.deliverVehicle(s.varName, s.zoneId, s.text, s.timeLimit);

    case "eliminate":
      return step.eliminate(s.varName, s.zoneId, s.count, s.text, {
        weapons: s.weapons,
        hp: s.hp,
      });

    case "wait":
      return {
        text: (ctx) => {
          const left = Math.max(0, Math.ceil(s.seconds - ctx.stepTime));
          return `${s.text} (${left}s)`;
        },
        marker: s.zoneId
          ? (ctx) => {
              const z = ctx.zone(s.zoneId!);
              return { x: z.x + z.w / 2, y: z.y + z.h / 2 };
            }
          : undefined,
        update: (ctx) => {
          if (s.zoneId) {
            const z = ctx.zone(s.zoneId);
            const inside = ctx
              .players()
              .some((p) => !p.health?.dead && p.t.x >= z.x && p.t.y >= z.y && p.t.x < z.x + z.w && p.t.y < z.y + z.h);
            if (!inside) return "running";
          }
          return ctx.stepTime >= s.seconds ? "done" : "running";
        },
      };

    case "deliver_item":
      return {
        text: s.text,
        marker: (ctx) => {
          if (s.npcId) return ctx.npcPos(s.npcId);
          if (s.zoneId) {
            const z = ctx.zone(s.zoneId);
            return { x: z.x + z.w / 2, y: z.y + z.h / 2 };
          }
          return null;
        },
        update: (ctx) => {
          const targetPos = s.npcId
            ? ctx.npcPos(s.npcId)
            : s.zoneId
              ? (() => {
                  const z = ctx.zone(s.zoneId!);
                  return { x: z.x + z.w / 2, y: z.y + z.h / 2 };
                })()
              : null;

          const need = Math.max(1, s.count);
          for (const p of ctx.players()) {
            const c = p.character;
            if (!c || p.health?.dead) continue;
            if (targetPos && Math.hypot(p.t.x - targetPos.x, p.t.y - targetPos.y) > 6) continue;

            const total = c.inventory.reduce((acc, it) => (it.id === s.itemId ? acc + it.qty : acc), 0);
            if (total < need) continue;

            let rem = need;
            for (let i = c.inventory.length - 1; i >= 0 && rem > 0; i--) {
              const slot = c.inventory[i];
              if (slot.id !== s.itemId) continue;
              const take = Math.min(rem, slot.qty);
              slot.qty -= take;
              rem -= take;
              if (slot.qty <= 0) c.inventory.splice(i, 1);
            }
            const itemName = CONSUMABLE_ITEMS[s.itemId]?.name ?? s.itemId;
            ctx.world.emitNet({
              type: "toast",
              text: `📦 Entregou ${need}x ${itemName}`,
              color: "#2ecc71",
            });
            // Garante capacidade coerente caso inventário mude depois
            void getBagCapacity(c.bag);
            return "done";
          }
          return "running";
        },
      };
  }
}

/** Compila um script declarativo de missão em uma `MissionDef` executável pelo `MissionSystem`. */
export function compileMissionScript(script: MissionScript): MissionDef {
  return {
    id: script.id,
    title: script.title,
    description: script.description,
    giver: script.giver,
    extraNpcs: script.extraNpcs,
    phoneOnly: script.phoneOnly,
    startZone: script.startZone ?? script.giver?.zoneId ?? "praca_girassois",
    steps: script.steps.map(compileScriptStep),
    reward: script.reward,
    cooldown: script.cooldown,
  };
}

/** Atalho semântico para definir/registrar scripts de missão em TypeScript. */
export const registerMissionScript = (script: MissionScript): MissionScript => script;

/** Faz parse e validação básica de um script de missão em formato JSON. */
export function parseMissionScriptJson(json: string): MissionDef {
  const raw = JSON.parse(json) as Partial<MissionScript>;
  if (!raw || typeof raw.id !== "string" || typeof raw.title !== "string" || !Array.isArray(raw.steps) || !raw.reward) {
    throw new Error("Script de missão JSON inválido: campos obrigatórios id, title, steps e reward.");
  }
  return compileMissionScript({
    id: raw.id,
    title: raw.title,
    description: raw.description ?? "",
    giver: raw.giver,
    extraNpcs: raw.extraNpcs,
    phoneOnly: raw.phoneOnly,
    startZone: raw.startZone,
    steps: raw.steps,
    reward: raw.reward,
    cooldown: raw.cooldown,
  });
}
