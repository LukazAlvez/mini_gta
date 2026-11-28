import type { System } from "../ecs/simulation";
import type { GameWorld } from "../ecs/world";
import type { Entity } from "../ecs/components";
import { computeTuningStats } from "../content/tuning";
import { resolveCircleVsMap, resolveCircleVsSandboxProps, resolveCircleVsWaterMap, vehicleCircles } from "../physics/collision";
import { T, elevationAt, tileAt } from "../world/cityGen";
import { clamp, wrapAngle } from "../math";
import { isInAnyPlayerView } from "./aiHelpers";
import { exitVehicle } from "./character";

const hornCooldown = new Map<number, number>();
const stuntTrack = new Map<number, { startX: number; startY: number; maxY: number }>();

/** Física arcade de veículos: aceleração, freio, derrapagem, barcos e buzina. */
export const vehicleSystem: System = {
  name: "vehicle",
  init(w) {
    w.events.on("entityRemoved", ({ id }) => {
      hornCooldown.delete(id);
      stuntTrack.delete(id);
    });
  },
  update(w, dt) {
    const ramps: Entity[] = [];
    for (const p of w.props()) {
      if (p.tags.sandboxKind === "ramp") ramps.push(p);
    }

    const attachedIds = new Set<number>();
    for (const veh of w.vehicles()) {
      const vv = veh.vehicle!;
      if (vv.towedVehicleId != null) attachedIds.add(vv.towedVehicleId);
      if (vv.forkCargoId != null) attachedIds.add(vv.forkCargoId);
    }

    for (const e of w.vehicles()) {
      if (attachedIds.has(e.id)) continue;
      const v = e.vehicle!;
      const def = w.content.vehicle(v.defId);
      const isBoat = def.kind === "boat";

      // Veículo submerso afundando na água: desacelera, ejeta ocupantes e vira sucata submersa
      if (!isBoat && (v.sinking ?? 0) > 0) {
        v.sinking = (v.sinking ?? 0) + dt;
        v.burning = 0;
        v.siren = false;
        v.horn = false;
        v.braking = false;
        v.reversing = false;
        v.boosting = false;
        for (const sid of [...v.seats]) {
          if (sid == null) continue;
          const occ = w.get(sid);
          if (occ) exitVehicle(w, occ);
        }
        const damp = Math.exp(-4.5 * dt);
        e.vel.x *= damp;
        e.vel.y *= damp;
        v.speed = 0;
        e.t.x += e.vel.x * dt;
        e.t.y += e.vel.y * dt;
        if (v.sinking >= 3.2) v.wrecked = true;
        continue;
      }

      const driver = w.get(v.seats[0]);
      const isPlayerDriver = !!driver?.character?.playerId;
      const inp = driver && !driver.health?.dead && !v.wrecked ? driver.input : undefined;

      const fx = Math.cos(e.t.rot), fy = Math.sin(e.t.rot);
      const vF0 = e.vel.x * fx + e.vel.y * fy;

      const rawThrottle = inp ? (inp.up ? 1 : 0) - (inp.down ? 1 : 0) : 0;
      const throttle = isPlayerDriver && v.fuel <= 0 ? 0 : rawThrottle;
      const steer = inp ? (inp.right ? 1 : 0) - (inp.left ? 1 : 0) : 0;
      const handbrake = !!inp?.handbrake;
      const hornDown = !!inp?.horn;

      if (isPlayerDriver && rawThrottle !== 0 && v.fuel > 0) {
        // Consumo de combustível reduzido significativamente (~60% mais econômico, tanque dura bem mais)
        v.fuel = Math.max(0, v.fuel - (0.12 + Math.abs(vF0) * 0.016) * dt);
      }

      if (v.nitro && !v.wrecked && throttle > 0 && !!inp?.run && v.nitroCharge > 2 && (!isPlayerDriver || v.fuel > 0)) {
        v.boosting = true;
        v.nitroCharge = Math.max(0, v.nitroCharge - 28 * dt);
      } else {
        v.boosting = false;
        if (v.nitro && !v.wrecked) {
          v.nitroCharge = Math.min(100, v.nitroCharge + 10 * dt);
        }
      }

      const tStats = computeTuningStats(def, v);
      const under = isBoat ? T.Water : tileAt(w.map, e.t.x, e.t.y);
      const onRoughTerrain = !isBoat && (under === T.Grass || under === T.Dirt || under === T.Sand || under === T.Serra);
      const terrainMul = onRoughTerrain && !tStats.offroadBonus && def.model !== "trator" ? 0.84 : 1;
      const tireMul = !isBoat && v.flatTires > 0 ? Math.max(0.45, 1 - v.flatTires * 0.14) : 1;
      const nitroFwdMul = v.boosting ? 1.38 : 1;
      const nitroAccMul = v.boosting ? 1.65 : 1;

      // carro pegando fogo perde potência; oficina tunada aumenta desempenho por estágio/peça
      const power = v.burning > 0 ? 0.4 : 1;
      const maxFwd = def.maxSpeed * tStats.topSpeedMul * terrainMul * tireMul * nitroFwdMul;
      const maxRev = def.reverseSpeed * Math.max(1, tStats.topSpeedMul * 0.9) * terrainMul * tireMul;
      const accelVal = def.accel * tStats.accelMul * terrainMul * nitroAccMul;
      const brakeVal = def.brake * tStats.brakeMul;

      v.horn = hornDown;
      const hCd = Math.max(0, (hornCooldown.get(e.id) ?? 0) - dt);
      if (hornDown && hCd <= 0) {
        hornCooldown.set(e.id, 0.55);
        w.events.emit("horn", { vehicleId: e.id, x: e.t.x, y: e.t.y });
        w.emitNet({ type: "horn", x: e.t.x, y: e.t.y, defId: v.defId, pitch: def.hornPitch });
      } else {
        hornCooldown.set(e.id, hCd);
      }

      // Direção suave independente da taxa de atualização + retorno rápido ao soltar A/D
      const steerRate = steer === 0 ? 14 : 9.5;
      v.steer += (steer - v.steer) * (1 - Math.exp(-steerRate * dt));
      if (steer === 0 && Math.abs(v.steer) < 0.01) v.steer = 0;

      const minBoatTurn = isBoat ? (steer !== 0 ? 0.35 : 0) : 0;
      const speedTurnMag = Math.min(1, Math.abs(vF0) / 3.2);
      const turnSign = isBoat && Math.abs(vF0) < 0.15 ? 1 : Math.sign(vF0);
      const turnAmount =
        !isBoat && Math.abs(vF0) < 0.15
          ? 0
          : turnSign *
            Math.max(minBoatTurn, speedTurnMag) *
            (1 - 0.28 * Math.min(1, Math.abs(vF0) / def.maxSpeed));
      const dRot = v.steer * def.turnRate * turnAmount * dt * (handbrake && !isBoat ? 1.45 : 1);
      const tirePull = !isBoat && v.flatTires > 0 && Math.abs(vF0) > 1.5 ? 0.16 * v.flatTires * Math.sign(vF0) * dt : 0;
      e.t.rot = wrapAngle(e.t.rot + dRot + tirePull);

      // Projeta a velocidade anterior na nova base para gerar derrapagem natural em curvas
      const nfx = Math.cos(e.t.rot), nfy = Math.sin(e.t.rot);
      const nrx = -nfy, nry = nfx;
      let vF = e.vel.x * nfx + e.vel.y * nfy;
      let vR = e.vel.x * nrx + e.vel.y * nry;

      vF *= Math.exp(-Math.abs(vR) * (isBoat ? 0.04 : 0.08) * dt);

      let braking = false;
      if (throttle > 0) {
        if (vF < -0.5) {
          vF += brakeVal * dt;
          braking = true;
        } else {
          vF += accelVal * power * dt * (1 - Math.max(0, vF) / (maxFwd * 1.05));
        }
      } else if (throttle < 0) {
        if (vF > 0.5) {
          vF -= brakeVal * dt;
          braking = true;
        } else {
          vF -= accelVal * 0.6 * dt;
        }
      } else {
        // arrasto + atrito de rolagem suave
        const drag = (isBoat ? 0.85 : 0.6 + Math.abs(vF) * 0.05) * dt * 2.7;
        vF = Math.abs(vF) <= drag ? 0 : vF - Math.sign(vF) * drag;
      }
      if (handbrake) {
        const hb = 9 * dt;
        vF = Math.abs(vF) <= hb ? 0 : vF - Math.sign(vF) * hb;
        if (Math.abs(vF) > 0.4) braking = true;
      }
      if (!isBoat && (v.airY ?? 0) <= 0.15 && !v.wrecked) {
        const hAhead = elevationAt(w.map, e.t.x + nfx * 1.6, e.t.y + nfy * 1.6);
        const hBehind = elevationAt(w.map, e.t.x - nfx * 1.6, e.t.y - nfy * 1.6);
        const grade = clamp((hAhead - hBehind) / 3.2, -0.42, 0.42);
        if (Math.abs(grade) > 0.015) {
          const slopeForce = grade > 0 ? grade * 4.4 : grade * 3.8;
          const offroadDamp = tStats.offroadBonus || def.model === "trator" ? 0.65 : 1;
          vF -= slopeForce * offroadDamp * dt;
        }
      }
      vF = clamp(vF, -maxRev, maxFwd);

      v.braking = !v.wrecked && braking;
      v.reversing = !v.wrecked && vF < -0.35;
      if (v.wrecked) {
        v.siren = false;
        v.braking = false;
        v.reversing = false;
        v.horn = false;
        v.boosting = false;
      }

      // grip lateral (derrapagem controlada + redução na pista molhada pela chuva)
      const wetSlip = !isBoat && w.wetness > 0.1 ? (tStats.offroadBonus ? 1 - w.wetness * 0.18 : 1 - w.wetness * 0.42) : 1;
      const grip = (handbrake ? def.handbrakeGrip : def.grip * tStats.gripMul) * wetSlip;
      vR *= Math.exp(-grip * dt);

      e.vel.x = nfx * vF + nrx * vR;
      e.vel.y = nfy * vF + nry * vR;
      v.speed = vF;

      const wasOnBridge = !isBoat && (v.airY ?? 0) < 0.65 && tileAt(w.map, e.t.x, e.t.y) === T.Bridge;
      e.t.x += e.vel.x * dt;
      e.t.y += e.vel.y * dt;

      // Rampas de salto e gravidade vertical (acrobacias)
      if (!isBoat) {
        let onRamp = false;
        for (let rIdx = 0; rIdx < ramps.length; rIdx++) {
          const ramp = ramps[rIdx];
          const rc = Math.cos(ramp.t.rot);
          const rs = Math.sin(ramp.t.rot);
          const rdx = e.t.x - ramp.t.x;
          const rdy = e.t.y - ramp.t.y;
          const lx = rdx * rc + rdy * rs;
          const ly = -rdx * rs + rdy * rc;
          const hw = Number(ramp.tags.w ?? 4.6) * 0.5;
          const hd = Number(ramp.tags.d ?? 2.8) * 0.5;
          const maxH = Number(ramp.tags.h ?? 1.65);

          if (lx >= -hw - 0.5 && lx <= hw + 0.5 && Math.abs(ly) <= hd) {
            const u = clamp((lx + hw) / (2 * hw), 0, 1);
            const surfaceY = u * maxH;
            const fwdSpeed = e.vel.x * rc + e.vel.y * rs;
            if ((v.airY ?? 0) <= surfaceY + 0.3) {
              onRamp = true;
              v.airY = Math.max(v.airY ?? 0, surfaceY);
              if (fwdSpeed > 3.2) {
                v.airPitch = 0.34;
                if (u >= 0.78) {
                  const launchVy = clamp(fwdSpeed * 0.45, 3.8, 12.5);
                  if ((v.airVelY ?? 0) < launchVy) {
                    v.airVelY = launchVy;
                    if (!stuntTrack.has(e.id)) {
                      stuntTrack.set(e.id, { startX: e.t.x, startY: e.t.y, maxY: v.airY });
                    }
                  }
                }
              }
            }
          }
        }

        if ((v.airY ?? 0) > 0 || (v.airVelY ?? 0) > 0) {
          v.airVelY = (v.airVelY ?? 0) - 18.5 * dt;
          v.airY = (v.airY ?? 0) + v.airVelY * dt;
          if (!onRamp) {
            v.airPitch = clamp((v.airVelY ?? 0) * 0.04, -0.35, 0.38);
          }
          const stunt = stuntTrack.get(e.id);
          if (stunt && (v.airY ?? 0) > stunt.maxY) {
            stunt.maxY = v.airY ?? 0;
          }
          if ((v.airY ?? 0) <= 0) {
            v.airY = 0;
            v.airVelY = 0;
            v.airPitch = 0;
            if (stunt) {
              stuntTrack.delete(e.id);
              const dist = Math.hypot(e.t.x - stunt.startX, e.t.y - stunt.startY);
              if (dist >= 7.5 && stunt.maxY >= 1.1 && driver?.character?.playerId) {
                const bonus = Math.round(dist * 12 + stunt.maxY * 25);
                driver.character.money += bonus;
                w.emitNet({
                  type: "toast",
                  text: `🚀 SALTO ACROBÁTICO! ${dist.toFixed(1)}m (+R$ ${bonus})`,
                  color: "#f9c80e",
                  big: dist >= 16,
                });
              }
            }
          }
        } else {
          v.airY = 0;
          v.airVelY = 0;
          v.airPitch = 0;
          stuntTrack.delete(e.id);
        }
      }

      collideVehicleWithMap(w, e, isBoat, wasOnBridge);

      // Arrasto hidrodinâmico parcial e afundamento total ao entrar por completo na água
      if (!isBoat && (v.airY ?? 0) <= 0.15) {
        const probeHalf = def.length * 0.36;
        let waterCount = 0;
        for (const off of [probeHalf, 0, -probeHalf]) {
          if (tileAt(w.map, e.t.x + nfx * off, e.t.y + nfy * off) === T.Water) {
            waterCount++;
          }
        }
        if (waterCount > 0 && waterCount < 3) {
          const wDrag = Math.exp(-2.8 * dt * waterCount);
          e.vel.x *= wDrag;
          e.vel.y *= wDrag;
          v.speed *= wDrag;
        } else if (waterCount === 3) {
          v.sinking = 0.01;
          v.burning = 0;
          v.siren = false;
          v.horn = false;
          v.boosting = false;
          v.braking = false;
          v.reversing = false;
          v.towedVehicleId = null;
          v.amberLights = false;
          if (v.forkCargoId != null) {
            const cargo = w.get(v.forkCargoId);
            if (cargo?.kind === "prop") delete cargo.tags.liftY;
            v.forkCargoId = null;
          }
          const hadPlayer = v.seats.some((sid) => !!w.get(sid)?.character?.playerId);
          for (const sid of [...v.seats]) {
            if (sid == null) continue;
            const occ = w.get(sid);
            if (occ) exitVehicle(w, occ);
          }
          if (hadPlayer) {
            w.emitNet({ type: "toast", text: "🌊 O veículo afundou! Você saiu nadando.", color: "#38bdf8" });
          }
        }
      }

      // Articulação do semirreboque da Carreta Rodoviária
      if (def.model === "carreta") {
        const prevTa = v.trailerAngle ?? e.t.rot;
        const dTa = ((vF * Math.sin(wrapAngle(e.t.rot - prevTa))) / 5.2) * dt;
        const nextTa = wrapAngle(prevTa + dTa);
        const rel = clamp(wrapAngle(nextTa - e.t.rot), -1.15, 1.15);
        v.trailerAngle = wrapAngle(e.t.rot + rel);
      }
    }

    // Reboque articulado (Guincho) e carga nos garfos (Empilhadeira)
    for (const e of w.vehicles()) {
      const v = e.vehicle!;
      const def = w.content.vehicle(v.defId);

      if (v.towedVehicleId != null) {
        const towed = w.get(v.towedVehicleId);
        if (!towed?.vehicle || v.wrecked) {
          v.towedVehicleId = null;
          v.amberLights = false;
        } else {
          const tDef = w.content.vehicle(towed.vehicle.defId);
          const hx = e.t.x - Math.cos(e.t.rot) * (def.length * 0.52);
          const hy = e.t.y - Math.sin(e.t.rot) * (def.length * 0.52);
          const towDist = tDef.length * 0.52 + 0.65;
          const oldX = towed.t.x;
          const oldY = towed.t.y;
          let dx = hx - oldX;
          let dy = hy - oldY;
          if (Math.hypot(dx, dy) < 0.05) {
            dx = Math.cos(e.t.rot);
            dy = Math.sin(e.t.rot);
          }
          const rawRot = Math.atan2(dy, dx);
          const relTow = clamp(wrapAngle(rawRot - e.t.rot), -1.15, 1.15);
          const targetRot = wrapAngle(e.t.rot + relTow);
          const newX = hx - Math.cos(targetRot) * towDist;
          const newY = hy - Math.sin(targetRot) * towDist;
          const invDt = dt > 1e-4 ? 1 / dt : 0;
          towed.t.x = newX;
          towed.t.y = newY;
          towed.t.rot = targetRot;
          towed.vel.x = (newX - oldX) * invDt;
          towed.vel.y = (newY - oldY) * invDt;
          towed.vehicle.speed = towed.vel.x * Math.cos(targetRot) + towed.vel.y * Math.sin(targetRot);
          towed.vehicle.braking = false;
          towed.vehicle.reversing = v.reversing;
          for (const sid of towed.vehicle.seats) {
            const occ = w.get(sid);
            if (occ) {
              occ.t.x = towed.t.x;
              occ.t.y = towed.t.y;
            }
          }
        }
      }

      if (v.forkCargoId != null) {
        const cargo = w.get(v.forkCargoId);
        if (!cargo || v.wrecked || cargo.vehicle?.wrecked) {
          if (cargo?.kind === "prop") delete cargo.tags.liftY;
          v.forkCargoId = null;
        } else {
          const reach =
            def.length * 0.5 +
            (cargo.vehicle ? w.content.vehicle(cargo.vehicle.defId).length * 0.35 + 0.35 : 0.85);
          cargo.t.x = e.t.x + Math.cos(e.t.rot) * reach;
          cargo.t.y = e.t.y + Math.sin(e.t.rot) * reach;
          cargo.t.rot = e.t.rot;
          cargo.vel.x = e.vel.x;
          cargo.vel.y = e.vel.y;
          const liftH = Math.round((v.forkHeight ?? 0.08) * 175) / 100;
          if (cargo.vehicle) {
            cargo.vehicle.airY = liftH;
            cargo.vehicle.airVelY = 0;
            cargo.vehicle.airPitch = 0;
            cargo.vehicle.speed = v.speed;
          } else if (cargo.kind === "prop") {
            cargo.tags.liftY = liftH;
          }
        }
      }
    }
  },
};

