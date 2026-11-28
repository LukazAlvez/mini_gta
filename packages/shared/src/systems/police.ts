import type { CharacterAppearance } from "../content/appearance";
import type { Entity } from "../ecs/components";
import type { System } from "../ecs/simulation";
import type { GameWorld } from "../ecs/world";
import type { GamePlugin } from "../game";
import { clamp, wrapAngle } from "../math";
import { raycastMap, resolveCircleVsMap } from "../physics/collision";
import { getAllServicePoints } from "../world/cityGen";
import { computeLeadAim, isInAnyPlayerView, steerFootAroundObstacles, steerVehiclePursuit } from "./aiHelpers";
import { exitVehicle } from "./character";

export const POLICE_APPEARANCE: CharacterAppearance = {
  skin: "parda",
  hairStyle: "curto",
  hairColor: "#1b1410",
  topStyle: "camisa",
  topColor: "#1b2e4b",
  topAccent: "#d4a017",
  bottomStyle: "calca",
  bottomColor: "#132036",
  shoeStyle: "bota",
  shoeColor: "#15171c",
  accessory: "bone",
  accessoryColor: "#16263f",
};

const SKINS: readonly CharacterAppearance["skin"][] = ["clara", "dourada", "parda", "morena", "retinta"];

function makePoliceAppearance(w: GameWorld): CharacterAppearance {
  return { ...POLICE_APPEARANCE, skin: w.rng.pick(SKINS) };
}

/** Eleva o nível de procurado (1 a 5 estrelas) do jogador e reinicia o tempo de fuga. */
export function raiseWanted(w: GameWorld, player: Entity, minStars: number) {
  const c = player.character;
  if (!c?.playerId || player.health?.dead) return;
  const prev = c.wanted;
  const next = clamp(Math.max(prev, Math.round(minStars)), 1, 5);
  c.wanted = next;
  c.wantedHidden = false;
  c.wantedCooldown = 16 + next * 3.5;
  if (next > prev) {
    w.emitNet({
      type: "toast",
      text: `🚨 ${c.name}: PROCURADO ${"★".repeat(next)}`,
      color: "#60a5fa",
    });
  }
}

/** Limpa imediatamente o nível de procurado de um jogador. */
export function clearWanted(w: GameWorld, player: Entity, silent = false) {
  const c = player.character;
  if (!c || c.wanted <= 0) return;
  c.wanted = 0;
  c.wantedCooldown = 0;
  c.wantedHidden = false;
  if (!silent && c.playerId) {
    w.emitNet({ type: "toast", text: `${c.name} despistou a Polícia Militar!`, color: "#7dd3fc" });
  }
}

function resolveAttackerPlayer(w: GameWorld, attackerId: number | null): Entity | null {
  const ent = w.get(attackerId);
  if (ent?.character?.playerId) return ent;
  return null;
}

const POLICE_CAPS = [
  { units: 0, cops: 0, weapons: ["pistola9mm"] },
  { units: 1, cops: 2, weapons: ["pistola9mm"] },
  { units: 2, cops: 3, weapons: ["pistola9mm"] },
  { units: 3, cops: 5, weapons: ["pistola9mm", "cartucheira"] },
  { units: 4, cops: 7, weapons: ["carabina", "escopeta_tatica"] },
  { units: 4, cops: 9, weapons: ["carabina", "escopeta_tatica", "scar"] },
];

