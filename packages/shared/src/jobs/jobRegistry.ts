import type { GameWorld } from "../ecs/world";

export interface JobRouteStop {
  x: number;
  y: number;
  label: string;
  reward: number;
  timeLimit?: number;
  timeBonus?: number;
}

export interface JobDef {
  id: string;
  name: string;
  icon: string;
  description: string;
  vehicleDefId: string;
  vehicleColor: string;
  payPerStop: number;
  completionBonus: number;
  stopCount: number;
  requireVehicle: boolean;
  depotZoneId?: string;
  depotLabel?: string;
  actionLabel: string;
  generateStops(world: GameWorld, startX: number, startY: number): JobRouteStop[];
}

/**
 * Registro extensível de profissões/trabalhos legais.
 * Plugins ou novos scripts podem chamar `defaultJobRegistry.register(def)` ou `registerJob(def)`
 * para adicionar novos trabalhos sem alterar o núcleo da simulação.
 */
export class JobRegistry {
  private readonly jobs = new Map<string, JobDef>();

  register(def: JobDef): this {
    this.jobs.set(def.id, def);
    return this;
  }

  get(id: string): JobDef | undefined {
    return this.jobs.get(id);
  }

  all(): JobDef[] {
    return [...this.jobs.values()];
  }

  catalog() {
    return this.all().map((j) => ({
      id: j.id,
      name: j.name,
      icon: j.icon,
      description: j.description,
      vehicleDefId: j.vehicleDefId,
      payPerStop: j.payPerStop,
      completionBonus: j.completionBonus,
      stopCount: j.stopCount,
      requireVehicle: j.requireVehicle,
      depotZoneId: j.depotZoneId,
      depotLabel: j.depotLabel,
    }));
  }
}

export const defaultJobRegistry = new JobRegistry();

export function registerJob(def: JobDef): JobDef {
  defaultJobRegistry.register(def);
  return def;
}
