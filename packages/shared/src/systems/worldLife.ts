import { randomAppearance } from "../content/appearance";
import type { Entity } from "../ecs/components";
import type { System } from "../ecs/simulation";
import type { GameWorld } from "../ecs/world";
import { clamp, wrapAngle } from "../math";
import { raycastMap, resolveCircleVsMap } from "../physics/collision";
import { SHOP_CLERK_DEFS } from "../world/interiors";
import { computeLeadAim, steerFootAroundObstacles } from "./aiHelpers";
import { exitVehicle } from "./character";

export const MAX_ALLIES_PER_PLAYER = 2;

export function countAlliesOf(w: GameWorld, ownerId: number): number {
  let n = 0;
  for (const e of w.characters()) {
    if (e.ai?.kind === "ally" && e.ai.ownerId === ownerId && !e.health?.dead) n++;
  }
  return n;
}

export function spawnAllyForPlayer(w: GameWorld, owner: Entity): Entity | null {
  if (!owner.character || owner.health?.dead) return null;
  if (countAlliesOf(w, owner.id) >= MAX_ALLIES_PER_PLAYER) return null;

  const ang = w.rng.next() * Math.PI * 2;
  const sx = owner.t.x + Math.cos(ang) * 2.2;
  const sy = owner.t.y + Math.sin(ang) * 2.2;
  const ally = w.spawnCharacter({
    x: sx,
    y: sy,
    rot: owner.t.rot,
    name: "Capanga Aliado",
    color: owner.character.color,
    appearance: randomAppearance(w.rng),
    weapons: ["ak47"],
    hp: 110,
  });
  resolveCircleVsMap(w.map, ally.t, 0.4);
  ally.character!.armor = 50;
  ally.ai = {
    kind: "ally",
    ownerId: owner.id,
    targetId: null,
    think: 0,
    strafe: w.rng.chance(0.5) ? 1 : -1,
  };
  return ally;
}

/** Sistema de aliados recrutáveis: seguem o dono, entram no carro e cobrem contra inimigos. */
export function createAllySystem(): System {
  return {
    name: "ally",
    update(w, dt) {
      for (const ally of [...w.characters()]) {
        const ai = ally.ai;
        if (!ai || ai.kind !== "ally") continue;
        if (ally.health?.dead) continue;

        const c = ally.character!;
        const inp = ally.input!;
        const owner = w.get(ai.ownerId);
        if (!owner?.character) {
          if (c.vehicleId != null) exitVehicle(w, ally);
          w.remove(ally.id);
          continue;
        }

        inp.up = inp.down = inp.left = inp.right = false;
        inp.fire = inp.aiming = inp.run = inp.handbrake = inp.horn = false;

        const slot = c.current >= 0 ? c.weapons[c.current] : undefined;
        if (slot && slot.ammo === 0 && c.reloading <= 0) {
          inp.actions.push({ a: "reload" });
        }

        // Sincroniza embarque/desembarque com o veículo do dono
        const ownerVehId = owner.character.vehicleId;
        if (ownerVehId != null && c.vehicleId == null) {
          const veh = w.get(ownerVehId);
          if (veh?.vehicle && !veh.vehicle.wrecked && Math.hypot(veh.t.x - ally.t.x, veh.t.y - ally.t.y) < 14) {
            for (let s = 1; s < veh.vehicle.seats.length; s++) {
              if (veh.vehicle.seats[s] == null) {
                veh.vehicle.seats[s] = ally.id;
                c.vehicleId = veh.id;
                c.seat = s;
                ally.t.x = veh.t.x;
                ally.t.y = veh.t.y;
                break;
              }
            }
          }
        } else if (ownerVehId == null && c.vehicleId != null) {
          exitVehicle(w, ally);
        } else if (c.vehicleId != null) {
          const curVeh = w.get(c.vehicleId);
          if (!curVeh?.vehicle || curVeh.vehicle.wrecked || (ownerVehId != null && curVeh.id !== ownerVehId)) {
            exitVehicle(w, ally);
          }
        }

        // Busca ameaça hostil ou policial mais próxima em até 24m
        ai.think -= dt;
        let target: Entity | null = w.get(ai.targetId) ?? null;
        if (!target || target.health?.dead) target = null;
        if (!target || ai.think <= 0) {
          ai.think = 0.45 + w.rng.next() * 0.25;
          let best: Entity | null = null;
          let bestDist = 24;
          for (const cand of w.characters()) {
            if (cand.health?.dead) continue;
            if (cand.ai?.kind !== "hostile" && cand.ai?.kind !== "police") continue;
            const d = Math.hypot(cand.t.x - ally.t.x, cand.t.y - ally.t.y);
            if (d >= bestDist) continue;
            if (raycastMap(w.map, ally.t.x, ally.t.y, (cand.t.x - ally.t.x) / Math.max(0.01, d), (cand.t.y - ally.t.y) / Math.max(0.01, d), d) >= d - 0.6) {
              bestDist = d;
              best = cand;
            }
          }
          target = best;
          ai.targetId = best?.id ?? null;
          if (w.rng.chance(0.25)) ai.strafe = -ai.strafe;
        }

        if (target) {
          const dx = target.t.x - ally.t.x;
          const dy = target.t.y - ally.t.y;
          const dist = Math.hypot(dx, dy);
          const clear = dist > 0.05 && raycastMap(w.map, ally.t.x, ally.t.y, dx / dist, dy / dist, dist) >= dist - 0.6;
          if (clear && dist < 24) {
            inp.aim = computeLeadAim(ally, target);
            inp.aiming = true;
            inp.fire = (slot?.ammo ?? 0) > 0 && Math.floor(w.time * 4 + ally.id) % 2 === 0;
          }
        }

        // Movimentação a pé seguindo o dono
        if (c.vehicleId == null) {
          const ox = owner.t.x - ally.t.x;
          const oy = owner.t.y - ally.t.y;
          const od = Math.hypot(ox, oy);
          if (od > 38) {
            const ang = Math.atan2(oy, ox);
            ally.t.x = owner.t.x - Math.cos(ang) * 2.5;
            ally.t.y = owner.t.y - Math.sin(ang) * 2.5;
            resolveCircleVsMap(w.map, ally.t, 0.4);
          } else if (od > 4.0) {
            const nav = steerFootAroundObstacles(w, ally, Math.atan2(oy, ox), 4.2);
            inp.run = od > 9.0;
            inp.right = nav.mx > 0.25;
            inp.left = nav.mx < -0.25;
            inp.down = nav.my > 0.25;
            inp.up = nav.my < -0.25;
          }
        }
      }
    },
  };
}

