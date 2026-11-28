import type { Entity } from "../ecs/components";
import type { System } from "../ecs/simulation";
import type { GameWorld } from "../ecs/world";
import type { ActiveJobState } from "../net/protocol";
import { findZone } from "../world/cityGen";
import { JobRegistry, type JobDef, type JobRouteStop } from "./jobRegistry";

interface ActiveJobRuntime {
  playerId: string;
  def: JobDef;
  phase: "pickup_vehicle" | "route";
  vehicleId: number | null;
  vehicleName: string;
  depotLabel: string;
  pickupX: number;
  pickupY: number;
  stops: JobRouteStop[];
  stopIndex: number;
  stopElapsed: number;
  earnedTotal: number;
}

function findNearestFreeVehicleSpawn(w: GameWorld, x: number, y: number) {
  let bestFree = null as (typeof w.map.vehicleSpawns)[number] | null;
  let bestFreeDist = Infinity;
  let bestAny = w.map.vehicleSpawns[0] ?? null;
  let bestAnyDist = Infinity;
  for (const sp of w.map.vehicleSpawns) {
    const d = Math.hypot(sp.x - x, sp.y - y);
    if (d < bestAnyDist) {
      bestAnyDist = d;
      bestAny = sp;
    }
    if (d >= bestFreeDist) continue;
    let occupied = false;
    for (const v of w.vehicles()) {
      if (Math.hypot(v.t.x - sp.x, v.t.y - sp.y) < 4.5) {
        occupied = true;
        break;
      }
    }
    if (!occupied) {
      bestFreeDist = d;
      bestFree = sp;
    }
  }
  if (bestFree && bestFreeDist <= 120) return bestFree;
  return bestAny ?? bestFree ?? undefined;
}

/** Sistema que executa turnos de trabalhos legais por jogador (Caminhoneiro, iFood, Carteiro, Lixeiro e custom). */
export class JobSystem implements System {
  name = "jobs";
  private activeByPlayer = new Map<string, ActiveJobRuntime>();

  constructor(readonly registry: JobRegistry) {}

  startJob(w: GameWorld, player: Entity | undefined, jobId: string): { ok: boolean; reason?: string } {
    if (!player?.character?.playerId || player.health?.dead) {
      return { ok: false, reason: "Jogador indisponível para iniciar trabalho." };
    }
    const playerId = player.character.playerId;
    if (this.activeByPlayer.has(playerId)) {
      return { ok: false, reason: "Encerre o turno atual antes de trocar de trabalho." };
    }
    const def = this.registry.get(jobId);
    if (!def) {
      return { ok: false, reason: "Trabalho não encontrado." };
    }

    if (def.requireVehicle) {
      if (!w.content.vehicles.has(def.vehicleDefId)) {
        return { ok: false, reason: "Veículo de serviço indisponível." };
      }
      const depotZone = def.depotZoneId ? findZone(w.map, def.depotZoneId) : undefined;
      const targetX = depotZone ? depotZone.x + depotZone.w / 2 : player.t.x;
      const targetY = depotZone ? depotZone.y + depotZone.h / 2 : player.t.y;
      const sp = findNearestFreeVehicleSpawn(w, targetX, targetY);
      if (!sp) {
        return { ok: false, reason: "Nenhuma vaga livre encontrada para o veículo de serviço." };
      }
      const stops = def.generateStops(w, sp.x, sp.y);
      if (stops.length === 0) {
        return { ok: false, reason: "Não foi possível gerar rota para este trabalho." };
      }
      const veh = w.spawnVehicle(def.vehicleDefId, sp.x, sp.y, sp.rot, def.vehicleColor);
      veh.vehicle!.ownerId = playerId;
      veh.tags.jobVehicle = playerId;
      const vehDef = w.content.vehicle(def.vehicleDefId);
      const depotLabel = def.depotLabel ?? depotZone?.name ?? "o ponto de retirada";

      this.activeByPlayer.set(playerId, {
        playerId,
        def,
        phase: "pickup_vehicle",
        vehicleId: veh.id,
        vehicleName: vehDef.name,
        depotLabel,
        pickupX: veh.t.x,
        pickupY: veh.t.y,
        stops,
        stopIndex: 0,
        stopElapsed: 0,
        earnedTotal: 0,
      });

      w.emitNet({
        type: "toast",
        text: `${def.icon} ${def.name}: vá até ${depotLabel} e entre em ${vehDef.name} para iniciar o turno!`,
        color: "#38bdf8",
      });
      return { ok: true };
    }

    const stops = def.generateStops(w, player.t.x, player.t.y);
    if (stops.length === 0) {
      return { ok: false, reason: "Não foi possível gerar rota para este trabalho." };
    }

    this.activeByPlayer.set(playerId, {
      playerId,
      def,
      phase: "route",
      vehicleId: null,
      vehicleName: "",
      depotLabel: "",
      pickupX: player.t.x,
      pickupY: player.t.y,
      stops,
      stopIndex: 0,
      stopElapsed: 0,
      earnedTotal: 0,
    });

    w.emitNet({
      type: "toast",
      text: `${def.icon} Turno iniciado: ${def.name}! Siga até: ${stops[0].label}`,
      color: "#38bdf8",
    });
    return { ok: true };
  }