function collideVehicleWithMap(w: GameWorld, e: Entity, isBoat: boolean, blockWaterGuardrail = true) {
  let sx = 0, sy = 0, hits = 0;
  const airY = e.vehicle?.airY ?? 0;
  const props = w.props();
  for (const c of vehicleCircles(e, w.content)) {
    const p = { x: c.x, y: c.y };
    if (isBoat) resolveCircleVsWaterMap(w.map, p, c.r);
    else {
      resolveCircleVsMap(w.map, p, c.r, !blockWaterGuardrail);
      resolveCircleVsSandboxProps(props, p, c.r, airY);
    }
    const dx = p.x - c.x, dy = p.y - c.y;
    if (dx !== 0 || dy !== 0) {
      e.t.x += dx; e.t.y += dy;
      sx += dx; sy += dy; hits++;
    }
  }
  if (!hits) return;
  const len = Math.hypot(sx, sy) || 1;
  const nx = sx / len, ny = sy / len;
  const vn = e.vel.x * nx + e.vel.y * ny;
  if (vn < 0) {
    const impact = -vn;
    const restitution = impact > 4 ? 0.14 : 0.02;
    e.vel.x -= nx * vn * (1 + restitution);
    e.vel.y -= ny * vn * (1 + restitution);
    const tangDrag = Math.max(0.84, 1 - Math.min(0.16, impact * 0.022));
    e.vel.x *= tangDrag;
    e.vel.y *= tangDrag;
    if (impact > 8.5) {
      w.damage(e.id, (impact - 8.5) * 2.5, null, "crash");
      w.emitNet({ type: "crash", x: e.t.x, y: e.t.y, force: impact });
      // ocupantes de moto se machucam
      if (w.content.vehicle(e.vehicle!.defId).kind === "moto")
        for (const id of e.vehicle!.seats) if (id != null) w.damage(id, (impact - 8.5) * 2, null, "crash");
    }
  }
  e.vehicle!.speed = e.vel.x * Math.cos(e.t.rot) + e.vel.y * Math.sin(e.t.rot);
}

