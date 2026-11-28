import { getInventoryAmmoCount } from "../content/items";
import type { System } from "../ecs/simulation";
import type { GameWorld } from "../ecs/world";
import type { Entity } from "../ecs/components";
import { clamp, rayCircle, rayCylinder3D, wrapAngle } from "../math";
import { raycastMap, raycastWorld3D, resolveCircleVsMap, vehicleCircles } from "../physics/collision";
import { elevationAt, hasMetalObstacleNear, obstaclesNear } from "../world/cityGen";
import { computeLeadAim, steerFootAroundObstacles } from "./aiHelpers";
import { exitVehicle } from "./character";

interface FireZone {
  x: number;
  y: number;
  radius: number;
  life: number;
  ownerId: number | null;
  tickCd: number;
}

const fireZonesByWorld = new WeakMap<GameWorld, FireZone[]>();

function getFireZones(w: GameWorld): FireZone[] {
  let list = fireZonesByWorld.get(w);
  if (!list) {
    list = [];
    fireZonesByWorld.set(w, list);
  }
  return list;
}

/** Zonas de fogo contínuo criadas por Coquetéis Molotov. */
export function createFireZoneSystem(): System {
  return {
    name: "fireZones",
    init(w) {
      fireZonesByWorld.set(w, []);
    },
    update(w, dt) {
      const zones = getFireZones(w);
      if (zones.length === 0) return;
      for (let i = zones.length - 1; i >= 0; i--) {
        const z = zones[i];
        z.life -= dt;
        if (z.life <= 0) {
          zones.splice(i, 1);
          continue;
        }
        z.tickCd -= dt;
        if (z.tickCd > 0) continue;
        z.tickCd = 0.25;
        const r2 = z.radius * z.radius;
        for (const e of w.entities.values()) {
          if (!e.health || e.health.dead) continue;
          if (e.character && e.character.vehicleId != null) continue;
          const dx = e.t.x - z.x;
          const dy = e.t.y - z.y;
          if (Math.abs(dx) > z.radius || Math.abs(dy) > z.radius) continue;
          if (dx * dx + dy * dy <= r2) {
            w.damage(e.id, e.vehicle ? 10 : 6, z.ownerId, "fire");
          }
        }
      }
    },
  };
}

