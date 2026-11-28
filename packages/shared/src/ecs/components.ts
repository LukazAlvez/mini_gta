/**
 * Componentes do ECS leve. Uma entidade é um "saco" de componentes opcionais;
 * sistemas agem sobre as entidades que possuem os componentes de que precisam.
 * Para novas dinâmicas, adicione um componente opcional aqui (ou use `tags`).
 */

import type { CharacterAppearance } from "../content/appearance";
import type { BagTier, InvItem } from "../content/items";
import type { VehicleTuning } from "../content/tuning";

export interface Transform { x: number; y: number; rot: number }
export interface Velocity { x: number; y: number }

export interface Health {
  hp: number;
  max: number;
  dead: boolean;
  lastAttacker: number | null;
}

export interface WeaponSlot { defId: string; ammo: number }

export type JumpKind = "idle" | "walk" | "run";

export interface CharacterComp {
  defId: string;
  /** null = NPC */
  playerId: string | null;
  name: string;
  color: string;
  appearance?: CharacterAppearance;
  vehicleId: number | null;
  seat: number;
  aim: number;
  weapons: WeaponSlot[];
  current: number;
  cooldown: number;
  /** >0 = recarregando (segundos restantes) */
  reloading: number;
  moving: boolean;
  running: boolean;
  aiming: boolean;
  money: number;
  armor: number;
  wanted: number;
  wantedCooldown: number;
  wantedHidden: boolean;
  kills: number;
  deaths: number;
  respawnTimer: number;
  prevFire: boolean;
  bag: BagTier;
  inventory: InvItem[];
  interiorId?: string | null;
  swimming?: boolean;
  airY?: number;
  airVelY?: number;
  jumpKind?: JumpKind;
  aimPitch?: number;
}

export interface VehicleComp {
  defId: string;
  color: string;
  /** id do personagem em cada assento; 0 = motorista */
  seats: (number | null)[];
  /** id do jogador proprietário do veículo (null/undefined = trânsito/NPC) */
  ownerId?: string | null;
  /** velocidade longitudinal (m/s) */
  speed: number;
  steer: number;
  /** >0 = pegando fogo (explode ao chegar a 0) */
  burning: number;
  wrecked: boolean;
  wreckTimer: number;
  /** veículo com escada no teto etc. — variações visuais */
  variant: number;
  tuned: boolean;
  braking: boolean;
  reversing: boolean;
  siren: boolean;
  horn: boolean;
  fuel: number;
  nitro: boolean;
  nitroCharge: number;
  boosting: boolean;
  armored: boolean;
  offroad: boolean;
  flatTires: number;
  trunk: InvItem[];
  trunkCapacity: number;
  /** Altura vertical (m) ao saltar em rampas */
  airY?: number;
  airVelY?: number;
  airPitch?: number;
  /** Progresso de afundamento na água em segundos (>0 = afundando/submerso) */
  sinking?: number;
  /** Ângulo mundial do semirreboque (carreta articulada) */
  trailerAngle?: number;
  /** ID do veículo rebocado pelo guincho */
  towedVehicleId?: number | null;
  /** Altura normalizada dos garfos da empilhadeira (0.05..1) */
  forkHeight?: number;
  /** ID da carga (prop ou veículo leve) nos garfos da empilhadeira */
  forkCargoId?: number | null;
  /** Sinalizador âmbar ativo (guincho / empilhadeira) */
  amberLights?: boolean;
  /** Peças visuais e acertos de performance instalados na oficina */
  tuning?: VehicleTuning;
}

export interface InputState {
  seq: number;
  up: boolean;
  down: boolean;
  left: boolean;
  right: boolean;
  moveX?: number;
  moveY?: number;
  fire: boolean;
  handbrake: boolean;
  run: boolean;
  aiming: boolean;
  horn: boolean;
  aim: number;
  aimPitch?: number;
  /** ações pontuais acumuladas até o próximo tick */
  actions: InputAction[];
}

export type InputAction =
  | { a: "use" }
  | { a: "reload" }
  | { a: "slot"; i: number }
  | { a: "cycle"; d: 1 | -1 }
  | { a: "siren" }
  | { a: "jump" };

export type AiComp =
  | { kind: "hostile"; targetId: number | null; think: number; strafe: number }
  | { kind: "ally"; ownerId: number; targetId: number | null; think: number; strafe: number }
  | {
      kind: "police";
      targetId: number | null;
      vehicleId: number | null;
      think: number;
      strafe: number;
      stuckTimer: number;
    }
  | {
      kind: "civilian";
      mode: "walk" | "flee" | "drive";
      dirX: number;
      dirY: number;
      timer: number;
      panicUntil: number;
      targetSpeed: number;
      homeVehicleId: number | null;
    };

export type EntityKind = "character" | "vehicle" | "prop";

export interface Entity {
  id: number;
  kind: EntityKind;
  t: Transform;
  vel: Velocity;
  health?: Health;
  character?: CharacterComp;
  vehicle?: VehicleComp;
  input?: InputState;
  ai?: AiComp;
  /** dados livres para plugins/missões (ex.: { mission: "primeiro_trampo" }) */
  tags: Record<string, string | number | boolean>;
}

export const emptyInput = (): InputState => ({
  seq: 0, up: false, down: false, left: false, right: false, fire: false, handbrake: false, run: false, aiming: false, horn: false, aim: 0, actions: [],
});