/** Spawna e mantém os NPCs reais de balconistas atrás do balcão de cada loja. */
export function createShopClerkSystem(): System {
  return {
    name: "shop_clerks",
    init(w) {
      for (const def of SHOP_CLERK_DEFS) {
        const ent = w.spawnCharacter({
          x: def.x,
          y: def.y,
          rot: def.rot,
          name: def.name,
          color: def.color,
          appearance: def.appearance,
          weapons: [],
          hp: 999,
        });
        ent.character!.interiorId = def.interiorId;
        ent.character!.armor = def.armor ?? 0;
        ent.tags.shopClerk = def.interiorId;
        ent.tags.invulnerable = true;
        ent.tags.clerkHomeX = def.x;
        ent.tags.clerkHomeY = def.y;
        ent.tags.clerkBaseRot = def.rot;
      }
    },
    update(w, dt) {
      for (const e of w.characters()) {
        if (!e.tags.shopClerk) continue;
        const c = e.character!;
        const homeX = Number(e.tags.clerkHomeX ?? 0);
        const homeY = Number(e.tags.clerkHomeY ?? -3.75);
        const baseRot = Number(e.tags.clerkBaseRot ?? Math.PI / 2);

        e.t.x = homeX;
        e.t.y = homeY;
        e.vel.x = 0;
        e.vel.y = 0;
        c.moving = false;
        c.running = false;
        c.aiming = false;

        let nearest: Entity | null = null;
        let bestDist = Infinity;
        for (const p of w.players()) {
          if (p.health?.dead || p.character?.interiorId !== c.interiorId) continue;
          const d = Math.hypot(p.t.x - e.t.x, p.t.y - e.t.y);
          if (d < bestDist) {
            bestDist = d;
            nearest = p;
          }
        }

        const targetRot = nearest
          ? wrapAngle(
              baseRot +
                clamp(wrapAngle(Math.atan2(nearest.t.y - e.t.y, nearest.t.x - e.t.x) - baseRot), -1.05, 1.05),
            )
          : baseRot;
        c.aim = wrapAngle(c.aim + wrapAngle(targetRot - c.aim) * Math.min(1, dt * 6));
        e.t.rot = c.aim;
      }
    },
  };
}