/** Colisões dinâmicas: carro x carro, carro x pedestre (atropelamento), pessoa x pessoa. */
export function createCollisionSystem(): System {
  const hitCooldown = new Map<number, number>();
  return {
    name: "collision",
    update(w, dt) {
      for (const [id, t] of hitCooldown) {
        if (t - dt <= 0) hitCooldown.delete(id);
        else hitCooldown.set(id, t - dt);
      }
      const vehicles = [...w.vehicles()];
      const onFoot = [...w.characters()].filter((c) => c.character!.vehicleId == null && !c.health?.dead);
      const circles = new Map(vehicles.map((v) => [v.id, vehicleCircles(v, w.content)]));

      // carro x carro (resolve apenas o par de círculos de maior penetração para evitar trepidação dupla)
      const syncSeats = (veh: Entity) => {
        for (const sid of veh.vehicle!.seats) {
          const occ = w.get(sid);
          if (!occ) continue;
          occ.t.x = veh.t.x;
          occ.t.y = veh.t.y;
          occ.vel.x = veh.vel.x;
          occ.vel.y = veh.vel.y;
        }
      };

      for (let i = 0; i < vehicles.length; i++)
        for (let j = i + 1; j < vehicles.length; j++) {
          const a = vehicles[i], b = vehicles[j];
          if (
            a.vehicle!.towedVehicleId === b.id ||
            b.vehicle!.towedVehicleId === a.id ||
            a.vehicle!.forkCargoId === b.id ||
            b.vehicle!.forkCargoId === a.id
          ) {
            continue;
          }
          if (Math.abs(a.t.x - b.t.x) > 7 || Math.abs(a.t.y - b.t.y) > 7) continue;
          const circlesA = circles.get(a.id)!;
          const circlesB = circles.get(b.id)!;
          let bestOverlap = 0;
          let bestNx = 0;
          let bestNy = 0;
          let hitX = 0;
          let hitY = 0;
          for (const ca of circlesA)
            for (const cb of circlesB) {
              const dx = cb.x - ca.x, dy = cb.y - ca.y;
              const d = Math.hypot(dx, dy);
              const overlap = ca.r + cb.r - d;
              if (overlap > bestOverlap && d >= 1e-5) {
                bestOverlap = overlap;
                bestNx = dx / d;
                bestNy = dy / d;
                hitX = (ca.x + cb.x) / 2;
                hitY = (ca.y + cb.y) / 2;
              }
            }
          if (bestOverlap <= 0) continue;

          const ma = w.content.vehicle(a.vehicle!.defId).mass;
          const mb = w.content.vehicle(b.vehicle!.defId).mass;
          const ia = 1 / ma, ib = 1 / mb;
          const sum = ia + ib;
          const pushAx = bestNx * bestOverlap * (ia / sum);
          const pushAy = bestNy * bestOverlap * (ia / sum);
          const pushBx = bestNx * bestOverlap * (ib / sum);
          const pushBy = bestNy * bestOverlap * (ib / sum);

          a.t.x -= pushAx; a.t.y -= pushAy;
          b.t.x += pushBx; b.t.y += pushBy;
          for (const c of circlesA) { c.x -= pushAx; c.y -= pushAy; }
          for (const c of circlesB) { c.x += pushBx; c.y += pushBy; }

          const rv = (b.vel.x - a.vel.x) * bestNx + (b.vel.y - a.vel.y) * bestNy;
          if (rv < 0) {
            const jImp = (-(1 + 0.25) * rv) / sum;
            a.vel.x -= bestNx * jImp * ia; a.vel.y -= bestNy * jImp * ia;
            b.vel.x += bestNx * jImp * ib; b.vel.y += bestNy * jImp * ib;
            const impact = -rv;
            if (impact > 7.5) {
              const dmg = (impact - 7.5) * 2;
              w.damage(a.id, dmg * (mb / (ma + mb)) * 2, b.vehicle!.seats[0], "crash");
              w.damage(b.id, dmg * (ma / (ma + mb)) * 2, a.vehicle!.seats[0], "crash");
              w.emitNet({ type: "crash", x: hitX, y: hitY, force: impact });
            }
          }
          a.vehicle!.speed = a.vel.x * Math.cos(a.t.rot) + a.vel.y * Math.sin(a.t.rot);
          b.vehicle!.speed = b.vel.x * Math.cos(b.t.rot) + b.vel.y * Math.sin(b.t.rot);
          syncSeats(a);
          syncSeats(b);
        }

      // carro x pedestre
      for (const p of onFoot) {
        if (p.character!.interiorId != null) continue;
        const r = w.content.character(p.character!.defId).radius;
        for (const v of vehicles) {
          if (Math.abs(v.t.x - p.t.x) > 5 || Math.abs(v.t.y - p.t.y) > 5) continue;
          for (const c of circles.get(v.id)!) {
            const dx = p.t.x - c.x, dy = p.t.y - c.y;
            const d = Math.hypot(dx, dy);
            const overlap = r + c.r - d;
            if (overlap <= 0) continue;
            const nx = d > 1e-5 ? dx / d : 1, ny = d > 1e-5 ? dy / d : 0;
            p.t.x += nx * overlap; p.t.y += ny * overlap;
            const speed = Math.hypot(v.vel.x, v.vel.y);
            if (speed > 4.5 && !hitCooldown.has(p.id)) {
              hitCooldown.set(p.id, 0.6);
              w.damage(p.id, speed * 4.5, v.vehicle!.seats[0], "vehicle");
              p.vel.x = v.vel.x * 0.8 + nx * 3;
              p.vel.y = v.vel.y * 0.8 + ny * 3;
              w.emitNet({ type: "impact", x: p.t.x, y: p.t.y, blood: true });
              v.vel.x *= 0.9; v.vel.y *= 0.9;
            }
            resolveCircleVsMap(w.map, p.t, r);
          }
        }
      }

      // pessoa x pessoa
      for (let i = 0; i < onFoot.length; i++)
        for (let j = i + 1; j < onFoot.length; j++) {
          const a = onFoot[i], b = onFoot[j];
          if ((a.character!.interiorId ?? null) !== (b.character!.interiorId ?? null)) continue;
          const clerkA = !!a.tags.shopClerk;
          const clerkB = !!b.tags.shopClerk;
          if (clerkA && clerkB) continue;
          const dx = b.t.x - a.t.x, dy = b.t.y - a.t.y;
          const d = Math.hypot(dx, dy);
          const overlap = 0.8 - d;
          if (overlap <= 0 || d < 1e-5) continue;
          const nx = dx / d, ny = dy / d;
          if (clerkA) {
            b.t.x += nx * overlap; b.t.y += ny * overlap;
          } else if (clerkB) {
            a.t.x -= nx * overlap; a.t.y -= ny * overlap;
          } else {
            a.t.x -= nx * overlap / 2; a.t.y -= ny * overlap / 2;
            b.t.x += nx * overlap / 2; b.t.y += ny * overlap / 2;
          }
        }
    },
  };
}

