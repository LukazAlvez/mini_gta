import type { System } from "../ecs/simulation";
import { vehicleCircles } from "../physics/collision";
import { TILE, type TrashKind, type TrashProp } from "../world/cityGen";

const SMASHABLE_KINDS = new Set<TrashKind>(["saco_lixo", "caixa", "entulho", "hidrante"]);
const CELL = 16;

/** Sistema de props destrutíveis: carros derrubam hidrantes e espalham lixo/caixas da rua. */
export function createPropInteractionSystem(): System {
  const broken = new Set<number>();
  let grid: TrashProp[][] = [];
  let cols = 1;
  let rows = 1;

  return {
    name: "props",
    init(w) {
      broken.clear();
      cols = Math.max(1, Math.ceil((w.map.width * TILE) / CELL));
      rows = Math.max(1, Math.ceil((w.map.height * TILE) / CELL));
      grid = Array.from({ length: cols * rows }, () => []);
      for (const tp of w.map.trash) {
        if (!SMASHABLE_KINDS.has(tp.kind)) continue;
        const cx = Math.max(0, Math.min(cols - 1, Math.floor(tp.x / CELL)));
        const cy = Math.max(0, Math.min(rows - 1, Math.floor(tp.y / CELL)));
        grid[cy * cols + cx].push(tp);
      }
    },
    update(w) {
      if (grid.length === 0) return;
      for (const v of w.vehicles()) {
        const vc = v.vehicle!;
        if (vc.wrecked || Math.abs(vc.speed) < 2.2) continue;
        if (w.content.vehicle(vc.defId).kind === "boat") continue;

        const circles = vehicleCircles(v, w.content);
        const c0 = Math.max(0, Math.floor((v.t.x - 4) / CELL));
        const c1 = Math.min(cols - 1, Math.floor((v.t.x + 4) / CELL));
        const r0 = Math.max(0, Math.floor((v.t.y - 4) / CELL));
        const r1 = Math.min(rows - 1, Math.floor((v.t.y + 4) / CELL));

        for (let ry = r0; ry <= r1; ry++) {
          const rowOff = ry * cols;
          for (let cx = c0; cx <= c1; cx++) {
            const bucket = grid[rowOff + cx];
            if (!bucket || bucket.length === 0) continue;
            for (let i = 0; i < bucket.length; i++) {
              const tp = bucket[i];
              if (broken.has(tp.id)) continue;
              const hitR = tp.kind === "hidrante" ? 0.42 : 0.48;
              let hit = false;
              for (let k = 0; k < circles.length; k++) {
                const c = circles[k];
                const dx = tp.x - c.x;
                const dy = tp.y - c.y;
                const lim = c.r + hitR;
                if (dx * dx + dy * dy <= lim * lim) {
                  hit = true;
                  break;
                }
              }
              if (!hit) continue;
              broken.add(tp.id);
              w.emitNet({
                type: "propBreak",
                propId: tp.id,
                kind: tp.kind,
                x: tp.x,
                y: tp.y,
                vx: v.vel.x,
                vy: v.vel.y,
              });
            }
          }
        }
      }
    },
  };
}
