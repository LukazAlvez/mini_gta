import { addItemToInventory, CONSUMABLE_ITEMS, getBagCapacity, type InvItem } from "../content/items";
import type { Entity } from "../ecs/components";
import type { System } from "../ecs/simulation";
import type { GameWorld } from "../ecs/world";
import type { FarmPlotNetState } from "../net/protocol";
import { getAllServicePoints } from "../world/cityGen";
import { raiseWanted } from "./police";

export interface CropDef {
  seedId: string;
  harvestId: string;
  name: string;
  growSeconds: number;
  harvestQty: number;
  illicit: boolean;
  color: string;
}

export const CROP_DEFS: Record<string, CropDef> = {
  seed_milho: {
    seedId: "seed_milho",
    harvestId: "crop_milho",
    name: "Milho",
    growSeconds: 28,
    harvestQty: 2,
    illicit: false,
    color: "#facc15",
  },
  seed_tomate: {
    seedId: "seed_tomate",
    harvestId: "crop_tomate",
    name: "Tomate",
    growSeconds: 34,
    harvestQty: 2,
    illicit: false,
    color: "#ef4444",
  },
  seed_soja: {
    seedId: "seed_soja",
    harvestId: "crop_soja",
    name: "Soja",
    growSeconds: 38,
    harvestQty: 2,
    illicit: false,
    color: "#a3e635",
  },
  seed_cafe: {
    seedId: "seed_cafe",
    harvestId: "crop_cafe",
    name: "Café",
    growSeconds: 45,
    harvestQty: 2,
    illicit: false,
    color: "#92400e",
  },
  seed_erva: {
    seedId: "seed_erva",
    harvestId: "raw_erva",
    name: "Erva Clandestina",
    growSeconds: 40,
    harvestQty: 2,
    illicit: true,
    color: "#a855f7",
  },
};

interface PlotRuntime {
  id: string;
  x: number;
  y: number;
  illicit: boolean;
  cropId: string | null;
  progress: number;
  ownerId: string | null;
}

function storeHarvestItem(w: GameWorld, player: Entity, item: InvItem): "inv" | "trunk" | "full" {
  const c = player.character!;
  if (addItemToInventory(c.inventory, getBagCapacity(c.bag), item)) return "inv";

  let nearestTrunk: Entity | undefined;
  let bestD = 15;
  for (const v of w.vehicles()) {
    if (!v.vehicle || v.vehicle.wrecked || v.vehicle.burning > 0) continue;
    const d = Math.hypot(v.t.x - player.t.x, v.t.y - player.t.y);
    if (d < bestD) {
      bestD = d;
      nearestTrunk = v;
    }
  }
  if (nearestTrunk?.vehicle && addItemToInventory(nearestTrunk.vehicle.trunk, nearestTrunk.vehicle.trunkCapacity, item)) {
    return "trunk";
  }
  return "full";
}

/** Sistema de plantio, crescimento em tempo real, processamento ilícito e comércio. */
export class FarmingSystem implements System {
  name = "farming";
  private plots = new Map<string, PlotRuntime>();
  private initialized = false;

  private ensureInit(w: GameWorld) {
    if (this.initialized) return;
    this.initialized = true;
    for (const field of w.map.farmFields ?? []) {
      for (const spot of field.plots) {
        this.plots.set(spot.id, {
          id: spot.id,
          x: spot.x,
          y: spot.y,
          illicit: spot.illicit,
          cropId: null,
          progress: 0,
          ownerId: null,
        });
      }
    }
  }

  update(w: GameWorld, dt: number) {
    this.ensureInit(w);
    for (const p of this.plots.values()) {
      if (!p.cropId || p.progress >= 1) continue;
      const def = CROP_DEFS[p.cropId];
      if (!def) continue;
      p.progress = Math.min(1, p.progress + dt / def.growSeconds);
    }
  }