/** Tiro hitscan, drive-by em veículos, armas brancas (facão) e molotov incendiário. */
export const weaponSystem: System = {
  name: "weapon",
  update(w) {
    for (const e of w.characters()) {
      const c = e.character!;
      const inp = e.input!;
      const fire = inp.fire;
      const pressed = fire && !c.prevFire;
      c.prevFire = fire;
      if (e.health?.dead || !fire || c.interiorId != null || c.swimming) continue;

      const slot = c.current >= 0 ? c.weapons[c.current] : undefined;
      if (!slot) continue;
      const def = w.content.weapon(slot.defId);
      const wKind = def.kind ?? "gun";
      const ownVehicle = c.vehicleId;
      if (ownVehicle != null && wKind === "melee") {
        const vEnt = w.get(ownVehicle);
        if (vEnt?.vehicle && w.content.vehicle(vEnt.vehicle.defId).kind === "car") continue;
      }

      if (!def.automatic && !pressed) continue;
      if (c.cooldown > 0 || c.reloading > 0) continue;

      // Ataque corpo a corpo (Facão): arco frontal sem consumir munição
      if (wKind === "melee") {
        c.cooldown = 1 / def.fireRate;
        w.events.emit("shot", { shooterId: e.id, weaponId: def.id });
        w.emitNet({ type: "slash", x: e.t.x, y: e.t.y, angle: c.aim, shooterId: e.id });

        let hitAny = false;
        for (const o of w.entities.values()) {
          if (o.id === e.id || o.id === ownVehicle || !o.health || o.health.dead) continue;
          if (o.character && o.character.vehicleId != null && o.character.vehicleId === ownVehicle) continue;
          if (o.character && o.character.vehicleId != null) continue;
          const dx = o.t.x - e.t.x;
          const dy = o.t.y - e.t.y;
          const maxR = def.range + (o.vehicle ? 1.1 : 0.4);
          const dist = Math.hypot(dx, dy);
          if (dist > maxR) continue;
          const diff = Math.abs(wrapAngle(Math.atan2(dy, dx) - c.aim));
          if (diff > 1.05 && dist > 0.9) continue;
          const ok = w.damage(o.id, o.vehicle ? def.damage * 0.65 : def.damage, e.id, "melee", def.id);
          if (ok) {
            hitAny = true;
            w.emitNet({
              type: "impact",
              x: o.t.x,
              y: o.t.y,
              blood: !!o.character,
              metal: !!o.vehicle,
            });
          }
        }
        if (!hitAny) {
          const hx = e.t.x + Math.cos(c.aim) * Math.min(1.6, def.range * 0.7);
          const hy = e.t.y + Math.sin(c.aim) * Math.min(1.6, def.range * 0.7);
          const obs = obstaclesNear(w.map, hx, hy, 0.5);
          if (obs.length > 0) {
            w.emitNet({ type: "impact", x: hx, y: hy, blood: false, metal: obs.some((o) => o.kind === "pole" || o.kind === "prop") });
          }
        }
        continue;
      }

      if (slot.ammo <= 0) {
        if (!c.playerId) {
          c.reloading = def.reloadTime;
        } else if (def.kind !== "molotov" && getInventoryAmmoCount(c.inventory, def) > 0) {
          c.reloading = def.reloadTime;
        } else if (w.time - Number(e.tags.noAmmoToastAt ?? -99) > 2.5) {
          e.tags.noAmmoToastAt = w.time;
          w.emitNet({
            type: "toast",
            text:
              def.kind === "molotov"
                ? "Sem Molotovs! Reponha na Banca Tática."
                : `Sem munição de ${def.name} no inventário!`,
            color: "#e74c3c",
          });
        }
        continue;
      }
      slot.ammo--;
      c.cooldown = 1 / def.fireRate;
      w.events.emit("shot", { shooterId: e.id, weaponId: def.id });

      const launchOff = ownVehicle != null ? 1.25 : 0.6;
      const ox = e.t.x + Math.cos(c.aim) * launchOff;
      const oy = e.t.y + Math.sin(c.aim) * launchOff;
      const use3dPitch = c.aimPitch !== undefined && Number.isFinite(c.aimPitch);
      const shooterGround = c.interiorId != null ? 0 : elevationAt(w.map, e.t.x, e.t.y);
      let oh = shooterGround + (c.airY ?? 0) + 1.15;
      if (ownVehicle != null) {
        const vEnt = w.get(ownVehicle);
        if (vEnt?.vehicle) {
          const vDef = w.content.vehicle(vEnt.vehicle.defId);
          const vGround = vDef.kind === "boat" ? 0.03 : shooterGround;
          oh = vGround + (vEnt.vehicle.airY ?? 0) + vDef.height * 0.65;
        }
      }

      // Arremesso de Coquetel Molotov
      if (wKind === "molotov") {
        let hx: number;
        let hy: number;
        let h0: number | undefined;
        let h1: number | undefined;
        if (use3dPitch) {
          const pitch = clamp(c.aimPitch!, -1.15, 1.15);
          const cosP = Math.cos(pitch);
          const ox3 = e.t.x + Math.cos(c.aim) * cosP * launchOff;
          const oy3 = e.t.y + Math.sin(c.aim) * cosP * launchOff;
          const oz3 = oh + Math.sin(pitch) * launchOff;
          h0 = oz3;
          const throwSpd = 16;
          const vx3 = Math.cos(c.aim) * cosP * throwSpd;
          const vy3 = Math.sin(c.aim) * cosP * throwSpd;
          let vh3 = Math.sin(pitch) * throwSpd + 2.6;
          const grav = 13.5;
          let px = ox3;
          let py = oy3;
          let ph = oz3;
          const dtStep = 0.035;
          for (let t = 0; t < 2.2; t += dtStep) {
            const nx = px + vx3 * dtStep;
            const ny = py + vy3 * dtStep;
            const nh = ph + vh3 * dtStep - 0.5 * grav * dtStep * dtStep;
            vh3 -= grav * dtStep;
            const segX = nx - px;
            const segY = ny - py;
            const segH = nh - ph;
            const segLen = Math.hypot(segX, segY, segH);
            if (segLen > 1e-5) {
              const hit = raycastWorld3D(w.map, px, py, ph, segX / segLen, segY / segLen, segH / segLen, segLen, w.props());
              if (hit.hitEnv) {
                px += (segX / segLen) * hit.dist;
                py += (segY / segLen) * hit.dist;
                ph += (segH / segLen) * hit.dist;
                break;
              }
            }
            px = nx;
            py = ny;
            ph = nh;
            if (Math.hypot(px - ox3, py - oy3) >= def.range) break;
          }
          hx = px;
          hy = py;
          h1 = ph;
        } else {
          const dx = Math.cos(c.aim);
          const dy = Math.sin(c.aim);
          const reach = Math.min(def.range, raycastMap(w.map, ox, oy, dx, dy, def.range));
          hx = ox + dx * reach;
          hy = oy + dy * reach;
        }
        const radius = 3.3;
        const duration = 6.5;
        getFireZones(w).push({ x: hx, y: hy, radius, life: duration, ownerId: e.id, tickCd: 0.1 });
        for (const o of w.entities.values()) {
          if (o.id === ownVehicle || !o.health || o.health.dead) continue;
          if (o.character && o.character.vehicleId != null) continue;
          const d = Math.hypot(o.t.x - hx, o.t.y - hy);
          if (d <= radius) {
            w.damage(o.id, def.damage * (1 - d / (radius * 1.4)), e.id, "fire", def.id);
          }
        }
        w.emitNet({
          type: "molotov",
          x0: ox,
          y0: oy,
          x1: hx,
          y1: hy,
          ...(h0 !== undefined ? { h0 } : {}),
          ...(h1 !== undefined ? { h1 } : {}),
          radius,
          duration,
        });
        w.emitNet({ type: "explosion", x: hx, y: hy, ...(h1 !== undefined ? { h: h1 } : {}), radius: 2.3 });
        continue;
      }

      // Pré-coleta alvos potenciais no alcance da arma para evitar O(pellets * todas entidades)
      const searchR = def.range + 4.5;
      const nearChars: Entity[] = [];
      const nearVehs: { ent: Entity; circles: { x: number; y: number; r: number }[] }[] = [];
      for (const o of w.entities.values()) {
        if (o.id === e.id || o.id === ownVehicle || !o.health) continue;
        if (Math.abs(o.t.x - ox) > searchR || Math.abs(o.t.y - oy) > searchR) continue;
        if (o.character) {
          if (!o.health.dead && o.character.vehicleId == null) nearChars.push(o);
        } else if (o.vehicle) {
          nearVehs.push({ ent: o, circles: vehicleCircles(o, w.content) });
        }
      }

      for (let p = 0; p < def.pellets; p++) {
        const aiSpread = e.ai
          ? e.ai.kind === "ally"
            ? Math.max(def.spread * 1.8, 0.06)
            : Math.max(def.spread * 4.2, 0.22)
          : def.spread;
        const ang = c.aim + (w.rng.next() - 0.5) * aiSpread;
        let oxShot = ox;
        let oyShot = oy;
        let dx = Math.cos(ang);
        let dy = Math.sin(ang);
        let best: number;
        let hx: number;
        let hy: number;
        let h0Shot: number | undefined;
        let h1Shot: number | undefined;
        let hitEnv3D = false;
        let hitMetal3D = false;
        let target: Entity | null = null;

        if (use3dPitch) {
          const pitch = clamp(c.aimPitch! + (w.rng.next() - 0.5) * aiSpread * 0.65, -1.25, 1.25);
          const cosP = Math.cos(pitch);
          const dirX = Math.cos(ang) * cosP;
          const dirY = Math.sin(ang) * cosP;
          const dirH = Math.sin(pitch);
          dx = Math.cos(ang);
          dy = Math.sin(ang);
          oxShot = e.t.x + dirX * launchOff;
          oyShot = e.t.y + dirY * launchOff;
          const ozShot = oh + dirH * launchOff;
          h0Shot = ozShot;

          const envHit =
            c.interiorId != null
              ? { dist: raycastMap(w.map, oxShot, oyShot, dirX, dirY, def.range), hitEnv: false, hitMetal: false }
              : raycastWorld3D(w.map, oxShot, oyShot, ozShot, dirX, dirY, dirH, def.range, w.props());
          best = envHit.dist;
          hitEnv3D = envHit.hitEnv;
          hitMetal3D = envHit.hitMetal;

          for (let ci = 0; ci < nearChars.length; ci++) {
            const o = nearChars[ci];
            if (o.health!.dead) continue;
            const oBase =
              (o.character!.interiorId != null ? 0 : elevationAt(w.map, o.t.x, o.t.y)) +
              (o.character!.airY ?? 0);
            const t = rayCylinder3D(oxShot, oyShot, ozShot, dirX, dirY, dirH, o.t.x, o.t.y, 0.45, oBase, oBase + 1.65, best);
            if (t != null && t < best) { best = t; target = o; }
          }
          for (let vi = 0; vi < nearVehs.length; vi++) {
            const nv = nearVehs[vi];
            const vDef = w.content.vehicle(nv.ent.vehicle!.defId);
            const vBase =
              (vDef.kind === "boat" ? 0.03 : elevationAt(w.map, nv.ent.t.x, nv.ent.t.y)) +
              (nv.ent.vehicle!.airY ?? 0);
            const vTop = vBase + vDef.height;
            for (let k = 0; k < nv.circles.length; k++) {
              const circle = nv.circles[k];
              const t = rayCylinder3D(oxShot, oyShot, ozShot, dirX, dirY, dirH, circle.x, circle.y, circle.r, vBase, vTop, best);
              if (t != null && t < best) { best = t; target = nv.ent; }
            }
          }
          hx = oxShot + dirX * best;
          hy = oyShot + dirY * best;
          h1Shot = ozShot + dirH * best;
        } else {
          best = raycastMap(w.map, ox, oy, dx, dy, def.range);
          for (let ci = 0; ci < nearChars.length; ci++) {
            const o = nearChars[ci];
            if (o.health!.dead) continue;
            const t = rayCircle(ox, oy, dx, dy, o.t.x, o.t.y, 0.45, best);
            if (t != null && t < best) { best = t; target = o; }
          }
          for (let vi = 0; vi < nearVehs.length; vi++) {
            const nv = nearVehs[vi];
            for (let k = 0; k < nv.circles.length; k++) {
              const circle = nv.circles[k];
              const t = rayCircle(ox, oy, dx, dy, circle.x, circle.y, circle.r, best);
              if (t != null && t < best) { best = t; target = nv.ent; }
            }
          }
          hx = ox + dx * best;
          hy = oy + dy * best;
        }

        w.emitNet({
          type: "shot",
          x0: oxShot,
          y0: oyShot,
          x1: hx,
          y1: hy,
          ...(h0Shot !== undefined ? { h0: h0Shot } : {}),
          ...(h1Shot !== undefined ? { h1: h1Shot } : {}),
          color: def.tracerColor,
          weaponId: def.id,
          shooterId: e.id,
        });
        if (def.explosive) {
          const radius = 4.4;
          for (const o of w.entities.values()) {
            if (!o.health || o.health.dead) continue;
            if (o.character && o.character.vehicleId != null) continue;
            if (Math.abs(o.t.x - hx) > radius || Math.abs(o.t.y - hy) > radius) continue;
            let d: number;
            if (h1Shot !== undefined) {
              const oGround = o.character?.interiorId != null ? 0 : elevationAt(w.map, o.t.x, o.t.y);
              const oCenterH = o.character
                ? oGround + (o.character.airY ?? 0) + 0.85
                : o.vehicle
                  ? (w.content.vehicle(o.vehicle.defId).kind === "boat" ? 0.03 : oGround) + (o.vehicle.airY ?? 0) + 0.7
                  : oGround + 0.6;
              d = Math.hypot(o.t.x - hx, o.t.y - hy, oCenterH - h1Shot);
            } else {
              d = Math.hypot(o.t.x - hx, o.t.y - hy);
            }
            if (d <= radius) {
              const mul = o.vehicle ? (def.vehicleDamageMul ?? 2.2) : 1;
              w.damage(o.id, def.damage * mul * (1 - d / (radius * 1.35)), e.id, "explosion", def.id);
            }
          }
          w.emitNet({ type: "explosion", x: hx, y: hy, ...(h1Shot !== undefined ? { h: h1Shot } : {}), radius });
        } else if (target) {
          const mul = target.vehicle ? def.vehicleDamageMul ?? 1 : 1;
          const ok = w.damage(target.id, def.damage * mul, e.id, "bullet", def.id);
          if (ok) {
            w.emitNet({
              type: "impact",
              x: hx,
              y: hy,
              ...(h1Shot !== undefined ? { h: h1Shot } : {}),
              blood: !!target.character,
              metal: !!target.vehicle,
            });
            if (target.character) {
              const kb =
                def.id === "cartucheira" || def.id === "escopeta_tatica" ? 3.8
                : def.id === "magnum" || def.id === "sniper" ? 5.2
                : 1.4;
              target.vel.x += dx * kb;
              target.vel.y += dy * kb;
            } else if (
              target.vehicle &&
              !target.vehicle.wrecked &&
              w.content.vehicle(target.vehicle.defId).kind !== "boat" &&
              target.vehicle.flatTires < 4
            ) {
              const chance = target.vehicle.armored ? 0.05 : 0.14;
              if (w.rng.chance(chance)) {
                target.vehicle.flatTires++;
                const drv = w.get(target.vehicle.seats[0]);
                if (drv?.character?.playerId) {
                  w.emitNet({
                    type: "toast",
                    text: "🛞 Pneu furado! Leve à oficina para trocar.",
                    color: "#f97316",
                  });
                }
              }
            }
          }
        } else if (use3dPitch ? hitEnv3D : best < def.range - 0.01) {
          const isMetalObs = use3dPitch ? hitMetal3D : hasMetalObstacleNear(w.map, hx, hy, 0.45);
          w.emitNet({
            type: "impact",
            x: hx,
            y: hy,
            ...(h1Shot !== undefined ? { h: h1Shot } : {}),
            blood: false,
            metal: isMetalObs,
          });
        }
      }
    }
  },
};

