import {
  CROP_DEFS,
  getAllServicePoints,
  getBarInteriorDef,
  getInteriorLayout,
  getInventoryAmmoCount,
  getShopClerkDef,
  isAtVehicleTrunk,
  isBarInterior,
  locate,
  T,
  TILE,
  tileAt,
  vehicleCircles,
  type CityMap,
  type ContentRegistry,
  type District,
  type ActiveJobState,
  type FarmPlotNetState,
  type MissionState,
  type NetEntity,
  type PlayerInfo,
  type PropertyState,
  type ServicePoint,
  type WeatherKind,
  type WeatherState,
} from "@cc/shared";
import type { WorldRenderer } from "../render/scene";
import { getItem3DPreview } from "../render/itemPreview3d";
import { computeDayState } from "../render/dayNight";
import { buildTopoMapCanvas, type CoopPingMarker, type Waypoint } from "./fullMap";

const DISTRICT_SUBTITLES: Record<string, string> = {
  centro: "Área Central · Palmas",
  orla: "Orla & Lago Tocantins",
  nobre: "Bairro Nobre · Alto Padrão",
  comercio: "Centro Comercial · Palmas",
  comercial: "Centro Comercial · Palmas",
  residencial: "Bairro Residencial",
  periferia: "Bairro Popular · Morro & Periferia",
  industrial: "Setor Industrial",
  mata: "Reserva Florestal · Mata Nativa",
  municipio: "Município do Interior · TO",
  vila: "Vila Regional · Tocantins",
  rural: "Zona Rural · Cerrado",
  rodovia: "Malha Rodoviária · TO",
  oceano: "Lago & Águas do Tocantins",
};

const WEATHER_BADGES: Record<WeatherKind, string> = {
  clear: "☀️ Ensolarado",
  cloudy: "⛅ Nublado",
  rain: "🌧️ Chuva",
  storm: "⛈️ Temporal",
};

export class Hud {
  private locName = document.getElementById("loc-name")!;
  private clock = document.getElementById("clock")!;
  private weatherBadge = document.getElementById("weather-badge");
  private wantedStars = document.getElementById("wanted-stars");
  private money = document.getElementById("money")!;
  private hpBar = document.getElementById("hp-bar")!;
  private armorBarWrap = document.getElementById("armor-bar-wrap");
  private armorBar = document.getElementById("armor-bar");
  private weaponName = document.getElementById("weapon-name")!;
  private ammo = document.getElementById("ammo")!;
  private vehicleInfo = document.getElementById("vehicle-info")!;
  private missionBox = document.getElementById("mission")!;
  private missionTitle = document.getElementById("mission-title")!;
  private missionText = document.getElementById("mission-text")!;
  private missionTimer = document.getElementById("mission-timer")!;
  private killfeed = document.getElementById("killfeed")!;
  private toasts = document.getElementById("toasts")!;
  private bigToast = document.getElementById("big-toast")!;
  private districtBanner = document.getElementById("district-banner");
  private districtBannerName = document.getElementById("district-banner-name");
  private districtBannerSub = document.getElementById("district-banner-sub");
  private radioBanner = document.getElementById("radio-banner");
  private radioBannerStation = document.getElementById("radio-banner-station");
  private radioBannerSub = document.getElementById("radio-banner-sub");
  private hint = document.getElementById("hint")!;
  private playersEl = document.getElementById("players")!;
  private scoreboard = document.getElementById("scoreboard")!;
  private chatLog = document.getElementById("chat-log")!;
  private death = document.getElementById("death")!;
  private deathTimer = document.getElementById("death-timer")!;
  private markerArrow = document.getElementById("marker-arrow")!;
  private markerLabel = document.getElementById("marker-label");
  private netStatus = document.getElementById("net-status")!;
  private fpsCounter = document.getElementById("fps-counter");
  private lastHudSlowUpdate = 0;
  private minimap = document.getElementById("minimap") as HTMLCanvasElement;
  private mctx = this.minimap.getContext("2d")!;
  private mapBase: HTMLCanvasElement;
  private bigTimer: number | null = null;
  private districtTimer: number | null = null;
  private radioTimer: number | null = null;
  private lastDistrictName: string | null = null;
  private hotbarEl: HTMLDivElement;
  private lastHotbarDefsKey = "";
  private lastHotbarStateKey = "";
  private hotbarSlots: { root: HTMLDivElement; ammoEl: HTMLSpanElement; isMelee: boolean }[] = [];
  private readonly cachedServices: ServicePoint[];