  interactPlot(w: GameWorld, player: Entity | undefined, plotId: string) {
    this.ensureInit(w);
    if (!player?.character || player.health?.dead) return;
    if (player.character.vehicleId != null) {
      w.emitNet({ type: "toast", text: "🌱 Desça do veículo para mexer na plantação!", color: "#facc15" });
      return;
    }
    const plot = this.plots.get(plotId);
    if (!plot || Math.hypot(player.t.x - plot.x, player.t.y - plot.y) > 4.2) return;

    const c = player.character;

    // Canteiro vazio -> plantar semente compatível
    if (!plot.cropId) {
      const seedIdx = c.inventory.findIndex((it) => {
        if (it.kind !== "seed" || it.qty <= 0) return false;
        const cd = CROP_DEFS[it.id];
        return !!cd && cd.illicit === plot.illicit;
      });
      if (seedIdx < 0) {
        w.emitNet({
          type: "toast",
          text: plot.illicit
            ? "🌿 Compre Semente Clandestina com o Contato Ilícito primeiro!"
            : "🌱 Compre sementes na Feira Coberta Central antes de plantar!",
          color: "#f9c80e",
        });
        return;
      }
      const slot = c.inventory[seedIdx];
      const def = CROP_DEFS[slot.id]!;
      slot.qty -= 1;
      if (slot.qty <= 0) c.inventory.splice(seedIdx, 1);

      plot.cropId = def.seedId;
      plot.progress = 0;
      plot.ownerId = c.playerId;
      w.emitNet({
        type: "toast",
        text: `🌱 Plantou ${def.name}! Aguarde crescer (${def.growSeconds}s).`,
        color: plot.illicit ? "#c084fc" : "#22c55e",
      });
      return;
    }

    const def = CROP_DEFS[plot.cropId];
    if (!def) {
      plot.cropId = null;
      plot.progress = 0;
      return;
    }

    if (plot.progress < 1) {
      w.emitNet({
        type: "toast",
        text: `🌱 ${def.name} crescendo: ${Math.round(plot.progress * 100)}%`,
        color: "#a3e635",
      });
      return;
    }

    // Colher
    const harvestDef = CONSUMABLE_ITEMS[def.harvestId];
    if (!harvestDef) return;
    const where = storeHarvestItem(w, player, {
      id: harvestDef.id,
      kind: harvestDef.kind,
      qty: def.harvestQty,
    });
    if (where === "full") {
      w.emitNet({
        type: "toast",
        text: "🎒 Mochila e porta-malas cheios! Esvazie espaço antes de colher.",
        color: "#ef4444",
      });
      return;
    }

    plot.cropId = null;
    plot.progress = 0;
    plot.ownerId = null;
    w.emitNet({
      type: "toast",
      text: `${harvestDef.icon} Colheu ${def.harvestQty}x ${harvestDef.name}${where === "trunk" ? " (no porta-malas!)" : "!"}`,
      color: plot.illicit ? "#c084fc" : "#2ecc71",
    });
  }

  /** Ação de área com o Trator Agrícola: planta sementes ou colhe canteiros em 6,8 m (+1 bônus). */
  interactWithTractor(w: GameWorld, player: Entity | undefined) {
    this.ensureInit(w);
    if (!player?.character || player.health?.dead || player.character.vehicleId == null) return;
    const veh = w.get(player.character.vehicleId);
    if (!veh?.vehicle || w.content.vehicle(veh.vehicle.defId).model !== "trator") return;

    const c = player.character;
    let planted = 0;
    let harvested = 0;
    let anyFull = false;
    let growing = 0;

    for (const plot of this.plots.values()) {
      if (Math.hypot(veh.t.x - plot.x, veh.t.y - plot.y) > 6.8) continue;

      if (!plot.cropId) {
        const seedIdx = c.inventory.findIndex((it) => {
          if (it.kind !== "seed" || it.qty <= 0) return false;
          const cd = CROP_DEFS[it.id];
          return !!cd && cd.illicit === plot.illicit;
        });
        if (seedIdx >= 0) {
          const slot = c.inventory[seedIdx];
          const def = CROP_DEFS[slot.id]!;
          slot.qty -= 1;
          if (slot.qty <= 0) c.inventory.splice(seedIdx, 1);
          plot.cropId = def.seedId;
          plot.progress = 0;
          plot.ownerId = c.playerId;
          planted++;
        }
        continue;
      }

      if (plot.progress >= 1) {
        const def = CROP_DEFS[plot.cropId];
        const harvestDef = def ? CONSUMABLE_ITEMS[def.harvestId] : undefined;
        if (!def || !harvestDef) continue;
        const where = storeHarvestItem(w, player, {
          id: harvestDef.id,
          kind: harvestDef.kind,
          qty: def.harvestQty + 1,
        });
        if (where === "full") {
          anyFull = true;
          continue;
        }
        plot.cropId = null;
        plot.progress = 0;
        plot.ownerId = null;
        harvested++;
      } else {
        growing++;
      }
    }

    if (harvested > 0 || planted > 0) {
      const parts: string[] = [];
      if (harvested > 0) parts.push(`${harvested} colhido(s) (+bônus!)`);
      if (planted > 0) parts.push(`${planted} plantado(s)`);
      w.emitNet({
        type: "toast",
        text: `🚜 Trator: ${parts.join(" · ")}`,
        color: "#22c55e",
      });
    } else if (anyFull) {
      w.emitNet({
        type: "toast",
        text: "🎒 Mochila e porta-malas cheios! Esvazie antes de colher.",
        color: "#ef4444",
      });
    } else if (growing > 0) {
      w.emitNet({
        type: "toast",
        text: `🚜 ${growing} canteiro(s) ainda em crescimento aqui perto.`,
        color: "#a3e635",
      });
    } else {
      w.emitNet({
        type: "toast",
        text: "🚜 Aproxime-se de canteiros (ou compre sementes na Feira) para trabalhar!",
        color: "#f9c80e",
      });
    }
  }

