import type { CharacterAppearance } from "../content/appearance";
import type { SandboxSavedEntry } from "../content/sandbox";
import type { BilliardsClientAction, BilliardsServerPacket } from "../billiards/types";
import type { AiComp, CharacterComp, Health, InputAction, Transform, VehicleComp, Velocity } from "../ecs/components";

export const PROTOCOL_VERSION = 1;
export const TICK_RATE = 30;
export const DEFAULT_PORT = 3000;
export const MAX_PLAYERS = 4;
export const PLAYER_COLORS = ["#f9c80e", "#2ecc71", "#3498db", "#e74c3c"]; // amarelo, verde, azul, vermelho

// ------------------------------------------------------------ Cliente -> Servidor
export interface InputMsg {
  t: "input";
  seq: number;
  up: boolean; down: boolean; left: boolean; right: boolean;
  moveX?: number; moveY?: number;
  fire: boolean; handbrake: boolean; run?: boolean; aiming?: boolean; horn?: boolean;
  aim: number;
  aimPitch?: number;
  actions: InputAction[];
}

export interface JoinProfile {
  hasSave?: boolean;
  money?: number;
  weapons?: string[];
  armor?: number;
  hp?: number;
  bagId?: string;
  inventory?: { itemId: string; qty: number; ammo?: number }[];
  weaponIdx?: number;
  pos?: { x: number; y: number; rot: number; seed: number };
  ownedHouses?: string[];
  ownedVehicles?: string[];
}

export type ShopKind = "oficina" | "armas" | "comida" | "mercado" | "ilicito" | "concessionaria";

export type ClientMsg =
  | { t: "join"; name: string; version: number; appearance?: CharacterAppearance; requestedSeed?: number; profile?: JoinProfile }
  | { t: "appearance"; appearance: CharacterAppearance }
  | InputMsg
  | { t: "chat"; text: string }
  | {
      t: "phone";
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
        | "cheat_ally";
      param?: string;
    }
  | { t: "shop"; shop: ShopKind; item: string; color?: string }
  | { t: "inv"; action: "use" | "drop" | "to_trunk" | "from_trunk" | "equip_weapon" | "store_weapon"; index: number; vehicleId?: number }
  | { t: "ping"; x: number; y: number; label?: string }
  | { t: "change_seed"; seed: number }
  | { t: "sandbox_place"; itemId: string; x: number; y: number; rot: number }
  | { t: "sandbox_remove"; entityId: number }
  | { t: "sandbox_clear" }
  | { t: "sandbox_load"; items: SandboxSavedEntry[] }
  | { t: "dialogue"; npcId: string; action: "accept" | "continue" | "decline" }
  | { t: "refuel"; vehicleId?: number }
  | { t: "farm"; action: "interact_plot" | "process_illicit" | "sell_crops" | "sell_illicit" | "buy_seed"; plotId?: string; itemId?: string }
  | { t: "buy_vehicle"; defId: string; color?: string }
  | { t: "buy_house"; houseId: string }
  | { t: "interior"; action: "enter" | "exit" | "rest" | "spawn_garage_car"; interiorId?: string; defId?: string }
  | { t: "vehicle_action"; action: "tow_toggle" | "fork_grab" | "fork_up" | "fork_down" | "tractor_farm" }
  | { t: "tune_vehicle"; part: string; value: number | string | null }
  | { t: "billiards"; action: BilliardsClientAction }
  | { t: "jukebox"; action: JukeboxClientAction };

export interface JukeboxTrack {
  videoId: string;
  title: string;
  addedBy: string;
}

export interface BarJukeboxState {
  barId: string;
  current: JukeboxTrack | null;
  queue: JukeboxTrack[];
  playing: boolean;
  startedAt: number;
  pausedAtSec: number;
}

export type JukeboxClientAction =
  | { kind: "play"; barId: string; videoId: string; title?: string }
  | { kind: "queue"; barId: string; videoId: string; title?: string }
  | { kind: "toggle"; barId: string }
  | { kind: "skip"; barId: string }
  | { kind: "stop"; barId: string };

export type WeatherKind = "clear" | "cloudy" | "rain" | "storm";