/** Morte, killfeed, respawn de jogadores no hospital e limpeza de corpos de NPC. */
export function createHealthSystem(): System {
  return {
    name: "health",
    init(w) {
      w.events.on("killed", ({ victimId, attackerId, weaponId, cause }) => {
        const victim = w.get(victimId);
        if (!victim?.character) return;
        const vc = victim.character;
        if (vc.vehicleId != null) exitVehicle(w, victim);
        vc.deaths++;
        victim.tags.deadAt = w.time;
        if (vc.playerId) vc.respawnTimer = 5;
        const attacker = w.get(attackerId);
        if (attacker?.character && attacker.id !== victimId) attacker.character.kills++;
        const weaponName =
          (cause === "bullet" || cause === "melee") && weaponId
            ? w.content.weapon(weaponId).name
            : cause === "fire"
              ? "Fogo / Molotov"
              : cause === "vehicle"
                ? "Atropelamento"
                : cause === "explosion"
                  ? "Explosão"
                  : "Acidente";
        w.emitNet({ type: "kill", killer: attacker?.character?.name ?? null, victim: vc.name, weapon: weaponName });

        // Drop de loot no chão ao abater NPCs (dinheiro, munição, kit médico ou colete)
        if (!vc.playerId && w.rng.chance(0.58)) {
          const roll = w.rng.next();
          let itemId = "money";
          let itemKind = "money";
          let qty = 35 + Math.floor(w.rng.next() * 45);
          if (roll > 0.78) {
            itemId = "medkit";
            itemKind = "medkit";
            qty = 1;
          } else if (roll > 0.64) {
            itemId = "armor_plate";
            itemKind = "armor_plate";
            qty = 1;
          } else if (roll > 0.35) {
            const ammoPool = ["ammo_pistol", "ammo_smg", "ammo_shotgun", "ammo_rifle"];
            itemId = w.rng.pick(ammoPool);
            itemKind = "ammo_box";
            qty = 1;
          }
          w.add({
            kind: "prop",
            t: { x: victim.t.x, y: victim.t.y, rot: 0 },
            vel: { x: 0, y: 0 },
            tags: { loot: true, itemId, itemKind, qty, expireAt: w.time + 45 },
          });
        }
      });
    },
    update(w, dt) {
      for (const e of [...w.characters()]) {
        const c = e.character!;
        if (!e.health?.dead) continue;
        if (c.playerId) {
          c.respawnTimer -= dt;
          if (c.respawnTimer <= 0) respawnPlayer(w, e);
        } else if (w.time - Number(e.tags.deadAt ?? 0) > 12) {
          w.remove(e.id);
        }
      }
    },
  };
}

