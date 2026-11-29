import "./style.css";
import {
  createDefaultContent,
  generateCity,
  getAllServicePoints,
  getAmbientSectorCandidates,
  getInteriorLayout,
  isAtVehicleTrunk,
  isBarInterior,
  locate,
  randomCitySeed,
  T,
  TILE,
  tileAt,
  type BuyableHouse,
  type CharacterAppearance,
  type CityMap,
  type MissionState,
  type NetEntity,
  type PropertyState,
  type SteamLobbySummary,
  type SteamStatusResponse,
} from "@cc/shared";
import { VehicleRadio } from "./audio/radio";
import { Sfx } from "./audio/sfx";
import { InputController } from "./input/controller";
import { NetClient } from "./net/client";
import {
  fetchSteamStatus,
  hostSteamLobby,
  joinSteamLobby,
  leaveSteamLobby,
  listSteamLobbies,
  openSteamInvite,
  reconnectSteam,
} from "./net/steamApi";
import { CharacterSpriteComposer } from "./render/characterComposer";
import { computeDayState } from "./render/dayNight";
import { WorldRenderer } from "./render/scene";
import { texturePack } from "./render/texturePack";
import { CharacterCustomizer, loadSavedAppearance, saveAppearance, WardrobeModal } from "./ui/customizer";
import "./ui/speedometer.css";
import { FullMap, type CoopPingMarker, type Waypoint } from "./ui/fullMap";
import { Hud } from "./ui/hud";
import { PhoneUI, type GameSettings } from "./ui/phone";
import { clearAutosave, loadProfile, saveProfile, syncProfileFromServer } from "./ui/profile";
import { QuickChatUI } from "./ui/quickChat";
import { ShopModal, type ShopStateView } from "./ui/shops";
import { TuningModal, type TuningViewState } from "./ui/tuningModal";
import { InventoryModal, type InventoryViewState } from "./ui/inventory";
import { BuilderUI } from "./ui/builder";
import "./ui/builder.css";
import { DialogueModal } from "./ui/dialogue";
import { BilliardsModal } from "./billiards/billiardsModal";
import { JukeboxModal } from "./ui/jukeboxModal";
import { computeGear, getVehicleMaxGears, Speedometer } from "./ui/speedometer";

const menuEl = document.getElementById("menu")!;
const hudEl = document.getElementById("hud")!;
const nameInput = document.getElementById("name") as HTMLInputElement;
const seedInput = document.getElementById("seed-input") as HTMLInputElement | null;
const seedRandomBtn = document.getElementById("seed-random") as HTMLButtonElement | null;
const menuCamBtn = document.getElementById("menu-cam-btn") as HTMLButtonElement | null;
const menuFullscreenBtn = document.getElementById("menu-fullscreen-btn") as HTMLButtonElement | null;
const playBtn = document.getElementById("play") as HTMLButtonElement;
const menuError = document.getElementById("menu-error")!;
const menuCustomizerRoot = document.getElementById("menu-customizer")!;
const steamBadgeEl = document.getElementById("steam-badge")!;
const steamReconnectBtn = document.getElementById("steam-reconnect-btn") as HTMLButtonElement;
const steamHintEl = document.getElementById("steam-hint")!;
const steamActionsEl = document.getElementById("steam-actions")!;
const steamHostBtn = document.getElementById("steam-host-btn") as HTMLButtonElement;
const steamBrowseBtn = document.getElementById("steam-browse-btn") as HTMLButtonElement;
const steamCodeInput = document.getElementById("steam-code-input") as HTMLInputElement;
const steamJoinBtn = document.getElementById("steam-join-btn") as HTMLButtonElement;
const steamLobbiesList = document.getElementById("steam-lobbies-list")!;
const steamSessionCard = document.getElementById("steam-session-card")!;
const steamSessionTitle = document.getElementById("steam-session-title")!;
const steamSessionMeta = document.getElementById("steam-session-meta")!;
const steamCopyBtn = document.getElementById("steam-copy-btn") as HTMLButtonElement;
const steamInviteBtn = document.getElementById("steam-invite-btn") as HTMLButtonElement;
const steamLeaveBtn = document.getElementById("steam-leave-btn") as HTMLButtonElement;
const canvas = document.getElementById("game") as HTMLCanvasElement;
const crosshairEl = document.getElementById("crosshair")!;
const chatInputEl = document.getElementById("chat-input") as HTMLInputElement;
const phoneBtn = document.getElementById("phone-btn") as HTMLButtonElement;
const phoneRoot = document.getElementById("phone-root")!;
const fullMapRoot = document.getElementById("fullmap-root")!;
const wardrobeRoot = document.getElementById("wardrobe-root")!;
const shopRoot = document.getElementById("shop-root")!;
const tuningRoot = document.getElementById("tuning-root")!;
const quickChatRoot = document.getElementById("quickchat-root")!;
const dialogueRoot = document.getElementById("dialogue-root")!;
const billiardsRoot = document.getElementById("billiards-root")!;
const jukeboxRoot = document.getElementById("jukebox-root")!;
const speedometerRoot = document.getElementById("speedometer-root")!;

nameInput.value = localStorage.getItem("cc_name") ?? "";

const GAME_SETTINGS_KEY = "cc_game_settings_v1";

function readSavedGameSettings(): GameSettings {
  const defaults: GameSettings = {
    quality: "high",
    shadows: true,
    bloom: true,
    camScale: 1,
    visualFilter: "default",
    cameraMode: "topdown",
    tpsSensitivity: 1,
    engineVolume: 0.85,
    jukeboxVolume: 0.8,
  };
  try {
    const raw = localStorage.getItem(GAME_SETTINGS_KEY);
    if (raw) return { ...defaults, ...JSON.parse(raw) };
  } catch {
    // usa padrão
  }
  return defaults;
}

function writeSavedGameSettings(settings: GameSettings) {
  try {
    localStorage.setItem(GAME_SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // ignora erro de quota
  }
}

function syncMenuCamBtn() {
  if (!menuCamBtn) return;
  const gs = readSavedGameSettings();
  const isTps = gs.cameraMode === "tps";
  menuCamBtn.textContent = isTps
    ? "🎥 Câmera: Terceira Pessoa (3D)"
    : "🎥 Câmera: Clássica (Aérea HD-2D)";
  menuCamBtn.classList.toggle("tps", isTps);
}
syncMenuCamBtn();

menuCamBtn?.addEventListener("click", () => {
  const gs = readSavedGameSettings();
  gs.cameraMode = gs.cameraMode === "tps" ? "topdown" : "tps";
  writeSavedGameSettings(gs);
  syncMenuCamBtn();
});

export function toggleAppFullscreen() {
  if (!document.fullscreenElement) {
    document.documentElement.requestFullscreen().catch(() => {});
  } else {
    document.exitFullscreen().catch(() => {});
  }
}

function syncFullscreenUi() {
  if (!menuFullscreenBtn) return;
  const isFull = !!document.fullscreenElement;
  menuFullscreenBtn.textContent = isFull ? "⛶ Modo Janela [F11]" : "⛶ Tela Cheia [F11]";
  menuFullscreenBtn.classList.toggle("tps", isFull);
}
syncFullscreenUi();
document.addEventListener("fullscreenchange", syncFullscreenUi);
menuFullscreenBtn?.addEventListener("click", toggleAppFullscreen);

window.addEventListener("keydown", (e) => {
  if (e.key === "F11" || (e.altKey && e.key === "Enter")) {
    e.preventDefault();
    toggleAppFullscreen();
  }
});

let currentSteamStatus: SteamStatusResponse | null = null;

function renderSteamMenu(status: SteamStatusResponse) {
  currentSteamStatus = status;
  if (!nameInput.value.trim() && status.steamName) {
    nameInput.value = status.steamName.slice(0, 16);
  }
  if (seedInput && status.mode === "steam_client" && status.seed > 0) {
    seedInput.value = String(status.seed);
  }

  steamBadgeEl.classList.toggle("online", status.available);
  steamBadgeEl.classList.toggle("offline", !status.available);
  steamBadgeEl.textContent = status.available
    ? `Spacewar · ${status.steamName ?? "Conectado"}`
    : "Steam offline";

  if (!status.available) {
    steamHintEl.textContent =
      status.error || "Abra e faça login na Steam para jogar online, ou jogue normalmente na LAN.";
    steamActionsEl.classList.add("hidden");
    steamSessionCard.classList.add("hidden");
    playBtn.textContent = "ENTRAR NO ESTADO";
    return;
  }

  if (status.mode === "steam_host") {
    steamHintEl.textContent = "Sala online ativa via Steam (Spacewar AppID 480). Compartilhe o código:";
    steamActionsEl.classList.add("hidden");
    steamSessionCard.classList.remove("hidden");
    steamSessionTitle.textContent = `Código da Sala: ${status.lobbyCode ?? "—"}`;
    steamSessionMeta.textContent = `Host: ${status.steamName ?? "Você"} · Seed #${status.seed} · ${status.players}/${status.maxPlayers} jogadores`;
    steamCopyBtn.classList.remove("hidden");
    steamInviteBtn.classList.remove("hidden");
    playBtn.textContent = "ENTRAR NO ESTADO (SALA ONLINE)";
  } else if (status.mode === "steam_client") {
    const rttTxt = status.rttMs != null ? ` · Ping ${status.rttMs}ms` : "";
    steamHintEl.textContent = "Conectado à sala Steam! Clique abaixo para entrar no mundo do Host.";
    steamActionsEl.classList.add("hidden");
    steamSessionCard.classList.remove("hidden");
    steamSessionTitle.textContent = `Sala ${status.lobbyCode ?? "—"} · Host: ${status.hostName ?? "Host"}`;
    steamSessionMeta.textContent = `Seed #${status.seed} · ${status.players}/${status.maxPlayers} jogadores${rttTxt}`;
    steamCopyBtn.classList.remove("hidden");
    steamInviteBtn.classList.add("hidden");
    playBtn.textContent = "ENTRAR NA SALA ONLINE";
  } else {
    steamHintEl.textContent = "Crie uma sala online ou cole o código de um amigo (LAN continua ativo).";
    steamActionsEl.classList.remove("hidden");
    steamSessionCard.classList.add("hidden");
    playBtn.textContent = "ENTRAR NO ESTADO";
  }
}

function renderPublicLobbies(lobbies: SteamLobbySummary[]) {
  steamLobbiesList.classList.remove("hidden");
  if (lobbies.length === 0) {
    const empty = document.createElement("div");
    empty.className = "steam-hint";
    empty.textContent = "Nenhuma sala pública de Capim Dourado encontrada agora.";
    steamLobbiesList.replaceChildren(empty);
    return;
  }
  const rows = lobbies.map((l) => {
    const item = document.createElement("div");
    item.className = "steam-lobby-item";
    const info = document.createElement("div");
    const title = document.createElement("div");
    title.style.fontWeight = "700";
    title.textContent = `${l.hostName} (${l.players}/${l.maxPlayers})`;
    const sub = document.createElement("div");
    sub.style.opacity = "0.8";
    sub.textContent = `${l.code} · Seed #${l.seed || "—"}`;
    info.append(title, sub);

    const btn = document.createElement("button");
    btn.type = "button";
    btn.textContent = l.isSelf ? "Sua sala" : "Entrar";
    btn.disabled = l.isSelf;
    btn.addEventListener("click", () => {
      void connectToSteamCode(l.code);
    });

    item.append(info, btn);
    return item;
  });
  steamLobbiesList.replaceChildren(...rows);
}

async function connectToSteamCode(code: string) {
  const clean = code.trim();
  if (!clean) {
    menuError.textContent = "Informe o código da sala Steam (ex.: CD-XXXX).";
    return;
  }
  menuError.textContent = "Conectando ao Host via Steam P2P...";
  steamJoinBtn.disabled = true;
  try {
    const st = await joinSteamLobby(clean);
    renderSteamMenu(st);
    steamLobbiesList.classList.add("hidden");
    menuError.textContent = `Conectado à sala ${st.lobbyCode ?? ""}!`;
  } catch (err) {
    menuError.textContent = err instanceof Error ? err.message : "Falha ao entrar na sala Steam.";
  } finally {
    steamJoinBtn.disabled = false;
  }
}

steamReconnectBtn.addEventListener("click", async () => {
  steamReconnectBtn.disabled = true;
  menuError.textContent = "Verificando cliente Steam...";
  try {
    const st = await reconnectSteam();
    renderSteamMenu(st);
    menuError.textContent = st.available ? "Steam conectada (Spacewar 480)." : (st.error ?? "Steam não detectada.");
  } catch (err) {
    menuError.textContent = err instanceof Error ? err.message : "Erro ao verificar Steam.";
  } finally {
    steamReconnectBtn.disabled = false;
  }
});

steamHostBtn.addEventListener("click", async () => {
  steamHostBtn.disabled = true;
  menuError.textContent = "Criando sala online na Steam...";
  try {
    const rawSeed = seedInput ? Math.floor(Number(seedInput.value)) : NaN;
    const seedOpt = Number.isFinite(rawSeed) && rawSeed >= 1 ? Math.min(99_999_999, rawSeed) : undefined;
    const st = await hostSteamLobby({
      visibility: "public",
      hostName: nameInput.value.trim() || currentSteamStatus?.steamName || undefined,
      seed: seedOpt,
    });
    renderSteamMenu(st);
    menuError.textContent = `Sala Steam criada: ${st.lobbyCode ?? ""}`;
  } catch (err) {
    menuError.textContent = err instanceof Error ? err.message : "Erro ao criar sala Steam.";
  } finally {
    steamHostBtn.disabled = false;
  }
});

steamBrowseBtn.addEventListener("click", async () => {
  steamBrowseBtn.disabled = true;
  menuError.textContent = "Buscando salas de Capim Dourado na Steam...";
  try {
    const lobbies = await listSteamLobbies();
    renderPublicLobbies(lobbies);
    menuError.textContent = `${lobbies.length} sala(s) encontrada(s).`;
  } catch (err) {
    menuError.textContent = err instanceof Error ? err.message : "Erro ao buscar salas.";
  } finally {
    steamBrowseBtn.disabled = false;
  }
});

steamJoinBtn.addEventListener("click", () => {
  void connectToSteamCode(steamCodeInput.value);
});
steamCodeInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter") void connectToSteamCode(steamCodeInput.value);
});

