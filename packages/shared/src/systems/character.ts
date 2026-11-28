import {
  addItemToInventory,
  CONSUMABLE_ITEMS,
  consumeInventoryAmmo,
  getBagCapacity,
  getInventoryAmmoCount,
  getWeaponAmmoGroup,
  type InvItemKind,
} from "../content/items";
import type { System } from "../ecs/simulation";
import type { GameWorld } from "../ecs/world";
import type { Entity, JumpKind } from "../ecs/components";
import { clamp, wrapAngle } from "../math";
import { resolveCircleVsMap, resolveCircleVsSandboxProps, vehicleCircles } from "../physics/collision";
import { T, tileAt, isSolidTile, isWallTile, findZone } from "../world/cityGen";
import { resolveInteriorCollision } from "../world/interiors";

const JUMP_GRAVITY = 19.5;
const JUMP_VEL_IDLE = 6.2;
const JUMP_VEL_WALK = 6.5;
const JUMP_VEL_RUN = 6.9;

const jumpBuffers = new WeakMap<Entity, number>();
const landCooldowns = new WeakMap<Entity, number>();

/** Entrar/sair de veículos, recarregar, trocar arma. */
export const interactionSystem: System = {
  name: "interaction",
  update(w) {
    for (const e of w.characters()) {
      const inp = e.input;
      if (!inp) continue;
      const c = e.character!;
      const actions = inp.actions;
      inp.actions = [];
      if (e.health?.dead) continue;
      for (const act of actions) {
        switch (act.a) {
          case "use":
            if (c.interiorId != null) break;
            if (c.vehicleId != null) exitVehicle(w, e);
            else tryEnterVehicle(w, e);
            break;
          case "reload": {
            const slot = c.current >= 0 ? c.weapons[c.current] : undefined;
            const wdef = slot ? w.content.weapon(slot.defId) : undefined;
            if (slot && wdef && wdef.kind !== "melee" && wdef.kind !== "molotov" && c.reloading <= 0 && slot.ammo < wdef.magazine) {
              if (!c.playerId) {
                c.reloading = wdef.reloadTime;
              } else {
                const avail = getInventoryAmmoCount(c.inventory, wdef);
                if (avail > 0) {
                  c.reloading = wdef.reloadTime;
                } else if (w.time - Number(e.tags.noAmmoToastAt ?? -99) > 2.5) {
                  e.tags.noAmmoToastAt = w.time;
                  w.emitNet({ type: "toast", text: `Sem munição de ${wdef.name} no inventário!`, color: "#e74c3c" });
                }
              }
            }
            break;
          }
          case "slot":
            if (act.i >= -1 && act.i < c.weapons.length && act.i !== c.current) { c.current = act.i; c.reloading = 0; }
            break;
          case "cycle":
            if (c.weapons.length > 0) {
              const n = c.weapons.length + 1;
              const idx = c.current + 1;
              c.current = ((idx + act.d + n) % n) - 1;
              c.reloading = 0;
            }
            break;
          case "siren": {
            const v = w.vehicleOf(e);
            if (v?.vehicle && c.seat === 0 && !v.vehicle.wrecked) {
              const def = w.content.vehicle(v.vehicle.defId);
              if (def.hasSiren) v.vehicle.siren = !v.vehicle.siren;
            }
            break;
          }
          case "jump": {
            if (c.vehicleId == null && !c.swimming) {
              jumpBuffers.set(e, 0.14);
            }
            break;
          }
        }
      }
    }
  },
};