export function respawnPlayer(w: GameWorld, e: Entity) {
  const c = e.character!;
  let best = w.map.respawnPoints[0];
  let bd = Infinity;
  for (const p of w.map.respawnPoints) {
    const d = Math.hypot(p.x - e.t.x, p.y - e.t.y);
    if (d < bd) { bd = d; best = p; }
  }
  e.t.x = best.x + (w.rng.next() - 0.5) * 2;
  e.t.y = best.y + (w.rng.next() - 0.5) * 2;
  resolveCircleVsMap(w.map, e.t, 0.4);
  e.vel.x = e.vel.y = 0;
  e.health!.hp = e.health!.max;
  e.health!.dead = false;
  e.health!.lastAttacker = null;
  const fee = Math.min(c.money, 100);
  c.money -= fee;
  for (const s of c.weapons) s.ammo = w.content.weapon(s.defId).magazine;
  c.reloading = 0;
  c.interiorId = null;
  c.armor = 0;
  c.wanted = 0;
  c.wantedCooldown = 0;
  c.wantedHidden = false;
  delete e.tags.deadAt;
  if (fee > 0) w.emitNet({ type: "toast", text: `${c.name} pagou R$ ${fee} de hospital` });
}

/** IA simples de capangas: persegue o jogador mais próximo e atira. */
export const aiSystem: System = {
  name: "ai",
  update(w, dt) {
    for (const e of w.characters()) {
      const ai = e.ai;
      if (!ai || ai.kind !== "hostile" || e.health?.dead) continue;
      const inp = e.input!;
      ai.think -= dt;
      if (ai.think <= 0) {
        ai.think = 0.4 + w.rng.next() * 0.3;
        let best: Entity | null = null;
        let bd = 32;
        for (const p of w.players()) {
          if (p.health?.dead) continue;
          const d = Math.hypot(p.t.x - e.t.x, p.t.y - e.t.y);
          if (d < bd) { bd = d; best = p; }
        }
        ai.targetId = best?.id ?? null;
        if (w.rng.chance(0.3)) ai.strafe = w.rng.chance(0.5) ? 1 : -1;
      }
      const target = w.get(ai.targetId);
      inp.up = inp.down = inp.left = inp.right = false;
      inp.fire = false;
      inp.aiming = false;
      inp.run = false;
      if (!target || target.health?.dead) continue;
      const dx = target.t.x - e.t.x, dy = target.t.y - e.t.y;
      const d = Math.hypot(dx, dy);
      if (d < 0.05) continue;
      const ang = Math.atan2(dy, dx);
      inp.aim = computeLeadAim(e, target);
      inp.aiming = true;

      const weap = e.character ? e.character.weapons[e.character.current] : undefined;
      if (weap && weap.ammo === 0 && e.character!.reloading <= 0) {
        inp.actions.push({ a: "reload" });
      }

      const clear = raycastMap(w.map, e.t.x, e.t.y, dx / d, dy / d, d) >= d - 0.5;
      const isShotgun = weap?.defId === "cartucheira";
      const minDist = isShotgun ? 3.5 : 6.2;
      const maxDist = isShotgun ? 7.5 : 13;
      const flank = d < 16 ? ((e.id % 3) - 1) * 0.36 : 0;

      let desiredAngle = ang + flank;
      if (d < minDist) desiredAngle = ang + Math.PI + ai.strafe * 0.65;
      else if (d <= maxDist && clear) desiredAngle = ang + (Math.PI / 2) * ai.strafe;

      const nav = steerFootAroundObstacles(w, e, desiredAngle, 4.2);
      inp.run = d > 13 || !clear;
      inp.right = nav.mx > 0.25;
      inp.left = nav.mx < -0.25;
      inp.down = nav.my > 0.25;
      inp.up = nav.my < -0.25;
      // atira em rajadas (alterna fire para armas semiautomáticas)
      inp.fire = clear && d < 22 && (weap?.ammo ?? 1) > 0 && Math.floor(w.time * 3.5 + e.id) % 2 === 0;
    }
  },
};
