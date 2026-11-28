import type { GameWorld } from "./world";

export interface System {
  name: string;
  /** chamado uma vez quando o sistema é adicionado (assinar eventos etc.) */
  init?(world: GameWorld): void;
  update(world: GameWorld, dt: number): void;
}

/** Executa os sistemas em ordem. Plugins inserem sistemas com `add(system, { before|after })`. */
export class Simulation {
  private systems: System[] = [];

  constructor(public readonly world: GameWorld) {}

  add(sys: System, pos?: { before?: string; after?: string }) {
    sys.init?.(this.world);
    if (pos?.before) {
      const i = this.systems.findIndex((s) => s.name === pos.before);
      if (i >= 0) { this.systems.splice(i, 0, sys); return this; }
    }
    if (pos?.after) {
      const i = this.systems.findIndex((s) => s.name === pos.after);
      if (i >= 0) { this.systems.splice(i + 1, 0, sys); return this; }
    }
    this.systems.push(sys);
    return this;
  }

  get<T extends System>(name: string): T | undefined {
    return this.systems.find((s) => s.name === name) as T | undefined;
  }

  step(dt: number) {
    const w = this.world;
    for (const s of this.systems) s.update(w, dt);
    w.time += dt;
    w.tick++;
  }
}