  constructor(
    private map: CityMap,
    private content: ContentRegistry,
  ) {
    this.mapBase = buildTopoMapCanvas(map);
    this.cachedServices = getAllServicePoints(map);

    const st = document.createElement("style");
    st.textContent = `
      .hud-hotbar {
        position: fixed;
        bottom: 14px;
        left: 50%;
        transform: translateX(-50%);
        z-index: 25;
        display: flex;
        align-items: center;
        gap: 6px;
        padding: 6px 8px;
        border-radius: 12px;
        background: rgba(10, 15, 25, 0.86);
        border: 1px solid rgba(255, 255, 255, 0.12);
        pointer-events: none;
      }
      .hud-hotbar.hidden { display: none; }
      .hud-hot-slot {
        position: relative;
        width: 58px;
        height: 52px;
        border-radius: 10px;
        background: rgba(255, 255, 255, 0.05);
        border: 1px solid rgba(255, 255, 255, 0.12);
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        padding: 2px;
      }
      .hud-hot-slot.active {
        border-color: #f9c80e;
        background: rgba(249, 200, 14, 0.16);
        box-shadow: 0 0 10px rgba(249, 200, 14, 0.25);
      }
      .hud-hot-num {
        position: absolute;
        top: 2px;
        left: 4px;
        font-size: 9px;
        font-weight: 800;
        color: #94a3b8;
      }
      .hud-hot-ammo {
        position: absolute;
        bottom: 2px;
        right: 4px;
        font-size: 9px;
        font-weight: 800;
        color: #fde047;
      }
      .hud-hot-slot img {
        width: 40px;
        height: 40px;
        object-fit: contain;
        filter: drop-shadow(0 2px 4px rgba(0, 0, 0, 0.6));
      }
      body.in-vehicle .hud-hotbar { display: none; }
    `;
    document.head.appendChild(st);
    this.hotbarEl = document.createElement("div");
    this.hotbarEl.className = "hud-hotbar hidden";
    document.body.appendChild(this.hotbarEl);
  }

  addToast(text: string, color?: string, big = false) {
    if (big) {
      this.bigToast.textContent = text;
      this.bigToast.style.color = color ?? "#f9c80e";
      this.bigToast.classList.add("show");
      if (this.bigTimer != null) window.clearTimeout(this.bigTimer);
      this.bigTimer = window.setTimeout(() => this.bigToast.classList.remove("show"), 3500);
      return;
    }
    const div = document.createElement("div");
    div.textContent = text;
    if (color) div.style.color = color;
    this.toasts.appendChild(div);
    setTimeout(() => div.remove(), 5000);
    while (this.toasts.children.length > 4) this.toasts.firstChild?.remove();
  }

  showDistrictBanner(name: string, subtitle: string) {
    if (!this.districtBanner || !this.districtBannerName || !this.districtBannerSub) return;
    this.districtBannerName.textContent = name;
    this.districtBannerSub.textContent = subtitle;
    this.districtBanner.classList.add("show");
    if (this.districtTimer != null) window.clearTimeout(this.districtTimer);
    this.districtTimer = window.setTimeout(() => this.districtBanner?.classList.remove("show"), 3400);
  }

  showRadioBanner(station: string, subtitle: string) {
    if (!this.radioBanner || !this.radioBannerStation || !this.radioBannerSub) return;
    this.radioBannerStation.textContent = `📻 ${station}`;
    this.radioBannerSub.textContent = subtitle;
    this.radioBanner.classList.add("show");
    if (this.radioTimer != null) window.clearTimeout(this.radioTimer);
    this.radioTimer = window.setTimeout(() => this.radioBanner?.classList.remove("show"), 3200);
  }

  addKill(killer: string | null, victim: string, weapon: string) {
    const div = document.createElement("div");
    const kSpan = document.createElement("span");
    kSpan.textContent = killer ? `${killer} ` : "";
    const wSpan = document.createElement("span");
    wSpan.className = "w";
    wSpan.textContent = `[${weapon}]`;
    const vSpan = document.createElement("span");
    vSpan.textContent = ` ${victim}`;
    div.append(kSpan, wSpan, vSpan);
    this.killfeed.appendChild(div);
    setTimeout(() => div.remove(), 7000);
    while (this.killfeed.children.length > 5) this.killfeed.firstChild?.remove();
  }

  addChat(from: string, text: string, color: string) {
    const div = document.createElement("div");
    const nameEl = document.createElement("b");
    nameEl.textContent = `${from}: `;
    nameEl.style.color = color;
    const msgEl = document.createElement("span");
    msgEl.textContent = text;
    div.append(nameEl, msgEl);
    this.chatLog.appendChild(div);
    setTimeout(() => div.remove(), 10000);
    while (this.chatLog.children.length > 6) this.chatLog.firstChild?.remove();
  }