/** Sistema de Polícia Militar e estrelas de procurado (GTA Wanted Level 1–5★), bloqueios, helicóptero e assaltos. */
export function createPoliceSystem(): System {
  let dispatchCd = 0;
  let calmTimer = 0;
  let roadblockCd = 0;
  let heliCalmTimer = 0;
  const robberyProgress = new Map<number, { svcKey: string; t: number; warned: boolean }>();
  const robberyCooldown = new Map<string, number>();

  return {
    name: "police",
    init(w) {
      w.events.on("damaged", ({ targetId, attackerId, cause }) => {
        const atk = resolveAttackerPlayer(w, attackerId);
        if (!atk) return;
        const target = w.get(targetId);
        if (!target) return;
        if (target.ai?.kind === "police") {
          raiseWanted(w, atk, Math.max(2, (atk.character?.wanted ?? 0) + 1));
        } else if (target.ai?.kind === "civilian") {
          raiseWanted(w, atk, cause === "explosion" || cause === "fire" ? 2 : 1);
        } else if (target.vehicle?.defId === "viatura" && target.tags.policeUnit) {
          raiseWanted(w, atk, 2);
        }
      });

      w.events.on("killed", ({ victimId, attackerId }) => {
        const atk = resolveAttackerPlayer(w, attackerId);
        if (!atk) return;
        const victim = w.get(victimId);
        if (!victim) return;
        if (victim.ai?.kind === "police") {
          raiseWanted(w, atk, Math.min(5, Math.max(2, (atk.character?.wanted ?? 0) + 1)));
        } else if (victim.ai?.kind === "civilian") {
          raiseWanted(w, atk, Math.min(3, Math.max(2, (atk.character?.wanted ?? 0) + 1)));
        }
      });

      w.events.on("vehicleEntered", ({ characterId, vehicleId, seat }) => {
        const ch = w.get(characterId);
        const veh = w.get(vehicleId);
        if (!ch?.character?.playerId || !veh?.vehicle) return;
        if (veh.vehicle.defId === "viatura") {
          raiseWanted(w, ch, 2);
          return;
        }

        // Furto de veículo que não pertence ao jogador sob testemunho policial
        const isUnowned = veh.vehicle.ownerId !== ch.character.playerId;
        if (seat === 0 && isUnowned && !veh.tags.mission && !veh.tags.stolen) {
          let witnessCopVeh: Entity | null = null;
          let witnessed = false;
          const canSeeVehicle = (ox: number, oy: number) => {
            const dx = veh.t.x - ox;
            const dy = veh.t.y - oy;
            const dist = Math.hypot(dx, dy);
            if (dist > 44) return false;
            if (dist <= 3.5) return true;
            return raycastMap(w.map, ox, oy, dx / dist, dy / dist, dist) >= dist - 1.2;
          };

          for (const e of w.characters()) {
            if (e.ai?.kind === "police" && !e.health?.dead && canSeeVehicle(e.t.x, e.t.y)) {
              witnessed = true;
              if (e.character?.vehicleId != null) {
                const pv = w.get(e.character.vehicleId);
                if (pv?.vehicle && !pv.vehicle.wrecked) witnessCopVeh = pv;
              }
              break;
            }
          }
          if (!witnessed) {
            for (const v of w.vehicles()) {
              if (v.id === veh.id || !v.vehicle || v.vehicle.defId !== "viatura" || v.vehicle.wrecked) continue;
              if (v.vehicle.seats[0] == null && !v.vehicle.siren) continue;
              if (canSeeVehicle(v.t.x, v.t.y)) {
                witnessed = true;
                witnessCopVeh = v;
                break;
              }
            }
          }
          if (witnessed) {
            veh.tags.stolen = true;
            raiseWanted(w, ch, Math.max(1, ch.character.wanted));
            if (witnessCopVeh?.vehicle) witnessCopVeh.vehicle.siren = true;
            w.emitNet({
              type: "toast",
              text: "🚨 A polícia testemunhou o furto do veículo!",
              color: "#ef4444",
            });
          }
        }
      });
    },

    update(w, dt) {
      const wantedPlayers: Entity[] = [];
      let maxWanted = 0;
      const cops: Entity[] = [];

      for (const e of w.characters()) {
        if (e.ai?.kind === "police" && !e.health?.dead) {
          cops.push(e);
        } else if (e.character?.playerId) {
          if (e.health?.dead) {
            if (e.character.wanted > 0) clearWanted(w, e, true);
          } else if (e.character.wanted > 0) {
            wantedPlayers.push(e);
            if (e.character.wanted > maxWanted) maxWanted = e.character.wanted;
          }
        }
      }

      // 1. Atualiza estado de visibilidade e contagem regressiva de fuga
      for (const p of wantedPlayers) {
        const c = p.character!;
        let spotted = false;
        for (const cop of cops) {
          const dx = p.t.x - cop.t.x;
          const dy = p.t.y - cop.t.y;
          const d = Math.hypot(dx, dy);
          if (d > 42) continue;
          if (d < 1.2 || raycastMap(w.map, cop.t.x, cop.t.y, dx / d, dy / d, d) >= d - 0.8) {
            spotted = true;
            break;
          }
        }
        if (spotted) {
          c.wantedHidden = false;
          c.wantedCooldown = 16 + c.wanted * 3.5;
        } else {
          c.wantedHidden = true;
          c.wantedCooldown -= dt;
          if (c.wantedCooldown <= 0) clearWanted(w, p, false);
        }
      }

      // 2. Despawna unidades policiais antigas quando ninguém mais é procurado
      if (maxWanted === 0) {
        calmTimer += dt;
        if (calmTimer > 10 && cops.length > 0) {
          for (const cop of cops) {
            if (cop.character?.vehicleId != null) exitVehicle(w, cop);
            w.remove(cop.id);
          }
        }
        if (calmTimer > 12) {
          const players = [...w.players()];
          for (const v of [...w.vehicles()]) {
            if (!v.tags.policeUnit || v.vehicle!.seats.some((s) => s != null)) continue;
            if (players.every((p) => Math.hypot(p.t.x - v.t.x, p.t.y - v.t.y) > 45)) {
              w.remove(v.id);
            }
          }
        }
      } else {
        calmTimer = 0;
        // 3. Despacha viaturas PM e policiais conforme nível máximo de procurado
        dispatchCd -= dt;
        const cap = POLICE_CAPS[maxWanted] ?? POLICE_CAPS[1];
        const activePoliceVehs = [...w.vehicles()].filter(
          (v) => v.tags.policeUnit && !v.vehicle!.wrecked && v.vehicle!.burning <= 0 && v.vehicle!.seats[0] != null,
        );

        if (dispatchCd <= 0 && cops.length < cap.cops && activePoliceVehs.length < cap.units) {
          dispatchCd = Math.max(2.0, 5.5 - maxWanted * 0.7);
          const anchor = wantedPlayers[Math.floor(w.rng.next() * wantedPlayers.length)];
          if (anchor) {
            const spawned = spawnPoliceSquad(
              w,
              anchor,
              cap.weapons,
              Math.min(2, cap.cops - cops.length),
              maxWanted,
            );
            cops.push(...spawned);
          }
        }

        // Bloqueios na via (4★ e 5★)
        roadblockCd -= dt;
        const activeRoadblocks = [...w.vehicles()].filter((v) => v.tags.roadblock && !v.vehicle!.wrecked).length;
        if (maxWanted >= 4 && roadblockCd <= 0 && activeRoadblocks < 2 && wantedPlayers.length > 0) {
          roadblockCd = 28;
          const anchor = wantedPlayers[0];
          const rbCops = spawnPoliceRoadblock(w, anchor, cap.weapons, maxWanted);
          cops.push(...rbCops);
        }
      }

      // 3b. Helicóptero da PM (5★)
      updatePoliceHelicopter(w, wantedPlayers, maxWanted, dt, (v) => { heliCalmTimer = v; }, () => heliCalmTimer);

      // 3c. Assaltos rápidos a lojas / postos ao mirar com arma (a pé)
      updateStoreRobberies(w, dt, robberyProgress, robberyCooldown);

      // 4. IA Policial (dirigindo viatura, drive-by de carona ou perseguindo a pé)
      for (const cop of cops) {
        updatePoliceAi(w, cop, wantedPlayers, dt);
      }
    },
  };
}