  cancelJob(w: GameWorld, playerId: string, silent = false): boolean {
    const rt = this.activeByPlayer.get(playerId);
    if (!rt) return false;
    this.activeByPlayer.delete(playerId);
    if (rt.vehicleId != null) {
      const veh = w.get(rt.vehicleId);
      if (veh?.vehicle) {
        if (veh.vehicle.seats.every((s) => s == null)) {
          w.remove(veh.id);
        } else {
          delete veh.tags.jobVehicle;
        }
      }
    }
    if (!silent) {
      w.emitNet({ type: "toast", text: `${rt.def.icon} Turno encerrado.`, color: "#94a3b8" });
    }
    return true;
  }

  update(w: GameWorld, dt: number) {
    if (this.activeByPlayer.size === 0) return;

    const playersById = new Map<string, Entity>();
    for (const p of w.players()) {
      if (p.character?.playerId) playersById.set(p.character.playerId, p);
    }

    for (const [playerId, rt] of [...this.activeByPlayer.entries()]) {
      const player = playersById.get(playerId);
      if (!player?.character) {
        this.cancelJob(w, playerId, true);
        continue;
      }
      const veh = rt.vehicleId != null ? w.get(rt.vehicleId) : undefined;
      if (rt.vehicleId != null) {
        if (!veh?.vehicle || veh.vehicle.wrecked || veh.vehicle.burning > 0) {
          this.activeByPlayer.delete(playerId);
          w.emitNet({
            type: "toast",
            text: `${rt.def.icon} Veículo de serviço destruído! Turno encerrado.`,
            color: "#ef4444",
          });
          continue;
        }
        rt.pickupX = veh.t.x;
        rt.pickupY = veh.t.y;
      }

      if (rt.phase === "pickup_vehicle") {
        if (!player.health?.dead && rt.vehicleId != null && player.character.vehicleId === rt.vehicleId) {
          rt.phase = "route";
          rt.stopIndex = 0;
          rt.stopElapsed = 0;
          w.emitNet({
            type: "toast",
            text: `${rt.def.icon} ${rt.def.name} iniciado! Siga até: ${rt.stops[0].label}`,
            big: true,
            color: "#38bdf8",
          });
        }
        continue;
      }

      rt.stopElapsed += dt;
      if (player.health?.dead) continue;

      const cur = rt.stops[rt.stopIndex];
      if (!cur) continue;

      const distToStop = Math.hypot(player.t.x - cur.x, player.t.y - cur.y);
      if (distToStop > 7.5) continue;

      if (rt.def.requireVehicle && veh?.vehicle) {
        const drivingServiceVeh =
          player.character.vehicleId === veh.id && Math.abs(veh.vehicle.speed) < 6.5;
        const parkedNearStop =
          player.character.vehicleId == null && Math.hypot(veh.t.x - cur.x, veh.t.y - cur.y) <= 16;
        if (!drivingServiceVeh && !parkedNearStop) continue;
      }

      const speedBonus = cur.timeLimit && cur.timeBonus && rt.stopElapsed <= cur.timeLimit ? cur.timeBonus : 0;
      const gain = cur.reward + speedBonus;
      player.character.money += gain;
      rt.earnedTotal += gain;

      rt.stopIndex++;
      rt.stopElapsed = 0;

      if (rt.stopIndex >= rt.stops.length) {
        const finalBonus = rt.def.completionBonus;
        player.character.money += finalBonus;
        rt.earnedTotal += finalBonus;
        w.emitNet({
          type: "toast",
          text: `${rt.def.icon} TURNO CONCLUÍDO! +R$ ${gain + finalBonus} (total R$ ${rt.earnedTotal})`,
          big: true,
          color: "#2ecc71",
        });
        this.activeByPlayer.delete(playerId);
        if (veh?.vehicle) {
          if (veh.vehicle.seats.every((s) => s == null)) {
            w.remove(veh.id);
          } else {
            delete veh.tags.jobVehicle;
          }
        }
      } else {
        const bonusNote = speedBonus > 0 ? ` (+R$ ${speedBonus} rápido!)` : "";
        w.emitNet({
          type: "toast",
          text: `${rt.def.icon} ${rt.def.actionLabel} (${rt.stopIndex}/${rt.stops.length}): +R$ ${gain}${bonusNote}`,
          color: "#2ecc71",
        });
      }
    }
  }

  getStateForPlayer(playerId: string): ActiveJobState | null {
    const rt = this.activeByPlayer.get(playerId);
    if (!rt) return null;
    if (rt.phase === "pickup_vehicle") {
      return {
        jobId: rt.def.id,
        title: rt.def.name,
        icon: rt.def.icon,
        phase: "pickup_vehicle",
        stopIndex: 0,
        totalStops: rt.stops.length,
        stopLabel: `Vá até ${rt.depotLabel} e pegue: ${rt.vehicleName}`,
        x: rt.pickupX,
        y: rt.pickupY,
        timeLeft: null,
        earnedTotal: rt.earnedTotal,
      };
    }
    const stop = rt.stops[rt.stopIndex];
    if (!stop) return null;
    return {
      jobId: rt.def.id,
      title: rt.def.name,
      icon: rt.def.icon,
      phase: "route",
      stopIndex: rt.stopIndex,
      totalStops: rt.stops.length,
      stopLabel: stop.label,
      x: stop.x,
      y: stop.y,
      timeLeft: stop.timeLimit != null ? Math.max(0, stop.timeLimit - rt.stopElapsed) : null,
      earnedTotal: rt.earnedTotal,
    };
  }
}