/** Incêndio, explosão, destroços e reposição de veículos estacionados. */
export function createVehicleLifecycleSystem(): System {
  let spawnTimer = 0;
  let initialFill = true;
  return {
    name: "vehicleLifecycle",
    update(w, dt) {
      for (const e of [...w.vehicles()]) {
        const v = e.vehicle!;
        const hp = e.health!;
        if (!v.wrecked && hp.hp <= 0 && v.burning <= 0) v.burning = 3;
        if (v.burning > 0 && !v.wrecked) {
          v.burning -= dt;
          if (v.burning <= 0) explode(w, e);
        }
        if (v.wrecked) {
          v.wreckTimer += dt;
          const removeDelay = (v.sinking ?? 0) >= 3.2 ? 4 : 30;
          if (v.wreckTimer > removeDelay && v.seats.every((s) => s == null)) w.remove(e.id);
        }
      }

      spawnTimer -= dt;
      if (spawnTimer > 0) return;
      spawnTimer = initialFill ? 0 : 1.5;

      if (initialFill) {
        initialFill = false;
        const anchor = w.map.playerSpawns[0] ?? { x: 256, y: 256, rot: 0 };
        const sorted = [...w.map.vehicleSpawns].sort(
          (a, b) => Math.hypot(a.x - anchor.x, a.y - anchor.y) - Math.hypot(b.x - anchor.x, b.y - anchor.y),
        );
        const starterIds = ["uninho", "golzinho", "fuskinha", "motoca", "kombi", "caminhonete", "viatura"];
        const chosen: typeof sorted = [];
        for (const sp of sorted) {
          if (chosen.some((c) => Math.hypot(c.x - sp.x, c.y - sp.y) < 5)) continue;
          chosen.push(sp);
          if (chosen.length >= starterIds.length) break;
        }
        chosen.forEach((sp, idx) => {
          const id = starterIds[idx];
          if (!w.content.vehicles.has(id)) return;
          const v = w.spawnVehicle(id, sp.x, sp.y, sp.rot);
          if (id === "uninho") v.vehicle!.variant = 1;
          if (id === "kombi") v.vehicle!.variant = w.rng.chance(0.5) ? 1 : 0;
        });

        // Garante lanchas iniciais atracadas no píer / praias da região
        if (w.content.vehicles.has("lancha")) {
          for (let i = 0; i < Math.min(6, w.map.boatSpawns.length); i++) {
            const bsp = w.map.boatSpawns[i];
            w.spawnVehicle("lancha", bsp.x, bsp.y, bsp.rot);
          }
        }
      }

      let aliveRoad = 0;
      let aliveBoats = 0;
      for (const e of w.vehicles()) {
        if (e.vehicle!.wrecked) continue;
        if (w.content.vehicle(e.vehicle!.defId).kind === "boat") aliveBoats++;
        else aliveRoad++;
      }

      const players = [...w.players()];

      // Reposição de lanchas no mar e rios (fora da visão dos jogadores)
      if (aliveBoats < Math.min(6, w.map.boatSpawns.length) && w.content.vehicles.has("lancha")) {
        for (const bsp of w.map.boatSpawns) {
          if (players.length > 0 && isInAnyPlayerView(w, players, bsp.x, bsp.y, "vehicle")) continue;
          let blocked = false;
          for (const o of w.vehicles()) {
            if (Math.hypot(o.t.x - bsp.x, o.t.y - bsp.y) < 7) {
              blocked = true;
              break;
            }
          }
          if (!blocked) {
            w.spawnVehicle("lancha", bsp.x, bsp.y, bsp.rot);
            break;
          }
        }
      }

      const toSpawn = spawnTimer === 0
        ? Math.max(0, w.settings.maxVehicles - aliveRoad)
        : Math.min(1, w.settings.maxVehicles - aliveRoad);
      const defs = [...w.content.vehicles.values()].filter((d) => d.kind !== "boat" && d.spawnWeight > 0);
      const totalW = defs.reduce((s, d) => s + d.spawnWeight, 0);
      if (totalW <= 0) return;
      for (let n = 0; n < toSpawn; n++) {
        for (let attempt = 0; attempt < 24; attempt++) {
          const sp = w.rng.pick(w.map.vehicleSpawns);
          let blocked = false;
          for (const o of w.vehicles()) if (Math.hypot(o.t.x - sp.x, o.t.y - sp.y) < 6) { blocked = true; break; }
          if (!blocked && players.length > 0 && isInAnyPlayerView(w, players, sp.x, sp.y, "vehicle")) blocked = true;
          if (blocked) continue;
          let r = w.rng.next() * totalW;
          let def = defs[0];
          for (const d of defs) { r -= d.spawnWeight; if (r <= 0) { def = d; break; } }
          w.spawnVehicle(def.id, sp.x, sp.y, sp.rot);
          break;
        }
      }
    },
  };
}