function spawnPoliceRoadblock(w: GameWorld, target: Entity, weapons: string[], wantedLevel: number): Entity[] {
  const allPlayers = [...w.players()];
  const fwdX = Math.cos(target.t.rot);
  const fwdY = Math.sin(target.t.rot);
  let chosen: (typeof w.map.vehicleSpawns)[number] | null = null;
  let bestScore = Infinity;

  for (const sp of w.map.vehicleSpawns) {
    const dx = sp.x - target.t.x;
    const dy = sp.y - target.t.y;
    const d = Math.hypot(dx, dy);
    if (d < 92 || d > 165) continue;
    const dot = (dx / d) * fwdX + (dy / d) * fwdY;
    if (dot < 0.25) continue;
    if (isInAnyPlayerView(w, allPlayers, sp.x, sp.y, "vehicle")) continue;
    let busy = false;
    for (const v of w.vehicles()) {
      if (Math.hypot(v.t.x - sp.x, v.t.y - sp.y) < 6) {
        busy = true;
        break;
      }
    }
    if (busy) continue;
    const score = d - dot * 15;
    if (score < bestScore) {
      bestScore = score;
      chosen = sp;
    }
  }
  if (!chosen) return [];

  const veh = w.spawnVehicle("viatura", chosen.x, chosen.y, wrapAngle(chosen.rot + Math.PI / 2));
  veh.vehicle!.siren = true;
  veh.vehicle!.armored = true;
  veh.tags.policeUnit = true;
  veh.tags.roadblock = true;

  const crew: Entity[] = [];
  for (let i = 0; i < 2; i++) {
    const weap = weapons[Math.min(i, weapons.length - 1)] ?? "carabina";
    const ox = chosen.x + Math.cos(chosen.rot) * (i === 0 ? -2.2 : 2.2);
    const oy = chosen.y + Math.sin(chosen.rot) * (i === 0 ? -2.2 : 2.2);
    const cop = w.spawnCharacter({
      x: ox,
      y: oy,
      rot: wrapAngle(chosen.rot + Math.PI),
      name: "BOPE Tático",
      color: "#1e3a8a",
      appearance: makePoliceAppearance(w),
      weapons: [weap],
      hp: wantedLevel === 5 ? 140 : 120,
    });
    resolveCircleVsMap(w.map, cop.t, 0.4);
    cop.character!.armor = wantedLevel === 5 ? 90 : 60;
    cop.character!.bag = "tactical";
    cop.ai = {
      kind: "police",
      targetId: target.id,
      vehicleId: null,
      think: 0,
      strafe: i === 0 ? 1 : -1,
      stuckTimer: 0,
    };
    crew.push(cop);
  }
  w.emitNet({ type: "toast", text: "🚧 Bloqueio do BOPE montado à frente!", color: "#ef4444" });
  return crew;
}

