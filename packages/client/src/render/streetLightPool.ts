import type { StreetPole } from "@cc/shared";

export interface StreetLightSlotState {
  poleIndex: number | null;
  x: number;
  z: number;
  intensity: number;
  evicting: boolean;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Gerencia um pool fixo de PointLights para iluminação dinâmica dos postes mais próximos
 * sem nunca teleportar ou apagar luzes bruscamente enquanto o jogador se desloca.
 */
export class StreetLightPool {
  readonly slots: StreetLightSlotState[];

  constructor(
    readonly slotCount = 8,
    readonly innerRadius = 15,
    readonly outerRadius = 34,
    readonly maxIntensity = 9.5,
    readonly fadeRate = 7.5,
    readonly evictMargin = 2.5,
  ) {
    this.slots = Array.from({ length: slotCount }, () => ({
      poleIndex: null,
      x: 0,
      z: 0,
      intensity: 0,
      evicting: false,
    }));
  }

  update(
    dt: number,
    focusX: number,
    focusZ: number,
    nightFactor: number,
    poles: readonly StreetPole[],
  ): readonly StreetLightSlotState[] {
    const stepDt = Math.max(0, Math.min(0.1, dt));
    const kFade = 1 - Math.exp(-this.fadeRate * stepDt);
    const nf = Math.max(0, Math.min(1, nightFactor));

    if (nf <= 0.02 || poles.length === 0) {
      for (const s of this.slots) {
        if (s.poleIndex == null) {
          s.intensity = 0;
          s.evicting = false;
          continue;
        }
        s.evicting = true;
        s.intensity *= 1 - kFade;
        if (s.intensity < 0.03) {
          s.intensity = 0;
          s.poleIndex = null;
          s.evicting = false;
        }
      }
      return this.slots;
    }

    const assigned = new Set<number>();
    const activeNonEvicting: { slotIdx: number; dist: number }[] = [];

    for (let i = 0; i < this.slots.length; i++) {
      const s = this.slots[i];
      if (s.poleIndex == null) continue;
      if (s.poleIndex < 0 || s.poleIndex >= poles.length) {
        s.poleIndex = null;
        s.intensity = 0;
        s.evicting = false;
        continue;
      }

      const p = poles[s.poleIndex];
      const dist = Math.hypot(p.lampX - focusX, p.lampZ - focusZ);
      if (dist > this.outerRadius) {
        s.evicting = true;
      }
      assigned.add(s.poleIndex);
      if (!s.evicting) {
        activeNonEvicting.push({ slotIdx: i, dist });
      }
    }

    // Candidatos elegíveis dentro do raio externo que ainda não possuem slot
    const candidates: { poleIndex: number; dist: number }[] = [];
    for (let i = 0; i < poles.length; i++) {
      if (assigned.has(i)) continue;
      const p = poles[i];
      const dx = p.lampX - focusX;
      const dz = p.lampZ - focusZ;
      const d2 = dx * dx + dz * dz;
      if (d2 <= this.outerRadius * this.outerRadius) {
        candidates.push({ poleIndex: i, dist: Math.sqrt(d2) });
      }
    }
    candidates.sort((a, b) => a.dist - b.dist);

    // Só substitui um poste distante se houver candidato significativamente mais perto
    activeNonEvicting.sort((a, b) => b.dist - a.dist);
    let freeSlots = 0;
    for (const s of this.slots) {
      if (s.poleIndex == null || s.evicting) freeSlots++;
    }

    let evictIdx = 0;
    for (let c = freeSlots; c < candidates.length && evictIdx < activeNonEvicting.length; c++) {
      const cand = candidates[c];
      const far = activeNonEvicting[evictIdx];
      if (cand.dist + this.evictMargin < far.dist) {
        this.slots[far.slotIdx].evicting = true;
        evictIdx++;
      } else {
        break;
      }
    }

    // Reaproveita apenas slots vazios ou praticamente apagados (intensidade < 0.04)
    let candCursor = 0;
    for (const s of this.slots) {
      const readyToReuse = s.poleIndex == null || (s.evicting && s.intensity < 0.04);
      if (!readyToReuse) continue;
      if (candCursor < candidates.length) {
        const next = candidates[candCursor++];
        const p = poles[next.poleIndex];
        s.poleIndex = next.poleIndex;
        s.x = p.lampX;
        s.z = p.lampZ;
        s.intensity = 0;
        s.evicting = false;
      } else if (s.evicting && s.intensity < 0.04) {
        s.poleIndex = null;
        s.intensity = 0;
        s.evicting = false;
      }
    }

    // Integra suavemente a intensidade de cada slot
    for (const s of this.slots) {
      if (s.poleIndex == null) {
        s.intensity = 0;
        continue;
      }
      const dist = Math.hypot(s.x - focusX, s.z - focusZ);
      const atten = smoothstep(this.outerRadius, this.innerRadius, dist);
      const target = s.evicting ? 0 : nf * this.maxIntensity * atten;
      s.intensity += (target - s.intensity) * kFade;
      if (s.evicting && s.intensity < 0.02) {
        s.intensity = 0;
      }
    }

    return this.slots;
  }
}
