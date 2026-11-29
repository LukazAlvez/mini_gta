import "./phone.css";
import {
  BAG_DEFS,
  CONSUMABLE_ITEMS,
  DEFAULT_JOBS,
  defaultJobRegistry,
  findZone,
  MAP_H,
  MAP_W,
  randomCitySeed,
  TILE,
  type ActiveJobState,
  type CityMap,
  type ContentRegistry,
  type MissionState,
  type PlayerInfo,
  type SteamStatusResponse,
  type VehicleDef,
} from "@cc/shared";
import type { Waypoint } from "./fullMap";

export interface GameSettings {
  quality: "high" | "medium" | "low";
  shadows: boolean;
  bloom: boolean;
  camScale: number;
  visualFilter?: "default" | "gta4" | "gtav";
  cameraMode?: "topdown" | "tps";
  tpsSensitivity?: number;
  engineVolume?: number;
  jukeboxVolume?: number;
}

export interface PhoneCallbacks {
  onOpenMap(): void;
  onSetWaypoint(wp: Waypoint | null): void;
  onPhoneAction(
    action:
      | "call_car"
      | "call_medic"
      | "set_weather"
      | "start_mission"
      | "cancel_mission"
      | "start_job"
      | "cancel_job"
      | "cheat_vehicle"
      | "cheat_weapon"
      | "cheat_item"
      | "cheat_money"
      | "cheat_heal"
      | "cheat_wanted"
      | "call_ally"
      | "cheat_ally",
    param?: string,
  ): void;
  onChangeSeed(seed: number): void;
  onToggleMute(): boolean;
  isMuted(): boolean;
  getRadioVolume?(): number;
  onSetRadioVolume?(volume: number): void;
  getEngineVolume?(): number;
  onSetEngineVolume?(volume: number): void;
  getJukeboxVolume?(): number;
  onSetJukeboxVolume?(volume: number): void;
  getGameSettings?(): GameSettings;
  onChangeGameSettings?(settings: GameSettings): void;
  onBeep(): void;
  onLoadLocalMusic?(files: FileList): number;
  getMusicTrackCount?(): number;
  onRefreshMusicFolder?(): Promise<number>;
  onNextRadioTrack?(): string | null;
  getCustomTextureCount?(): number;
  onRefreshTextures?(): Promise<number>;
  getCustomSoundCount?(): number;
  onRefreshSounds?(): Promise<number>;
  getAmbienceVolume?(): number;
  onSetAmbienceVolume?(volume: number): void;
  getAmbienceSectorCount?(): number;
  onRefreshAmbience?(): Promise<number>;
  onClearAutosave?(): void;
  getSteamStatus?(): SteamStatusResponse | null;
  onSteamRefresh?(): Promise<SteamStatusResponse>;
  onSteamHost?(): Promise<SteamStatusResponse>;
  onSteamJoin?(code: string): Promise<SteamStatusResponse>;
  onSteamLeave?(): Promise<SteamStatusResponse>;
  onSteamInvite?(): Promise<void>;
}

export interface PhoneWeatherInfo {
  kind: string;
  nextKind: string;
  changeIn: number;
}

type AppView = "home" | "gps" | "jobs" | "contacts" | "contacts_car" | "weather" | "players" | "settings" | "cheats";

interface WeatherMeta {
  icon: string;
  label: string;
  shortLabel: string;
  desc: string;
}

const WEATHER_META: Record<string, WeatherMeta> = {
  clear: {
    icon: "☀️",
    label: "Ensolarado",
    shortLabel: "Sol",
    desc: "Sol forte do Cerrado · 36°C",
  },
  cloudy: {
    icon: "⛅",
    label: "Nublado",
    shortLabel: "Nublado",
    desc: "Nuvens sobre a Serra · 29°C",
  },
  rain: {
    icon: "🌧️",
    label: "Chuva",
    shortLabel: "Chuva",
    desc: "Pancada tropical · 25°C",
  },
  storm: {
    icon: "⛈️",
    label: "Temporal",
    shortLabel: "Temporal",
    desc: "Trovoada no Lago · 23°C",
  },
};

const WEATHER_KINDS = ["clear", "cloudy", "rain", "storm"] as const;

interface LandmarkEntry {
  zoneId: string;
  label: string;
  subtitle: string;
  icon: string;
  fallbackX: number;
  fallbackY: number;
}

const PALMAS_LANDMARKS: LandmarkEntry[] = [
  { zoneId: "praca_girassois", label: "Praça dos Girassóis (Metrópole)", subtitle: "Setor Oeste · Centro Cívico", icon: "🌻", fallbackX: 308, fallbackY: 1008 },
  { zoneId: "cidade_sul", label: "Costa Dourada · Praia Sul", subtitle: "Setor Centro-Sul · Orla & Comércio", icon: "🏖️", fallbackX: 890, fallbackY: 1414 },
  { zoneId: "aeroporto", label: "Aeroporto Regional", subtitle: "Setor Centro-Sul · Pistas & Hangares", icon: "✈️", fallbackX: 1138, fallbackY: 1428 },
  { zoneId: "porto_nacional", label: "Município de Porto Nacional", subtitle: "Ilha Noroeste · Ponte da Baía", icon: "🏛️", fallbackX: 370, fallbackY: 296 },
  { zoneId: "paraiso", label: "Município de Paraíso do Cerrado", subtitle: "Leste · Costa Nordeste Rural", icon: "🌾", fallbackX: 1786, fallbackY: 558 },
  { zoneId: "luzimangues", label: "Distrito de Luzimangues", subtitle: "Planalto Norte · Ponte da Baía Central", icon: "🌉", fallbackX: 728, fallbackY: 696 },
  { zoneId: "taquarucu", label: "Vila de Taquaruçu", subtitle: "Leste · Costa Sudeste & Ilha Comprida", icon: "⛰️", fallbackX: 1752, fallbackY: 1296 },
  { zoneId: "ilha_leste", label: "Ilha Comprida", subtitle: "Sudeste · Ilha-Barreira Atlântica", icon: "🏝️", fallbackX: 1850, fallbackY: 1316 },
  { zoneId: "vila_pescadores", label: "Vila dos Pescadores (Barra)", subtitle: "Leste · Enseada Sul Rural", icon: "⚓", fallbackX: 1384, fallbackY: 1688 },
  { zoneId: "povoado_jalapao", label: "São José da Represa", subtitle: "Noroeste Rural · Cânion Leste", icon: "🌊", fallbackX: 1194, fallbackY: 542 },
  { zoneId: "parque_cesamar", label: "Parque Central da Metrópole", subtitle: "Metrópole Oeste · Área Verde", icon: "🌲", fallbackX: 360, fallbackY: 1192 },
  { zoneId: "mirante_lajeado", label: "Mirante da Serra Leste", subtitle: "Leste · Pico da Serra & Represa", icon: "🏔️", fallbackX: 1682, fallbackY: 1126 },
  { zoneId: "morro_sol_nascente", label: "Morro da Baía Leste", subtitle: "Metrópole Oeste · Colina Popular", icon: "🏘️", fallbackX: 576, fallbackY: 1280 },
  { zoneId: "posto_br153", label: "Posto Graal · BR-153", subtitle: "Planalto Norte · Parada Rodoviária", icon: "⛽", fallbackX: 892, fallbackY: 456 },
  { zoneId: "fazenda_boi_dourado", label: "Fazenda Boi Dourado", subtitle: "Planalto Centro-Norte · Lavouras", icon: "🐄", fallbackX: 760, fallbackY: 420 },
  { zoneId: "fazenda_santa_luzia", label: "Fazenda Santa Luzia", subtitle: "Setor Leste · Norte da Represa", icon: "🌻", fallbackX: 1502, fallbackY: 522 },
  { zoneId: "estancia_rio_verde", label: "Estância Rio Verde", subtitle: "Setor Leste · Campos do Sudeste", icon: "🐎", fallbackX: 1542, fallbackY: 1314 },
  { zoneId: "sitio_buritizal", label: "Sítio Buritizal", subtitle: "Setor Leste · Sul da Represa", icon: "🌴", fallbackX: 1512, fallbackY: 964 },
  { zoneId: "boutique", label: "Moda Cerrado (Roupas)", subtitle: "Metrópole Oeste · Trocar visual", icon: "👕", fallbackX: 342, fallbackY: 1092 },
  { zoneId: "oficina", label: "Oficina do Seu Raimundo", subtitle: "Metrópole Oeste · Conserto e turbo", icon: "🔧", fallbackX: 342, fallbackY: 854 },
  { zoneId: "posto", label: "Banca Tática / Posto Central", subtitle: "Metrópole Oeste · Armas e colete", icon: "🔫", fallbackX: 342, fallbackY: 968 },
  { zoneId: "feira", label: "Feira Coberta Central", subtitle: "Metrópole Oeste · Pastel (+HP)", icon: "🥟", fallbackX: 378, fallbackY: 1132 },
  { zoneId: "orla_graciosa", label: "Praia & Píer da Graciosa", subtitle: "Orla Oeste · Oceano & Lanchas", icon: "🏖️", fallbackX: 122, fallbackY: 1030 },
  { zoneId: "hospital", label: "Hospital Geral", subtitle: "Metrópole Oeste · Emergência 24h", icon: "🏥", fallbackX: 378, fallbackY: 968 },
  { zoneId: "armazem", label: "Armazém do Porto Sul", subtitle: "Metrópole Oeste · Docas & Porto", icon: "📦", fallbackX: 318, fallbackY: 1504 },
  { zoneId: "bar_centro", label: "Boteco do Cerrado (Sinuca)", subtitle: "Centro · Bar & Sinuca Real", icon: "🎱", fallbackX: 342, fallbackY: 1013 },
  { zoneId: "bar_orla", label: "Bar da Orla Graciosa (Sinuca)", subtitle: "Orla Oeste · Bar & Sinuca Real", icon: "🎱", fallbackX: 146, fallbackY: 1013 },
  { zoneId: "bar_porto", label: "Bar do Porto (Sinuca)", subtitle: "Porto Nacional · Bar & Sinuca Real", icon: "🎱", fallbackX: 319, fallbackY: 251 },
  { zoneId: "bar_paraiso", label: "Boteco Paraíso (Sinuca)", subtitle: "Paraíso · Bar & Sinuca Real", icon: "🎱", fallbackX: 1818, fallbackY: 561 },
  { zoneId: "bar_taquarucu", label: "Bar da Serra (Sinuca)", subtitle: "Taquaruçu · Bar & Sinuca Real", icon: "🎱", fallbackX: 1708, fallbackY: 1299 },
];

