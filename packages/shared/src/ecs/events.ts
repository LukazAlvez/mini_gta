/** Event bus tipado — sistemas, missões, HUD e áudio se comunicam sem acoplamento. */
export class EventBus<E extends Record<string, unknown>> {
  private handlers = new Map<keyof E, Set<(p: never) => void>>();

  on<K extends keyof E>(type: K, fn: (payload: E[K]) => void): () => void {
    let set = this.handlers.get(type);
    if (!set) this.handlers.set(type, (set = new Set()));
    set.add(fn as (p: never) => void);
    return () => set!.delete(fn as (p: never) => void);
  }

  emit<K extends keyof E>(type: K, payload: E[K]) {
    const set = this.handlers.get(type);
    if (!set) return;
    for (const fn of [...set]) (fn as (p: E[K]) => void)(payload);
  }

  clear() { this.handlers.clear(); }
}

export type DamageCause = "bullet" | "vehicle" | "explosion" | "crash" | "fall" | "melee" | "fire";

/** Eventos de gameplay (lado servidor / simulação). */
export interface GameEvents extends Record<string, unknown> {
  damaged: { targetId: number; attackerId: number | null; amount: number; cause: DamageCause };
  killed: { victimId: number; attackerId: number | null; cause: DamageCause; weaponId?: string };
  vehicleEntered: { characterId: number; vehicleId: number; seat: number };
  vehicleExited: { characterId: number; vehicleId: number };
  vehicleDestroyed: { vehicleId: number; attackerId: number | null };
  shot: { shooterId: number; weaponId: string };
  horn: { vehicleId: number; x: number; y: number };
  entitySpawned: { id: number };
  entityRemoved: { id: number };
}