steamCopyBtn.addEventListener("click", async () => {
  const code = currentSteamStatus?.lobbyCode;
  if (!code) return;
  try {
    await navigator.clipboard.writeText(code);
    menuError.textContent = `Código ${code} copiado! Envie para seus amigos.`;
  } catch {
    menuError.textContent = `Código da sala: ${code}`;
  }
});

steamInviteBtn.addEventListener("click", async () => {
  try {
    await openSteamInvite();
    menuError.textContent = "Janela de convite da Steam aberta.";
  } catch (err) {
    menuError.textContent = err instanceof Error ? err.message : "Não foi possível abrir convite.";
  }
});

steamLeaveBtn.addEventListener("click", async () => {
  steamLeaveBtn.disabled = true;
  try {
    const st = await leaveSteamLobby();
    renderSteamMenu(st);
    menuError.textContent = "Saiu da sala online Steam.";
  } catch (err) {
    menuError.textContent = err instanceof Error ? err.message : "Erro ao sair da sala.";
  } finally {
    steamLeaveBtn.disabled = false;
  }
});

// Carrega seed ativa do servidor e já renderiza o personagem no spawn real da cidade
void fetch("/api/info")
  .then((r) => (r.ok ? r.json() : null))
  .then((info: { seed?: number; steam?: SteamStatusResponse } | null) => {
    if (info?.steam) renderSteamMenu(info.steam);
    else void fetchSteamStatus().then(renderSteamMenu).catch(() => {});
    const activeSeed = info?.seed ?? randomCitySeed();
    if (seedInput && !seedInput.value) {
      seedInput.value = String(activeSeed);
    }
    startIntroWorld(activeSeed);
  })
  .catch(() => {
    void fetchSteamStatus().then(renderSteamMenu).catch(() => {});
    startIntroWorld(randomCitySeed());
  });

seedRandomBtn?.addEventListener("click", () => {
  if (seedInput) seedInput.value = String(randomCitySeed());
});

const net = new NetClient();
const sfx = new Sfx();
sfx.setEngineVolume(readSavedGameSettings().engineVolume ?? 0.85);
void sfx.loadCustomSounds();
const content = createDefaultContent();
const composer = new CharacterSpriteComposer();
composer.preload(["/sprites/player.png", "/sprites/player_armless.png"]);

const initialAppearance = loadSavedAppearance();
void syncProfileFromServer();
let introSeed = 0;
let introMap: CityMap | null = null;
let introRenderer: WorldRenderer | null = null;
let introRaf = 0;
let introYaw = 0;
let introDragYaw = 0;
let introDragging = false;
let introDragStartX = 0;
let introDragStartYaw = 0;
let introCloseUp = true;
let introPose: "idle" | "walk" | "run" | "moto" = "idle";
let introAppearance: CharacterAppearance = { ...initialAppearance };

const onIntroPointerDown = (e: PointerEvent) => {
  if (started || e.button !== 0) return;
  introDragging = true;
  introDragStartX = e.clientX;
  introDragStartYaw = introDragYaw;
};
const onIntroPointerMove = (e: PointerEvent) => {
  if (!introDragging || started) return;
  introDragYaw = introDragStartYaw + (e.clientX - introDragStartX) * 0.012;
  introRenderer?.setWardrobeCamera(true, introYaw + introDragYaw, introCloseUp);
};
const onIntroPointerUp = () => {
  introDragging = false;
};

canvas.addEventListener("pointerdown", onIntroPointerDown);
window.addEventListener("pointermove", onIntroPointerMove);
window.addEventListener("pointerup", onIntroPointerUp);
window.addEventListener("pointercancel", onIntroPointerUp);

function startIntroWorld(seed: number) {
  if (started || introRenderer) return;
  void texturePack.refresh();
  introSeed = seed;
  introMap = generateCity(seed);
  introRenderer = new WorldRenderer(canvas, introMap, content, composer);
  introRenderer.applyGameSettings(readSavedGameSettings());
  introRenderer.setLocalAppearancePreview(introAppearance);
  introRenderer.setWardrobeCamera(true, introYaw + introDragYaw, introCloseUp);

  const sp = introMap.playerSpawns[0] ?? { x: 1024, y: 1024, rot: Math.PI / 2 };
  const introStart = performance.now();
  let lastT = introStart;
  const loop = (now: number) => {
    if (started || !introRenderer) return;
    const dt = Math.min(0.05, Math.max(0.001, (now - lastT) / 1000));
    lastT = now;
    const spd = introPose === "run" ? 6.2 : introPose === "walk" ? 2.8 : 0;
    const previewEnt: NetEntity = {
      id: 1,
      kind: "character",
      t: { x: sp.x, y: sp.y, rot: sp.rot },
      vel: { x: Math.cos(sp.rot) * spd, y: Math.sin(sp.rot) * spd },
      character: {
        playerId: "preview",
        name: nameInput.value.trim() || "Candango",
        color: "#f9c80e",
        appearance: introAppearance,
        money: 200,
        wanted: 0,
        wantedCooldown: 0,
        vehicleId: null,
        seat: -1,
        interiorId: null,
        aim: sp.rot,
        weapons: [],
        weaponIdx: 0,
        reloading: 0,
        cooldown: 0,
        respawnTimer: 0,
        aiming: false,
        running: introPose === "run",
        armor: 0,
        maxArmor: 100,
        bagId: "none",
        inventory: [],
        meleeSwing: 0,
        meleeDir: 1,
        inMoto: introPose === "moto",
      } as unknown as NetEntity["character"],
      health: { hp: 100, max: 100, dead: false, lastAttacker: null },
      tags: {},
    };
    introRenderer.render(
      dt,
      [previewEnt],
      1,
      { active: null, available: [], npcs: [] },
      (now - introStart) * 0.001,
      undefined,
      null,
      [],
    );
    introRaf = window.requestAnimationFrame(loop);
  };
  introRaf = window.requestAnimationFrame(loop);
}

function stopIntroLoop() {
  window.cancelAnimationFrame(introRaf);
  introRaf = 0;
  introDragging = false;
  canvas.removeEventListener("pointerdown", onIntroPointerDown);
  window.removeEventListener("pointermove", onIntroPointerMove);
  window.removeEventListener("pointerup", onIntroPointerUp);
  window.removeEventListener("pointercancel", onIntroPointerUp);
}

