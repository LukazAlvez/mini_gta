import type { GameWorld } from "../ecs/world";
import { findZone, isSolidTile, locate, tileAt, TILE } from "../world/cityGen";
import { registerJob, type JobDef, type JobRouteStop } from "./jobRegistry";

function findAccessiblePointNear(world: GameWorld, tx: number, ty: number): { x: number; y: number } {
  let best = { x: tx, y: ty };
  let bestDist = Infinity;
  for (const sp of world.map.vehicleSpawns) {
    const d = Math.hypot(sp.x - tx, sp.y - ty);
    if (d < bestDist) {
      bestDist = d;
      best = { x: sp.x, y: sp.y };
    }
  }
  if (bestDist <= 38 || !isSolidTile(tileAt(world.map, tx, ty))) {
    return bestDist <= 38 ? best : { x: tx, y: ty };
  }
  return best;
}

function sampleUniqueSpawns(
  world: GameWorld,
  startX: number,
  startY: number,
  count: number,
  minDist: number,
  maxDist: number,
  minGap: number,
): { x: number; y: number }[] {
  const pool = world.map.vehicleSpawns.filter((sp) => {
    const d = Math.hypot(sp.x - startX, sp.y - startY);
    return d >= minDist && d <= maxDist;
  });
  const source = pool.length >= count ? pool : world.map.vehicleSpawns;
  const shuffled = [...source];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(world.rng.next() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  const picked: { x: number; y: number }[] = [];
  for (const sp of shuffled) {
    if (picked.every((p) => Math.hypot(p.x - sp.x, p.y - sp.y) >= minGap)) {
      picked.push({ x: sp.x, y: sp.y });
      if (picked.length >= count) break;
    }
  }
  while (picked.length < count && shuffled.length > 0) {
    const next = shuffled[picked.length % shuffled.length];
    picked.push({ x: next.x, y: next.y });
  }
  return picked;
}

function sortNearestRoute(stops: JobRouteStop[], startX: number, startY: number): JobRouteStop[] {
  const remaining = [...stops];
  const ordered: JobRouteStop[] = [];
  let cx = startX;
  let cy = startY;
  while (remaining.length > 0) {
    let bestIdx = 0;
    let bestD = Infinity;
    for (let i = 0; i < remaining.length; i++) {
      const d = Math.hypot(remaining[i].x - cx, remaining[i].y - cy);
      if (d < bestD) {
        bestD = d;
        bestIdx = i;
      }
    }
    const [chosen] = remaining.splice(bestIdx, 1);
    ordered.push(chosen);
    cx = chosen.x;
    cy = chosen.y;
  }
  return ordered;
}

export const caminhoneiroJob = registerJob({
  id: "caminhoneiro",
  name: "Caminhoneiro",
  icon: "🚛",
  description: "Vá até o Armazém do Porto Sul pegar o caminhão e transporte carga pesada pelas rodovias.",
  vehicleDefId: "caminhao",
  vehicleColor: "#1d4ed8",
  payPerStop: 260,
  completionBonus: 220,
  stopCount: 2,
  requireVehicle: true,
  depotZoneId: "armazem",
  depotLabel: "Armazém do Porto Sul",
  actionLabel: "Descarregar carga",
  generateStops(world, startX, startY) {
    const zoneIds = [
      "posto_br153",
      "porto_nacional",
      "paraiso",
      "cidade_sul",
      "aeroporto",
      "taquarucu",
      "luzimangues",
    ];
    const candidates = zoneIds
      .map((id) => {
        const z = findZone(world.map, id);
        if (!z) return null;
        const pt = findAccessiblePointNear(world, z.x + z.w / 2, z.y + z.h / 2);
        return { z, pt, dist: Math.hypot(pt.x - startX, pt.y - startY) };
      })
      .filter((item): item is NonNullable<typeof item> => !!item && item.dist >= 140);

    const pool = candidates.length >= 2
      ? candidates
      : zoneIds
          .map((id) => {
            const z = findZone(world.map, id);
            if (!z) return null;
            const pt = findAccessiblePointNear(world, z.x + z.w / 2, z.y + z.h / 2);
            return { z, pt, dist: Math.hypot(pt.x - startX, pt.y - startY) };
          })
          .filter((item): item is NonNullable<typeof item> => !!item);

    const shuffled = [...pool];
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(world.rng.next() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    const chosen: JobRouteStop[] = [];
    for (const c of shuffled) {
      if (chosen.some((s) => Math.hypot(s.x - c.pt.x, s.y - c.pt.y) < 120)) continue;
      chosen.push({
        x: c.pt.x,
        y: c.pt.y,
        label: `Entregar carga em ${c.z.name}`,
        reward: 260,
      });
      if (chosen.length >= 2) break;
    }
    if (chosen.length === 0) {
      const fallback = sampleUniqueSpawns(world, startX, startY, 2, 120, 900, 100);
      for (const pt of fallback) {
        chosen.push({
          x: pt.x,
          y: pt.y,
          label: `Entregar carga · ${locate(world.map, pt.x, pt.y)}`,
          reward: 260,
        });
      }
    }
    return chosen;
  },
});

export const ifoodJob = registerJob({
  id: "ifood",
  name: "Entregador iFood",
  icon: "🛵",
  description: "Vá até a Feira Coberta Central pegar a Motoca e faça entregas rápidas com bônus de tempo.",
  vehicleDefId: "motoca",
  vehicleColor: "#e11d48",
  payPerStop: 85,
  completionBonus: 120,
  stopCount: 4,
  requireVehicle: true,
  depotZoneId: "feira",
  depotLabel: "Feira Coberta Central",
  actionLabel: "Entregar pedido",
  generateStops(world, startX, startY) {
    const pts = sampleUniqueSpawns(world, startX, startY, 4, 60, 380, 45);
    return sortNearestRoute(
      pts.map((pt) => ({
        x: pt.x,
        y: pt.y,
        label: `Entregar pedido · ${locate(world.map, pt.x, pt.y)}`,
        reward: 85,
        timeLimit: 50,
        timeBonus: 35,
      })),
      startX,
      startY,
    );
  },
});

export const carteiroJob = registerJob({
  id: "carteiro",
  name: "Carteiro",
  icon: "📮",
  description: "Vá até a Praça dos Girassóis pegar a Kombi dos Correios e entregue encomendas pelos bairros.",
  vehicleDefId: "kombi",
  vehicleColor: "#facc15",
  payPerStop: 70,
  completionBonus: 110,
  stopCount: 5,
  requireVehicle: true,
  depotZoneId: "praca_girassois",
  depotLabel: "Praça dos Girassóis",
  actionLabel: "Entregar correspondência",
  generateStops(world, startX, startY) {
    const pts = sampleUniqueSpawns(world, startX, startY, 5, 45, 320, 36);
    return sortNearestRoute(
      pts.map((pt) => ({
        x: pt.x,
        y: pt.y,
        label: `Caixa postal · ${locate(world.map, pt.x, pt.y)}`,
        reward: 70,
      })),
      startX,
      startY,
    );
  },
});

export const lixeiroJob = registerJob({
  id: "lixeiro",
  name: "Lixeiro",
  icon: "♻️",
  description: "Vá até a Oficina do Seu Raimundo pegar o caminhão de coleta e recolha lixo pela cidade.",
  vehicleDefId: "caminhao",
  vehicleColor: "#16a34a",
  payPerStop: 80,
  completionBonus: 130,
  stopCount: 5,
  requireVehicle: true,
  depotZoneId: "oficina",
  depotLabel: "Oficina do Seu Raimundo",
  actionLabel: "Coletar caçamba",
  generateStops(world, startX, startY) {
    const nearbyTrash = world.map.trash
      .filter((t) => Math.hypot(t.x - startX, t.y - startY) >= 24 && Math.hypot(t.x - startX, t.y - startY) <= 360)
      .sort((a, b) => Math.hypot(a.x - startX, a.y - startY) - Math.hypot(b.x - startX, b.y - startY));

    const picked: JobRouteStop[] = [];
    for (const tp of nearbyTrash) {
      if (!picked.every((p) => Math.hypot(p.x - tp.x, p.y - tp.y) >= 28)) continue;
      // Garante ponto acessível na rua próximo à lixeira/caçamba
      const roadPt = isSolidTile(tileAt(world.map, tp.x, tp.y))
        ? findAccessiblePointNear(world, tp.x, tp.y)
        : { x: tp.x, y: tp.y };
      const tx = Math.max(TILE * 2, Math.min(world.map.width * TILE - TILE * 2, roadPt.x));
      const ty = Math.max(TILE * 2, Math.min(world.map.height * TILE - TILE * 2, roadPt.y));
      picked.push({
        x: tx,
        y: ty,
        label: `Coletar lixo · ${locate(world.map, tx, ty)}`,
        reward: 80,
      });
      if (picked.length >= 5) break;
    }

    if (picked.length < 5) {
      const fallback = sampleUniqueSpawns(world, startX, startY, 5 - picked.length, 40, 320, 32);
      for (const pt of fallback) {
        picked.push({
          x: pt.x,
          y: pt.y,
          label: `Coletar lixo · ${locate(world.map, pt.x, pt.y)}`,
          reward: 80,
        });
      }
    }
    return sortNearestRoute(picked.slice(0, 5), startX, startY);
  },
});

export const DEFAULT_JOBS: JobDef[] = [caminhoneiroJob, ifoodJob, carteiroJob, lixeiroJob];