  update(
    entities: NetEntity[],
    localId: number | null,
    players: PlayerInfo[],
    mission: MissionState,
    scoreboardOpen: boolean,
    fps: number,
    renderer: WorldRenderer,
    worldTime = 0,
    weather?: WeatherState,
    waypoint: Waypoint | null = null,
    coopPings: CoopPingMarker[] = [],
    job: ActiveJobState | null = null,
    farmPlots: FarmPlotNetState[] = [],
    properties?: PropertyState | null,
    localPlayerId: string | null = null,
  ) {
    const day = computeDayState(worldTime, weather);
    this.clock.textContent = `${day.clockText} · ${day.phaseName}`;
    if (this.weatherBadge) {
      const badge = WEATHER_BADGES[weather?.kind ?? "clear"] ?? WEATHER_BADGES.clear;
      if (this.weatherBadge.textContent !== badge) {
        this.weatherBadge.textContent = badge;
      }
    }
    const local = localId != null ? entities.find((e) => e.id === localId) : undefined;
    const vehicles = entities.filter((e) => !!e.vehicle);

    if (local?.character) {
      const c = local.character;
      if (c.interiorId) {
        const houseMatch = (this.map.houses ?? []).find((h) => h.id === c.interiorId);
        const barDef = isBarInterior(c.interiorId) ? getBarInteriorDef(c.interiorId) : undefined;
        const shopLabels: Record<string, string> = {
          concessionaria: "Concessionária Capim Motors (Interior)",
          armas: "Loja Tática & Armas (Interior)",
          boutique: "Moda Cerrado (Interior)",
          mercado: "Feira & Mercado Rural (Interior)",
        };
        this.locName.textContent = houseMatch?.name ?? (barDef ? `${barDef.name} (Interior)` : undefined) ?? shopLabels[c.interiorId] ?? "Interior";
      } else {
        this.locName.textContent = locate(this.map, local.t.x, local.t.y);
      }
      if (!local.health?.dead && !c.interiorId) {
        const curTile = tileAt(this.map, local.t.x, local.t.y);
        const tx = local.t.x / TILE;
        const ty = local.t.y / TILE;
        let curDist: District | undefined;
        let bestArea = Infinity;
        for (const d of this.map.districts) {
          if (d.kind === "oceano") continue;
          if (tx >= d.x0 && ty >= d.y0 && tx < d.x1 && ty < d.y1) {
            const area = (d.x1 - d.x0) * (d.y1 - d.y0);
            if (area < bestArea) {
              bestArea = area;
              curDist = d;
            }
          }
        }
        const distName = curTile === T.Water ? "Lago Tocantins" : (curDist?.name ?? null);
        if (distName && distName !== this.lastDistrictName) {
          this.lastDistrictName = distName;
          const sub =
            curTile === T.Water
              ? DISTRICT_SUBTITLES.oceano
              : (DISTRICT_SUBTITLES[curDist?.kind ?? ""] ?? "Palmas · Tocantins");
          this.showDistrictBanner(distName, sub);
        }
      }
      this.money.textContent = `R$ ${c.money}`;
      const hpPct = local.health ? Math.max(0, Math.min(100, (local.health.hp / local.health.max) * 100)) : 0;
      this.hpBar.style.width = `${hpPct}%`;

      if (this.armorBarWrap && this.armorBar) {
        const armor = c.armor ?? 0;
        this.armorBarWrap.classList.toggle("hidden", armor <= 0);
        this.armorBar.style.width = `${Math.max(0, Math.min(100, armor))}%`;
      }
      if (this.wantedStars) {
        const w = c.wanted ?? 0;
        this.wantedStars.classList.toggle("hidden", w <= 0);
        if (w > 0) {
          this.wantedStars.textContent = `${"★".repeat(w)}${"☆".repeat(Math.max(0, 5 - w))}`;
          this.wantedStars.classList.toggle("evading", !!c.wantedHidden);
        }
      }

      const slot = c.current >= 0 ? c.weapons[c.current] : undefined;
      if (slot) {
        const wdef = this.content.weapon(slot.defId);
        this.weaponName.textContent = wdef.name;
        if (c.reloading > 0) {
          this.ammo.textContent = "REC...";
          this.ammo.classList.add("reloading");
        } else if (wdef.kind === "melee" || wdef.kind === "molotov") {
          this.ammo.textContent = `${slot.ammo}/${wdef.magazine}`;
          this.ammo.classList.remove("reloading");
        } else {
          const reserve = getInventoryAmmoCount(c.inventory ?? [], wdef);
          this.ammo.textContent = `${slot.ammo}/${wdef.magazine} (${reserve})`;
          this.ammo.classList.remove("reloading");
        }
      } else {
        this.weaponName.textContent = "Desarmado";
        this.ammo.textContent = "—";
        this.ammo.classList.remove("reloading");
      }

      const defsKey = c.weapons.map((w) => w.defId).join(",");
      if (defsKey !== this.lastHotbarDefsKey) {
        this.lastHotbarDefsKey = defsKey;
        this.lastHotbarStateKey = "";
        this.hotbarEl.classList.toggle("hidden", c.weapons.length === 0);
        this.hotbarSlots = [];
        const nodes: HTMLDivElement[] = [];
        for (let i = 0; i < c.weapons.length; i++) {
          const sl = c.weapons[i];
          const wdef = this.content.weapon(sl.defId);
          const slotDiv = document.createElement("div");
          slotDiv.className = "hud-hot-slot";
          slotDiv.title = wdef.name;

          const numSpan = document.createElement("span");
          numSpan.className = "hud-hot-num";
          numSpan.textContent = `${i + 1}`;
          slotDiv.append(numSpan);

          const preview = getItem3DPreview("weapon", sl.defId);
          if (preview) {
            const img = document.createElement("img");
            img.src = preview;
            img.alt = "";
            slotDiv.append(img);
          } else {
            const ico = document.createElement("span");
            ico.textContent = "🔫";
            slotDiv.append(ico);
          }

          const ammoSpan = document.createElement("span");
          ammoSpan.className = "hud-hot-ammo";
          slotDiv.append(ammoSpan);

          nodes.push(slotDiv);
          this.hotbarSlots.push({ root: slotDiv, ammoEl: ammoSpan, isMelee: wdef.kind === "melee" });
        }
        this.hotbarEl.replaceChildren(...nodes);
      }

      const hbStateKey = `${c.current}:${c.weapons.map((w) => w.ammo).join(",")}`;
      if (hbStateKey !== this.lastHotbarStateKey) {
        this.lastHotbarStateKey = hbStateKey;
        for (let i = 0; i < this.hotbarSlots.length; i++) {
          const hs = this.hotbarSlots[i];
          hs.root.classList.toggle("active", i === c.current);
          const nextTxt = hs.isMelee ? "" : `${c.weapons[i].ammo}`;
          if (hs.ammoEl.textContent !== nextTxt) hs.ammoEl.textContent = nextTxt;
        }
      }

      const services = this.cachedServices;
      let nearService: ServicePoint | null = null;
      let bestSvcDist = Infinity;
      if (!local.health?.dead) {
        for (const sp of services) {
          const d = Math.hypot(sp.x - local.t.x, sp.y - local.t.y);
          if (d <= sp.radius && d < bestSvcDist) {
            bestSvcDist = d;
            nearService = sp;
          }
        }
      }

      const v = c.vehicleId != null ? vehicles.find((x) => x.id === c.vehicleId) : undefined;
      if (c.interiorId) {
        const px = local.t.x;
        const py = local.t.y;
        const layout = getInteriorLayout(c.interiorId);
        if (Math.hypot(px - layout.exitX, py - layout.exitY) <= layout.exitRadius) {
          this.hint.innerHTML = isBarInterior(c.interiorId) ? "<b>E</b> Sair do Bar" : "<b>E</b> Sair para a rua";
          this.hint.classList.add("show");
        } else if (c.interiorId.startsWith("casa_")) {
          if (Math.hypot(px + 3.6, py + 2.2) <= 2.4) {
            this.hint.innerHTML = "<b>E</b> Descansar (100% HP)";
            this.hint.classList.add("show");
          } else if (Math.hypot(px - 3.6, py + 2.2) <= 2.4) {
            this.hint.innerHTML = "<b>E</b> Guarda-roupa (Trocar Visuais)";
            this.hint.classList.add("show");
          } else if (Math.hypot(px - 0, py + 2.6) <= 2.4) {
            this.hint.innerHTML = "<b>E</b> Retirar Veículo na Garagem";
            this.hint.classList.add("show");
          } else {
            this.hint.classList.remove("show");
          }
        } else if (
          layout.isBar &&
          layout.poolTableX != null &&
          layout.poolTableY != null &&
          layout.poolTableRadius != null &&
          Math.hypot(px - layout.poolTableX, py - layout.poolTableY) <= layout.poolTableRadius
        ) {
          this.hint.innerHTML = "<b>E</b> Jogar Sinuca · 🎱 Mesa Real";
          this.hint.classList.add("show");
        } else if (layout.counterRadius > 0 && Math.hypot(px - layout.counterX, py - layout.counterY) <= layout.counterRadius) {
          const clerk = getShopClerkDef(c.interiorId);
          this.hint.innerHTML = `<b>E</b> ${clerk ? `Falar com ${clerk.name}` : "Atender no Balcão"}`;
          this.hint.classList.add("show");
        } else {
          this.hint.classList.remove("show");
        }
      } else if (v?.vehicle) {
        this.vehicleInfo.textContent = "";
        const vdef = this.content.vehicle(v.vehicle.defId);
        if (vdef.model === "guincho" && v.vehicle.towedVehicleId != null) {
          this.hint.innerHTML =
            nearService?.id === "oficina"
              ? "<b>E</b> Entregar veículo na oficina (+R$ 160) · <b>F</b> Sair"
              : "<b>E</b> Soltar reboque · <b>F</b> Sair";
        } else if (nearService?.id === "oficina") {
          this.hint.innerHTML = "<b>E</b> Oficina · <b>F</b> Sair";
        } else if (nearService?.id === "posto_gasolina") {
          this.hint.innerHTML = `<b>F</b> Descer para abastecer · ⛽ ${Math.round(v.vehicle.fuel ?? 100)}%`;
        } else if (vdef.model === "guincho") {
          this.hint.innerHTML = "<b>E</b> Engatar veículo · <b>F</b> Sair · <b>H</b> Buzina";
        } else if (vdef.model === "empilhadeira") {
          this.hint.innerHTML = `<b>E</b> ${v.vehicle.forkCargoId != null ? "Soltar" : "Pegar"} carga · <b>R/Q</b> Garfos · <b>F</b> Sair`;
        } else if (vdef.model === "trator") {
          this.hint.innerHTML = "<b>E</b> Plantar/Colher na lavoura · <b>F</b> Sair · <b>H</b> Buzina";
        } else if (vdef.model === "carreta") {
          this.hint.innerHTML = "<b>F</b> Sair · <b>H</b> Buzina a ar · <b>G</b> Rádio · Baú 36 slots";
        } else {
          this.hint.innerHTML = "<b>F</b> Sair · <b>H</b> Buzina · <b>G</b> Rádio";
        }
        this.hint.classList.add("show");
      } else {
        this.vehicleInfo.textContent = "";
        let nearName: string | null = null;
        let nearTrunk = false;
        let nearFuelVeh: { name: string; fuel: number } | null = null;
        let bestFuelD = 9.5;
        let bestD = 0;
        for (const veh of vehicles) {
          if (veh.vehicle!.wrecked || veh.vehicle!.burning > 0 || (veh.vehicle!.sinking ?? 0) > 0) continue;
          const vdef = this.content.vehicle(veh.vehicle!.defId);
          if (nearService?.id === "posto_gasolina") {
            const fd = Math.min(
              Math.hypot(veh.t.x - local.t.x, veh.t.y - local.t.y),
              Math.hypot(veh.t.x - nearService.x, veh.t.y - nearService.y),
            );
            if (fd < bestFuelD) {
              bestFuelD = fd;
              nearFuelVeh = { name: vdef.name, fuel: veh.vehicle!.fuel ?? 100 };
            }
          }
          if (isAtVehicleTrunk(local.t.x, local.t.y, veh.t.x, veh.t.y, veh.t.rot, vdef)) {
            nearTrunk = true;
          }
          const reach = vdef.kind === "boat" ? 4.8 : 2.4;
          for (const circle of vehicleCircles(veh as never, this.content)) {
            const d = Math.hypot(circle.x - local.t.x, circle.y - local.t.y) - circle.r;
            if (d < reach && (nearName === null || d < bestD)) {
              bestD = d;
              nearName = vdef.name;
            }
          }
        }
        let nearNpcName: string | null = null;
        if (!local.health?.dead) {
          let bestNpcD = 4.2;
          for (const npc of mission.npcs ?? []) {
            if (!npc.dialogue) continue;
            if (!npc.hasAvailableMission && !npc.isCurrentObjective) continue;
            const d = Math.hypot(npc.x - local.t.x, npc.y - local.t.y);
            if (d <= bestNpcD) {
              bestNpcD = d;
              nearNpcName = npc.name;
            }
          }
        }
        let nearPlotPrompt: string | null = null;
        if (!local.health?.dead) {
          let bestPlotD = 2.8;
          for (const field of this.map.farmFields ?? []) {
            if (Math.hypot(field.x - local.t.x, field.y - local.t.y) > 22) continue;
            for (const spot of field.plots) {
              const d = Math.hypot(spot.x - local.t.x, spot.y - local.t.y);
              if (d <= bestPlotD) {
                bestPlotD = d;
                const activePlot = farmPlots.find((fp) => fp.id === spot.id);
                if (!activePlot) {
                  nearPlotPrompt = spot.illicit ? "<b>E</b> Plantar Clandestino" : "<b>E</b> Plantar Semente";
                } else if (activePlot.stage >= 3) {
                  const cname = CROP_DEFS[activePlot.cropId]?.name ?? "Planta";
                  nearPlotPrompt = `<b>E</b> Colher ${cname}`;
                } else {
                  const cname = CROP_DEFS[activePlot.cropId]?.name ?? "Planta";
                  nearPlotPrompt = `🌱 ${cname}: ${Math.round(activePlot.progress * 100)}%`;
                }
              }
            }
          }
        }
        let nearHousePrompt: string | null = null;
        if (!local.health?.dead) {
          let bestHouseD = 3.8;
          for (const h of this.map.houses ?? []) {
            const d = Math.hypot(h.doorX - local.t.x, h.doorY - local.t.y);
            if (d <= bestHouseD) {
              bestHouseD = d;
              const owner = properties?.ownedHouses?.[h.id];
              if (owner && owner === localPlayerId) {
                nearHousePrompt = `<b>E</b> Entrar em ${h.name}`;
              } else if (owner) {
                nearHousePrompt = `🏠 ${h.name} (Com dono)`;
              } else {
                nearHousePrompt = `<b>E</b> Comprar ${h.name} (R$ ${h.price})`;
              }
            }
          }
        }
        if (nearNpcName) {
          this.hint.innerHTML = `<b>E</b> Falar com ${nearNpcName}`;
          this.hint.classList.add("show");
        } else if (nearPlotPrompt) {
          this.hint.innerHTML = nearPlotPrompt;
          this.hint.classList.add("show");
        } else if (nearHousePrompt) {
          this.hint.innerHTML = nearHousePrompt;
          this.hint.classList.add("show");
        } else if (nearService?.id === "posto_gasolina") {
          this.hint.innerHTML = nearFuelVeh
            ? `<b>E</b> Abastecer ${nearFuelVeh.name} (${Math.round(nearFuelVeh.fuel)}%)`
            : "⛽ Estacione um carro na bomba";
          this.hint.classList.add("show");
        } else if (nearService?.id === "bar") {
          this.hint.innerHTML = `<b>E</b> Entrar · 🎱 ${nearService.name}`;
          this.hint.classList.add("show");
        } else if (
          nearService &&
          (nearService.id === "concessionaria" ||
            nearService.id === "armas" ||
            nearService.id === "boutique" ||
            nearService.id === "mercado_agricola")
        ) {
          this.hint.innerHTML = `<b>E</b> Entrar · ${nearService.name}`;
          this.hint.classList.add("show");
        } else if (nearService) {
          this.hint.innerHTML = `<b>E</b> ${nearService.name}`;
          this.hint.classList.add("show");
        } else if (nearTrunk) {
          this.hint.innerHTML = nearName ? `<b>F</b> ${nearName} · <b>I</b> Porta-malas` : `<b>I</b> Porta-malas`;
          this.hint.classList.add("show");
        } else if (nearName) {
          this.hint.innerHTML = `<b>F</b> ${nearName}`;
          this.hint.classList.add("show");
        } else if (c.swimming) {
          this.hint.innerHTML = "🌊 Nadando · <b>Shift</b> Nado rápido";
          this.hint.classList.add("show");
        } else {
          this.hint.classList.remove("show");
        }
      }

      if (local.health?.dead) {
        this.death.classList.remove("hidden");
        this.deathTimer.textContent = `Voltando ao HGP em ${Math.max(1, Math.ceil(c.respawnTimer))}s...`;
      } else {
        this.death.classList.add("hidden");
      }

      this.drawMinimap(local, entities, mission, waypoint, coopPings, job, renderer);
    }

    // Missão ou Trabalho Ativo
    if (mission.active) {
      this.missionBox.classList.remove("hidden");
      this.missionTitle.textContent = `${mission.active.title} (${mission.active.step}/${mission.active.steps})`;
      this.missionText.textContent = mission.active.text;
      if (mission.active.timeLeft != null) {
        const s = Math.ceil(mission.active.timeLeft);
        const m = Math.floor(s / 60);
        const r = s % 60;
        this.missionTimer.textContent = `${m}:${String(r).padStart(2, "0")}`;
      } else {
        this.missionTimer.textContent = "";
      }
    } else if (job) {
      this.missionBox.classList.remove("hidden");
      if (job.phase === "pickup_vehicle") {
        this.missionTitle.textContent = `${job.icon} ${job.title} · Pegar Veículo`;
        this.missionText.textContent = job.stopLabel;
        this.missionTimer.textContent = "";
      } else {
        this.missionTitle.textContent = `${job.icon} ${job.title} (${job.stopIndex + 1}/${job.totalStops})`;
        this.missionText.textContent = `${job.stopLabel} · R$ ${job.earnedTotal}`;
        if (job.timeLeft != null) {
          const s = Math.ceil(job.timeLeft);
          const m = Math.floor(s / 60);
          const r = s % 60;
          this.missionTimer.textContent = `${m}:${String(r).padStart(2, "0")}`;
        } else {
          this.missionTimer.textContent = "";
        }
      }
    } else {
      this.missionBox.classList.add("hidden");
    }

    // Seta de objetivo fora da tela: missão ativa (dourado) > trabalho (ciano) > GPS (magenta) > missão disponível (verde)
    let arrowTarget: { kind: "mission_active" | "waypoint" | "mission_avail"; x: number; y: number; color: string; label?: string } | null = null;
    if (mission.active?.marker) {
      arrowTarget = {
        kind: "mission_active",
        x: mission.active.marker.x,
        y: mission.active.marker.y,
        color: "#f9c80e",
      };
    } else if (job) {
      arrowTarget = {
        kind: "mission_active",
        x: job.x,
        y: job.y,
        color: "#38bdf8",
        label: job.icon,
      };
    } else if (waypoint) {
      arrowTarget = {
        kind: "waypoint",
        x: waypoint.x,
        y: waypoint.y,
        color: "#e848ff",
        label: waypoint.label || "GPS",
      };
    } else if (local && mission.available.length > 0) {
      let bd = Infinity;
      let best: { x: number; y: number } | null = null;
      for (const m of mission.available) {
        const d = Math.hypot(m.x - local.t.x, m.y - local.t.y);
        if (d < bd) { bd = d; best = m; }
      }
      if (best) {
        arrowTarget = { kind: "mission_avail", x: best.x, y: best.y, color: "#2ecc71" };
      }
    }

    if (arrowTarget) {
      const proj = renderer.projectToScreen(arrowTarget.x, arrowTarget.y);
      const distMeters = local ? Math.round(Math.hypot(arrowTarget.x - local.t.x, arrowTarget.y - local.t.y)) : null;

      if (proj.onScreen) {
        this.markerArrow.style.opacity = "0";
        if (this.markerLabel) {
          if (arrowTarget.kind === "waypoint") {
            const labelText = arrowTarget.label ?? "GPS";
            this.markerLabel.textContent = distMeters != null ? `📍 ${labelText} · ${distMeters}m` : `📍 ${labelText}`;
            this.markerLabel.style.left = `${Math.max(80, Math.min(window.innerWidth - 80, proj.x))}px`;
            this.markerLabel.style.top = `${Math.max(36, Math.min(window.innerHeight - 36, proj.y - 24))}px`;
            this.markerLabel.style.opacity = "1";
          } else {
            this.markerLabel.style.opacity = "0";
          }
        }
      } else {
        const cx = window.innerWidth / 2;
        const cy = window.innerHeight / 2;
        const ang = Math.atan2(proj.y - cy, proj.x - cx);
        const rx = Math.max(44, cx - 50);
        const ry = Math.max(44, cy - 50);
        const ax = cx + Math.cos(ang) * rx;
        const ay = cy + Math.sin(ang) * ry;
        this.markerArrow.style.opacity = "1";
        this.markerArrow.style.left = `${ax - 12}px`;
        this.markerArrow.style.top = `${ay - 13}px`;
        this.markerArrow.style.transform = `rotate(${ang + Math.PI / 2}rad)`;
        this.markerArrow.style.borderBottomColor = arrowTarget.color;

        if (this.markerLabel) {
          if (arrowTarget.kind === "waypoint") {
            const labelText = arrowTarget.label ?? "GPS";
            const lx = Math.max(96, Math.min(window.innerWidth - 96, ax - Math.cos(ang) * 46));
            const ly = Math.max(40, Math.min(window.innerHeight - 40, ay - Math.sin(ang) * 32));
            this.markerLabel.textContent = distMeters != null ? `📍 ${labelText} · ${distMeters}m` : `📍 ${labelText}`;
            this.markerLabel.style.left = `${lx}px`;
            this.markerLabel.style.top = `${ly}px`;
            this.markerLabel.style.opacity = "1";
          } else {
            this.markerLabel.style.opacity = "0";
          }
        }
      }
    } else {
      this.markerArrow.style.opacity = "0";
      if (this.markerLabel) this.markerLabel.style.opacity = "0";
    }

    // Lista de jogadores + placar (Tab)
    this.playersEl.replaceChildren(
      ...players.map((p) => {
        const row = document.createElement("div");
        row.className = "p";
        const dot = document.createElement("span");
        dot.className = "dot";
        dot.style.background = p.color;
        const name = document.createElement("span");
        name.textContent = `${p.name} · R$ ${p.money}`;
        row.append(dot, name);
        return row;
      }),
    );

    if (scoreboardOpen) {
      this.scoreboard.classList.remove("hidden");
      const tableRows = players
        .map(
          (p) =>
            `<tr><td><span style="display:inline-block;width:10px;height:10px;border-radius:50%;background:${p.color};margin-right:8px"></span>${this.esc(p.name)}</td><td>R$ ${p.money}</td><td>${p.kills}</td><td>${p.deaths}</td></tr>`,
        )
        .join("");
      this.scoreboard.innerHTML = `<h2>CAPIM DOURADO — JOGADORES (${players.length}/4)</h2><table><tr><th>Nome</th><th>Grana</th><th>Abates</th><th>Mortes</th></tr>${tableRows}</table>`;
    } else {
      this.scoreboard.classList.add("hidden");
    }

    const nowMs = performance.now();
    if (nowMs - this.lastHudSlowUpdate >= 220) {
      this.lastHudSlowUpdate = nowMs;
      const roundedFps = Math.max(1, Math.round(fps));
      const frameMs = (1000 / roundedFps).toFixed(1);
      if (this.fpsCounter) {
        this.fpsCounter.textContent = `${roundedFps} FPS · ${frameMs}ms`;
        this.fpsCounter.classList.toggle("fps-mid", roundedFps >= 30 && roundedFps < 50);
        this.fpsCounter.classList.toggle("fps-low", roundedFps < 30);
      }
      this.netStatus.textContent = `${players.length}/4 jogadores na LAN · ${roundedFps} FPS`;
    }
  }

