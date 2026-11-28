/** Definições de conteúdo carregadas de JSON. Adicionar um item novo = criar um JSON em /content. */

export interface WeaponDef {
  id: string;
  name: string;
  description?: string;
  kind?: "gun" | "melee" | "molotov";
  ammoGroup?: "pistol" | "smg" | "shotgun" | "rifle" | "heavy";
  price?: number;
  damage: number;
  /** tiros por segundo */
  fireRate: number;
  range: number;
  /** abertura em radianos */
  spread: number;
  pellets: number;
  magazine: number;
  reloadTime: number;
  automatic: boolean;
  tracerColor: string;
  /** dano extra contra veículos (multiplicador) */
  vehicleDamageMul?: number;
  /** se true, o disparo cria explosão em área ao atingir alvo/obstáculo (ex.: RPG) */
  explosive?: boolean;
  /** estilo de animação corpo a corpo */
  meleeStyle?: "slash" | "chainsaw";
  /** sprite lateral único apontando para +X (ex.: "/sprites/weapons/ak47.png") */
  sprite?: string;
  /** altura/escala visual da arma no mundo em metros */
  spriteScale?: number;
  /** se exibe duas mãozinhas segurando a arma */
  twoHanded?: boolean;
  /** ponto normalizado da empunhadura principal [-0.5..0.5, -0.5..0.5] onde a mão gira */
  grip?: [number, number];
  /** ponto normalizado da empunhadura secundária [-0.5..0.5, -0.5..0.5] */
  foregrip?: [number, number];
  /** legado: spritesheet em 4 direções */
  spriteSheet?: string;
}

export type VehicleModel = string;

export interface VehicleDef {
  id: string;
  name: string;
  description?: string;
  /** modelo 3D usado pelo cliente */
  model: VehicleModel;
  /** caminho opcional para modelo 3D externo (.glb / .gltf), ex.: "/models/uninho.glb" */
  modelUrl?: string;
  /** ajuste de rotação em Y (radianos) para alinhar a frente do .glb com +X */
  modelYawOffset?: number;
  /** multiplicador opcional de escala sobre o ajuste automático de comprimento */
  modelScale?: number;
  /** caminho opcional para spritesheet em camadas (sprite stacking PNG + JSON), ex.: "/sprites/vehicles/uninho.json" */
  spriteStackUrl?: string;
  kind: "car" | "moto" | "boat";
  hasSiren?: boolean;
  hornPitch?: number;
  maxSpeed: number;
  reverseSpeed: number;
  accel: number;
  brake: number;
  /** rad/s em velocidade de referência */
  turnRate: number;
  /** 0..1 — quanto da velocidade lateral é cancelada por segundo (alto = gruda no chão) */
  grip: number;
  handbrakeGrip: number;
  hp: number;
  seats: number;
  length: number;
  width: number;
  height: number;
  colors: string[];
  /** peso relativo para colisões carro x carro */
  mass: number;
  /** chance de aparecer no spawn (peso) */
  spawnWeight: number;
}

export interface CharacterDef {
  id: string;
  name: string;
  speed: number;
  sprintSpeed?: number;
  hp: number;
  radius: number;
  startWeapons: string[];
  spriteSheet?: string;
  armlessSpriteSheet?: string;
}

export interface PropDef {
  id: string;
  name: string;
  radius: number;
  hp: number | null;
  sprite: string;
}