function updatePoliceHelicopter(
  w: GameWorld,
  wantedPlayers: Entity[],
  maxWanted: number,
  dt: number,
  setCalm: (v: number) => void,
  getCalm: () => number,
) {
  let heli: Entity | null = null;
  for (const e of w.entities.values()) {
    if (e.kind === "prop" && e.tags.policeHeli) {
      heli = e;
      break;
    }
  }
  const fiveStar = wantedPlayers.find((p) => (p.character?.wanted ?? 0) >= 5);
  if (maxWanted >= 5 && fiveStar) {
    setCalm(0);
    if (!heli) {
      const aim = fiveStar.character?.aim ?? fiveStar.t.rot;
      const ang = aim + Math.PI + (w.rng.next() - 0.5) * 1.1;
      heli = w.add({
        kind: "prop",
        t: { x: fiveStar.t.x + Math.cos(ang) * 135, y: fiveStar.t.y + Math.sin(ang) * 135, rot: ang + Math.PI },
        vel: { x: 0, y: 0 },
        tags: { policeHeli: true, targetX: fiveStar.t.x, targetY: fiveStar.t.y, fireCd: 1.4 },
      });
      w.emitNet({ type: "toast", text: "🚁 Helicóptero Águia da PM em perseguição (5★)!", color: "#ef4444", big: true });
    }
    const orbitAng = w.time * 0.55;
    const goalX = fiveStar.t.x + Math.cos(orbitAng) * 12;
    const goalY = fiveStar.t.y + Math.sin(orbitAng) * 12;
    const dx = goalX - heli.t.x;
    const dy = goalY - heli.t.y;
    const d = Math.hypot(dx, dy);
    const spd = Math.min(16, d * 2.2);
    if (d > 0.2) {
      heli.vel.x = (dx / d) * spd;
      heli.vel.y = (dy / d) * spd;
      heli.t.x += heli.vel.x * dt;
      heli.t.y += heli.vel.y * dt;
      heli.t.rot = Math.atan2(fiveStar.t.y - heli.t.y, fiveStar.t.x - heli.t.x);
    }
    heli.tags.targetX = Math.round(fiveStar.t.x * 100) / 100;
    heli.tags.targetY = Math.round(fiveStar.t.y * 100) / 100;

    let fireCd = Number(heli.tags.fireCd ?? 1.4) - dt;
    const distToTarget = Math.hypot(fiveStar.t.x - heli.t.x, fiveStar.t.y - heli.t.y);
    if (fireCd <= 0 && distToTarget < 26 && !fiveStar.health?.dead) {
      fireCd = 1.4;
      const aimAng = Math.atan2(fiveStar.t.y - heli.t.y, fiveStar.t.x - heli.t.x) + (w.rng.next() - 0.5) * 0.14;
      const hx = heli.t.x + Math.cos(aimAng) * distToTarget;
      const hy = heli.t.y + Math.sin(aimAng) * distToTarget;
      w.emitNet({
        type: "shot",
        x0: heli.t.x,
        y0: heli.t.y,
        x1: hx,
        y1: hy,
        color: "#f87171",
        weaponId: "carabina",
        shooterId: heli.id,
      });
      if (w.rng.chance(0.62)) {
        const dmgTarget = fiveStar.character?.vehicleId != null ? w.get(fiveStar.character.vehicleId) : fiveStar;
        if (dmgTarget) {
          w.damage(dmgTarget.id, 9, heli.id, "bullet", "carabina");
          w.emitNet({
            type: "impact",
            x: dmgTarget.t.x,
            y: dmgTarget.t.y,
            blood: !!dmgTarget.character,
            metal: !!dmgTarget.vehicle,
          });
        }
      }
    }
    heli.tags.fireCd = fireCd;
  } else if (heli) {
    const c = getCalm() + dt;
    setCalm(c);
    heli.t.x += Math.cos(heli.t.rot) * 18 * dt;
    heli.t.y += Math.sin(heli.t.rot) * 18 * dt;
    if (c >= 6) w.remove(heli.id);
  }
}