  buySeed(w: GameWorld, player: Entity | undefined, seedId: string) {
    if (!player?.character || player.health?.dead) return;
    const def = CONSUMABLE_ITEMS[seedId];
    const crop = CROP_DEFS[seedId];
    if (!def || !crop) return;
    const c = player.character;

    const pts = getAllServicePoints(w.map);
    const reqKind = crop.illicit ? "contato_ilicito" : "mercado_agricola";
    const inInterior = !crop.illicit && c.interiorId === "mercado";
    const near =
      inInterior || pts.some((s) => s.id === reqKind && Math.hypot(player.t.x - s.x, player.t.y - s.y) <= 9.0);
    if (!near) {
      w.emitNet({
        type: "toast",
        text: crop.illicit ? "Aproxime-se do Contato Ilícito!" : "Aproxime-se da Feira / Mercado!",
        color: "#ef4444",
      });
      return;
    }

    if (c.money < def.price) {
      w.emitNet({ type: "toast", text: `Precisa de R$ ${def.price} para ${def.name}.`, color: "#e74c3c" });
      return;
    }
    const ok = addItemToInventory(c.inventory, getBagCapacity(c.bag), {
      id: def.id,
      kind: def.kind,
      qty: 1,
    });
    if (!ok) {
      w.emitNet({ type: "toast", text: "Mochila cheia!", color: "#ef4444" });
      return;
    }
    c.money -= def.price;
    w.emitNet({ type: "toast", text: `${def.icon} Comprou 1x ${def.name}!`, color: "#2ecc71" });
  }

  processIllicit(w: GameWorld, player: Entity | undefined) {
    if (!player?.character || player.health?.dead) return;
    const pts = getAllServicePoints(w.map);
    const nearLab = pts.some((s) => s.id === "lab_clandestino" && Math.hypot(player.t.x - s.x, player.t.y - s.y) <= 7.5);
    if (!nearLab) {
      w.emitNet({ type: "toast", text: "🧪 Aproxime-se da Bancada Clandestina!", color: "#ef4444" });
      return;
    }

    const c = player.character;
    let totalRaw = 0;
    for (let i = c.inventory.length - 1; i >= 0; i--) {
      if (c.inventory[i].id === "raw_erva") {
        totalRaw += c.inventory[i].qty;
        c.inventory.splice(i, 1);
      }
    }

    const nearbyVehs: Entity[] = [];
    for (const v of w.vehicles()) {
      if (!v.vehicle || v.vehicle.wrecked) continue;
      if (Math.hypot(v.t.x - player.t.x, v.t.y - player.t.y) <= 14) {
        nearbyVehs.push(v);
        for (let i = v.vehicle.trunk.length - 1; i >= 0; i--) {
          if (v.vehicle.trunk[i].id === "raw_erva") {
            totalRaw += v.vehicle.trunk[i].qty;
            v.vehicle.trunk.splice(i, 1);
          }
        }
      }
    }

    if (totalRaw <= 0) {
      w.emitNet({
        type: "toast",
        text: "🍃 Traga Folha Bruta das clareiras na mata para processar!",
        color: "#f9c80e",
      });
      return;
    }

    let left = totalRaw;
    const packDef = CONSUMABLE_ITEMS.pack_droga;
    // Tenta pôr no inventário primeiro e o resto no porta-malas de veículo próximo
    while (left > 0) {
      const batch = Math.min(left, packDef.maxStack);
      if (addItemToInventory(c.inventory, getBagCapacity(c.bag), { id: "pack_droga", kind: "illicit_pack", qty: batch })) {
        left -= batch;
        continue;
      }
      let storedVeh = false;
      for (const nv of nearbyVehs) {
        if (
          nv.vehicle &&
          addItemToInventory(nv.vehicle.trunk, nv.vehicle.trunkCapacity, {
            id: "pack_droga",
            kind: "illicit_pack",
            qty: batch,
          })
        ) {
          left -= batch;
          storedVeh = true;
          break;
        }
      }
      if (!storedVeh) break;
    }

    const packed = totalRaw - left;
    if (left > 0) {
      // Devolve sobra crua
      addItemToInventory(c.inventory, getBagCapacity(c.bag), { id: "raw_erva", kind: "illicit_raw", qty: left });
    }
    if (packed > 0) {
      w.emitNet({
        type: "toast",
        text: `🧪 Processou e embalou ${packed}x Pacote Clandestino!`,
        color: "#c084fc",
      });
    } else {
      w.emitNet({ type: "toast", text: "🎒 Sem espaço para armazenar pacotes!", color: "#ef4444" });
    }
  }