const PREFERRED_VEHICLE_ORDER = [
  "uninho",
  "golzinho",
  "fuskinha",
  "chevettao",
  "opala",
  "skyline",
  "gt86",
  "motoca",
  "viatura",
  "kombi",
  "caminhonete",
  "caminhao",
  "carreta",
  "guincho",
  "trator",
  "empilhadeira",
  "lancha",
];

function weatherMeta(kind: string | undefined): WeatherMeta {
  return WEATHER_META[kind ?? "clear"] ?? WEATHER_META.clear;
}

function formatCountdown(sec: number): string {
  const s = Math.max(0, Math.ceil(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, "0")}`;
}

export class PhoneUI {
  private _isOpen = false;
  private currentView: AppView = "home";
  private shell: HTMLDivElement;
  private views: Record<AppView, HTMLDivElement>;

  // Status bar & Home dynamic nodes
  private statusClockEl: HTMLSpanElement;
  private statusWeatherEl: HTMLSpanElement;
  private homeTimeEl: HTMLDivElement;
  private homeWeatherEl: HTMLSpanElement;
  private homeMoneyEl: HTMLDivElement;
  private playersBadgeEl: HTMLSpanElement;

  // GPS & Jobs dynamic containers
  private gpsMissionsBox: HTMLDivElement;
  private jobsBox: HTMLDivElement;

  // Settings seed nodes
  private seedInputEl!: HTMLInputElement;
  private seedLabelEl!: HTMLDivElement;

  // Contacts dynamic nodes
  private contactsMoneyEl: HTMLSpanElement;
  private carMoneyEl: HTMLSpanElement;
  private towBtn: HTMLButtonElement;
  private samuBtn: HTMLButtonElement;
  private carBtns: HTMLButtonElement[] = [];

  // Weather dynamic nodes
  private weatherHeroIcon: HTMLDivElement;
  private weatherHeroName: HTMLDivElement;
  private weatherHeroDesc: HTMLDivElement;
  private weatherForecastEl: HTMLDivElement;
  private weatherBtns = new Map<string, HTMLButtonElement>();

  // Players dynamic nodes
  private playersCountEl: HTMLSpanElement;
  private playersListEl: HTMLDivElement;
  private steamCardEl!: HTMLDivElement;
  private steamStatusLineEl!: HTMLDivElement;
  private steamCodeBadgeEl!: HTMLDivElement;
  private steamCodeInputEl!: HTMLInputElement;
  private steamJoinRowEl!: HTMLDivElement;
  private steamHostBtn!: HTMLButtonElement;
  private steamCopyBtn!: HTMLButtonElement;
  private steamInviteBtn!: HTMLButtonElement;
  private steamLeaveBtn!: HTMLButtonElement;

  // Settings dynamic nodes
  private muteBtn: HTMLButtonElement;
  private radioVolumeSlider: HTMLInputElement | null = null;
  private radioVolumeLabel: HTMLSpanElement | null = null;
  private engineVolumeSlider: HTMLInputElement | null = null;
  private engineVolumeLabel: HTMLSpanElement | null = null;
  private musicFolderInfoEl: HTMLDivElement | null = null;
  private nextTrackBtn: HTMLButtonElement | null = null;
  private textureFolderInfoEl: HTMLDivElement | null = null;
  private syncGameControlsUi: ((next: GameSettings) => void) | null = null;

  // In-phone toast
  private toastEl: HTMLDivElement;
  private toastTimer: number | null = null;

  // Últimos dados recebidos para preencher abas instantaneamente ao trocar de tela
  private latestWeather: PhoneWeatherInfo | undefined = undefined;
  private latestPlayers: PlayerInfo[] = [];
  private latestMission: MissionState = { active: null, available: [], npcs: [] };
  private latestJob: ActiveJobState | null = null;

  // Diff keys para evitar recriar DOM a cada frame
  private lastClock = "";
  private lastWeatherStatus = "";
  private lastWeatherPanelKey = "";
  private lastMoney = -1;
  private lastMissionKey = "";
  private lastJobsKey = "";
  private lastPlayersKey = "";
  private lastMuted: boolean | null = null;

  constructor(
    container: HTMLElement,
    private map: CityMap,
    private content: ContentRegistry,
    private cb: PhoneCallbacks,
  ) {
    this.shell = document.createElement("div");
    this.shell.className = "phone-shell";

    const bezel = document.createElement("div");
    bezel.className = "phone-bezel-inner";

    // Notch superior (alto-falante + câmera)
    const notch = document.createElement("div");
    notch.className = "phone-notch";
    const speaker = document.createElement("div");
    speaker.className = "phone-speaker";
    const cam = document.createElement("div");
    cam.className = "phone-cam";
    notch.append(speaker, cam);

    // Barra de status superior
    const statusBar = document.createElement("div");
    statusBar.className = "phone-statusbar";

    const statusLeft = document.createElement("div");
    statusLeft.className = "phone-status-left";
    this.statusClockEl = document.createElement("span");
    this.statusClockEl.textContent = "10:00";
    statusLeft.append(this.statusClockEl);

    const statusRight = document.createElement("div");
    statusRight.className = "phone-status-right";

    this.statusWeatherEl = document.createElement("span");
    this.statusWeatherEl.className = "phone-status-weather";
    this.statusWeatherEl.textContent = "☀️";

    const signal = document.createElement("span");
    signal.className = "phone-signal";
    signal.title = "Sinal LAN Palmas";
    signal.innerHTML = "<span></span><span></span><span></span><span></span>";

    const battery = document.createElement("span");
    battery.className = "phone-battery";
    battery.title = "Bateria";
    const battFill = document.createElement("span");
    battFill.className = "phone-battery-fill";
    battery.append(battFill);

    statusRight.append(this.statusWeatherEl, signal, battery);
    statusBar.append(statusLeft, statusRight);

    // Corpo de telas
    const body = document.createElement("div");
    body.className = "phone-body";

    // 1. Tela Home
    const homeView = document.createElement("div");
    homeView.className = "phone-view phone-home";

    const hero = document.createElement("div");
    hero.className = "phone-home-hero";
    this.homeTimeEl = document.createElement("div");
    this.homeTimeEl.className = "phone-home-time";
    this.homeTimeEl.textContent = "10:00";

    const homeSub = document.createElement("div");
    homeSub.className = "phone-home-sub";
    const cityTag = document.createElement("span");
    cityTag.textContent = "Palmas · TO";
    this.homeWeatherEl = document.createElement("span");
    this.homeWeatherEl.textContent = "☀️ Ensolarado";
    homeSub.append(cityTag, this.homeWeatherEl);

    this.homeMoneyEl = document.createElement("div");
    this.homeMoneyEl.className = "phone-home-money";
    this.homeMoneyEl.textContent = "R$ 0";

    hero.append(this.homeTimeEl, homeSub, this.homeMoneyEl);

    // Grid 3×2 estilo GTA 5
    const grid = document.createElement("div");
    grid.className = "phone-app-grid";

    this.playersBadgeEl = document.createElement("span");
    this.playersBadgeEl.className = "phone-app-badge";
    this.playersBadgeEl.textContent = "1";

    const apps: { label: string; icon: string; cls: string; badge?: HTMLElement; onClick: () => void }[] = [
      {
        label: "Mapa",
        icon: "🗺️",
        cls: "app-map",
        onClick: () => {
          this.cb.onBeep();
          this.close();
          this.cb.onOpenMap();
        },
      },
      {
        label: "GPS",
        icon: "📍",
        cls: "app-gps",
        onClick: () => this.navigate("gps"),
      },
      {
        label: "Contatos",
        icon: "📞",
        cls: "app-contacts",
        onClick: () => this.navigate("contacts"),
      },
      {
        label: "Clima TO",
        icon: "🌦️",
        cls: "app-weather",
        onClick: () => this.navigate("weather"),
      },
      {
        label: "Galera & Steam",
        icon: "👥",
        cls: "app-players",
        badge: this.playersBadgeEl,
        onClick: () => this.navigate("players"),
      },
      {
        label: "Ajustes",
        icon: "⚙️",
        cls: "app-settings",
        onClick: () => this.navigate("settings"),
      },
      {
        label: "Bicos",
        icon: "💼",
        cls: "app-jobs",
        onClick: () => this.navigate("jobs"),
      },
      {
        label: "Cheats",
        icon: "⚡",
        cls: "app-weather",
        onClick: () => this.navigate("cheats"),
      },
    ];

    for (const app of apps) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "phone-app-btn";

      const iconWrap = document.createElement("span");
      iconWrap.className = `phone-app-icon ${app.cls}`;
      iconWrap.textContent = app.icon;
      if (app.badge) iconWrap.append(app.badge);

      const lbl = document.createElement("span");
      lbl.className = "phone-app-label";
      lbl.textContent = app.label;

      btn.append(iconWrap, lbl);
      btn.addEventListener("click", app.onClick);
      grid.append(btn);
    }

    const homeFooter = document.createElement("div");
    homeFooter.className = "phone-home-footer";
    homeFooter.textContent = "CAPIMPHONE OS · 4G CERRADO";

    homeView.append(hero, grid, homeFooter);

    // 2. App GPS
    const gpsView = document.createElement("div");
    gpsView.className = "phone-view phone-app-page hidden";
    gpsView.append(this.makeAppHeader("📍 GPS · PALMAS"));

    const gpsScroll = document.createElement("div");
    gpsScroll.className = "phone-scroll";

    const clearGpsBtn = document.createElement("button");
    clearGpsBtn.type = "button";
    clearGpsBtn.className = "phone-row-btn danger";
    clearGpsBtn.textContent = "✕ Limpar GPS";
    clearGpsBtn.addEventListener("click", () => {
      this.cb.onBeep();
      this.cb.onSetWaypoint(null);
      this.showToast("GPS limpo!");
    });
    gpsScroll.append(clearGpsBtn);

    const missionsTitle = document.createElement("div");
    missionsTitle.className = "phone-section-label";
    missionsTitle.textContent = "Missões";
    this.gpsMissionsBox = document.createElement("div");
    this.gpsMissionsBox.style.display = "flex";
    this.gpsMissionsBox.style.flexDirection = "column";
    this.gpsMissionsBox.style.gap = "6px";
    gpsScroll.append(missionsTitle, this.gpsMissionsBox);

    const landmarksTitle = document.createElement("div");
    landmarksTitle.className = "phone-section-label";
    landmarksTitle.textContent = "Pontos de Palmas";
    gpsScroll.append(landmarksTitle);

    for (const lm of PALMAS_LANDMARKS) {
      const coords = this.resolveZoneCenter(lm.zoneId, lm.fallbackX, lm.fallbackY);
      const row = this.makeRowButton({
        icon: lm.icon,
        avatarClass: "av-gps",
        title: lm.label,
        sub: lm.subtitle,
        onClick: () => {
          this.cb.onBeep();
          this.cb.onSetWaypoint({ x: coords.x, y: coords.y, label: lm.label });
          this.showToast(`GPS: ${lm.label}`);
        },
      });
      gpsScroll.append(row);
    }

    gpsView.append(gpsScroll);

    // 3. App Contatos
    const contactsView = document.createElement("div");
    contactsView.className = "phone-view phone-app-page hidden";
    this.contactsMoneyEl = document.createElement("span");
    this.contactsMoneyEl.className = "phone-header-pill money";
    this.contactsMoneyEl.textContent = "R$ 0";
    contactsView.append(this.makeAppHeader("📞 CONTATOS", this.contactsMoneyEl));

    const contactsScroll = document.createElement("div");
    contactsScroll.className = "phone-scroll";

    const contactsLabel = document.createElement("div");
    contactsLabel.className = "phone-section-label";
    contactsLabel.textContent = "Serviços Rápidos";
    contactsScroll.append(contactsLabel);

    this.towBtn = this.makeRowButton({
      icon: "🚚",
      avatarClass: "av-tow",
      title: "Zé Guincho",
      sub: "Entrega carro perto de você",
      priceTag: "R$ 50",
      onClick: () => this.navigate("contacts_car"),
    });

    this.samuBtn = this.makeRowButton({
      icon: "🚑",
      avatarClass: "av-samu",
      title: "SAMU 192",
      sub: "Restaura HP completo",
      priceTag: "R$ 80",
      onClick: () => {
        this.cb.onBeep();
        this.cb.onPhoneAction("call_medic");
        this.showToast("Chamando SAMU 192...");
      },
    });

    const oficinaCoords = this.resolveZoneCenter("oficina", 160, 192);
    const raimundoBtn = this.makeRowButton({
      icon: "🔧",
      avatarClass: "av-oficina",
      title: "Seu Raimundo",
      sub: "Marcar Oficina no GPS",
      priceTag: "GPS",
      onClick: () => {
        this.cb.onBeep();
        this.cb.onSetWaypoint({
          x: oficinaCoords.x,
          y: oficinaCoords.y,
          label: "Oficina do Seu Raimundo",
        });
        this.showToast("Oficina marcada no GPS!");
      },
    });

    const allyBtn = this.makeRowButton({
      icon: "🕶️",
      avatarClass: "av-oficina",
      title: "Capanga Aliado",
      sub: "Guarda-costas armado (entra no carro)",
      priceTag: "R$ 250",
      onClick: () => {
        this.cb.onBeep();
        this.cb.onPhoneAction("call_ally");
        this.showToast("Chamando reforço aliado...");
      },
    });

    contactsScroll.append(this.towBtn, this.samuBtn, allyBtn, raimundoBtn);
    contactsView.append(contactsScroll);

    // 3b. Sub-tela Zé Guincho (escolher veículo)
    const carView = document.createElement("div");
    carView.className = "phone-view phone-app-page hidden";
    this.carMoneyEl = document.createElement("span");
    this.carMoneyEl.className = "phone-header-pill money";
    this.carMoneyEl.textContent = "R$ 0";
    carView.append(this.makeAppHeader("🚚 ZÉ GUINCHO", this.carMoneyEl));

    const carScroll = document.createElement("div");
    carScroll.className = "phone-scroll";
    const carLabel = document.createElement("div");
    carLabel.className = "phone-section-label";
    carLabel.textContent = "Escolha seu veículo (R$ 50)";
    carScroll.append(carLabel);

    const vehicles = this.orderedVehicles();
    for (const v of vehicles) {
      const kmh = Math.round(v.maxSpeed * 3.6);
      const icon =
        v.kind === "moto"
          ? "🏍️"
          : v.kind === "boat"
            ? "🚤"
            : v.id === "viatura"
              ? "🚓"
              : v.id === "kombi"
                ? "🚐"
                : v.id === "caminhonete"
                  ? "🛻"
                  : v.id === "caminhao"
                    ? "🚛"
                    : "🚗";
      const sub =
        v.kind === "boat"
          ? `${kmh} km/h · Orla/Píer · ${v.seats} lugares`
          : `${kmh} km/h · ${v.seats} lugares`;
      const btn = this.makeRowButton({
        icon,
        avatarClass: "av-car",
        title: v.name,
        sub,
        priceTag: "R$ 50",
        onClick: () => {
          this.cb.onBeep();
          this.cb.onPhoneAction("call_car", v.id);
          this.showToast(v.kind === "boat" ? `Preparando ${v.name} na orla...` : `Pedindo ${v.name}...`);
          this.setView("contacts");
        },
      });
      this.carBtns.push(btn);
      carScroll.append(btn);
    }
    carView.append(carScroll);

    // 4. App Clima TO
    const weatherView = document.createElement("div");
    weatherView.className = "phone-view phone-app-page hidden";
    weatherView.append(this.makeAppHeader("🌦️ CLIMA TO"));

    const weatherScroll = document.createElement("div");
    weatherScroll.className = "phone-scroll";

    const weatherHero = document.createElement("div");
    weatherHero.className = "phone-weather-hero";

    this.weatherHeroIcon = document.createElement("div");
    this.weatherHeroIcon.className = "phone-weather-icon-big";
    this.weatherHeroIcon.textContent = "☀️";

    this.weatherHeroName = document.createElement("div");
    this.weatherHeroName.className = "phone-weather-name";
    this.weatherHeroName.textContent = "Ensolarado";

    this.weatherHeroDesc = document.createElement("div");
    this.weatherHeroDesc.className = "phone-weather-desc";
    this.weatherHeroDesc.textContent = WEATHER_META.clear.desc;

    this.weatherForecastEl = document.createElement("div");
    this.weatherForecastEl.className = "phone-weather-forecast";
    this.weatherForecastEl.textContent = "Previsão: estável";

    weatherHero.append(this.weatherHeroIcon, this.weatherHeroName, this.weatherHeroDesc, this.weatherForecastEl);

    const weatherChangeLabel = document.createElement("div");
    weatherChangeLabel.className = "phone-section-label";
    weatherChangeLabel.textContent = "Mudar clima em Palmas";

    const weatherGrid = document.createElement("div");
    weatherGrid.className = "phone-weather-grid";

    for (const kind of WEATHER_KINDS) {
      const meta = WEATHER_META[kind];
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "phone-weather-btn";
      const ico = document.createElement("span");
      ico.className = "w-ico";
      ico.textContent = meta.icon;
      const txt = document.createElement("span");
      txt.textContent = meta.shortLabel;
      btn.append(ico, txt);
      btn.addEventListener("click", () => {
        this.cb.onBeep();
        this.cb.onPhoneAction("set_weather", kind);
        this.showToast(`Clima: ${meta.label}`);
      });
      this.weatherBtns.set(kind, btn);
      weatherGrid.append(btn);
    }

    weatherScroll.append(weatherHero, weatherChangeLabel, weatherGrid);
    weatherView.append(weatherScroll);

    // 5. App Galera & Steam
    const playersView = document.createElement("div");
    playersView.className = "phone-view phone-app-page hidden";
    this.playersCountEl = document.createElement("span");
    this.playersCountEl.className = "phone-header-pill";
    this.playersCountEl.textContent = "0/4";
    playersView.append(this.makeAppHeader("👥 GALERA & STEAM", this.playersCountEl));

    const playersScroll = document.createElement("div");
    playersScroll.className = "phone-scroll";

    this.steamCardEl = document.createElement("div");
    this.steamCardEl.className = "phone-setting-card";
    const steamTitle = document.createElement("div");
    steamTitle.className = "phone-section-label";
    steamTitle.textContent = "🌐 Steam Online (Spacewar 480)";
    this.steamStatusLineEl = document.createElement("div");
    this.steamStatusLineEl.className = "phone-player-stats";
    this.steamStatusLineEl.textContent = "Verificando Steam...";
    this.steamCodeBadgeEl = document.createElement("div");
    this.steamCodeBadgeEl.className = "phone-row-title hidden";
    this.steamCodeBadgeEl.style.color = "#f9c80e";

    this.steamHostBtn = document.createElement("button");
    this.steamHostBtn.type = "button";
    this.steamHostBtn.className = "phone-mute-btn";
    this.steamHostBtn.textContent = "📡 Abrir Sala Online (Steam)";
    this.steamHostBtn.addEventListener("click", async () => {
      if (!this.cb.onSteamHost) return;
      this.cb.onBeep();
      this.steamHostBtn.disabled = true;
      try {
        const st = await this.cb.onSteamHost();
        this.renderSteamCard(st);
        this.showToast(st.lobbyCode ? `Sala criada: ${st.lobbyCode}` : "Sala online criada!");
      } catch (err) {
        this.showToast(err instanceof Error ? err.message : "Erro ao criar sala Steam.");
      } finally {
        this.steamHostBtn.disabled = false;
      }
    });

    this.steamCopyBtn = document.createElement("button");
    this.steamCopyBtn.type = "button";
    this.steamCopyBtn.className = "phone-mute-btn hidden";
    this.steamCopyBtn.textContent = "📋 Copiar Código da Sala";
    this.steamCopyBtn.addEventListener("click", async () => {
      const code = this.cb.getSteamStatus?.()?.lobbyCode;
      if (!code) return;
      this.cb.onBeep();
      try {
        await navigator.clipboard.writeText(code);
        this.showToast(`Código ${code} copiado!`);
      } catch {
        this.showToast(`Código: ${code}`);
      }
    });

    this.steamInviteBtn = document.createElement("button");
    this.steamInviteBtn.type = "button";
    this.steamInviteBtn.className = "phone-mute-btn hidden";
    this.steamInviteBtn.textContent = "🎮 Convidar pela Steam";
    this.steamInviteBtn.addEventListener("click", async () => {
      if (!this.cb.onSteamInvite) return;
      this.cb.onBeep();
      try {
        await this.cb.onSteamInvite();
        this.showToast("Overlay de convite aberto na Steam!");
      } catch (err) {
        this.showToast(err instanceof Error ? err.message : "Não foi possível abrir o convite.");
      }
    });

    this.steamJoinRowEl = document.createElement("div");
    this.steamJoinRowEl.className = "phone-seed-row";
    this.steamCodeInputEl = document.createElement("input");
    this.steamCodeInputEl.type = "text";
    this.steamCodeInputEl.className = "phone-seed-input";
    this.steamCodeInputEl.placeholder = "Código CD-XXXX";
    this.steamCodeInputEl.maxLength = 64;
    const steamJoinBtn = document.createElement("button");
    steamJoinBtn.type = "button";
    steamJoinBtn.className = "phone-seed-btn";
    steamJoinBtn.textContent = "Entrar";
    steamJoinBtn.addEventListener("click", async () => {
      if (!this.cb.onSteamJoin) return;
      const code = this.steamCodeInputEl.value.trim();
      if (!code) {
        this.showToast("Digite o código da sala.");
        return;
      }
      this.cb.onBeep();
      steamJoinBtn.disabled = true;
      try {
        const st = await this.cb.onSteamJoin(code);
        this.renderSteamCard(st);
        this.showToast(`Conectado à sala ${st.lobbyCode ?? ""}!`);
        this.close();
      } catch (err) {
        this.showToast(err instanceof Error ? err.message : "Falha ao entrar na sala.");
      } finally {
        steamJoinBtn.disabled = false;
      }
    });
    this.steamJoinRowEl.append(this.steamCodeInputEl, steamJoinBtn);

    this.steamLeaveBtn = document.createElement("button");
    this.steamLeaveBtn.type = "button";
    this.steamLeaveBtn.className = "phone-row-btn danger hidden";
    this.steamLeaveBtn.textContent = "✕ Sair da Sala Online";
    this.steamLeaveBtn.addEventListener("click", async () => {
      if (!this.cb.onSteamLeave) return;
      this.cb.onBeep();
      this.steamLeaveBtn.disabled = true;
      try {
        const st = await this.cb.onSteamLeave();
        this.renderSteamCard(st);
        this.showToast("Voltou para sala local/LAN.");
      } catch (err) {
        this.showToast(err instanceof Error ? err.message : "Erro ao sair da sala.");
      } finally {
        this.steamLeaveBtn.disabled = false;
      }
    });

    this.steamCardEl.append(
      steamTitle,
      this.steamStatusLineEl,
      this.steamCodeBadgeEl,
      this.steamHostBtn,
      this.steamCopyBtn,
      this.steamInviteBtn,
      this.steamJoinRowEl,
      this.steamLeaveBtn,
    );

    this.playersListEl = document.createElement("div");
    this.playersListEl.style.display = "flex";
    this.playersListEl.style.flexDirection = "column";
    this.playersListEl.style.gap = "7px";
    playersScroll.append(this.steamCardEl, this.playersListEl);
    playersView.append(playersScroll);

    // 6. App Ajustes (+ Seletor de Seed da Ilha)
    const settingsView = document.createElement("div");
    settingsView.className = "phone-view phone-app-page hidden";
    settingsView.append(this.makeAppHeader("⚙️ AJUSTES"));

    const settingsScroll = document.createElement("div");
    settingsScroll.className = "phone-scroll";

    const audioCard = document.createElement("div");
    audioCard.className = "phone-setting-card";
    const audioLbl = document.createElement("div");
    audioLbl.className = "phone-section-label";
    audioLbl.textContent = "Áudio";
    this.muteBtn = document.createElement("button");
    this.muteBtn.type = "button";
    this.muteBtn.className = "phone-mute-btn";
    this.muteBtn.addEventListener("click", () => {
      const muted = this.cb.onToggleMute();
      this.applyMuteState(muted);
      if (!muted) this.cb.onBeep();
      this.showToast(muted ? "Áudio mutado" : "Áudio ligado");
    });

    const radioVolBox = document.createElement("div");
    radioVolBox.className = "phone-volume-box";
    const radioVolHeader = document.createElement("div");
    radioVolHeader.className = "phone-volume-header";
    const radioVolTitle = document.createElement("span");
    radioVolTitle.textContent = "📻 Volume da Rádio";
    this.radioVolumeLabel = document.createElement("span");
    const currentVol = Math.round((this.cb.getRadioVolume ? this.cb.getRadioVolume() : 0.5) * 100);
    this.radioVolumeLabel.textContent = `${currentVol}%`;
    radioVolHeader.append(radioVolTitle, this.radioVolumeLabel);

    this.radioVolumeSlider = document.createElement("input");
    this.radioVolumeSlider.type = "range";
    this.radioVolumeSlider.min = "0";
    this.radioVolumeSlider.max = "100";
    this.radioVolumeSlider.value = String(currentVol);
    this.radioVolumeSlider.className = "phone-volume-slider";
    this.radioVolumeSlider.addEventListener("input", () => {
      const val = parseInt(this.radioVolumeSlider?.value ?? "50", 10);
      if (this.radioVolumeLabel) this.radioVolumeLabel.textContent = `${val}%`;
      this.cb.onSetRadioVolume?.(val / 100);
    });

    radioVolBox.append(radioVolHeader, this.radioVolumeSlider);

    const ambVolBox = document.createElement("div");
    ambVolBox.className = "phone-volume-box";
    const ambVolHeader = document.createElement("div");
    ambVolHeader.className = "phone-volume-header";
    const ambVolTitle = document.createElement("span");
    ambVolTitle.textContent = "🌆 Volume Ambiente";
    const ambVolLabel = document.createElement("span");
    const curAmbVol = Math.round((this.cb.getAmbienceVolume ? this.cb.getAmbienceVolume() : 0.45) * 100);
    ambVolLabel.textContent = `${curAmbVol}%`;
    ambVolHeader.append(ambVolTitle, ambVolLabel);

    const ambVolSlider = document.createElement("input");
    ambVolSlider.type = "range";
    ambVolSlider.min = "0";
    ambVolSlider.max = "100";
    ambVolSlider.value = String(curAmbVol);
    ambVolSlider.className = "phone-volume-slider";
    ambVolSlider.addEventListener("input", () => {
      const val = parseInt(ambVolSlider.value ?? "45", 10);
      ambVolLabel.textContent = `${val}%`;
      this.cb.onSetAmbienceVolume?.(val / 100);
    });
    ambVolBox.append(ambVolHeader, ambVolSlider);

    const engineVolBox = document.createElement("div");
    engineVolBox.className = "phone-volume-box";
    const engineVolHeader = document.createElement("div");
    engineVolHeader.className = "phone-volume-header";
    const engineVolTitle = document.createElement("span");
    engineVolTitle.textContent = "🚗 Volume dos Motores";
    this.engineVolumeLabel = document.createElement("span");
    const curEngineVol = Math.round((this.cb.getEngineVolume ? this.cb.getEngineVolume() : 0.85) * 100);
    this.engineVolumeLabel.textContent = `${curEngineVol}%`;
    engineVolHeader.append(engineVolTitle, this.engineVolumeLabel);

    this.engineVolumeSlider = document.createElement("input");
    this.engineVolumeSlider.type = "range";
    this.engineVolumeSlider.min = "0";
    this.engineVolumeSlider.max = "100";
    this.engineVolumeSlider.value = String(curEngineVol);
    this.engineVolumeSlider.className = "phone-volume-slider";
    this.engineVolumeSlider.addEventListener("input", () => {
      const val = parseInt(this.engineVolumeSlider?.value ?? "85", 10);
      if (this.engineVolumeLabel) this.engineVolumeLabel.textContent = `${val}%`;
      this.cb.onSetEngineVolume?.(val / 100);
    });
    engineVolBox.append(engineVolHeader, this.engineVolumeSlider);

    const jukeboxVolBox = document.createElement("div");
    jukeboxVolBox.className = "phone-volume-box";
    const jukeboxVolHeader = document.createElement("div");
    jukeboxVolHeader.className = "phone-volume-header";
    const jukeboxVolTitle = document.createElement("span");
    jukeboxVolTitle.textContent = "🍻 Volume do Bar / Jukebox";
    const jukeboxVolLabel = document.createElement("span");
    const curJbVol = Math.round((this.cb.getJukeboxVolume ? this.cb.getJukeboxVolume() : 0.8) * 100);
    jukeboxVolLabel.textContent = `${curJbVol}%`;
    jukeboxVolHeader.append(jukeboxVolTitle, jukeboxVolLabel);

    const jukeboxVolSlider = document.createElement("input");
    jukeboxVolSlider.type = "range";
    jukeboxVolSlider.min = "0";
    jukeboxVolSlider.max = "100";
    jukeboxVolSlider.value = String(curJbVol);
    jukeboxVolSlider.className = "phone-volume-slider";
    jukeboxVolSlider.addEventListener("input", () => {
      const val = parseInt(jukeboxVolSlider.value ?? "80", 10);
      jukeboxVolLabel.textContent = `${val}%`;
      this.cb.onSetJukeboxVolume?.(val / 100);
    });
    jukeboxVolBox.append(jukeboxVolHeader, jukeboxVolSlider);

    this.musicFolderInfoEl = document.createElement("div");
    this.musicFolderInfoEl.className = "phone-player-stats";
    this.musicFolderInfoEl.style.marginTop = "6px";

    const refreshMusicBtn = document.createElement("button");
    refreshMusicBtn.type = "button";
    refreshMusicBtn.className = "phone-mute-btn";
    refreshMusicBtn.style.marginTop = "6px";
    refreshMusicBtn.textContent = "🔄 Atualizar Pasta musicas/";
    refreshMusicBtn.addEventListener("click", async () => {
      this.cb.onBeep();
      const count = (await this.cb.onRefreshMusicFolder?.()) ?? this.cb.getMusicTrackCount?.() ?? 0;
      this.updateMusicFolderInfo(count);
      this.showToast(
        count > 0
          ? `🎵 ${count} música(s) na pasta musicas/!`
          : "Pasta musicas/ vazia — coloque .mp3 lá",
      );
    });

    this.nextTrackBtn = document.createElement("button");
    this.nextTrackBtn.type = "button";
    this.nextTrackBtn.className = "phone-mute-btn";
    this.nextTrackBtn.style.marginTop = "6px";
    this.nextTrackBtn.textContent = "⏭️ Próxima Música do Pendrive (N)";
    this.nextTrackBtn.addEventListener("click", () => {
      this.cb.onBeep();
      const label = this.cb.onNextRadioTrack?.();
      this.showToast(label ? label : "Sem músicas no Pendrive MP3");
    });

    const mp3Input = document.createElement("input");
    mp3Input.type = "file";
    mp3Input.accept = "audio/*";
    mp3Input.multiple = true;
    mp3Input.style.display = "none";
    const mp3Btn = document.createElement("button");
    mp3Btn.type = "button";
    mp3Btn.className = "phone-mute-btn";
    mp3Btn.style.marginTop = "6px";
    mp3Btn.textContent = "🎵 Carregar MP3 do PC (Avulso)";
    mp3Btn.addEventListener("click", () => {
      this.cb.onBeep();
      mp3Input.click();
    });
    mp3Input.addEventListener("change", () => {
      if (mp3Input.files && mp3Input.files.length > 0) {
        const count = this.cb.onLoadLocalMusic?.(mp3Input.files) ?? 0;
        this.updateMusicFolderInfo();
        this.showToast(count > 0 ? `🎵 ${count} música(s) na Rádio (G)!` : "Nenhum áudio válido.");
        mp3Input.value = "";
      }
    });

    const refreshSoundsBtn = document.createElement("button");
    refreshSoundsBtn.type = "button";
    refreshSoundsBtn.className = "phone-mute-btn";
    refreshSoundsBtn.style.marginTop = "6px";
    refreshSoundsBtn.textContent = "🔊 Atualizar Pasta sons/";
    refreshSoundsBtn.addEventListener("click", async () => {
      this.cb.onBeep();
      const count = (await this.cb.onRefreshSounds?.()) ?? this.cb.getCustomSoundCount?.() ?? 0;
      this.showToast(
        count > 0
          ? `🔊 ${count} som(ns) customizado(s) ativo(s)!`
          : "Pasta sons/ vazia — usando sons padrão",
      );
    });

    const refreshAmbienceBtn = document.createElement("button");
    refreshAmbienceBtn.type = "button";
    refreshAmbienceBtn.className = "phone-mute-btn";
    refreshAmbienceBtn.style.marginTop = "6px";
    refreshAmbienceBtn.textContent = "🌆 Atualizar Pasta ambiente/";
    refreshAmbienceBtn.addEventListener("click", async () => {
      this.cb.onBeep();
      const count = (await this.cb.onRefreshAmbience?.()) ?? this.cb.getAmbienceSectorCount?.() ?? 0;
      this.showToast(
        count > 0
          ? `🌆 ${count} setor(es) de som ambiente ativo(s)!`
          : "Pasta ambiente/ vazia — coloque .mp3 por setor lá",
      );
    });

    this.updateMusicFolderInfo();
    audioCard.append(
      audioLbl,
      this.muteBtn,
      radioVolBox,
      ambVolBox,
      engineVolBox,
      jukeboxVolBox,
      this.musicFolderInfoEl,
      refreshMusicBtn,
      refreshSoundsBtn,
      refreshAmbienceBtn,
      this.nextTrackBtn,
      mp3Btn,
      mp3Input,
    );

    // Configuração do Game (Gráficos, Sombras, Bloom, Câmera)
    const gameCard = document.createElement("div");
    gameCard.className = "phone-setting-card";
    const gameLbl = document.createElement("div");
    gameLbl.className = "phone-section-label";
    gameLbl.textContent = "Configuração do Game";

    const gs: GameSettings = {
      quality: "high",
      shadows: true,
      bloom: true,
      camScale: 1,
      visualFilter: "default",
      cameraMode: "topdown",
      tpsSensitivity: 1,
      ...(this.cb.getGameSettings?.() ?? {}),
    };

    const camModeBtn = document.createElement("button");
    camModeBtn.type = "button";
    camModeBtn.className = "phone-mute-btn";

    const fullscreenBtn = document.createElement("button");
    fullscreenBtn.type = "button";
    fullscreenBtn.className = "phone-mute-btn";
    const syncFsBtn = () => {
      fullscreenBtn.textContent = document.fullscreenElement
        ? "⛶ Modo Janela [F11]"
        : "⛶ Tela Cheia [F11]";
    };
    syncFsBtn();
    document.addEventListener("fullscreenchange", syncFsBtn);
    fullscreenBtn.addEventListener("click", () => {
      this.cb.onBeep();
      if (!document.fullscreenElement) {
        document.documentElement.requestFullscreen().catch(() => {});
      } else {
        document.exitFullscreen().catch(() => {});
      }
    });

    const sensBox = document.createElement("div");
    sensBox.className = "phone-volume-box";
    const sensHead = document.createElement("div");
    sensHead.className = "phone-volume-header";
    const sensTitle = document.createElement("span");
    sensTitle.textContent = "🖱️ Sensibilidade Mouse (3ª Pessoa)";
    const sensPct = document.createElement("span");
    sensHead.append(sensTitle, sensPct);
    const sensSlider = document.createElement("input");
    sensSlider.type = "range";
    sensSlider.min = "40";
    sensSlider.max = "200";
    sensSlider.className = "phone-volume-slider";
    sensBox.append(sensHead, sensSlider);

    const syncCamModeUi = () => {
      const isTps = gs.cameraMode === "tps";
      camModeBtn.textContent = isTps
        ? "🎥 Câmera: Terceira Pessoa (3D)"
        : "🎥 Câmera: Clássica (Aérea HD-2D)";
      sensBox.classList.toggle("hidden", !isTps);
      const sPct = Math.round((gs.tpsSensitivity ?? 1) * 100);
      sensPct.textContent = `${sPct}%`;
      sensSlider.value = String(sPct);
    };
    syncCamModeUi();

    camModeBtn.addEventListener("click", () => {
      gs.cameraMode = gs.cameraMode === "tps" ? "topdown" : "tps";
      syncCamModeUi();
      this.cb.onBeep();
      this.cb.onChangeGameSettings?.({ ...gs });
      this.showToast(
        gs.cameraMode === "tps"
          ? "🎥 Câmera 3ª Pessoa ativada! (Atalho: V)"
          : "🎥 Câmera Clássica HD-2D ativada! (Atalho: V)",
      );
    });
    sensSlider.addEventListener("input", () => {
      const val = parseInt(sensSlider.value, 10);
      gs.tpsSensitivity = val / 100;
      sensPct.textContent = `${val}%`;
      this.cb.onChangeGameSettings?.({ ...gs });
    });

    this.syncGameControlsUi = (next) => {
      Object.assign(gs, next);
      syncCamModeUi();
    };

    const qualBtn = document.createElement("button");
    qualBtn.type = "button";
    qualBtn.className = "phone-mute-btn";
    const qualLabels: Record<GameSettings["quality"], string> = {
      high: "🖥️ Gráficos: Alta",
      medium: "🖥️ Gráficos: Média",
      low: "🖥️ Gráficos: Baixa",
    };
    qualBtn.textContent = qualLabels[gs.quality];
    qualBtn.addEventListener("click", () => {
      const order: GameSettings["quality"][] = ["high", "medium", "low"];
      gs.quality = order[(order.indexOf(gs.quality) + 1) % order.length];
      qualBtn.textContent = qualLabels[gs.quality];
      this.cb.onBeep();
      this.cb.onChangeGameSettings?.({ ...gs });
    });

    const shadowBtn = document.createElement("button");
    shadowBtn.type = "button";
    shadowBtn.className = "phone-mute-btn";
    const syncShadowBtn = () => {
      shadowBtn.textContent = gs.shadows ? "🌗 Sombras 3D: Ligadas" : "🌗 Sombras 3D: Desligadas";
      shadowBtn.classList.toggle("muted", !gs.shadows);
    };
    syncShadowBtn();
    shadowBtn.addEventListener("click", () => {
      gs.shadows = !gs.shadows;
      syncShadowBtn();
      this.cb.onBeep();
      this.cb.onChangeGameSettings?.({ ...gs });
    });

    const bloomBtn = document.createElement("button");
    bloomBtn.type = "button";
    bloomBtn.className = "phone-mute-btn";
    const syncBloomBtn = () => {
      bloomBtn.textContent = gs.bloom ? "✨ Efeito Bloom: Ligado" : "✨ Efeito Bloom: Desligado";
      bloomBtn.classList.toggle("muted", !gs.bloom);
    };
    syncBloomBtn();
    bloomBtn.addEventListener("click", () => {
      gs.bloom = !gs.bloom;
      syncBloomBtn();
      this.cb.onBeep();
      this.cb.onChangeGameSettings?.({ ...gs });
    });

    const filterBtn = document.createElement("button");
    filterBtn.type = "button";
    filterBtn.className = "phone-mute-btn";
    const syncFilterBtn = () => {
      if (gs.visualFilter === "gtav") {
        filterBtn.textContent = "🎞️ Filtro: GTA V (Cinemático)";
      } else if (gs.visualFilter === "gta4") {
        filterBtn.textContent = "🎞️ Filtro: GTA IV (Dark)";
      } else {
        filterBtn.textContent = "🎞️ Filtro: Padrão";
      }
    };
    syncFilterBtn();
    filterBtn.addEventListener("click", () => {
      if (gs.visualFilter === "default" || !gs.visualFilter) {
        gs.visualFilter = "gta4";
      } else if (gs.visualFilter === "gta4") {
        gs.visualFilter = "gtav";
      } else {
        gs.visualFilter = "default";
      }
      syncFilterBtn();
      this.cb.onBeep();
      this.cb.onChangeGameSettings?.({ ...gs });
      const toastMsg =
        gs.visualFilter === "gtav"
          ? "🎞️ Filtro GTA V (Cinemático / Sol Dourado)!"
          : gs.visualFilter === "gta4"
            ? "🎞️ Filtro GTA IV (Dark Realista)!"
            : "🎞️ Filtro padrão restaurado";
      this.showToast(toastMsg);
    });

    const camBox = document.createElement("div");
    camBox.className = "phone-volume-box";
    const camHead = document.createElement("div");
    camHead.className = "phone-volume-header";
    const camTitle = document.createElement("span");
    camTitle.textContent = "📷 Distância da Câmera";
    const camPct = document.createElement("span");
    camPct.textContent = `${Math.round(gs.camScale * 100)}%`;
    camHead.append(camTitle, camPct);
    const camSlider = document.createElement("input");
    camSlider.type = "range";
    camSlider.min = "80";
    camSlider.max = "130";
    camSlider.value = String(Math.round(gs.camScale * 100));
    camSlider.className = "phone-volume-slider";
    camSlider.addEventListener("input", () => {
      const val = parseInt(camSlider.value, 10);
      gs.camScale = val / 100;
      camPct.textContent = `${val}%`;
      this.cb.onChangeGameSettings?.({ ...gs });
    });
    camBox.append(camHead, camSlider);

    this.textureFolderInfoEl = document.createElement("div");
    this.textureFolderInfoEl.className = "phone-player-stats";
    this.textureFolderInfoEl.style.marginTop = "6px";

    const refreshTexBtn = document.createElement("button");
    refreshTexBtn.type = "button";
    refreshTexBtn.className = "phone-mute-btn";
    refreshTexBtn.style.marginTop = "6px";
    refreshTexBtn.textContent = "🎨 Atualizar Pasta texturas/";
    refreshTexBtn.addEventListener("click", async () => {
      this.cb.onBeep();
      const count = (await this.cb.onRefreshTextures?.()) ?? this.cb.getCustomTextureCount?.() ?? 0;
      this.updateTextureFolderInfo(count);
      this.showToast(
        count > 0
          ? `🎨 ${count}/22 textura(s) carregada(s)!`
          : "Pasta texturas/ vazia — usando visual padrão",
      );
    });

    const clearSaveBtn = document.createElement("button");
    clearSaveBtn.type = "button";
    clearSaveBtn.className = "phone-mute-btn";
    clearSaveBtn.style.marginTop = "6px";
    clearSaveBtn.textContent = "🗑️ Limpar Autosave (Novo Jogo)";
    clearSaveBtn.addEventListener("click", () => {
      this.cb.onBeep();
      this.cb.onClearAutosave?.();
      this.showToast("🗑️ Autosave resetado!");
    });

    this.updateTextureFolderInfo();
    gameCard.append(
      gameLbl,
      fullscreenBtn,
      camModeBtn,
      sensBox,
      qualBtn,
      shadowBtn,
      bloomBtn,
      filterBtn,
      camBox,
      this.textureFolderInfoEl,
      refreshTexBtn,
      clearSaveBtn,
    );

    const seedCard = document.createElement("div");
    seedCard.className = "phone-setting-card";
    this.seedLabelEl = document.createElement("div");
    this.seedLabelEl.className = "phone-section-label";
    this.seedLabelEl.textContent = "Região · Mapa Fixo Oficial";
    const regionDesc = document.createElement("div");
    regionDesc.className = "phone-player-stats";
    regionDesc.textContent = "Estado do Capim Dourado (2048m × 2048m) · Palmas, Porto Nacional, Paraíso, Vilas, Rodovias & Zona Rural.";
    seedCard.append(this.seedLabelEl, regionDesc);

    const ctrlCard = document.createElement("div");
    ctrlCard.className = "phone-setting-card";
    const ctrlLbl = document.createElement("div");
    ctrlLbl.className = "phone-section-label";
    ctrlLbl.textContent = "Controles";
    const ctrlList = document.createElement("div");
    ctrlList.className = "phone-controls-list";
    const controls: [string, string][] = [
      ["WASD / Shift", "Mover / Correr / Nitro"],
      ["Dir. / Esq.", "Mirar / Atirar"],
      ["F / Espaço", "Veículo / Freio mão"],
      ["H / G / N", "Buzina / Rádio / Próx. MP3"],
      ["E", "Lojas / Oficina / Roupas"],
      ["C / Z", "Chat rápido / Ping LAN"],
      ["1-9 / R / Q", "Armas / Recarregar"],
      ["I / B", "Inventário / Construtor"],
      ["V", "Alternar Câmera (3ª Pessoa)"],
      ["M / P", "Mapa / Celular"],
    ];
    for (const [k, desc] of controls) {
      const row = document.createElement("div");
      const b = document.createElement("b");
      b.textContent = k;
      const s = document.createElement("span");
      s.textContent = desc;
      row.append(b, s);
      ctrlList.append(row);
    }
    ctrlCard.append(ctrlLbl, ctrlList);

    settingsScroll.append(audioCard, gameCard, seedCard, ctrlCard);
    settingsView.append(settingsScroll);

    // 7. App Bicos & Missões rápidas
    const jobsView = document.createElement("div");
    jobsView.className = "phone-view phone-app-page hidden";
    jobsView.append(this.makeAppHeader("💼 BICOS & MISSÕES"));
    const jobsScroll = document.createElement("div");
    jobsScroll.className = "phone-scroll";
    this.jobsBox = document.createElement("div");
    this.jobsBox.style.display = "flex";
    this.jobsBox.style.flexDirection = "column";
    this.jobsBox.style.gap = "7px";
    jobsScroll.append(this.jobsBox);
    jobsView.append(jobsScroll);

    // 8. App Cheats / Sandbox
    const cheatsView = document.createElement("div");
    cheatsView.className = "phone-view phone-app-page hidden";
    cheatsView.append(this.makeAppHeader("⚡ CHEATS SANDBOX"));
    const cheatsScroll = document.createElement("div");
    cheatsScroll.className = "phone-scroll";

    const quickLbl = document.createElement("div");
    quickLbl.className = "phone-section-label";
    quickLbl.textContent = "Ações Rápidas";
    cheatsScroll.append(
      quickLbl,
      this.makeRowButton({
        icon: "💵",
        avatarClass: "av-car",
        title: "+R$ 1.000 na Conta",
        sub: "Dinheiro instantâneo para testes",
        priceTag: "GRÁTIS",
        onClick: () => {
          this.cb.onBeep();
          this.cb.onPhoneAction("cheat_money");
        },
      }),
      this.makeRowButton({
        icon: "❤️",
        avatarClass: "av-med",
        title: "Vida & Colete 100%",
        sub: "Restaura saúde e blindagem",
        priceTag: "GRÁTIS",
        onClick: () => {
          this.cb.onBeep();
          this.cb.onPhoneAction("cheat_heal");
        },
      }),
      this.makeRowButton({
        icon: "⭐",
        avatarClass: "av-car",
        title: "Zerar Procurado",
        sub: "Remove estrelas da polícia",
        priceTag: "LIMPAR",
        onClick: () => {
          this.cb.onBeep();
          this.cb.onPhoneAction("cheat_wanted");
        },
      }),
      this.makeRowButton({
        icon: "🕶️",
        avatarClass: "av-car",
        title: "Spawnar Capanga Aliado",
        sub: "Guarda-costas armado que entra no carro",
        priceTag: "SPAWN",
        onClick: () => {
          this.cb.onBeep();
          this.cb.onPhoneAction("cheat_ally");
        },
      }),
    );

    const vehLbl = document.createElement("div");
    vehLbl.className = "phone-section-label";
    vehLbl.textContent = "Spawnar Veículo";
    cheatsScroll.append(vehLbl);
    for (const v of this.orderedVehicles()) {
      const icon =
        v.kind === "moto" ? "🏍️"
        : v.kind === "boat" ? "🚤"
        : v.id === "viatura" ? "🚓"
        : v.id === "kombi" ? "🚐"
        : v.id === "caminhonete" ? "🛻"
        : v.id === "caminhao" ? "🚛"
        : "🚗";
      cheatsScroll.append(
        this.makeRowButton({
          icon,
          avatarClass: "av-car",
          title: v.name,
          sub: "Spawna perto de você",
          priceTag: "SPAWN",
          onClick: () => {
            this.cb.onBeep();
            this.cb.onPhoneAction("cheat_vehicle", v.id);
            this.showToast(`⚡ ${v.name} spawnado!`);
          },
        }),
      );
    }

    const weapLbl = document.createElement("div");
    weapLbl.className = "phone-section-label";
    weapLbl.textContent = "Pegar Qualquer Arma";
    cheatsScroll.append(weapLbl);
    for (const w of this.content.weapons.values()) {
      cheatsScroll.append(
        this.makeRowButton({
          icon: w.kind === "melee" ? "🗡️" : w.kind === "molotov" ? "🔥" : "🔫",
          avatarClass: "av-med",
          title: w.name,
          sub: w.kind === "melee" ? `Dano ${w.damage} · Corpo a corpo` : `Dano ${w.damage} · Pente ${w.magazine}`,
          priceTag: "PEGAR",
          onClick: () => {
            this.cb.onBeep();
            this.cb.onPhoneAction("cheat_weapon", w.id);
            this.showToast(`⚡ ${w.name} adicionada!`);
          },
        }),
      );
    }

    const itemLbl = document.createElement("div");
    itemLbl.className = "phone-section-label";
    itemLbl.textContent = "Bolsas, Munição & Itens";
    cheatsScroll.append(itemLbl);
    for (const bag of Object.values(BAG_DEFS)) {
      if (bag.tier === "none") continue;
      cheatsScroll.append(
        this.makeRowButton({
          icon: bag.icon,
          avatarClass: "av-car",
          title: bag.name,
          sub: `${bag.slots} slots de mochila`,
          priceTag: "EQUIPAR",
          onClick: () => {
            this.cb.onBeep();
            this.cb.onPhoneAction("cheat_item", bag.id);
            this.showToast(`⚡ ${bag.name} equipada!`);
          },
        }),
      );
    }
    for (const it of Object.values(CONSUMABLE_ITEMS)) {
      cheatsScroll.append(
        this.makeRowButton({
          icon: it.icon,
          avatarClass: "av-car",
          title: it.name,
          sub: it.description,
          priceTag: "PEGAR",
          onClick: () => {
            this.cb.onBeep();
            this.cb.onPhoneAction("cheat_item", it.id);
            this.showToast(`⚡ ${it.name} adicionado!`);
          },
        }),
      );
    }
    cheatsView.append(cheatsScroll);

    // Toast interno do telefone
    this.toastEl = document.createElement("div");
    this.toastEl.className = "phone-toast";

    this.views = {
      home: homeView,
      gps: gpsView,
      jobs: jobsView,
      contacts: contactsView,
      contacts_car: carView,
      weather: weatherView,
      players: playersView,
      settings: settingsView,
      cheats: cheatsView,
    };

    body.append(
      homeView,
      gpsView,
      jobsView,
      contactsView,
      carView,
      weatherView,
      playersView,
      settingsView,
      cheatsView,
      this.toastEl,
    );

    // Barra de navegação inferior: Voltar (◀), Home (●), Fechar (✕)
    const navbar = document.createElement("div");
    navbar.className = "phone-navbar";

    const backBtn = document.createElement("button");
    backBtn.type = "button";
    backBtn.className = "phone-nav-btn";
    backBtn.title = "Voltar";
    backBtn.textContent = "◀";
    backBtn.addEventListener("click", () => {
      this.cb.onBeep();
      if (this.currentView === "contacts_car") this.setView("contacts");
      else if (this.currentView !== "home") this.setView("home");
      else this.close();
    });

    const homeBtn = document.createElement("button");
    homeBtn.type = "button";
    homeBtn.className = "phone-nav-btn";
    homeBtn.title = "Início";
    homeBtn.textContent = "●";
    homeBtn.addEventListener("click", () => {
      this.cb.onBeep();
      this.setView("home");
    });

    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "phone-nav-btn nav-close";
    closeBtn.title = "Fechar celular";
    closeBtn.textContent = "✕";
    closeBtn.addEventListener("click", () => {
      this.cb.onBeep();
      this.close();
    });

    navbar.append(backBtn, homeBtn, closeBtn);

    bezel.append(notch, statusBar, body, navbar);
    this.shell.append(bezel);
    container.replaceChildren(this.shell);

    // Impede que cliques ou scroll no celular disparem tiros/armas no canvas
    for (const evName of ["mousedown", "mouseup", "click", "wheel"] as const) {
      this.shell.addEventListener(evName, (e) => e.stopPropagation());
    }
    this.shell.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      e.stopPropagation();
    });

    this.applyMuteState(this.cb.isMuted());
  }

  get isOpen(): boolean {
    return this._isOpen;
  }

  open() {
    if (this._isOpen) return;
    this._isOpen = true;
    this.shell.classList.add("open");
    this.refreshActiveView();
    this.cb.onBeep();
  }

  close() {
    if (!this._isOpen) return;
    this._isOpen = false;
    this.shell.classList.remove("open");
  }

  toggle() {
    if (this._isOpen) this.close();
    else this.open();
  }

  private navigate(view: AppView) {
    this.cb.onBeep();
    this.setView(view);
  }

  private setView(view: AppView) {
    if (this.currentView === view) return;
    this.views[this.currentView].classList.add("hidden");
    this.currentView = view;
    this.views[view].classList.remove("hidden");
    this.refreshActiveView();
  }

  private refreshActiveView() {
    if (this.currentView === "gps") {
      this.updateGpsMissions(this.latestMission);
    } else if (this.currentView === "jobs") {
      this.updateJobsPanel(this.latestMission, this.latestJob);
    } else if (this.currentView === "weather") {
      this.updateWeatherPanel(this.latestWeather);
    } else if (this.currentView === "players") {
      this.updatePlayersPanel(this.latestPlayers);
      this.renderSteamCard(this.cb.getSteamStatus?.() ?? null);
      void this.cb.onSteamRefresh?.().then((st) => this.renderSteamCard(st)).catch(() => {});
    } else if (this.currentView === "settings") {
      if (this.cb.getGameSettings) {
        this.syncGameControlsUi?.(this.cb.getGameSettings());
      }
      this.applyMuteState(this.cb.isMuted());
      if (this.cb.getRadioVolume && this.radioVolumeSlider && this.radioVolumeLabel) {
        const vol = Math.round(this.cb.getRadioVolume() * 100);
        this.radioVolumeSlider.value = String(vol);
        this.radioVolumeLabel.textContent = `${vol}%`;
      }
      if (this.cb.getEngineVolume && this.engineVolumeSlider && this.engineVolumeLabel) {
        const vol = Math.round(this.cb.getEngineVolume() * 100);
        this.engineVolumeSlider.value = String(vol);
        this.engineVolumeLabel.textContent = `${vol}%`;
      }
      this.updateMusicFolderInfo();
      this.updateTextureFolderInfo();
      void this.cb.onRefreshMusicFolder?.().then((count) => this.updateMusicFolderInfo(count));
    }
  }

  syncGameSettings(next: GameSettings) {
    this.syncGameControlsUi?.(next);
  }

  private updateTextureFolderInfo(countOverride?: number) {
    const count = countOverride ?? this.cb.getCustomTextureCount?.() ?? 0;
    if (this.textureFolderInfoEl) {
      this.textureFolderInfoEl.textContent =
        count > 0
          ? `🎨 Pasta "texturas/": ${count}/22 textura(s) ativa(s)`
          : `🎨 Pasta "texturas/": 0/22 ativa(s) · veja LEIA-ME_MAPA_DE_TEXTURAS.md`;
    }
  }

  private updateMusicFolderInfo(countOverride?: number) {
    const count = countOverride ?? this.cb.getMusicTrackCount?.() ?? 0;
    if (this.musicFolderInfoEl) {
      this.musicFolderInfoEl.textContent =
        count > 0
          ? `📁 Pasta "musicas/" (ao lado do jogo): ${count} faixa(s) pronta(s) · [G] rádio · [N] próxima`
          : `📁 Pasta "musicas/" (ao lado do jogo): vazia · coloque .mp3/.ogg/.wav lá e aperte [G]`;
    }
    if (this.nextTrackBtn) {
      this.nextTrackBtn.disabled = count === 0;
    }
  }

  private showToast(msg: string) {
    this.toastEl.textContent = msg;
    this.toastEl.classList.add("show");
    if (this.toastTimer != null) window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => {
      this.toastEl.classList.remove("show");
      this.toastTimer = null;
    }, 1800);
  }

  private applyMuteState(muted: boolean) {
    if (this.lastMuted === muted) return;
    this.lastMuted = muted;
    this.muteBtn.classList.toggle("muted", muted);
    this.muteBtn.textContent = muted ? "🔇 Som Mutado (clique p/ ativar)" : "🔊 Som Ligado (clique p/ mutar)";
  }

  private resolveZoneCenter(zoneId: string, fallbackX: number, fallbackY: number): { x: number; y: number } {
    const z = findZone(this.map, zoneId);
    if (z) return { x: z.x + z.w / 2, y: z.y + z.h / 2 };
    return {
      x: Math.max(0, Math.min(MAP_W * TILE, fallbackX)),
      y: Math.max(0, Math.min(MAP_H * TILE, fallbackY)),
    };
  }

  private orderedVehicles(): VehicleDef[] {
    const all = Array.from(this.content.vehicles.values());
    const orderIdx = (id: string) => {
      const i = PREFERRED_VEHICLE_ORDER.indexOf(id);
      return i === -1 ? 999 : i;
    };
    return all.sort((a, b) => orderIdx(a.id) - orderIdx(b.id));
  }

  private makeAppHeader(titleText: string, pill?: HTMLElement): HTMLDivElement {
    const header = document.createElement("div");
    header.className = "phone-app-header";
    const title = document.createElement("span");
    title.className = "phone-app-title";
    title.textContent = titleText;
    header.append(title);
    if (pill) header.append(pill);
    return header;
  }

  private makeRowButton(opts: {
    icon: string;
    avatarClass: string;
    title: string;
    sub: string;
    priceTag?: string;
    extraClass?: string;
    onClick: () => void;
  }): HTMLButtonElement {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = opts.extraClass ? `phone-row-btn ${opts.extraClass}` : "phone-row-btn";

    const av = document.createElement("span");
    av.className = `phone-avatar ${opts.avatarClass}`;
    av.textContent = opts.icon;

    const info = document.createElement("span");
    info.className = "phone-row-info";
    const t = document.createElement("span");
    t.className = "phone-row-title";
    t.textContent = opts.title;
    const s = document.createElement("span");
    s.className = "phone-row-sub";
    s.textContent = opts.sub;
    info.append(t, s);

    btn.append(av, info);

    if (opts.priceTag) {
      const tag = document.createElement("span");
      tag.className = "phone-price-tag";
      tag.textContent = opts.priceTag;
      btn.append(tag);
    }

    btn.addEventListener("click", opts.onClick);
    return btn;
  }

  update(
    clockText: string,
    weather: PhoneWeatherInfo | undefined,
    players: PlayerInfo[],
    mission: MissionState,
    localMoney: number,
    job: ActiveJobState | null = null,
  ) {
    this.latestWeather = weather;
    this.latestPlayers = players;
    this.latestMission = mission;
    this.latestJob = job;

    // 1. Relógio (HH:MM) na barra de status e tela inicial
    const shortClock = clockText.split("·")[0].trim() || clockText;
    if (shortClock !== this.lastClock) {
      this.lastClock = shortClock;
      this.statusClockEl.textContent = shortClock;
      this.homeTimeEl.textContent = shortClock;
    }

    // 2. Clima na barra de status e tela inicial
    const wKind = weather?.kind ?? "clear";
    const wMeta = weatherMeta(wKind);
    if (wKind !== this.lastWeatherStatus) {
      this.lastWeatherStatus = wKind;
      this.statusWeatherEl.textContent = wMeta.icon;
      this.homeWeatherEl.textContent = `${wMeta.icon} ${wMeta.label}`;
    }

    // 3. Saldo (Home + Contatos + Zé Guincho)
    if (localMoney !== this.lastMoney) {
      this.lastMoney = localMoney;
      const moneyStr = `R$ ${localMoney}`;
      this.homeMoneyEl.textContent = moneyStr;
      this.contactsMoneyEl.textContent = moneyStr;
      this.carMoneyEl.textContent = moneyStr;

      const cantTow = localMoney < 50;
      this.towBtn.classList.toggle("unaffordable", cantTow);
      for (const b of this.carBtns) b.classList.toggle("unaffordable", cantTow);
      this.samuBtn.classList.toggle("unaffordable", localMoney < 80);
    }

    // Badge de jogadores conectados na Home
    const countText = String(players.length);
    if (this.playersBadgeEl.textContent !== countText) {
      this.playersBadgeEl.textContent = countText;
    }

    // Se fechado, não precisa atualizar views internas além do estado leve acima
    if (!this._isOpen) return;

    // 4. Atualiza view aberta com diffing para nunca destruir botões interativos
    this.refreshActiveView();
  }

  private updateGpsMissions(mission: MissionState) {
    const activeKey = mission.active
      ? `A:${mission.active.id}:${mission.active.step}:${mission.active.marker ? `${Math.round(mission.active.marker.x)},${Math.round(mission.active.marker.y)}` : "none"}`
      : "A:none";
    const availKey = mission.available
      .map((m) => `${m.id}:${Math.round(m.x)},${Math.round(m.y)}`)
      .join("|");
    const key = `${activeKey}#${availKey}`;
    if (key === this.lastMissionKey) return;
    this.lastMissionKey = key;

    const nodes: HTMLElement[] = [];

    if (mission.active) {
      const m = mission.active;
      if (m.marker) {
        const target = m.marker;
        nodes.push(
          this.makeRowButton({
            icon: "⭐",
            avatarClass: "av-mission",
            title: m.title,
            sub: `Objetivo ativo (${m.step}/${m.steps})`,
            extraClass: "mission-active",
            onClick: () => {
              this.cb.onBeep();
              this.cb.onSetWaypoint({ x: target.x, y: target.y, label: m.title });
              this.showToast(`GPS: ${m.title}`);
            },
          }),
        );
      } else {
        const note = document.createElement("div");
        note.className = "phone-empty-note";
        note.textContent = `Missão ativa: ${m.title} — ${m.text}`;
        nodes.push(note);
      }
    }

    for (const avail of mission.available) {
      nodes.push(
        this.makeRowButton({
          icon: "🎯",
          avatarClass: "av-avail",
          title: avail.title,
          sub: "Missão disponível",
          extraClass: "mission-avail",
          onClick: () => {
            this.cb.onBeep();
            this.cb.onSetWaypoint({ x: avail.x, y: avail.y, label: avail.title });
            this.showToast(`GPS: ${avail.title}`);
          },
        }),
      );
    }

    if (nodes.length === 0) {
      const empty = document.createElement("div");
      empty.className = "phone-empty-note";
      empty.textContent = "Nenhuma missão no radar agora.";
      nodes.push(empty);
    }

    this.gpsMissionsBox.replaceChildren(...nodes);
  }

  private updateJobsPanel(mission: MissionState, job: ActiveJobState | null = null) {
    if (defaultJobRegistry.all().length === 0) {
      for (const j of DEFAULT_JOBS) defaultJobRegistry.register(j);
    }
    const jobKey = job ? `J:${job.jobId}:${job.phase ?? "route"}:${job.stopIndex}:${job.earnedTotal}` : "J:none";
    const activeKey = mission.active ? `A:${mission.active.id}:${mission.active.step}` : "none";
    const availKey = mission.available.map((m) => m.id).join(",");
    const key = `${jobKey}|${activeKey}|${availKey}`;
    if (key === this.lastJobsKey) return;
    this.lastJobsKey = key;

    const nodes: HTMLElement[] = [];

    // 1. Trabalhos Fixos (Sistema Extensível JobRegistry)
    const jobsLbl = document.createElement("div");
    jobsLbl.className = "phone-section-label";
    jobsLbl.textContent = "Trabalhos Fixos";
    nodes.push(jobsLbl);

    if (job) {
      const jCard = document.createElement("div");
      jCard.className = "phone-setting-card";
      const jt = document.createElement("div");
      jt.className = "phone-section-label";
      jt.textContent =
        job.phase === "pickup_vehicle"
          ? "Aguardando retirada do veículo"
          : `Turno Ativo (${job.stopIndex + 1}/${job.totalStops}) · R$ ${job.earnedTotal}`;
      const jName = document.createElement("div");
      jName.className = "phone-row-title";
      jName.textContent = `${job.icon} ${job.title}`;
      const jDesc = document.createElement("div");
      jDesc.className = "phone-player-stats";
      jDesc.textContent = job.stopLabel;
      const stopBtn = document.createElement("button");
      stopBtn.type = "button";
      stopBtn.className = "phone-row-btn danger";
      stopBtn.textContent = "✕ Encerrar Turno";
      stopBtn.addEventListener("click", () => {
        this.cb.onBeep();
        this.cb.onPhoneAction("cancel_job");
        this.showToast("Turno encerrado");
      });
      jCard.append(jt, jName, jDesc, stopBtn);
      nodes.push(jCard);
    } else {
      for (const j of defaultJobRegistry.all()) {
        const minTotal = j.payPerStop * j.stopCount + j.completionBonus;
        nodes.push(
          this.makeRowButton({
            icon: j.icon,
            avatarClass: "av-mission",
            title: j.name,
            sub: j.description,
            priceTag: `+R$ ${minTotal}`,
            onClick: () => {
              this.cb.onBeep();
              this.cb.onPhoneAction("start_job", j.id);
              this.showToast(j.requireVehicle ? `Vá buscar o veículo: ${j.name}` : `Turno iniciado: ${j.name}`);
              this.close();
            },
          }),
        );
      }
    }

    // 2. Missões / Bicos
    const missLbl = document.createElement("div");
    missLbl.className = "phone-section-label";
    missLbl.style.marginTop = "6px";
    missLbl.textContent = "Missões & Bicos";
    nodes.push(missLbl);

    if (mission.active) {
      const m = mission.active;
      const card = document.createElement("div");
      card.className = "phone-setting-card";
      const t = document.createElement("div");
      t.className = "phone-section-label";
      t.textContent = `Em andamento (${m.step}/${m.steps})`;
      const name = document.createElement("div");
      name.className = "phone-row-title";
      name.textContent = m.title;
      const desc = document.createElement("div");
      desc.className = "phone-player-stats";
      desc.textContent = m.text;
      const cancelBtn = document.createElement("button");
      cancelBtn.type = "button";
      cancelBtn.className = "phone-row-btn danger";
      cancelBtn.textContent = "✕ Cancelar Missão";
      cancelBtn.addEventListener("click", () => {
        this.cb.onBeep();
        this.cb.onPhoneAction("cancel_mission");
        this.showToast("Missão cancelada");
      });
      card.append(t, name, desc, cancelBtn);
      nodes.push(card);
    } else if (mission.available.length === 0) {
      const empty = document.createElement("div");
      empty.className = "phone-empty-note";
      empty.textContent = "Todos os bicos estão em intervalo. Aguarde alguns segundos.";
      nodes.push(empty);
    } else {
      for (const m of mission.available) {
        nodes.push(
          this.makeRowButton({
            icon: m.phoneOnly ? "⚡" : "🎯",
            avatarClass: m.phoneOnly ? "av-tow" : "av-mission",
            title: m.title,
            sub: m.description ?? "Serviço cooperativo em grupo",
            priceTag: m.reward ? `+R$ ${m.reward}` : "BICO",
            onClick: () => {
              this.cb.onBeep();
              this.cb.onPhoneAction("start_mission", m.id);
              this.showToast(`Iniciando: ${m.title}`);
              this.close();
            },
          }),
        );
      }
    }

    this.jobsBox.replaceChildren(...nodes);
  }

  private updateWeatherPanel(weather: PhoneWeatherInfo | undefined) {
    const kind = weather?.kind ?? "clear";
    const nextKind = weather?.nextKind ?? "clear";
    const sec = weather ? Math.max(0, Math.ceil(weather.changeIn)) : -1;
    const key = `${kind}|${nextKind}|${sec}`;
    if (key === this.lastWeatherPanelKey) return;
    this.lastWeatherPanelKey = key;

    const meta = weatherMeta(kind);
    const nextMeta = weatherMeta(nextKind);

    this.weatherHeroIcon.textContent = meta.icon;
    this.weatherHeroName.textContent = meta.label;
    this.weatherHeroDesc.textContent = meta.desc;
    this.weatherForecastEl.textContent =
      sec >= 0
        ? `Próximo: ${nextMeta.icon} ${nextMeta.label} em ${formatCountdown(sec)}`
        : "Previsão: estável em Palmas";

    for (const [k, btn] of this.weatherBtns) {
      btn.classList.toggle("active", k === kind);
    }
  }

  private renderSteamCard(st: SteamStatusResponse | null) {
    if (!this.steamCardEl) return;
    if (!st) {
      this.steamStatusLineEl.textContent = "Status Steam indisponível.";
      this.steamCodeBadgeEl.classList.add("hidden");
      this.steamHostBtn.classList.add("hidden");
      this.steamCopyBtn.classList.add("hidden");
      this.steamInviteBtn.classList.add("hidden");
      this.steamJoinRowEl.classList.add("hidden");
      this.steamLeaveBtn.classList.add("hidden");
      return;
    }

    if (!st.available) {
      this.steamStatusLineEl.textContent = st.error || "Abra a Steam para usar multiplayer online.";
      this.steamCodeBadgeEl.classList.add("hidden");
      this.steamHostBtn.classList.add("hidden");
      this.steamCopyBtn.classList.add("hidden");
      this.steamInviteBtn.classList.add("hidden");
      this.steamJoinRowEl.classList.add("hidden");
      this.steamLeaveBtn.classList.add("hidden");
      return;
    }

    if (st.mode === "steam_host") {
      this.steamStatusLineEl.textContent = `Hospedando via Steam (${st.steamName ?? "Você"})`;
      this.steamCodeBadgeEl.textContent = `Código: ${st.lobbyCode ?? "—"}`;
      this.steamCodeBadgeEl.classList.remove("hidden");
      this.steamHostBtn.classList.add("hidden");
      this.steamCopyBtn.classList.remove("hidden");
      this.steamInviteBtn.classList.remove("hidden");
      this.steamJoinRowEl.classList.add("hidden");
      this.steamLeaveBtn.classList.remove("hidden");
    } else if (st.mode === "steam_client") {
      const rttTxt = st.rttMs != null ? ` · ${st.rttMs}ms` : "";
      this.steamStatusLineEl.textContent = `Conectado a ${st.hostName ?? "Host"}${rttTxt}`;
      this.steamCodeBadgeEl.textContent = `Sala: ${st.lobbyCode ?? "—"}`;
      this.steamCodeBadgeEl.classList.remove("hidden");
      this.steamHostBtn.classList.add("hidden");
      this.steamCopyBtn.classList.remove("hidden");
      this.steamInviteBtn.classList.add("hidden");
      this.steamJoinRowEl.classList.add("hidden");
      this.steamLeaveBtn.classList.remove("hidden");
    } else {
      this.steamStatusLineEl.textContent = `Steam ativa: ${st.steamName ?? "Conectado"} (modo LAN)`;
      this.steamCodeBadgeEl.classList.add("hidden");
      this.steamHostBtn.classList.remove("hidden");
      this.steamCopyBtn.classList.add("hidden");
      this.steamInviteBtn.classList.add("hidden");
      this.steamJoinRowEl.classList.remove("hidden");
      this.steamLeaveBtn.classList.add("hidden");
    }
  }

  private updatePlayersPanel(players: PlayerInfo[]) {
    const key = players
      .map((p) => `${p.id}|${p.name}|${p.color}|${p.money}|${p.kills}|${p.deaths}|${p.ping}`)
      .join(";");
    if (key === this.lastPlayersKey) return;
    this.lastPlayersKey = key;

    this.playersCountEl.textContent = `${players.length}/4`;

    if (players.length === 0) {
      const empty = document.createElement("div");
      empty.className = "phone-empty-note";
      empty.textContent = "Nenhum jogador conectado.";
      this.playersListEl.replaceChildren(empty);
      return;
    }

    const cards = players.map((p) => {
      const card = document.createElement("div");
      card.className = "phone-player-card";

      const dot = document.createElement("span");
      dot.className = "phone-player-dot";
      dot.style.background = p.color;

      const info = document.createElement("div");
      info.className = "phone-row-info";
      const name = document.createElement("div");
      name.className = "phone-row-title";
      name.textContent = p.name;
      const stats = document.createElement("div");
      stats.className = "phone-player-stats";
      const pingTxt = p.ping > 0 ? ` · ${p.ping}ms` : "";
      stats.textContent = `${p.kills} abates · ${p.deaths} mortes${pingTxt}`;
      info.append(name, stats);

      const money = document.createElement("span");
      money.className = "phone-player-money";
      money.textContent = `R$ ${p.money}`;

      card.append(dot, info, money);
      return card;
    });

    this.playersListEl.replaceChildren(...cards);
  }
}