function updateStoreRobberies(
  w: GameWorld,
  dt: number,
  progress: Map<number, { svcKey: string; t: number; warned: boolean }>,
  cooldown: Map<string, number>,
) {
  for (const [k, t] of cooldown) {
    if (t - dt <= 0) cooldown.delete(k);
    else cooldown.set(k, t - dt);
  }

  const points = getAllServicePoints(w.map);
  for (const p of w.players()) {
    const c = p.character;
    if (!c || p.health?.dead || c.vehicleId != null || !c.aiming || c.current < 0) {
      progress.delete(p.id);
      continue;
    }
    let hitSvc: { key: string } | null = null;
    for (const sp of points) {
      if (sp.id !== "armas" && sp.id !== "comida_feira" && sp.id !== "comida_orla" && sp.id !== "oficina") {
        continue;
      }
      if (Math.hypot(p.t.x - sp.x, p.t.y - sp.y) <= 7.0) {
        const key = `${sp.id}:${Math.round(sp.x)}:${Math.round(sp.y)}`;
        if (!cooldown.has(key)) hitSvc = { key };
        break;
      }
    }
    if (!hitSvc) {
      progress.delete(p.id);
      continue;
    }
    let st = progress.get(p.id);
    if (!st || st.svcKey !== hitSvc.key) {
      st = { svcKey: hitSvc.key, t: 0, warned: false };
      progress.set(p.id, st);
    }
    st.t += dt;
    if (st.t >= 0.4 && !st.warned) {
      st.warned = true;
      w.emitNet({ type: "toast", text: "🔫 Assaltando o caixa... mantenha a mira!", color: "#f9c80e" });
    }
    if (st.t >= 2.2) {
      const loot = 180 + Math.floor(w.rng.next() * 170);
      c.money += loot;
      cooldown.set(hitSvc.key, 60);
      progress.delete(p.id);
      raiseWanted(w, p, Math.max(2, c.wanted + 2));
      w.emitNet({
        type: "toast",
        text: `💰 Assalto concluído: +R$ ${loot}! Polícia acionada!`,
        color: "#2ecc71",
        big: true,
      });
    }
  }
}