  private esc(s: string): string {
    return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" }[c]!));
  }

  private drawMinimap(
    local: NetEntity,
    entities: NetEntity[],
    mission: MissionState,
    waypoint: Waypoint | null,
    coopPings: CoopPingMarker[] = [],
    job: ActiveJobState | null = null,
    renderer?: WorldRenderer,
  ) {
    const ctx = this.mctx;
    const size = 180;
    const half = size / 2;
    const viewMeters = 180;
    const scale = size / viewMeters; // px por metro
    const isTps = !!renderer?.isThirdPerson;
    const radarRot = isTps ? -Math.PI / 2 - renderer!.cameraHeading : 0;

    ctx.save();
    ctx.clearRect(0, 0, size, size);
    ctx.beginPath();
    ctx.arc(half, half, half - 1, 0, Math.PI * 2);
    ctx.clip();

    ctx.fillStyle = "#1d6f8a";
    ctx.fillRect(0, 0, size, size);

    ctx.save();
    if (isTps) {
      ctx.translate(half, half);
      ctx.rotate(radarRot);
      ctx.translate(-half, -half);
    }

    // Desenha apenas o recorte visível do mapa ao redor do jogador (rápido para mapas enormes)
    const pxTile = local.t.x / TILE;
    const pyTile = local.t.y / TILE;
    const halfTiles = (viewMeters / TILE) * 0.5 + 2;
    const sx = Math.max(0, Math.floor(pxTile - halfTiles));
    const sy = Math.max(0, Math.floor(pyTile - halfTiles));
    const sx2 = Math.min(this.map.width, Math.ceil(pxTile + halfTiles));
    const sy2 = Math.min(this.map.height, Math.ceil(pyTile + halfTiles));
    const sw = sx2 - sx;
    const sh = sy2 - sy;
    const pxPerTile = TILE * scale;
    const mapScale = this.mapBase.width / this.map.width;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    if (sw > 0 && sh > 0) {
      ctx.drawImage(
        this.mapBase,
        sx * mapScale,
        sy * mapScale,
        sw * mapScale,
        sh * mapScale,
        half + (sx - pxTile) * pxPerTile,
        half + (sy - pyTile) * pxPerTile,
        sw * pxPerTile,
        sh * pxPerTile,
      );
    }

    const toMini = (wx: number, wy: number) => ({
      x: half + (wx - local.t.x) * scale,
      y: half + (wy - local.t.y) * scale,
    });

    // Veículos estacionados
    ctx.fillStyle = "rgba(220, 225, 230, 0.7)";
    for (const e of entities) {
      if (!e.vehicle || e.vehicle.wrecked) continue;
      const p = toMini(e.t.x, e.t.y);
      ctx.fillRect(p.x - 1.5, p.y - 1.5, 3, 3);
    }

    // Civis (azul claro suave #7ec8e3) desenhados antes de hostis e jogadores
    for (const e of entities) {
      if (!e.character || e.id === local.id || e.health?.dead) continue;
      if (e.character.interiorId != null || e.tags?.shopClerk) continue;
      if (e.ai?.kind !== "civilian") continue;
      const p = toMini(e.t.x, e.t.y);
      ctx.beginPath();
      ctx.arc(p.x, p.y, 2.4, 0, Math.PI * 2);
      ctx.fillStyle = "#7ec8e3";
      ctx.fill();
      ctx.lineWidth = 0.8;
      ctx.strokeStyle = "rgba(0, 0, 0, 0.65)";
      ctx.stroke();
    }

    // Inimigos hostis (vermelho), polícia (azul/vermelho piscando) e outros jogadores
    const policeBlink = Math.floor(performance.now() * 0.009) % 2 === 0;
    for (const e of entities) {
      if (!e.character || e.id === local.id || e.health?.dead) continue;
      if (e.character.interiorId != null || e.tags?.shopClerk) continue;
      if (e.ai?.kind === "civilian") continue;
      const isHostile = e.ai?.kind === "hostile";
      const isPolice = (e.ai?.kind as string | undefined) === "police";
      const p = toMini(e.t.x, e.t.y);
      ctx.beginPath();
      ctx.arc(p.x, p.y, isHostile || isPolice ? 3.2 : 4, 0, Math.PI * 2);
      ctx.fillStyle = isHostile
        ? "#e74c3c"
        : isPolice
          ? policeBlink
            ? "#2563eb"
            : "#ef4444"
          : e.character.color;
      ctx.fill();
      ctx.lineWidth = 1;
      ctx.strokeStyle = "#000";
      ctx.stroke();
    }

    // Lojas e pontos de serviço da região
    for (const sp of this.cachedServices) {
      const spMini = toMini(sp.x, sp.y);
      ctx.beginPath();
      ctx.arc(spMini.x, spMini.y, sp.id === "bar" ? 5.2 : 4.2, 0, Math.PI * 2);
      ctx.fillStyle = sp.color;
      ctx.fill();
      ctx.lineWidth = 1.2;
      ctx.strokeStyle = sp.id === "bar" ? "#111827" : "#f9c80e";
      ctx.stroke();
      if (sp.id === "bar") {
        ctx.font = "bold 7px sans-serif";
        ctx.fillStyle = "#fff";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText("8", spMini.x, spMini.y + 0.5);
      }
    }

    // Marcadores de missão
    if (mission.active?.marker) {
      const p = toMini(mission.active.marker.x, mission.active.marker.y);
      ctx.beginPath();
      ctx.arc(p.x, p.y, 5, 0, Math.PI * 2);
      ctx.fillStyle = "#f9c80e";
      ctx.fill();
      ctx.strokeStyle = "#000";
      ctx.stroke();
    } else {
      for (const m of mission.available) {
        const p = toMini(m.x, m.y);
        ctx.beginPath();
        ctx.arc(p.x, p.y, 4.5, 0, Math.PI * 2);
        ctx.fillStyle = "#2ecc71";
        ctx.fill();
        ctx.strokeStyle = "#000";
        ctx.stroke();
      }
    }

    if (job) {
      let jdx = (job.x - local.t.x) * scale;
      let jdy = (job.y - local.t.y) * scale;
      const maxR = half - 8;
      const dPx = Math.hypot(jdx, jdy);
      if (dPx > maxR && dPx > 0.001) {
        jdx = (jdx / dPx) * maxR;
        jdy = (jdy / dPx) * maxR;
      }
      ctx.beginPath();
      ctx.arc(half + jdx, half + jdy, 5.2, 0, Math.PI * 2);
      ctx.fillStyle = "#38bdf8";
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = "#082f49";
      ctx.stroke();
    }

    // Waypoint GPS personalizado (magenta brilhante #e848ff, preso na borda se distante)
    if (waypoint) {
      let dx = (waypoint.x - local.t.x) * scale;
      let dy = (waypoint.y - local.t.y) * scale;
      const maxR = half - 8;
      const distPx = Math.hypot(dx, dy);
      const clamped = distPx > maxR;
      if (clamped && distPx > 0.001) {
        dx = (dx / distPx) * maxR;
        dy = (dy / distPx) * maxR;
      }
      const wx = half + dx;
      const wy = half + dy;

      ctx.save();
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(half, half);
      ctx.lineTo(wx, wy);
      ctx.strokeStyle = "rgba(232, 72, 255, 0.55)";
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.restore();

      ctx.beginPath();
      ctx.arc(wx, wy, clamped ? 5 : 5.5, 0, Math.PI * 2);
      ctx.fillStyle = "#e848ff";
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = "#1b0422";
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(wx, wy, 2, 0, Math.PI * 2);
      ctx.fillStyle = "#ffffff";
      ctx.fill();
    }

    // Pings cooperativos dos amigos na LAN (preso na borda do minimapa se distante)
    for (const pg of coopPings) {
      let dx = (pg.x - local.t.x) * scale;
      let dy = (pg.y - local.t.y) * scale;
      const maxR = half - 8;
      const d = Math.hypot(dx, dy);
      if (d > maxR && d > 0.001) {
        dx = (dx / d) * maxR;
        dy = (dy / d) * maxR;
      }
      ctx.beginPath();
      ctx.arc(half + dx, half + dy, 4.4, 0, Math.PI * 2);
      ctx.fillStyle = pg.color;
      ctx.fill();
      ctx.lineWidth = 1.4;
      ctx.strokeStyle = "#ffffff";
      ctx.stroke();
    }

    // Jogador local no centro (seta direcional)
    ctx.translate(half, half);
    ctx.rotate(local.t.rot);
    ctx.beginPath();
    ctx.moveTo(6, 0);
    ctx.lineTo(-4, -4);
    ctx.lineTo(-2, 0);
    ctx.lineTo(-4, 4);
    ctx.closePath();
    ctx.fillStyle = "#ffffff";
    ctx.fill();
    ctx.strokeStyle = "#000";
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.restore();

    if (isTps) {
      const nAng = -Math.PI / 2 + radarRot;
      const nx = half + Math.cos(nAng) * (half - 11);
      const ny = half + Math.sin(nAng) * (half - 11);
      ctx.fillStyle = "rgba(15, 10, 6, 0.85)";
      ctx.beginPath();
      ctx.arc(nx, ny, 8, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#f9c80e";
      ctx.font = "bold 10px Rubik, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("N", nx, ny + 0.5);
    }

    ctx.restore();
  }
}