const menuCustomizer = new CharacterCustomizer(
  menuCustomizerRoot,
  composer,
  initialAppearance,
  (next) => {
    introAppearance = { ...next };
    saveAppearance(next);
    introRenderer?.setLocalAppearancePreview(next);
  },
  (yawOffset, closeUp) => {
    introYaw = yawOffset;
    introCloseUp = closeUp;
    introRenderer?.setWardrobeCamera(true, introYaw + introDragYaw, introCloseUp);
  },
  {
    hidePreviewBox: true,
    onPoseChange: (pose) => {
      introPose = pose;
    },
  },
);

let started = false;
let stopLoop: (() => void) | null = null;

async function startConnection() {
  if (started || playBtn.disabled) return;
  sfx.unlock();
  playBtn.disabled = true;
  const name = nameInput.value.trim() || "Candango";
  const appearance = menuCustomizer.getAppearance();
  try {
    await syncProfileFromServer();
  } catch {
    // ignora falha de rede e usa fallback local
  }
  const savedProfile = loadProfile();
  const rawSeed = seedInput ? Math.floor(Number(seedInput.value)) : NaN;
  const isSteamClient = currentSteamStatus?.mode === "steam_client";
  const requestedSeed =
    !isSteamClient && Number.isFinite(rawSeed) && rawSeed >= 1 ? Math.min(99_999_999, rawSeed) : undefined;

  localStorage.setItem("cc_name", name);
  saveAppearance(appearance);
  menuError.textContent = isSteamClient ? "Conectando ao Host via Steam..." : "Conectando ao servidor...";

  net.connect(
    name,
    appearance,
    {
      onWelcome(msg) {
        started = true;
        stopIntroLoop();
        const reuse =
          introRenderer && introMap && introSeed === msg.seed
            ? { map: introMap, renderer: introRenderer }
            : undefined;
        if (!reuse && introRenderer) {
          introRenderer.dispose();
        }
        introRenderer = null;
        introMap = null;
        menuEl.classList.add("hidden");
        hudEl.classList.remove("hidden");
        if (seedInput) seedInput.value = String(msg.seed);
        stopLoop = bootGame(msg.seed, reuse);
      },
      onWorldReset(newSeed) {
        stopLoop?.();
        stopLoop = null;
        if (seedInput) seedInput.value = String(newSeed);
        stopLoop = bootGame(newSeed);
      },
      onReject(reason) {
        playBtn.disabled = false;
        menuError.textContent = reason;
        if (started) {
          stopLoop?.();
          stopLoop = null;
          menuEl.classList.remove("hidden");
          hudEl.classList.add("hidden");
          started = false;
        }
        void fetchSteamStatus().then(renderSteamMenu).catch(() => {});
      },
      onDisconnect() {
        stopLoop?.();
        stopLoop = null;
        sfx.setEngine(false);
        sfx.setRain(0);
        sfx.setSkid(0);
        sfx.setSiren(false, 999);
        sfx.setAmbience(0, 0);
        menuEl.classList.remove("hidden");
        hudEl.classList.add("hidden");
        playBtn.disabled = false;
        started = false;
        menuError.textContent = "Conexão perdida com o servidor.";
        void fetchSteamStatus().then(renderSteamMenu).catch(() => {});
      },
      onEvents() {
        // Tratado no loop a cada snapshot
      },
    },
    {
      requestedSeed,
      profile:
        savedProfile.savedAt != null
          ? {
              hasSave: true,
              money: savedProfile.money,
              weapons: savedProfile.weapons,
              armor: savedProfile.armor,
              hp: savedProfile.hp,
              bagId: savedProfile.bagId,
              inventory: savedProfile.inventory,
              weaponIdx: savedProfile.weaponIdx,
              pos: savedProfile.pos,
              ownedHouses: savedProfile.ownedHouses,
              ownedVehicles: savedProfile.ownedVehicles,
            }
          : undefined,
    },
  );
}

function reconnectGameSession() {
  net.disconnect();
  stopLoop?.();
  stopLoop = null;
  sfx.setEngine(false);
  sfx.setRain(0);
  sfx.setSkid(0);
  sfx.setSiren(false, 999);
  sfx.setAmbience(0, 0);
  started = false;
  playBtn.disabled = false;
  startConnection();
}

playBtn.addEventListener("click", startConnection);
nameInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter") startConnection();
});
seedInput?.addEventListener("keydown", (e) => {
  if (e.key === "Enter") startConnection();
});

function computeSeaProximity(map: CityMap, wx: number, wy: number): number {
  const center = tileAt(map, wx, wy);
  if (center === T.Water) return 1.0;
  if (center === T.Sand) return 0.85;
  const dirs = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
    [0.707, 0.707],
    [-0.707, 0.707],
    [0.707, -0.707],
    [-0.707, -0.707],
  ];
  const bands: [number, number][] = [
    [2 * TILE, 0.8],
    [5 * TILE, 0.5],
    [8 * TILE, 0.22],
  ];
  for (const [dist, weight] of bands) {
    for (const [dx, dy] of dirs) {
      if (tileAt(map, wx + dx * dist, wy + dy * dist) === T.Water) return weight;
    }
  }
  return 0;
}