function spawnPoliceSquad(
  w: GameWorld,
  target: Entity,
  weapons: string[],
  crewCount: number,
  wantedLevel = 1,
): Entity[] {
  const allPlayers = [...w.players()];
  const candidates = w.map.vehicleSpawns
    .map((sp) => ({ sp, d: Math.hypot(sp.x - target.t.x, sp.y - target.t.y) }))
    .filter((it) => it.d >= 68 && it.d <= 155)
    .sort((a, b) => a.d - b.d);

  const pool = candidates.length > 0 ? candidates.slice(0, 24) : [];
  let chosen: (typeof pool)[number]["sp"] | null = null;
  let fallbackChosen: (typeof pool)[number]["sp"] | null = null;
  for (const item of pool) {
    let busy = false;
    for (const v of w.vehicles()) {
      if (Math.hypot(v.t.x - item.sp.x, v.t.y - item.sp.y) < 6) {
        busy = true;
        break;
      }
    }
    if (busy) continue;
    if (!isInAnyPlayerView(w, allPlayers, item.sp.x, item.sp.y, "vehicle")) {
      chosen = item.sp;
      break;
    }
    if (!fallbackChosen && item.d >= 120) {
      fallbackChosen = item.sp;
    }
  }
  chosen = chosen ?? fallbackChosen;
  if (!chosen) return [];

  const rotToTarget = Math.atan2(target.t.y - chosen.y, target.t.x - chosen.x);
  const isBope = wantedLevel >= 4;
  const veh = w.spawnVehicle("viatura", chosen.x, chosen.y, chosen.rot);
  veh.vehicle!.siren = true;
  if (isBope) veh.vehicle!.armored = true;
  veh.tags.policeUnit = true;
  // Orienta viatura alinhada no sentido mais próximo do alvo ao longo da via
  if (Math.abs(wrapAngle(rotToTarget - chosen.rot)) > Math.PI / 2) {
    veh.t.rot = wrapAngle(chosen.rot + Math.PI);
  }

  const crew: Entity[] = [];
  const roles = Math.max(1, Math.min(2, crewCount));
  for (let s = 0; s < roles; s++) {
    const weap = weapons[Math.min(s, weapons.length - 1)] ?? "pistola9mm";
    const cop = w.spawnCharacter({
      x: veh.t.x,
      y: veh.t.y,
      rot: veh.t.rot,
      name: isBope ? "BOPE Tático" : s === 0 ? "Policial PM" : "Patrulheiro PM",
      color: isBope ? "#1e3a8a" : "#2563eb",
      appearance: makePoliceAppearance(w),
      weapons: [weap],
      hp: wantedLevel === 5 ? 140 : isBope ? 120 : 85,
    });
    if (isBope) {
      cop.character!.armor = wantedLevel === 5 ? 90 : 60;
      cop.character!.bag = "tactical";
    }
    cop.ai = {
      kind: "police",
      targetId: target.id,
      vehicleId: veh.id,
      think: 0,
      strafe: s === 0 ? 1 : -1,
      stuckTimer: 0,
    };
    veh.vehicle!.seats[s] = cop.id;
    cop.character!.vehicleId = veh.id;
    cop.character!.seat = s;
    crew.push(cop);
  }
  return crew;
}