export function tryEnterVehicle(w: GameWorld, e: Entity): boolean {
  let best: Entity | null = null;
  let bestD = 2.4;
  for (const v of w.vehicles()) {
    if (v.vehicle!.wrecked || v.vehicle!.burning > 0 || (v.vehicle!.sinking ?? 0) > 0) continue;
    const maxDist = w.content.vehicle(v.vehicle!.defId).kind === "boat" ? 4.8 : 2.4;
    for (const circle of vehicleCircles(v, w.content)) {
      const d = Math.hypot(circle.x - e.t.x, circle.y - e.t.y) - circle.r;
      if (d < Math.min(bestD, maxDist) || (best == null && d < maxDist)) {
        bestD = d;
        best = v;
      }
    }
  }
  if (!best) return false;
  const seats = best.vehicle!.seats;
  let seat = -1;
  if (seats[0] == null) seat = 0;
  else {
    const driver = w.get(seats[0]);
    // roubo de veículo: NPC é arrancado do volante
    if (driver && !driver.character?.playerId) {
      exitVehicle(w, driver);
      seat = 0;
    } else seat = seats.findIndex((s, i) => i > 0 && s == null);
  }
  if (seat < 0) return false;
  seats[seat] = e.id;
  e.character!.vehicleId = best.id;
  e.character!.seat = seat;
  e.character!.reloading = 0;
  e.character!.swimming = false;
  e.character!.airY = 0;
  e.character!.airVelY = 0;
  e.character!.jumpKind = undefined;
  jumpBuffers.delete(e);
  w.events.emit("vehicleEntered", { characterId: e.id, vehicleId: best.id, seat });
  return true;
}

export function exitVehicle(w: GameWorld, e: Entity) {
  const c = e.character!;
  const v = w.get(c.vehicleId);
  c.vehicleId = null;
  const seat = c.seat;
  c.seat = -1;
  if (!v?.vehicle) return;
  if (v.vehicle.seats[seat] === e.id) v.vehicle.seats[seat] = null;
  const def = w.content.vehicle(v.vehicle.defId);
  if (def.kind === "boat") {
    let landed = false;
    // Se atracado bem perto do píer/praia, desembarca em terra firme
    for (let rad = 2.2; rad <= 4.6 && !landed; rad += 1.2) {
      for (let k = 0; k < 16; k++) {
        const ang = (k / 16) * Math.PI * 2;
        const cx = v.t.x + Math.cos(ang) * rad;
        const cy = v.t.y + Math.sin(ang) * rad;
        if (!isSolidTile(tileAt(w.map, cx, cy))) {
          e.t.x = cx;
          e.t.y = cy;
          landed = true;
          break;
        }
      }
    }
    // Em mar aberto / rio, pula direto na água ao lado da lancha para nadar
    if (!landed) {
      const swimRad = def.width / 2 + 0.9;
      for (let k = 0; k < 16; k++) {
        const ang = v.t.rot + Math.PI / 2 + (k / 16) * Math.PI * 2;
        const cx = v.t.x + Math.cos(ang) * swimRad;
        const cy = v.t.y + Math.sin(ang) * swimRad;
        if (!isWallTile(tileAt(w.map, cx, cy))) {
          e.t.x = cx;
          e.t.y = cy;
          landed = true;
          break;
        }
      }
    }
    if (!landed) {
      const orla = findZone(w.map, "orla_graciosa");
      const fb = orla ? { x: orla.x + orla.w / 2, y: orla.y + orla.h / 2 } : w.map.playerSpawns[0];
      e.t.x = fb.x;
      e.t.y = fb.y;
    }
  } else {
    const side = seat % 2 === 0 ? -1 : 1; // motorista sai pela esquerda
    const candidates = [side, -side];
    for (const s of candidates) {
      const a = v.t.rot + (s * Math.PI) / 2;
      const d = def.width / 2 + 0.7;
      const x = v.t.x + Math.cos(a) * d, y = v.t.y + Math.sin(a) * d;
      if (!isWallTile(tileAt(w.map, x, y))) { e.t.x = x; e.t.y = y; break; }
      // fallback: atrás do veículo
      e.t.x = v.t.x - Math.cos(v.t.rot) * (def.length / 2 + 0.7);
      e.t.y = v.t.y - Math.sin(v.t.rot) * (def.length / 2 + 0.7);
    }
  }
  resolveCircleVsMap(w.map, e.t, 0.4, true);
  c.swimming = tileAt(w.map, e.t.x, e.t.y) === T.Water;
  e.vel.x = v.vel.x * 0.3;
  e.vel.y = v.vel.y * 0.3;
  w.events.emit("vehicleExited", { characterId: e.id, vehicleId: v.id });
}