export function explode(w: GameWorld, e: Entity) {
  const v = e.vehicle!;
  v.wrecked = true;
  v.burning = 0;
  e.vel.x *= 0.2; e.vel.y *= 0.2;
  const attacker = e.health!.lastAttacker;
  w.emitNet({ type: "explosion", x: e.t.x, y: e.t.y, radius: 6 });
  w.events.emit("vehicleDestroyed", { vehicleId: e.id, attackerId: attacker });
  // ocupantes
  for (const id of v.seats) if (id != null) w.damage(id, 999, attacker, "explosion");
  // dano em área (reação em cadeia escalonada para não travar em explosões simultâneas)
  const R = 6.5;
  for (const o of w.entities.values()) {
    if (o.id === e.id || !o.health || o.health.dead) continue;
    if (o.character?.vehicleId != null) continue;
    if (Math.abs(o.t.x - e.t.x) > R || Math.abs(o.t.y - e.t.y) > R) continue;
    const d = Math.hypot(o.t.x - e.t.x, o.t.y - e.t.y);
    if (d > R) continue;
    const dmg = (1 - d / R) * (o.vehicle ? 140 : 110);
    w.damage(o.id, dmg, attacker, "explosion");
    if (o.vehicle && !o.vehicle.wrecked && o.health.hp <= 0 && o.vehicle.burning <= 0) {
      o.vehicle.burning = 0.2 + w.rng.next() * 0.28;
    }
    const push = (1 - d / R) * 8;
    const nx = (o.t.x - e.t.x) / (d || 1), ny = (o.t.y - e.t.y) / (d || 1);
    o.vel.x += nx * push; o.vel.y += ny * push;
  }
}