function updatePoliceAi(w: GameWorld, cop: Entity, wantedPlayers: Entity[], dt: number) {
  const ai = cop.ai;
  if (!ai || ai.kind !== "police" || !cop.input || !cop.character) return;
  const inp = cop.input;
  const c = cop.character;

  inp.up = inp.down = inp.left = inp.right = false;
  inp.fire = inp.aiming = inp.handbrake = inp.run = inp.horn = false;

  if (wantedPlayers.length === 0) {
    ai.targetId = null;
    if (c.vehicleId != null) {
      const veh = w.get(c.vehicleId);
      if (veh?.vehicle && Math.abs(veh.vehicle.speed) < 2) {
        veh.vehicle.siren = false;
      }
    }
    return;
  }

  // Escolhe jogador procurado vivo mais próximo
  let target: Entity | null = w.get(ai.targetId) ?? null;
  if (!target || target.health?.dead || (target.character?.wanted ?? 0) <= 0) target = null;
  ai.think -= dt;
  if (!target || ai.think <= 0) {
    ai.think = 0.55 + w.rng.next() * 0.35;
    let bd = Infinity;
    for (const p of wantedPlayers) {
      const d = Math.hypot(p.t.x - cop.t.x, p.t.y - cop.t.y);
      if (d < bd) {
        bd = d;
        target = p;
      }
    }
    ai.targetId = target?.id ?? null;
    if (w.rng.chance(0.28)) ai.strafe = -ai.strafe;
  }
  if (!target) return;

  const dx = target.t.x - cop.t.x;
  const dy = target.t.y - cop.t.y;
  const dist = Math.hypot(dx, dy);
  const angToTarget = Math.atan2(dy, dx);
  const leadAim = computeLeadAim(cop, target);
  const slot = c.weapons[c.current];
  inp.run = false;
  if (slot && slot.ammo === 0 && c.reloading <= 0) {
    inp.actions.push({ a: "reload" });
  }

  // Dentro de veículo
  if (c.vehicleId != null) {
    const veh = w.get(c.vehicleId);
    if (!veh?.vehicle || veh.vehicle.wrecked || veh.vehicle.burning > 0) {
      exitVehicle(w, cop);
      return;
    }

    if (c.seat === 0) {
      // Motorista PM intercepta com desvio de obstáculos e desembarca ao cercar o procurado
      veh.vehicle.siren = true;
      const targetSpd = Math.hypot(target.vel.x, target.vel.y);
      if (dist < 14 && (target.character?.vehicleId == null || targetSpd < 5.5)) {
        exitVehicle(w, cop);
        return;
      }

      const leadT = clamp(dist / 26, 0, 1.1);
      const interceptX = target.t.x + target.vel.x * leadT;
      const interceptY = target.t.y + target.vel.y * leadT;
      const steer = steerVehiclePursuit(w, veh, interceptX, interceptY, dt, ai.stuckTimer);
      ai.stuckTimer = steer.stuckTimer;
      inp.up = steer.up;
      inp.down = steer.down;
      inp.left = steer.left;
      inp.right = steer.right;
      return;
    }

    // Carona PM: faz drive-by preditivo pela janela ou sai junto quando o motorista desembarca
    const driver = veh.vehicle.seats[0] != null ? w.get(veh.vehicle.seats[0]) : null;
    if (!driver || driver.character?.vehicleId !== veh.id || dist < 13) {
      exitVehicle(w, cop);
      return;
    }
    if (dist < 25) {
      const clear = raycastMap(w.map, cop.t.x, cop.t.y, dx / dist, dy / dist, dist) >= dist - 0.6;
      if (clear) {
        inp.aim = leadAim;
        inp.aiming = true;
        inp.fire = (slot?.ammo ?? 0) > 0 && Math.floor(w.time * 4 + cop.id) % 2 === 0;
      }
    }
    return;
  }

  // Perseguição a pé com flanqueamento, desvio de obstáculos e mira preditiva
  inp.aim = leadAim;
  inp.aiming = true;
  const clear = raycastMap(w.map, cop.t.x, cop.t.y, dx / dist, dy / dist, dist) >= dist - 0.6;

  const isShotgun = slot?.defId === "cartucheira";
  const minDist = isShotgun ? 3.2 : 5.5;
  const maxDist = isShotgun ? 7.5 : 11.5;
  const flankOffset = dist < 18 ? ((cop.id % 3) - 1) * 0.45 : 0;

  let desiredAngle = angToTarget + flankOffset;
  if (dist < minDist) {
    desiredAngle = angToTarget + Math.PI + ai.strafe * 0.65;
  } else if (dist <= maxDist && clear) {
    desiredAngle = angToTarget + (Math.PI / 2) * ai.strafe;
  }

  const nav = steerFootAroundObstacles(w, cop, desiredAngle, 4.4);
  inp.run = dist > 11 || !clear;
  inp.right = nav.mx > 0.25;
  inp.left = nav.mx < -0.25;
  inp.down = nav.my > 0.25;
  inp.up = nav.my < -0.25;

  resolveCircleVsMap(w.map, cop.t, 0.38);
  inp.fire = clear && dist < 24 && (slot?.ammo ?? 0) > 0 && Math.floor(w.time * 4 + cop.id) % 2 === 0;
}

/** Plugin oficial de Polícia Militar + Nível de Procurado. */
export const policePlugin: GamePlugin = {
  id: "police",
  systems(sim) {
    sim.add(createPoliceSystem());
  },
};