export interface WeatherState {
  kind: WeatherKind;
  /** 0..1 intensity (rain/storm wetness & wind) */
  intensity: number;
  nextKind: WeatherKind;
  /** seconds until next transition */
  changeIn: number;
  /** world.time timestamp of latest lightning flash (<=0 if none) */
  lightningAt: number;
}

// ------------------------------------------------------------ Servidor -> Cliente
export interface NetEntity {
  id: number;
  kind: "character" | "vehicle" | "prop";
  t: Transform;
  vel: Velocity;
  health?: Health;
  character?: Omit<CharacterComp, "prevFire">;
  vehicle?: VehicleComp;
  ai?: Pick<AiComp, "kind">;
  tags: Record<string, string | number | boolean>;
}

export type NetEvent =
  | { type: "shot"; x0: number; y0: number; x1: number; y1: number; h0?: number; h1?: number; color: string; weaponId: string; shooterId: number }
  | { type: "impact"; x: number; y: number; h?: number; blood: boolean; metal?: boolean }
  | { type: "explosion"; x: number; y: number; h?: number; radius: number }
  | { type: "kill"; killer: string | null; victim: string; weapon: string }
  | { type: "toast"; text: string; color?: string; big?: boolean }
  | { type: "chat"; from: string; text: string; color: string }
  | { type: "crash"; x: number; y: number; force: number }
  | { type: "horn"; x: number; y: number; defId: string; pitch?: number }
  | { type: "propBreak"; propId: number; kind: string; x: number; y: number; vx: number; vy: number }
  | { type: "slash"; x: number; y: number; angle: number; shooterId: number }
  | { type: "molotov"; x0: number; y0: number; x1: number; y1: number; h0?: number; h1?: number; radius: number; duration: number }
  | { type: "mapPing"; from: string; color: string; x: number; y: number; label: string };

export interface PlayerInfo {
  id: string;
  name: string;
  color: string;
  entityId: number | null;
  money: number;
  wanted?: number;
  kills: number;
  deaths: number;
  ping: number;
}

export interface DialogueLine {
  speaker: string;
  text: string;
  mood?: "neutral" | "happy" | "serious" | "angry";
}

export interface MissionNpcDialogue {
  title: string;
  lines: DialogueLine[];
  mode: "offer" | "step";
  acceptLabel?: string;
  declineLabel?: string;
  continueLabel?: string;
  reward?: number;
}

export interface MissionNpcState {
  id: string;
  entityId: number;
  name: string;
  role?: string;
  x: number;
  y: number;
  missionId?: string;
  hasAvailableMission: boolean;
  isCurrentObjective: boolean;
  dialogue?: MissionNpcDialogue;
}

export interface MissionMarker {
  id: string;
  title: string;
  x: number;
  y: number;
  reward?: number;
  description?: string;
  phoneOnly?: boolean;
}

export interface MissionState {
  active: null | {
    id: string;
    title: string;
    text: string;
    step: number;
    steps: number;
    timeLeft: number | null;
    marker: { x: number; y: number } | null;
  };
  available: MissionMarker[];
  npcs: MissionNpcState[];
}

export interface ActiveJobState {
  jobId: string;
  title: string;
  icon: string;
  phase?: "pickup_vehicle" | "route";
  stopIndex: number;
  totalStops: number;
  stopLabel: string;
  x: number;
  y: number;
  timeLeft: number | null;
  earnedTotal: number;
}

export interface FarmPlotNetState {
  id: string;
  cropId: string;
  progress: number;
  stage: 1 | 2 | 3;
}

export interface PropertyState {
  ownedHouses: Record<string, string>;
  ownedVehicles: Record<string, string[]>;
}

export type ServerMsg =
  | { t: "welcome"; playerId: string; seed: number; tickRate: number; color: string }
  | { t: "world_reset"; seed: number }
  | { t: "reject"; reason: string }
  | {
      t: "snapshot";
      tick: number;
      time: number;
      ackSeq: number;
      entities: NetEntity[];
      events: NetEvent[];
      players: PlayerInfo[];
      mission: MissionState;
      weather: WeatherState;
      job?: ActiveJobState | null;
      farmPlots?: FarmPlotNetState[];
      properties?: PropertyState;
    }
  | { t: "billiards"; packet: BilliardsServerPacket }
  | { t: "jukeboxSync"; bars: BarJukeboxState[] }
  | { t: "pong"; time: number };