function bootGame(seed: number, prebuilt?: { map: CityMap; renderer: WorldRenderer }) {
  void texturePack.refresh();
  const map = prebuilt?.map ?? generateCity(seed);
  const servicePoints = getAllServicePoints(map);
  const renderer = prebuilt?.renderer ?? new WorldRenderer(canvas, map, content, composer);
  renderer.setWardrobeCamera(false);
  renderer.setLocalAppearancePreview(null);
  let activeGameSettings = readSavedGameSettings();
  renderer.applyGameSettings(activeGameSettings);
  const hud = new Hud(map, content);
  const speedometer = new Speedometer(speedometerRoot);
  const radio = new VehicleRadio((st) => hud.showRadioBanner(st.name, st.subtitle));
  radio.setMuted(sfx.isMuted());

  let waypoint: Waypoint | null = null;
  const coopPings: Array<CoopPingMarker & { expiresAt: number }> = [];

  const syncWaypoint = (wp: Waypoint | null, fromMap = false) => {
    waypoint = wp ? { ...wp } : null;
    if (!fromMap) fullMap.setWaypoint(waypoint);
  };

  const fullMap = new FullMap(
    fullMapRoot,
    map,
    (wp) => {
      sfx.unlock();
      sfx.playPhoneBeep();
      syncWaypoint(wp, true);
    },
    (x, y, label) => {
      sfx.unlock();
      net.sendPing(x, y, label);
    },
  );

  const updateUiCursorAndCrosshair = () => {
    const isLocked = document.pointerLockElement === canvas;
    const hideCrosshair =
      !isLocked &&
      (fullMap.isOpen ||
        wardrobe.isOpen ||
        shopModal.isOpen ||
        tuningModal.isOpen ||
        invModal.isOpen() ||
        dialogueModal.isOpen ||
        billiardsModal.isOpen ||
        jukeboxModal.isOpen ||
        quickChat.isOpen ||
        input.chatting ||
        input.pointerOverUi);
    crosshairEl.classList.toggle("hidden", hideCrosshair);
    document.body.classList.toggle("ui-cursor", hideCrosshair);
    document.body.classList.toggle("tuning-open", tuningModal.isOpen);
    phoneBtn.classList.toggle("active", phone.isOpen);
  };

  const dialogueModal = new DialogueModal(dialogueRoot);
  const billiardsModal = new BilliardsModal(billiardsRoot, {
    onAction: (action) => net.sendBilliards(action),
    onClose: () => {
      input.refreshPointerOverUi();
      updateUiCursorAndCrosshair();
    },
    getLocalMoney: () => latestLocalEnt?.character?.money ?? 0,
    getLocalPlayerId: () => net.playerId,
  });
  billiardsModal.setMuted(sfx.isMuted());
  net.setBilliardsHandler((pkt) => billiardsModal.handlePacket(pkt));

  const jukeboxModal = new JukeboxModal(jukeboxRoot, (action) => net.sendJukebox(action));
  jukeboxModal.setMuted(sfx.isMuted());
  jukeboxModal.setMasterVolume(readSavedGameSettings().jukeboxVolume ?? 0.8);
  net.setJukeboxHandler((bars) => jukeboxModal.handleSync(bars));

  const wardrobe = new WardrobeModal(
    wardrobeRoot,
    composer,
    (nextApp) => {
      renderer.setLocalAppearancePreview(null);
      renderer.setWardrobeCamera(false);
      saveAppearance(nextApp);
      menuCustomizer.setAppearance(nextApp, false);
      net.sendAppearance(nextApp);
      sfx.playPhoneBeep();
      input.refreshPointerOverUi();
      updateUiCursorAndCrosshair();
    },
    () => {
      renderer.setLocalAppearancePreview(null);
      renderer.setWardrobeCamera(false);
      input.refreshPointerOverUi();
      updateUiCursorAndCrosshair();
    },
    (previewApp) => {
      renderer.setLocalAppearancePreview(previewApp);
    },
    (active, yawOffset, closeUp) => {
      renderer.setWardrobeCamera(active, yawOffset, closeUp);
    },
  );

  const shopModal = new ShopModal(shopRoot, content, {
    onBuy: (shop, item, color) => {
      sfx.unlock();
      sfx.playCash();
      net.sendShop(shop, item, color);
    },
    onFarmAction: (action, itemId) => {
      sfx.unlock();
      sfx.playCash();
      net.sendFarm(action, undefined, itemId);
    },
    onBuyVehicle: (defId, color) => {
      sfx.unlock();
      sfx.playCash();
      net.sendBuyVehicle(defId, color);
    },
    onBuyHouse: (houseId) => {
      sfx.unlock();
      sfx.playCash();
      net.sendBuyHouse(houseId);
    },
    onClose: () => {
      renderer.setInventoryInspectMode(false);
      input.refreshPointerOverUi();
      updateUiCursorAndCrosshair();
    },
  });

  let tuningVehicleId: number | null = null;
  const tuningModal = new TuningModal(tuningRoot, content, {
    onTunePart: (part, value) => {
      sfx.unlock();
      if (part === "color" || part === "paintFinish" || part === "windowTint") {
        sfx.playSprayPaint();
      } else {
        sfx.playWrenchRatchet();
      }
      net.sendTuneVehicle(part, value);
    },
    onShopService: (shop, item, color) => {
      sfx.unlock();
      sfx.playWrenchRatchet();
      net.sendShop(shop, item, color);
    },
    onCameraChange: (focus, orbitOffsetYaw, zoomOffset) => {
      if (tuningModal.isOpen && tuningVehicleId != null) {
        renderer.setTuningStudio({
          active: true,
          vehicleId: tuningVehicleId,
          focus,
          orbitOffsetYaw,
          zoomOffset,
        });
      }
    },
    onClose: () => {
      tuningVehicleId = null;
      renderer.setTuningStudio(null);
      input.refreshPointerOverUi();
      updateUiCursorAndCrosshair();
    },
  });

  const invModal = new InventoryModal(content, {
    onAction: (action, index, vehicleId) => {
      sfx.unlock();
      sfx.playPhoneBeep();
      net.sendInventory(action, index, vehicleId);
    },
    onClose: () => {
      renderer.setInventoryInspectMode(false);
      input.refreshPointerOverUi();
      updateUiCursorAndCrosshair();
    },
  });

  const quickChat = new QuickChatUI(
    quickChatRoot,
    (text) => {
      sfx.unlock();
      net.sendChat(text);
    },
    () => {
      input.refreshPointerOverUi();
      updateUiCursorAndCrosshair();
    },
  );

  const openMap = () => {
    if (wardrobe.isOpen || shopModal.isOpen || tuningModal.isOpen || dialogueModal.isOpen) return;
    if (phone.isOpen) phone.close();
    if (quickChat.isOpen) quickChat.close();
    fullMap.open();
    input.releaseGameplayInputs();
    input.refreshPointerOverUi();
    updateUiCursorAndCrosshair();
  };

  const toggleMap = () => {
    if (wardrobe.isOpen || shopModal.isOpen || tuningModal.isOpen || dialogueModal.isOpen) return;
    if (fullMap.isOpen) {
      fullMap.close();
    } else {
      if (phone.isOpen) phone.close();
      if (quickChat.isOpen) quickChat.close();
      fullMap.open();
      input.releaseGameplayInputs();
    }
    sfx.playPhoneBeep();
    input.refreshPointerOverUi();
    updateUiCursorAndCrosshair();
  };

  const togglePhone = () => {
    if (wardrobe.isOpen || shopModal.isOpen || tuningModal.isOpen || dialogueModal.isOpen) return;
    if (fullMap.isOpen) fullMap.close();
    const wasOpen = phone.isOpen;
    phone.toggle();
    if (wasOpen) sfx.playPhoneBeep();
    input.refreshPointerOverUi();
    updateUiCursorAndCrosshair();
  };

  let localEntityId: number | null = null;
  let lastLocalPos = { x: 290, y: 260 };
  let localAlive = false;
  let localAliveOnFoot = false;
  let localAppearance: CharacterAppearance = menuCustomizer.getAppearance();
  let lastEntities: NetEntity[] = [];
  let lastMission: MissionState = { active: null, available: [], npcs: [] };
  let lastProperties: PropertyState = { ownedHouses: {}, ownedVehicles: {} };
  let hasPropertiesSnap = false;
  let autosaveDisabled = false;
  let latestLocalEnt: NetEntity | undefined;
  let activeHouseOffer: BuyableHouse | null = null;
  let localInteriorId: string | null = null;

  const findOficinaTargetVehicle = (): NetEntity | undefined => {
    const localEnt = localEntityId != null ? lastEntities.find((e) => e.id === localEntityId) : undefined;
    const c = localEnt?.character;
    const oficinas = servicePoints.filter((s) => s.id === "oficina");
    let oficinaPt = oficinas[0];
    let bestOficinaDist = Infinity;
    for (const op of oficinas) {
      const d = Math.hypot(lastLocalPos.x - op.x, lastLocalPos.y - op.y);
      if (d < bestOficinaDist) {
        bestOficinaDist = d;
        oficinaPt = op;
      }
    }
    let vehEnt =
      c?.vehicleId != null ? lastEntities.find((e) => e.id === c.vehicleId) : undefined;
    if (!vehEnt && oficinaPt) {
      let bestScore = Infinity;
      for (const e of lastEntities) {
        if (!e.vehicle || e.vehicle.wrecked) continue;
        const dPt = Math.hypot(e.t.x - oficinaPt.x, e.t.y - oficinaPt.y);
        const dPl = Math.hypot(e.t.x - lastLocalPos.x, e.t.y - lastLocalPos.y);
        if (dPt > 18 && dPl > 12) continue;
        const score = Math.min(dPt, dPl);
        if (score < bestScore) {
          bestScore = score;
          vehEnt = e;
        }
      }
    }
    return vehEnt && vehEnt.vehicle && !vehEnt.vehicle.wrecked ? vehEnt : undefined;
  };

  const buildTuningState = (): TuningViewState | null => {
    if (tuningVehicleId == null) return null;
    const localEnt = localEntityId != null ? lastEntities.find((e) => e.id === localEntityId) : undefined;
    const veh = lastEntities.find((e) => e.id === tuningVehicleId);
    if (!localEnt?.character || !veh?.vehicle || veh.vehicle.wrecked) return null;
    return {
      vehicleId: veh.id,
      money: localEnt.character.money,
      v: veh.vehicle,
    };
  };

  const buildShopState = (): ShopStateView => {
    const localEnt = localEntityId != null ? lastEntities.find((e) => e.id === localEntityId) : undefined;
    const c = localEnt?.character;
    const vehEnt = findOficinaTargetVehicle();
    const vehInfo = vehEnt?.vehicle
      ? {
          name: content.vehicle(vehEnt.vehicle.defId).name,
          hpRatio: vehEnt.health ? Math.max(0, vehEnt.health.hp / vehEnt.health.max) : 1,
          color: vehEnt.vehicle.color,
          tuned: !!vehEnt.vehicle.tuned,
          variant: vehEnt.vehicle.variant,
          fuel: vehEnt.vehicle.fuel ?? 100,
          nitro: !!vehEnt.vehicle.nitro,
          armored: !!vehEnt.vehicle.armored,
          offroad: !!vehEnt.vehicle.offroad,
          flatTires: vehEnt.vehicle.flatTires ?? 0,
        }
      : null;
    return {
      money: c?.money ?? 0,
      armor: c?.armor ?? 0,
      bag: c?.bag ?? "none",
      ownedWeapons: c ? c.weapons.map((w) => w.defId) : [],
      ownedVehicles: net.playerId ? (lastProperties.ownedVehicles[net.playerId] ?? []) : [],
      houseOffer: activeHouseOffer,
      vehicle: vehInfo,
    };
  };

  const buildInvState = (): InventoryViewState => {
    const localEnt = localEntityId != null ? lastEntities.find((e) => e.id === localEntityId) : undefined;
    const c = localEnt?.character;
    let vehEnt: NetEntity | undefined;
    if (c?.vehicleId == null) {
      let bestDist = 3.0;
      for (const e of lastEntities) {
        if (!e.vehicle || e.vehicle.wrecked) continue;
        const vDef = content.vehicle(e.vehicle.defId);
        if (!isAtVehicleTrunk(lastLocalPos.x, lastLocalPos.y, e.t.x, e.t.y, e.t.rot, vDef)) continue;
        const d = Math.hypot(e.t.x - lastLocalPos.x, e.t.y - lastLocalPos.y);
        if (d < bestDist + vDef.length * 0.6) {
          bestDist = d;
          vehEnt = e;
        }
      }
    }
    return {
      bag: c?.bag ?? "none",
      inventory: c?.inventory ?? [],
      weapons: c?.weapons ?? [],
      currentWeapon: c?.current ?? -1,
      nearbyVehicle: vehEnt?.vehicle
        ? {
            id: vehEnt.id,
            name: content.vehicle(vehEnt.vehicle.defId).name,
            trunk: vehEnt.vehicle.trunk ?? [],
            capacity: vehEnt.vehicle.trunkCapacity ?? 8,
          }
        : null,
    };
  };

  const getDrivenVehicle = () => {
    const localEnt = localEntityId != null ? lastEntities.find((e) => e.id === localEntityId) : undefined;
    const vid = localEnt?.character?.vehicleId;
    if (vid == null) return null;
    const veh = lastEntities.find((e) => e.id === vid);
    if (!veh?.vehicle || veh.vehicle.wrecked) return null;
    return { ent: veh, v: veh.vehicle, def: content.vehicle(veh.vehicle.defId) };
  };

  const interactNearestService = () => {
    if (!localAlive || fullMap.isOpen || wardrobe.isOpen || shopModal.isOpen || tuningModal.isOpen || dialogueModal.isOpen || input.chatting) return;

    const driven = getDrivenVehicle();
    if (driven) {
      if (driven.def.model === "empilhadeira") {
        sfx.playPhoneBeep();
        net.sendVehicleAction("fork_grab");
        return;
      }
      if (driven.def.model === "guincho") {
        const nearOficina = servicePoints.some(
          (s) => s.id === "oficina" && Math.hypot(lastLocalPos.x - s.x, lastLocalPos.y - s.y) <= s.radius,
        );
        if (driven.v.towedVehicleId != null || !nearOficina) {
          sfx.playPhoneBeep();
          net.sendVehicleAction("tow_toggle");
          return;
        }
      }
      if (driven.def.model === "trator") {
        const nearFarm = (map.farmFields ?? []).some((f) =>
          f.plots.some((p) => Math.hypot(driven.ent.t.x - p.x, driven.ent.t.y - p.y) <= 7.2),
        );
        if (nearFarm) {
          sfx.playPhoneBeep();
          net.sendVehicleAction("tractor_farm");
          return;
        }
      }
    }

    if (localInteriorId) {
      const layout = getInteriorLayout(localInteriorId);
      if (Math.hypot(lastLocalPos.x - layout.exitX, lastLocalPos.y - layout.exitY) <= layout.exitRadius) {
        sfx.playVehicleToggle();
        net.sendInterior("exit");
        return;
      }
      if (localInteriorId.startsWith("casa_")) {
        if (Math.hypot(lastLocalPos.x + 3.6, lastLocalPos.y + 2.2) <= 2.4) {
          sfx.playPhoneBeep();
          net.sendInterior("rest");
          return;
        }
        if (Math.hypot(lastLocalPos.x - 3.6, lastLocalPos.y + 2.2) <= 2.4) {
          if (phone.isOpen) phone.close();
          wardrobe.open(localAppearance);
          input.releaseGameplayInputs();
          sfx.playPhoneBeep();
          input.refreshPointerOverUi();
          updateUiCursorAndCrosshair();
          return;
        }
        if (Math.hypot(lastLocalPos.x - 0, lastLocalPos.y + 2.6) <= 2.4) {
          sfx.playPhoneBeep();
          net.sendInterior("spawn_garage_car");
          return;
        }
      } else if (
        layout.isBar &&
        isBarInterior(localInteriorId) &&
        Math.hypot(lastLocalPos.x - -6.3, lastLocalPos.y - -4.6) <= 2.4
      ) {
        if (phone.isOpen) phone.close();
        if (invModal.isOpen()) invModal.close();
        jukeboxModal.open(localInteriorId);
        input.releaseGameplayInputs();
        input.syncPointerLock(false);
        sfx.playPhoneBeep();
        input.refreshPointerOverUi();
        updateUiCursorAndCrosshair();
      } else if (
        layout.isBar &&
        isBarInterior(localInteriorId) &&
        layout.poolTableX != null &&
        layout.poolTableY != null &&
        layout.poolTableRadius != null &&
        Math.hypot(lastLocalPos.x - layout.poolTableX, lastLocalPos.y - layout.poolTableY) <= layout.poolTableRadius
      ) {
        if (phone.isOpen) phone.close();
        if (invModal.isOpen()) invModal.close();
        billiardsModal.openLoading();
        net.sendBilliards({ kind: "open", tableId: localInteriorId });
        input.releaseGameplayInputs();
        input.syncPointerLock(false);
        sfx.playPhoneBeep();
        input.refreshPointerOverUi();
        updateUiCursorAndCrosshair();
      } else if (
        layout.counterRadius > 0 &&
        Math.hypot(lastLocalPos.x - layout.counterX, lastLocalPos.y - layout.counterY) <= layout.counterRadius
      ) {
        if (phone.isOpen) phone.close();
        if (localInteriorId === "boutique") {
          wardrobe.open(localAppearance);
        } else if (
          localInteriorId === "concessionaria" ||
          localInteriorId === "armas" ||
          localInteriorId === "mercado"
        ) {
          shopModal.open(localInteriorId, buildShopState());
        }
        input.releaseGameplayInputs();
        sfx.playPhoneBeep();
        input.refreshPointerOverUi();
        updateUiCursorAndCrosshair();
      }
      return;
    }

    if (localAliveOnFoot) {
      let bestHouse: BuyableHouse | null = null;
      let bestHouseD = 3.8;
      for (const h of map.houses ?? []) {
        const d = Math.hypot(lastLocalPos.x - h.doorX, lastLocalPos.y - h.doorY);
        if (d <= bestHouseD) {
          bestHouseD = d;
          bestHouse = h;
        }
      }
      if (bestHouse) {
        const owner = lastProperties.ownedHouses[bestHouse.id];
        if (owner && owner === net.playerId) {
          sfx.playVehicleToggle();
          net.sendInterior("enter", bestHouse.id);
        } else if (owner) {
          hud.addToast(`🔒 ${bestHouse.name} já pertence a outro jogador.`, "#f9c80e");
        } else {
          if (phone.isOpen) phone.close();
          activeHouseOffer = bestHouse;
          shopModal.open("casa_compra", buildShopState());
          input.releaseGameplayInputs();
          sfx.playPhoneBeep();
          input.refreshPointerOverUi();
          updateUiCursorAndCrosshair();
        }
        return;
      }
    }

    if (localAliveOnFoot) {
      let bestNpc: MissionState["npcs"][number] | null = null;
      let bestNpcDist = 4.2;
      for (const npc of lastMission.npcs ?? []) {
        if (!npc.dialogue) continue;
        if (!npc.hasAvailableMission && !npc.isCurrentObjective) continue;
        const d = Math.hypot(lastLocalPos.x - npc.x, lastLocalPos.y - npc.y);
        if (d <= bestNpcDist) {
          bestNpcDist = d;
          bestNpc = npc;
        }
      }
      if (bestNpc) {
        if (phone.isOpen) phone.close();
        if (invModal.isOpen()) invModal.close();
        renderer.setDialogueCamera({
          px: lastLocalPos.x,
          py: lastLocalPos.y,
          nx: bestNpc.x,
          ny: bestNpc.y,
        });
        input.releaseGameplayInputs();
        sfx.playPhoneBeep();
        dialogueModal.open(bestNpc, {
          onAction: (npcId, action) => {
            sfx.playPhoneBeep();
            net.sendDialogue(npcId, action);
          },
          onClose: () => {
            renderer.setDialogueCamera(null);
            input.refreshPointerOverUi();
            updateUiCursorAndCrosshair();
          },
        });
        input.refreshPointerOverUi();
        updateUiCursorAndCrosshair();
        return;
      }
    }

    if (localAliveOnFoot) {
      let bestPlotId: string | null = null;
      let bestPlotDist = 2.8;
      for (const field of map.farmFields ?? []) {
        if (Math.hypot(field.x - lastLocalPos.x, field.y - lastLocalPos.y) > 22) continue;
        for (const spot of field.plots) {
          const d = Math.hypot(lastLocalPos.x - spot.x, lastLocalPos.y - spot.y);
          if (d <= bestPlotDist) {
            bestPlotDist = d;
            bestPlotId = spot.id;
          }
        }
      }
      if (bestPlotId) {
        sfx.playPhoneBeep();
        net.sendFarm("interact_plot", bestPlotId);
        return;
      }
    }

    let best: (typeof servicePoints)[number] | null = null;
    let bestD = Infinity;
    for (const sp of servicePoints) {
      const d = Math.hypot(lastLocalPos.x - sp.x, lastLocalPos.y - sp.y);
      if (d <= sp.radius && d < bestD) {
        bestD = d;
        best = sp;
      }
    }
    if (!best) return;

    if (best.id === "boutique") {
      if (!localAliveOnFoot) return;
      sfx.playVehicleToggle();
      net.sendInterior("enter", "boutique");
    } else if (best.id === "oficina") {
      const targetVeh = findOficinaTargetVehicle();
      const localEnt = localEntityId != null ? lastEntities.find((e) => e.id === localEntityId) : undefined;
      if (!targetVeh?.vehicle || !localEnt?.character) {
        hud.addToast("🔧 Seu Raimundo: estacione ou dirija um veículo inteiro até a porta da oficina!", "#f9c80e");
        return;
      }
      if (phone.isOpen) phone.close();
      tuningVehicleId = targetVeh.id;
      sfx.unlock();
      sfx.playGarageDoor();
      tuningModal.open({
        vehicleId: targetVeh.id,
        money: localEnt.character.money,
        v: targetVeh.vehicle,
      });
      input.releaseGameplayInputs();
      input.refreshPointerOverUi();
      updateUiCursorAndCrosshair();
    } else if (best.id === "posto_gasolina") {
      if (!localAliveOnFoot) {
        hud.addToast("⛽ Desça do veículo (F) para abastecer na bomba!", "#facc15");
        return;
      }
      sfx.playCash();
      net.sendRefuel();
    } else if (best.id === "bar" && best.interiorId) {
      if (!localAliveOnFoot) {
        hud.addToast("Desça do veículo (F) para entrar no bar!", "#facc15");
        return;
      }
      sfx.playVehicleToggle();
      net.sendInterior("enter", best.interiorId);
    } else if (best.id === "armas" || best.id === "concessionaria" || best.id === "mercado_agricola") {
      if (!localAliveOnFoot) {
        hud.addToast("Desça do veículo (F) para entrar na loja!", "#facc15");
        return;
      }
      sfx.playVehicleToggle();
      net.sendInterior("enter", best.id === "mercado_agricola" ? "mercado" : best.id);
    } else if (best.id === "contato_ilicito") {
      if (phone.isOpen) phone.close();
      shopModal.open("ilicito", buildShopState());
      input.releaseGameplayInputs();
      sfx.playPhoneBeep();
      input.refreshPointerOverUi();
      updateUiCursorAndCrosshair();
    } else if (best.id === "lab_clandestino") {
      sfx.playPhoneBeep();
      net.sendFarm("process_illicit");
    } else if (best.id === "comida_feira" || best.id === "comida_orla") {
      sfx.playCash();
      net.sendShop("comida", best.id === "comida_feira" ? "pastel" : "coco");
    }
  };

  const phone = new PhoneUI(phoneRoot, map, content, {
    onOpenMap: () => openMap(),
    onSetWaypoint: (wp) => syncWaypoint(wp, false),
    onPhoneAction: (action, param) => net.sendPhone(action, param),
    onChangeSeed: (nextSeed) => net.sendChangeSeed(nextSeed),
    onToggleMute: () => {
      const next = !sfx.isMuted();
      sfx.setMuted(next);
      radio.setMuted(next);
      billiardsModal.setMuted(next);
      return next;
    },
    isMuted: () => sfx.isMuted(),
    getRadioVolume: () => radio.getVolume(),
    onSetRadioVolume: (vol) => radio.setVolume(vol),
    getEngineVolume: () => sfx.getEngineVolume(),
    onSetEngineVolume: (vol) => {
      sfx.setEngineVolume(vol);
      activeGameSettings.engineVolume = vol;
      writeSavedGameSettings(activeGameSettings);
    },
    getJukeboxVolume: () => jukeboxModal.getMasterVolume(),
    onSetJukeboxVolume: (vol) => {
      jukeboxModal.setMasterVolume(vol);
      activeGameSettings.jukeboxVolume = vol;
      writeSavedGameSettings(activeGameSettings);
    },
    getGameSettings: (): GameSettings => ({ ...activeGameSettings }),
    onChangeGameSettings: (settings) => {
      activeGameSettings = { ...activeGameSettings, ...settings };
      writeSavedGameSettings(activeGameSettings);
      renderer.applyGameSettings(activeGameSettings);
      syncMenuCamBtn();
      if (!renderer.isThirdPerson) input.syncPointerLock(false);
    },
    onBeep: () => {
      sfx.unlock();
      sfx.playPhoneBeep();
    },
    onLoadLocalMusic: (files) => radio.addLocalFiles(files),
    getMusicTrackCount: () => radio.getTrackCount(),
    onRefreshMusicFolder: () => radio.refreshFolderTracks(true),
    onNextRadioTrack: () => radio.nextTrack()?.subtitle ?? null,
    getCustomTextureCount: () => texturePack.getActiveCount(),
    onRefreshTextures: () => texturePack.refresh(),
    getCustomSoundCount: () => sfx.getCustomSoundCount(),
    onRefreshSounds: async () => (await sfx.loadCustomSounds()).count,
    getAmbienceVolume: () => sfx.sectorAmbience.getVolume(),
    onSetAmbienceVolume: (vol) => sfx.sectorAmbience.setVolume(vol),
    getAmbienceSectorCount: () => sfx.sectorAmbience.getSectorCount(),
    onRefreshAmbience: async () => (await sfx.sectorAmbience.refresh()).sectorCount,
    onClearAutosave: () => {
      autosaveDisabled = true;
      clearAutosave();
    },
    getSteamStatus: () => currentSteamStatus,
    onSteamRefresh: async () => {
      const st = await fetchSteamStatus();
      renderSteamMenu(st);
      return st;
    },
    onSteamHost: async () => {
      const st = await hostSteamLobby({
        visibility: "public",
        hostName: nameInput.value.trim() || currentSteamStatus?.steamName || undefined,
      });
      renderSteamMenu(st);
      return st;
    },
    onSteamJoin: async (code) => {
      const st = await joinSteamLobby(code);
      renderSteamMenu(st);
      reconnectGameSession();
      return st;
    },
    onSteamLeave: async () => {
      const wasClient = currentSteamStatus?.mode === "steam_client";
      const st = await leaveSteamLobby();
      renderSteamMenu(st);
      if (wasClient) reconnectGameSession();
      return st;
    },
    onSteamInvite: async () => {
      await openSteamInvite();
    },
  });

  const builderRoot = document.getElementById("builder-root")!;
  const builder = new BuilderUI(builderRoot, {
    onClear: () => net.sendSandboxClear(),
    onLoadMap: (items) => net.sendSandboxLoad(items),
    getEntities: () => lastEntities,
    getSeed: () => seed,
    onNotify: (text, color) => hud.addToast(text, color),
  });

  const findNearestSandboxEntity = (wx: number, wy: number): NetEntity | null => {
    let best: NetEntity | null = null;
    let bestD2 = 3.2 * 3.2;
    for (const ent of lastEntities) {
      const isSandboxProp = ent.kind === "prop" && !!ent.tags.sandboxKind;
      const isVeh = ent.kind === "vehicle";
      if (!isSandboxProp && !isVeh) continue;
      const dx = ent.t.x - wx;
      const dy = ent.t.y - wy;
      const d2 = dx * dx + dy * dy;
      if (d2 < bestD2) {
        bestD2 = d2;
        best = ent;
      }
    }
    return best;
  };

  const input = new InputController(
    canvas,
    crosshairEl,
    chatInputEl,
    (text) => net.sendChat(text),
    () => {
      sfx.unlock();
      radio.unlock();
    },
    {
      onTogglePhone: () => togglePhone(),
      onToggleMap: () => toggleMap(),
      onInteractShop: () => interactNearestService(),
      onVehicleForkKey: (dir) => {
        const driven = getDrivenVehicle();
        if (!driven || driven.def.model !== "empilhadeira") return false;
        net.sendVehicleAction(dir === "up" ? "fork_up" : "fork_down");
        return true;
      },
      onCycleRadio: () => {
        sfx.unlock();
        radio.unlock();
        radio.setInVehicle(true);
        radio.cycleStation();
      },
      onNextRadioTrack: () => {
        sfx.unlock();
        radio.unlock();
        radio.setInVehicle(true);
        const next = radio.nextTrack();
        if (!next) {
          void radio.refreshFolderTracks(true).then((count) => {
            if (count > 0) radio.nextTrack();
            else hud.addToast("Pasta musicas/ vazia! Coloque arquivos .mp3 em musicas/");
          });
        }
      },
      onToggleQuickChat: () => {
        if (wardrobe.isOpen || shopModal.isOpen || tuningModal.isOpen || fullMap.isOpen) return;
        quickChat.toggle();
      },
      onQuickChatDigit: (idx) => quickChat.sendIndex(idx),
      onQuickPing: () => {
        const pt = renderer.screenToWorldPoint(input.mouseNdc.x, input.mouseNdc.y) ?? lastLocalPos;
        net.sendPing(pt.x, pt.y, locate(map, pt.x, pt.y));
      },
      onToggleBuilder: () => {
        if (wardrobe.isOpen || shopModal.isOpen || tuningModal.isOpen || fullMap.isOpen || invModal.isOpen()) return;
        const opened = builder.toggle();
        sfx.unlock();
        sfx.playPhoneBeep();
        if (opened) hud.addToast("🛠️ Modo Construtor Sandbox ativado (B para sair)", "#facc15");
      },
      isBuilderOpen: () => builder.isOpen,
      onBuilderClick: (button) => {
        const pt = renderer.screenToWorldPoint(input.mouseNdc.x, input.mouseNdc.y);
        if (!pt) return;
        sfx.unlock();
        if (button === 2 || builder.removeMode) {
          const target = findNearestSandboxEntity(pt.x, pt.y);
          if (target) {
            net.sendSandboxRemove(target.id);
            sfx.playPhoneBeep();
          }
        } else if (button === 0) {
          net.sendSandboxPlace(builder.selectedId, pt.x, pt.y, builder.rotation);
          sfx.playVehicleToggle();
        }
      },
      onBuilderRotate: (deltaRad) => builder.rotateBy(deltaRad),
      onBuilderToggleRemove: () => builder.toggleRemoveMode(),
      onEscape: () => {
        if (billiardsModal.isOpen) {
          const handled = billiardsModal.handleEscape();
          input.refreshPointerOverUi();
          updateUiCursorAndCrosshair();
          return handled;
        }
        if (jukeboxModal.isOpen) {
          jukeboxModal.close();
          input.refreshPointerOverUi();
          updateUiCursorAndCrosshair();
          return true;
        }
        if (builder.isOpen) {
          builder.setOpen(false);
          input.refreshPointerOverUi();
          updateUiCursorAndCrosshair();
          return true;
        }
        if (invModal.isOpen()) {
          invModal.close();
          input.refreshPointerOverUi();
          updateUiCursorAndCrosshair();
          return true;
        }
        if (wardrobe.isOpen) {
          wardrobe.close();
          input.refreshPointerOverUi();
          updateUiCursorAndCrosshair();
          return true;
        }
        if (shopModal.isOpen) {
          shopModal.close();
          input.refreshPointerOverUi();
          updateUiCursorAndCrosshair();
          return true;
        }
        if (tuningModal.isOpen) {
          tuningModal.close();
          input.refreshPointerOverUi();
          updateUiCursorAndCrosshair();
          return true;
        }
        if (dialogueModal.isOpen) {
          dialogueModal.handleKey("Escape");
          input.refreshPointerOverUi();
          updateUiCursorAndCrosshair();
          return true;
        }
        if (quickChat.isOpen) {
          quickChat.close();
          input.refreshPointerOverUi();
          updateUiCursorAndCrosshair();
          return true;
        }
        if (fullMap.isOpen) {
          fullMap.close();
          input.refreshPointerOverUi();
          updateUiCursorAndCrosshair();
          return true;
        }
        if (phone.isOpen) {
          phone.close();
          input.refreshPointerOverUi();
          updateUiCursorAndCrosshair();
          return true;
        }
        return false;
      },
      isMapOpen: () => fullMap.isOpen,
      isWardrobeOpen: () => wardrobe.isOpen,
      isShopOpen: () => shopModal.isOpen || tuningModal.isOpen,
      isQuickChatOpen: () => quickChat.isOpen,
      isDialogueOpen: () => dialogueModal.isOpen,
      isBilliardsOpen: () => billiardsModal.isOpen,
      onDialogueKey: (code) => dialogueModal.handleKey(code),
      onUiHoverChange: () => updateUiCursorAndCrosshair(),
      isThirdPerson: () => renderer.isThirdPerson,
      getThirdPersonSensitivity: () => activeGameSettings.tpsSensitivity ?? 1,
      onThirdPersonLook: (dx, dy) => renderer.addThirdPersonLook(dx, dy),
      isAnyUiOpen: () =>
        phone.isOpen ||
        fullMap.isOpen ||
        wardrobe.isOpen ||
        shopModal.isOpen ||
        tuningModal.isOpen ||
        invModal.isOpen() ||
        dialogueModal.isOpen ||
        billiardsModal.isOpen ||
        jukeboxModal.isOpen ||
        quickChat.isOpen ||
        builder.isOpen,
      onToggleCameraMode: () => {
        if (wasInVehicle) {
          const fp = renderer.toggleVehicleFirstPerson();
          input.syncPointerLock(renderer.isThirdPerson);
          sfx.playPhoneBeep();
          hud.addToast(
            fp
              ? "🏎️ Câmera 1ª Pessoa (Cockpit) — mova o mouse para olhar"
              : "🎥 Câmera Exterior restaurada",
            "#60a5fa",
          );
          updateUiCursorAndCrosshair();
          return;
        }
        const nextMode = activeGameSettings.cameraMode === "tps" ? "topdown" : "tps";
        activeGameSettings = { ...activeGameSettings, cameraMode: nextMode };
        writeSavedGameSettings(activeGameSettings);
        renderer.applyGameSettings(activeGameSettings);
        phone.syncGameSettings(activeGameSettings);
        syncMenuCamBtn();
        input.syncPointerLock(false);
        sfx.playPhoneBeep();
        hud.addToast(
          nextMode === "tps"
            ? "🎥 Câmera 3ª Pessoa ativada (clique na tela para girar)"
            : "🎥 Câmera Clássica HD-2D ativada",
          "#60a5fa",
        );
        updateUiCursorAndCrosshair();
      },
    },
  );

  const onPhoneBtnClick = (e: MouseEvent) => {
    e.stopPropagation();
    phoneBtn.blur();
    sfx.unlock();
    togglePhone();
  };
  const stopBtnEvent = (e: Event) => e.stopPropagation();
  const onPhoneTransitionEnd = () => {
    input.refreshPointerOverUi();
    updateUiCursorAndCrosshair();
  };
  phoneBtn.addEventListener("click", onPhoneBtnClick);
  phoneBtn.addEventListener("mousedown", stopBtnEvent);
  phoneBtn.addEventListener("wheel", stopBtnEvent, { passive: true });
  phoneRoot.addEventListener("transitionend", onPhoneTransitionEnd);

  const onGlobalKeyDown = (ev: KeyboardEvent) => {
    if (ev.code === "KeyI" && !ev.repeat) {
      if (input.chatting || wardrobe.isOpen || shopModal.isOpen || tuningModal.isOpen || dialogueModal.isOpen || billiardsModal.isOpen || jukeboxModal.isOpen || fullMap.isOpen) return;
      if (invModal.isOpen()) {
        invModal.close();
      } else if (localEntityId != null) {
        sfx.unlock();
        sfx.playPhoneBeep();
        invModal.open(buildInvState());
        renderer.setInventoryInspectMode(true);
      }
      input.refreshPointerOverUi();
      updateUiCursorAndCrosshair();
    }
  };
  window.addEventListener("keydown", onGlobalKeyDown);

  let wasInVehicle = false;
  let prevPhoneOpen = false;
  let prevMapOpen = false;
  let prevWardrobeOpen = false;
  let prevShopOpen = false;
  let prevTuningOpen = false;
  let prevInvOpen = false;
  let prevDialogueOpen = false;
  let prevBilliardsOpen = false;
  let prevAnyUiOpen = false;
  let lastTickSent = 0;
  let lastProfileSave = 0;
  let lastTime = performance.now();
  let fps = 60;

  let running = true;
  let lastEventSnapTick = -1;

  const persistNow = (useBeacon = false) => {
    if (autosaveDisabled || !latestLocalEnt?.character) return;
    const c = latestLocalEnt.character;
    const myId = net.playerId;
    const ownedHouses =
      hasPropertiesSnap && myId
        ? Object.entries(lastProperties.ownedHouses)
            .filter(([, ownerId]) => ownerId === myId)
            .map(([hid]) => hid)
        : undefined;
    const ownedVehicles =
      hasPropertiesSnap && myId ? (lastProperties.ownedVehicles[myId] ?? []) : undefined;
    saveProfile(
      {
        money: c.money,
        armor: c.armor ?? 0,
        hp: latestLocalEnt.health?.dead ? 100 : (latestLocalEnt.health?.hp ?? 100),
        weapons: c.weapons.map((w) => w.defId),
        weaponIdx: c.current,
        bagId: c.bag ?? "none",
        inventory: (c.inventory ?? []).map((it) => ({
          itemId: it.id,
          qty: it.qty,
          ...(it.ammo != null ? { ammo: it.ammo } : {}),
        })),
        pos:
          !latestLocalEnt.health?.dead && !c.interiorId
            ? { x: latestLocalEnt.t.x, y: latestLocalEnt.t.y, rot: latestLocalEnt.t.rot, seed }
            : undefined,
        ...(ownedHouses !== undefined ? { ownedHouses } : {}),
        ...(ownedVehicles !== undefined ? { ownedVehicles } : {}),
      },
      { useBeacon },
    );
  };
  const onPageExit = () => persistNow(true);
  window.addEventListener("beforeunload", onPageExit);
  window.addEventListener("pagehide", onPageExit);

  updateUiCursorAndCrosshair();

  const frame = (now: number) => {
    if (!running) return;
    requestAnimationFrame(frame);
    const dt = Math.min(0.1, (now - lastTime) / 1000);
    lastTime = now;
    if (dt > 0) fps = fps * 0.9 + (1 / dt) * 0.1;

    if (
      phone.isOpen !== prevPhoneOpen ||
      fullMap.isOpen !== prevMapOpen ||
      wardrobe.isOpen !== prevWardrobeOpen ||
      shopModal.isOpen !== prevShopOpen ||
      tuningModal.isOpen !== prevTuningOpen ||
      invModal.isOpen() !== prevInvOpen ||
      dialogueModal.isOpen !== prevDialogueOpen ||
      billiardsModal.isOpen !== prevBilliardsOpen
    ) {
      prevPhoneOpen = phone.isOpen;
      prevMapOpen = fullMap.isOpen;
      prevWardrobeOpen = wardrobe.isOpen;
      prevShopOpen = shopModal.isOpen;
      prevTuningOpen = tuningModal.isOpen;
      prevInvOpen = invModal.isOpen();
      prevDialogueOpen = dialogueModal.isOpen;
      prevBilliardsOpen = billiardsModal.isOpen;
      if (fullMap.isOpen || wardrobe.isOpen || shopModal.isOpen || tuningModal.isOpen || invModal.isOpen() || dialogueModal.isOpen || billiardsModal.isOpen) {
        input.releaseGameplayInputs();
      }
      input.refreshPointerOverUi();
    }
    const anyUiNow =
      phone.isOpen ||
      fullMap.isOpen ||
      wardrobe.isOpen ||
      shopModal.isOpen ||
      tuningModal.isOpen ||
      invModal.isOpen() ||
      dialogueModal.isOpen ||
      billiardsModal.isOpen ||
      quickChat.isOpen ||
      builder.isOpen;
    if (anyUiNow !== prevAnyUiOpen) {
      prevAnyUiOpen = anyUiNow;
      if (anyUiNow) input.syncPointerLock(false);
    }
    updateUiCursorAndCrosshair();

    // Limpa pings expirados (>25s)
    for (let i = coopPings.length - 1; i >= 0; i--) {
      if (now >= coopPings[i].expiresAt) coopPings.splice(i, 1);
    }

    const snap = net.latestSnapshot;
    const entities = net.getInterpolatedEntities(now);
    lastEntities = entities;

    if (builder.isOpen && !input.pointerOverUi && !input.chatting) {
      const pt = renderer.screenToWorldPoint(input.mouseNdc.x, input.mouseNdc.y);
      if (pt) {
        renderer.setBuildPreview({
          itemId: builder.selectedId,
          x: pt.x,
          y: pt.y,
          rot: builder.rotation,
          removeMode: builder.removeMode,
        });
      } else {
        renderer.setBuildPreview(null);
      }
    } else {
      renderer.setBuildPreview(null);
    }

    if (snap) {
      lastMission = snap.mission;
      if (snap.properties) {
        lastProperties = snap.properties;
        hasPropertiesSnap = true;
      }
      const weather = snap.weather;
      const rainAudioIntensity =
        weather && (weather.kind === "rain" || weather.kind === "storm")
          ? weather.intensity
          : 0;
      sfx.setRain(rainAudioIntensity);

      const me = snap.players.find((p) => p.id === net.playerId);
      localEntityId = me?.entityId ?? null;
      const localInterp = localEntityId != null ? entities.find((e) => e.id === localEntityId) : undefined;
      let activeVeh: { ent: NonNullable<typeof localInterp>; def: ReturnType<typeof content.vehicle> } | null = null;
      if (localInterp) {
        latestLocalEnt = localInterp;
        lastLocalPos = { x: localInterp.t.x, y: localInterp.t.y };
        localAlive = !localInterp.health?.dead;
        localAliveOnFoot = localAlive && localInterp.character?.vehicleId == null;
        localInteriorId = localInterp.character?.interiorId ?? null;
        if (localInterp.character?.appearance) localAppearance = localInterp.character.appearance;

        if (now - lastProfileSave > 2000) {
          lastProfileSave = now;
          persistNow(false);
        }

        const inVeh = localInterp.character?.vehicleId != null;
        if (inVeh !== wasInVehicle) {
          wasInVehicle = inVeh;
          if (!inVeh && renderer.isVehicleFirstPerson) {
            renderer.setVehicleFirstPerson(false);
            input.syncPointerLock(renderer.isThirdPerson);
            updateUiCursorAndCrosshair();
          }
          sfx.playVehicleToggle();
          radio.unlock();
          radio.setInVehicle(true);
          if (inVeh) {
            const st = radio.getCurrentStation();
            if (!st.isOff) hud.showRadioBanner(st.name, st.subtitle);
          }
        }
        const veh = inVeh ? entities.find((e) => e.id === localInterp.character?.vehicleId) : undefined;
        if (veh?.vehicle) {
          const def = content.vehicle(veh.vehicle.defId);
          activeVeh = { ent: veh, def };
          const maxGears = getVehicleMaxGears(def);
          const { gear, rpmRatio } = computeGear(veh.vehicle.speed, def.maxSpeed, maxGears);
          const engineOn = !veh.vehicle.wrecked && (veh.vehicle.fuel ?? 100) > 0;
          sfx.setEngine(engineOn, {
            speed: veh.vehicle.speed,
            maxSpeed: def.maxSpeed,
            kind: def.kind,
            model: def.model,
            defId: def.id,
            gear,
            rpmRatio,
            boosting: !!veh.vehicle.boosting,
            spatialAttenuation: 1.0,
          });
          radio.setSpatialFactor(1.0);
        } else {
          // Quando fora do carro: procura o veículo ligado ou mais próximo para atenuar o som conforme a distância
          let closestVehDist = Infinity;
          let closestVeh: (typeof entities)[number] | undefined;
          for (const e of entities) {
            if (e.vehicle && !e.vehicle.wrecked) {
              const d = Math.hypot(e.t.x - lastLocalPos.x, e.t.y - lastLocalPos.y);
              if (d < closestVehDist) {
                closestVehDist = d;
                closestVeh = e;
              }
            }
          }

          if (closestVeh?.vehicle && closestVehDist <= 45) {
            const def = content.vehicle(closestVeh.vehicle.defId);
            const maxGears = getVehicleMaxGears(def);
            const { gear, rpmRatio } = computeGear(closestVeh.vehicle.speed, def.maxSpeed, maxGears);
            const engineOn = (closestVeh.vehicle.fuel ?? 100) > 0;
            // Atenuação quadrática por distância (0 a 40 metros)
            const spatial = Math.max(0, 1 - closestVehDist / 40);
            const spatialAtt = spatial * spatial;
            sfx.setEngine(engineOn && spatialAtt > 0.01, {
              speed: closestVeh.vehicle.speed,
              maxSpeed: def.maxSpeed,
              kind: def.kind,
              model: def.model,
              defId: def.id,
              gear,
              rpmRatio,
              boosting: !!closestVeh.vehicle.boosting,
              spatialAttenuation: spatialAtt,
            });
            radio.setSpatialFactor(spatialAtt);
          } else {
            sfx.setEngine(false);
            // Se o rádio estiver ligado mas sem carro por perto (ou a pé sem veículo)
            radio.setSpatialFactor(closestVehDist <= 45 ? Math.max(0, 1 - closestVehDist / 40) : 0.25);
          }
        }
      }

      if (snap.tick !== lastEventSnapTick) {
        lastEventSnapTick = snap.tick;
        for (const ev of snap.events) {
          switch (ev.type) {
            case "shot": {
              const d = Math.hypot(ev.x0 - lastLocalPos.x, ev.y0 - lastLocalPos.y);
              const dEnd = Math.hypot(ev.x1 - lastLocalPos.x, ev.y1 - lastLocalPos.y);
              if (Math.min(d, dEnd) <= 72) {
                const muzzle = renderer.getCharacterMuzzleWorldPos(ev.shooterId);
                renderer.effects.addShot(
                  muzzle ? muzzle.x : ev.x0,
                  muzzle ? muzzle.z : ev.y0,
                  ev.x1,
                  ev.y1,
                  ev.color,
                  muzzle ? muzzle.y : ev.h0,
                  ev.h1,
                );
                renderer.triggerShotRecoil(ev.shooterId);
              }
              sfx.playShot(ev.weaponId, d);
              if (ev.shooterId === localEntityId) renderer.addShake(0.18);
              break;
            }
            case "slash": {
              const d = Math.hypot(ev.x - lastLocalPos.x, ev.y - lastLocalPos.y);
              if (d <= 68) {
                renderer.effects.addSlash(ev.x, ev.y, ev.angle);
                renderer.triggerShotRecoil(ev.shooterId, true);
              }
              if (ev.shooterId === localEntityId) renderer.addShake(0.12);
              break;
            }
            case "molotov": {
              const d = Math.hypot(ev.x1 - lastLocalPos.x, ev.y1 - lastLocalPos.y);
              if (d <= 78) renderer.effects.addMolotov(ev.x0, ev.y0, ev.x1, ev.y1, ev.radius, ev.duration, ev.h0, ev.h1);
              sfx.playMolotov(d);
              break;
            }
            case "impact": {
              const d = Math.hypot(ev.x - lastLocalPos.x, ev.y - lastLocalPos.y);
              if (d <= 68) renderer.effects.addImpact(ev.x, ev.y, ev.blood, !!ev.metal, ev.h);
              sfx.playImpact(d, ev.blood, !!ev.metal);
              break;
            }
            case "explosion": {
              const d = Math.hypot(ev.x - lastLocalPos.x, ev.y - lastLocalPos.y);
              if (d <= 85) {
                renderer.effects.addExplosion(ev.x, ev.y, ev.radius, ev.h);
                renderer.addShake(Math.max(0.25, 1.5 - d * 0.03));
              }
              sfx.playExplosion(d);
              break;
            }
            case "crash": {
              const d = Math.hypot(ev.x - lastLocalPos.x, ev.y - lastLocalPos.y);
              sfx.playCrash(d, ev.force);
              if (d < 5) renderer.addShake(Math.min(0.8, ev.force * 0.05));
              break;
            }
            case "horn": {
              const d = Math.hypot(ev.x - lastLocalPos.x, ev.y - lastLocalPos.y);
              sfx.playHorn(d, ev.pitch ?? 1);
              break;
            }
            case "propBreak": {
              renderer.hideTrashProp(ev.propId);
              const d = Math.hypot(ev.x - lastLocalPos.x, ev.y - lastLocalPos.y);
              if (d <= 68) renderer.effects.addPropBreak(ev.kind, ev.x, ev.y, ev.vx, ev.vy);
              sfx.playPropSmash(d, ev.kind === "hidrante");
              break;
            }
            case "mapPing": {
              coopPings.push({
                x: ev.x,
                y: ev.y,
                color: ev.color,
                label: ev.label,
                from: ev.from,
                expiresAt: now + 25_000,
              });
              while (coopPings.length > 6) coopPings.shift();
              sfx.playPing();
              break;
            }
            case "kill":
              hud.addKill(ev.killer, ev.victim, ev.weapon);
              break;
            case "toast":
              hud.addToast(ev.text, ev.color, ev.big);
              if (ev.big) {
                if (ev.text.includes("CUMPRIDA")) sfx.playMission("win");
                else if (ev.text.includes("FALHOU")) sfx.playMission("fail");
                else sfx.playMission("start");
              }
              break;
            case "chat":
              hud.addChat(ev.from, ev.text, ev.color);
              break;
          }
        }
      }

      const minSendGap = input.hasUrgentChange() ? 16 : 1000 / net.tickRate;
      if (now - lastTickSent >= minSendGap) {
        lastTickSent = now;
        const aimRes = renderer.screenToWorldAim3D(
          input.mouseNdc.x,
          input.mouseNdc.y,
          lastLocalPos.x,
          lastLocalPos.y,
          localInterp?.character?.airY ?? 0,
          localEntityId,
          localInterp?.character?.vehicleId ?? null,
          entities,
        );
        net.sendInput(
          input.pollInput(aimRes.aim, {
            tpsOnFoot: renderer.isThirdPerson && localAliveOnFoot,
            camHeading: renderer.cameraHeading,
            aimPitch: aimRes.aimPitch,
          }),
        );
      }

      const activeJob = snap.job ?? null;
      const farmPlots = snap.farmPlots ?? [];
      renderer.setCooperativePings(coopPings);
      if (billiardsModal.isOpen && (!localInteriorId || !isBarInterior(localInteriorId) || !localAlive)) {
        billiardsModal.closeLocally();
      }
      if (jukeboxModal.isOpen && (!localInteriorId || !isBarInterior(localInteriorId) || !localAlive)) {
        jukeboxModal.close();
      }
      jukeboxModal.updateSpatialVolume(localInteriorId, lastLocalPos.x, lastLocalPos.y);
      const { thunderTriggered, localSkid, sirenSound, garageDoorTriggered, localJumped, localLandIntensity } =
        billiardsModal.isOpen
          ? {
              thunderTriggered: false,
              localSkid: 0,
              sirenSound: { active: false, dist: 999 },
              garageDoorTriggered: false,
              localJumped: false,
              localLandIntensity: 0,
            }
          : renderer.render(
              dt,
              entities,
              localEntityId,
              snap.mission,
              snap.time,
              weather,
              activeJob,
              farmPlots,
            );
      if (localJumped) sfx.playJump();
      if (localLandIntensity > 0) sfx.playLand(localLandIntensity);
      if (thunderTriggered) sfx.playThunder();
      if (garageDoorTriggered) sfx.playGarageDoor();
      sfx.setSkid(localSkid);
      sfx.setSiren(sirenSound.active, sirenSound.dist);

      hud.update(
        entities,
        localEntityId,
        snap.players,
        snap.mission,
        input.scoreboardOpen,
        fps,
        renderer,
        snap.time,
        weather,
        waypoint,
        coopPings,
        activeJob,
        farmPlots,
        lastProperties,
        net.playerId,
      );

      if (shopModal.isOpen) {
        shopModal.refresh(buildShopState());
      }
      if (tuningModal.isOpen) {
        const tState = buildTuningState();
        if (tState) tuningModal.refresh(tState);
        else tuningModal.close();
      }
      if (invModal.isOpen()) {
        invModal.update(buildInvState());
      }

      const day = computeDayState(snap.time, weather);
      const sectorCandidates = getAmbientSectorCandidates(
        map,
        lastLocalPos.x,
        lastLocalPos.y,
        localInteriorId,
        day.nightFactor,
      );
      const inBar = !!localInteriorId && isBarInterior(localInteriorId);
      const radioOn = !radio.getCurrentStation().isOff;
      const ambDuck = inBar ? 0 : radioOn ? 0.28 : activeVeh && activeVeh.def.kind === "car" ? 0.72 : 1.0;
      sfx.setAmbience(
        inBar ? 0 : computeSeaProximity(map, lastLocalPos.x, lastLocalPos.y),
        inBar ? 0 : day.nightFactor,
        dt,
        inBar ? [] : sectorCandidates,
        ambDuck,
      );
      document.body.classList.toggle("phone-open", phone.isOpen);
      document.body.classList.toggle("in-vehicle", !!activeVeh);
      speedometer.update(
        dt,
        activeVeh
          ? {
              def: activeVeh.def,
              speed: activeVeh.ent.vehicle!.speed,
              hpRatio: activeVeh.ent.health ? activeVeh.ent.health.hp / activeVeh.ent.health.max : 1,
              burning: activeVeh.ent.vehicle!.burning > 0,
              wrecked: activeVeh.ent.vehicle!.wrecked,
              handbrake: input.isHandbrakeDown(),
              fuel: activeVeh.ent.vehicle!.fuel,
              nitro: activeVeh.ent.vehicle!.nitro,
              nitroCharge: activeVeh.ent.vehicle!.nitroCharge,
              boosting: activeVeh.ent.vehicle!.boosting,
              flatTires: activeVeh.ent.vehicle!.flatTires,
            }
          : null,
        day.nightFactor,
      );
      const localMoney = localInterp?.character?.money ?? me?.money ?? 0;
      phone.update(day.clockText, weather, snap.players, snap.mission, localMoney, activeJob);
      fullMap.render(entities, localEntityId, snap.players, snap.mission, coopPings, activeJob, lastProperties, net.playerId);
    }
  };

  requestAnimationFrame(frame);
  return () => {
    persistNow(false);
    window.removeEventListener("beforeunload", onPageExit);
    window.removeEventListener("pagehide", onPageExit);
    running = false;
    phoneBtn.removeEventListener("click", onPhoneBtnClick);
    phoneBtn.removeEventListener("mousedown", stopBtnEvent);
    phoneBtn.removeEventListener("wheel", stopBtnEvent);
    phoneRoot.removeEventListener("transitionend", onPhoneTransitionEnd);
    phoneBtn.classList.remove("active");
    phone.close();
    fullMap.close();
    wardrobe.close();
    wardrobe.dispose();
    shopModal.close();
    tuningModal.close();
    dialogueModal.close(false);
    net.setBilliardsHandler(null);
    billiardsModal.closeLocally();
    renderer.setDialogueCamera(null);
    renderer.setTuningStudio(null);
    invModal.close();
    window.removeEventListener("keydown", onGlobalKeyDown);
    quickChat.close();
    radio.dispose();
    sfx.setSkid(0);
    sfx.setSiren(false, 999);
    sfx.setAmbience(0, 0);
    speedometer.hide();
    crosshairEl.classList.remove("hidden");
    document.body.classList.remove("ui-cursor", "in-vehicle", "phone-open", "tuning-open");
    input.dispose();
    renderer.dispose();
    syncMenuCamBtn();
  };
}
