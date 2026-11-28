import type { Entity } from "../ecs/components";
import type { System } from "../ecs/simulation";
import type { GameWorld } from "../ecs/world";
import type { ActiveJobState } from "../net/protocol";
import { JobRegistry, type JobDef, type JobRouteStop } from "./jobRegistry";

interface ActiveJobRuntime {
  playerId: string;
  def: JobDef;
  vehicleId: number;
  stops: JobRouteStop[];
  stopIndex: number;
  stopElapsed: number;
  earnedTotal: number;
}

function findNearestFreeVehicleSpawn(w: GameWorld, x: number, y: number) {
  let best = w.map.vehicleSpawns[0];
  let bestDist = Infinity;
  for (const sp of w.map.vehicleSpawns) {
    const d = Math.hypot(sp.x - x, sp.y - y);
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
  return best;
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

    const sp = findNearestFreeVehicleSpawn(w, player.t.x, player.t.y);
    if (!sp) {
      return { ok: false, reason: "Nenhuma vaga livre encontrada para o veículo de serviço." };
    }
    const veh = w.spawnVehicle(def.vehicleDefId, sp.x, sp.y, sp.rot, def.vehicleColor);
    veh.vehicle!.ownerId = playerId;
    veh.tags.jobVehicle = playerId;

    const stops = def.generateStops(w, player.t.x, player.t.y);
    if (stops.length === 0) {
      w.remove(veh.id);
      return { ok: false, reason: "Não foi possível gerar rota para este trabalho." };
    }

    this.activeByPlayer.set(playerId, {
      playerId,
      def,
      vehicleId: veh.id,
      stops,
      stopIndex: 0,
      stopElapsed: 0,
      earnedTotal: 0,
    });

    w.emitNet({
      type: "toast",
      text: `${def.icon} Turno iniciado: ${def.name}! Veículo entregue por perto.`,
      color: "#38bdf8",
    });
    return { ok: true };
  }

  cancelJob(w: GameWorld, playerId: string, silent = false): boolean {
    const rt = this.activeByPlayer.get(playerId);
    if (!rt) return false;
    this.activeByPlayer.delete(playerId);
    const veh = w.get(rt.vehicleId);
    if (veh?.vehicle) {
      if (veh.vehicle.seats.every((s) => s == null)) {
        w.remove(veh.id);
      } else {
        delete veh.tags.jobVehicle;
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
      const veh = w.get(rt.vehicleId);
      if (!veh?.vehicle || veh.vehicle.wrecked || veh.vehicle.burning > 0) {
        this.activeByPlayer.delete(playerId);
        w.emitNet({
          type: "toast",
          text: `${rt.def.icon} Veículo de serviço destruído! Turno encerrado.`,
          color: "#ef4444",
        });
        continue;
      }

      rt.stopElapsed += dt;
      if (player.health?.dead) continue;

      const cur = rt.stops[rt.stopIndex];
      if (!cur) continue;

      const distToStop = Math.hypot(player.t.x - cur.x, player.t.y - cur.y);
      if (distToStop > 7.5) continue;

      if (rt.def.requireVehicle) {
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
        if (veh.vehicle.seats.every((s) => s == null)) {
          w.remove(veh.id);
        } else {
          delete veh.tags.jobVehicle;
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
    const stop = rt.stops[rt.stopIndex];
    if (!stop) return null;
    return {
      jobId: rt.def.id,
      title: rt.def.name,
      icon: rt.def.icon,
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