/** Movimento a pé, cronômetros de arma, passageiros acompanham o veículo. */
export const characterSystem: System = {
  name: "character",
  update(w, dt) {
    for (const e of w.characters()) {
      const c = e.character!;
      const inp = e.input!;
      c.cooldown = Math.max(0, c.cooldown - dt);
      if (c.reloading > 0) {
        c.reloading -= dt;
        if (c.reloading <= 0) {
          c.reloading = 0;
          const slot = c.weapons[c.current];
          if (slot) {
            const wdef = w.content.weapon(slot.defId);
            if (!c.playerId) {
              slot.ammo = wdef.magazine;
            } else {
              const need = Math.max(0, wdef.magazine - slot.ammo);
              if (need > 0) {
                const { loaded } = consumeInventoryAmmo(c.inventory, wdef, need);
                if (loaded > 0) {
                  slot.ammo = Math.min(wdef.magazine, slot.ammo + loaded);
                } else if (w.time - Number(e.tags.noAmmoToastAt ?? -99) > 2.5) {
                  e.tags.noAmmoToastAt = w.time;
                  w.emitNet({ type: "toast", text: `Sem munição de ${wdef.name} no inventário!`, color: "#e74c3c" });
                }
              }
            }
          }
        }
      }
      if (e.health?.dead) {
        e.vel.x = e.vel.y = 0;
        c.moving = false;
        c.running = false;
        c.aiming = false;
        c.airY = 0;
        c.airVelY = 0;
        c.jumpKind = undefined;
        c.aimPitch = undefined;
        jumpBuffers.delete(e);
        continue;
      }

      const v = w.vehicleOf(e);
      if (v) {
        e.t.x = v.t.x; e.t.y = v.t.y; e.t.rot = v.t.rot;
        e.vel.x = v.vel.x; e.vel.y = v.vel.y;
        c.moving = false;
        c.running = false;
        c.swimming = false;
        c.airY = 0;
        c.airVelY = 0;
        c.jumpKind = undefined;
        jumpBuffers.delete(e);
        c.aiming = inp.aiming || inp.fire;
        c.aim = c.aiming ? wrapAngle(inp.aim) : wrapAngle(v.t.rot);
        c.aimPitch =
          inp.aimPitch !== undefined && Number.isFinite(inp.aimPitch)
            ? clamp(inp.aimPitch, -1.15, 1.15)
            : undefined;
        continue;
      }
      const prevJumpBuf = jumpBuffers.get(e) ?? 0;
      if (prevJumpBuf > 0) {
        const nextBuf = prevJumpBuf - dt;
        if (nextBuf > 0) jumpBuffers.set(e, nextBuf);
        else jumpBuffers.delete(e);
      }
      const prevLandCd = landCooldowns.get(e) ?? 0;
      if (prevLandCd > 0) {
        const nextCd = prevLandCd - dt;
        if (nextCd > 0) landCooldowns.set(e, nextCd);
        else landCooldowns.delete(e);
      }

      const inWaterBefore = c.interiorId == null && tileAt(w.map, e.t.x, e.t.y) === T.Water;
      const allowWater = !!c.playerId || inWaterBefore;
      let dx: number;
      let dy: number;
      if (inp.moveX !== undefined && inp.moveY !== undefined) {
        dx = inp.moveX;
        dy = inp.moveY;
      } else {
        dx = (inp.right ? 1 : 0) - (inp.left ? 1 : 0);
        dy = (inp.down ? 1 : 0) - (inp.up ? 1 : 0);
      }
      const len = Math.hypot(dx, dy);
      const def = w.content.character(c.defId);
      if (len > 0) { dx /= len; dy /= len; }
      const isMoving = len > 0;
      const isRunning = isMoving && inp.run;
      c.aiming = inWaterBefore ? false : inp.aiming;
      const firingWeapon = !inWaterBefore && inp.fire && c.current >= 0;
      if (c.aiming || firingWeapon) {
        c.aim = wrapAngle(inp.aim);
      } else if (isMoving) {
        c.aim = wrapAngle(Math.atan2(dy, dx));
      }
      c.aimPitch =
        inp.aimPitch !== undefined && Number.isFinite(inp.aimPitch)
          ? clamp(inp.aimPitch, -1.15, 1.15)
          : undefined;

      const isGrounded = (c.airY ?? 0) <= 0.001 && (c.airVelY ?? 0) <= 0;
      if (!inWaterBefore && isGrounded && (jumpBuffers.get(e) ?? 0) > 0 && (landCooldowns.get(e) ?? 0) <= 0) {
        jumpBuffers.delete(e);
        const horizSpd = Math.hypot(e.vel.x, e.vel.y);
        const kind: JumpKind =
          isRunning || horizSpd > def.speed * 1.18
            ? "run"
            : isMoving || horizSpd > 1.2
              ? "walk"
              : "idle";
        c.jumpKind = kind;
        c.airVelY = kind === "run" ? JUMP_VEL_RUN : kind === "walk" ? JUMP_VEL_WALK : JUMP_VEL_IDLE;
        c.airY = 0.02;
        if (kind === "run" && len > 0) {
          e.vel.x += dx * 1.15;
          e.vel.y += dy * 1.15;
        }
      }

      const airborne = (c.airY ?? 0) > 0.01 || (c.airVelY ?? 0) > 0;
      const baseSwim = isRunning ? def.speed * 0.92 : def.speed * 0.58;
      const targetSpeed = inWaterBefore
        ? baseSwim
        : isRunning
          ? (def.sprintSpeed ?? def.speed * 1.55)
          : def.speed;
      // aceleração suave (mais gradual dentro d'água ou no ar)
      const k = Math.min(1, dt * (inWaterBefore ? 7.5 : airborne ? 3.8 : 14));
      e.vel.x += (dx * targetSpeed - e.vel.x) * k;
      e.vel.y += (dy * targetSpeed - e.vel.y) * k;
      e.t.x += e.vel.x * dt;
      e.t.y += e.vel.y * dt;

      if ((c.airY ?? 0) > 0 || (c.airVelY ?? 0) > 0) {
        c.airVelY = (c.airVelY ?? 0) - JUMP_GRAVITY * dt;
        c.airY = (c.airY ?? 0) + c.airVelY * dt;
        if (c.airY <= 0) {
          c.airY = 0;
          c.airVelY = 0;
          landCooldowns.set(e, 0.08);
        }
      }

      if (c.interiorId != null) {
        if (!e.tags.shopClerk) {
          resolveInteriorCollision(c.interiorId, e.t, def.radius);
        }
      } else {
        resolveCircleVsMap(w.map, e.t, def.radius, allowWater);
        resolveCircleVsSandboxProps(w.props(), e.t, def.radius, c.airY ?? 0);
      }
      e.t.rot = c.aim;
      c.moving = isMoving;
      c.running = isRunning;
      c.swimming = c.interiorId == null && tileAt(w.map, e.t.x, e.t.y) === T.Water;
      if (c.swimming) {
        c.airY = 0;
        c.airVelY = 0;
        c.jumpKind = undefined;
      }
    }

    // Coleta e expiração de drops de loot no chão
    for (const ent of [...w.entities.values()]) {
      if (ent.kind !== "prop" || !ent.tags.loot) continue;
      if (w.time >= Number(ent.tags.expireAt ?? 0)) {
        w.remove(ent.id);
        continue;
      }
      for (const p of w.players()) {
        if (!p.character || p.health?.dead || p.character.vehicleId != null) continue;
        if (Math.hypot(p.t.x - ent.t.x, p.t.y - ent.t.y) > 1.35) continue;
        const itemId = String(ent.tags.itemId ?? "");
        const itemKind = String(ent.tags.itemKind ?? "");
        const qty = Number(ent.tags.qty ?? 1);
        if (itemKind === "money") {
          p.character.money += qty;
          w.emitNet({ type: "toast", text: `💵 +R$ ${qty} coletado!`, color: "#2ecc71" });
          w.remove(ent.id);
          break;
        }
        const ok = addItemToInventory(p.character.inventory, getBagCapacity(p.character.bag), {
          id: itemId,
          kind: itemKind as InvItemKind,
          qty,
        });
        if (ok) {
          const def = CONSUMABLE_ITEMS[itemId];
          w.emitNet({ type: "toast", text: `${def?.icon ?? "📦"} Coletou ${def?.name ?? itemId}!`, color: "#60a5fa" });
          w.remove(ent.id);
          break;
        }
      }
    }
  },
};