  sellProducts(w: GameWorld, player: Entity | undefined, mode: "legal" | "illicit") {
    if (!player?.character || player.health?.dead) return;
    const pts = getAllServicePoints(w.map);
    const pointId = mode === "illicit" ? "contato_ilicito" : "mercado_agricola";
    const inInterior = mode === "legal" && player.character!.interiorId === "mercado";
    const nearPt = inInterior
      ? { x: player.t.x, y: player.t.y }
      : pts.find((s) => s.id === pointId && Math.hypot(player.t.x - s.x, player.t.y - s.y) <= 9.5);
    if (!nearPt) {
      w.emitNet({
        type: "toast",
        text: mode === "illicit" ? "Aproxime-se de um Contato Ilícito!" : "Aproxime-se da Feira / Mercado!",
        color: "#ef4444",
      });
      return;
    }

    const matchKind = mode === "illicit" ? "illicit_pack" : "crop";
    let totalQty = 0;
    let totalEarned = 0;

    const extractFromList = (list: InvItem[]) => {
      for (let i = list.length - 1; i >= 0; i--) {
        const it = list[i];
        if (it.kind !== matchKind) continue;
        const def = CONSUMABLE_ITEMS[it.id];
        const unit = def?.sellPrice ?? def?.price ?? 0;
        if (unit <= 0) continue;
        totalQty += it.qty;
        totalEarned += unit * it.qty;
        list.splice(i, 1);
      }
    };

    const c = player.character;
    extractFromList(c.inventory);
    for (const v of w.vehicles()) {
      if (!v.vehicle || v.vehicle.wrecked) continue;
      if (Math.hypot(v.t.x - nearPt.x, v.t.y - nearPt.y) <= 16 || Math.hypot(v.t.x - player.t.x, v.t.y - player.t.y) <= 16) {
        extractFromList(v.vehicle.trunk);
      }
    }

    if (totalQty <= 0) {
      w.emitNet({
        type: "toast",
        text:
          mode === "illicit"
            ? "📦 Sem Pacotes Embalados na mochila ou porta-malas!"
            : "🌽 Sem colheita na mochila ou porta-malas para vender!",
        color: "#f9c80e",
      });
      return;
    }

    c.money += totalEarned;
    w.emitNet({
      type: "toast",
      text: `${mode === "illicit" ? "💰 Venda clandestina" : "🌾 Colheita vendida"} (${totalQty} un): +R$ ${totalEarned}!`,
      color: "#2ecc71",
    });

    if (mode === "illicit") {
      let copNear = false;
      for (const e of w.characters()) {
        if (e.ai?.kind === "police" && !e.health?.dead && Math.hypot(e.t.x - player.t.x, e.t.y - player.t.y) <= 65) {
          copNear = true;
          break;
        }
      }
      if (!copNear) {
        for (const v of w.vehicles()) {
          if (v.vehicle?.defId === "viatura" && !v.vehicle.wrecked && Math.hypot(v.t.x - player.t.x, v.t.y - player.t.y) <= 65) {
            copNear = true;
            v.vehicle.siren = true;
            break;
          }
        }
      }
      if (copNear || w.rng.chance(0.28)) {
        raiseWanted(w, player, Math.max(2, c.wanted));
        w.emitNet({
          type: "toast",
          text: copNear
            ? "🚨 A polícia flagrou a transação ilícita!"
            : "🚨 Denúncia anônima! Polícia acionada para o local!",
          color: "#ef4444",
        });
      }
    }
  }

  getActivePlotsState(): FarmPlotNetState[] {
    const out: FarmPlotNetState[] = [];
    for (const p of this.plots.values()) {
      if (!p.cropId) continue;
      const stage: 1 | 2 | 3 = p.progress >= 1 ? 3 : p.progress >= 0.45 ? 2 : 1;
      out.push({
        id: p.id,
        cropId: p.cropId,
        progress: Number(p.progress.toFixed(2)),
        stage,
      });
    }
    return out;
  }
}
