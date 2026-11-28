import type { VehicleComp } from "../ecs/components";
import type { VehicleDef } from "./types";

export type PaintFinishKind = "solid" | "metallic" | "matte" | "pearlescent";

export type TuningFocusPreset =
  | "overview"
  | "front"
  | "rear"
  | "side"
  | "hood"
  | "roof_rear"
  | "wheels"
  | "underglow"
  | "cabin";

export interface VehicleTuning {
  engine?: number;
  brakes?: number;
  suspension?: number;
  frontBumper?: number;
  rearBumper?: number;
  sideSkirts?: number;
  hood?: number;
  spoiler?: number;
  rims?: number;
  windowTint?: number;
  paintFinish?: PaintFinishKind;
  neonColor?: string | null;
}

export type NumericTuningKey =
  | "engine"
  | "brakes"
  | "suspension"
  | "frontBumper"
  | "rearBumper"
  | "sideSkirts"
  | "hood"
  | "spoiler"
  | "rims"
  | "windowTint";

export interface TuningOptionDef<T extends number | string = number> {
  value: T;
  label: string;
  desc: string;
  price: number;
  badge?: string;
}

export interface TuningCategoryDef {
  id:
    | "services"
    | "paint"
    | "frontBumper"
    | "rearBumper"
    | "sideSkirts"
    | "hood"
    | "spoiler"
    | "rims"
    | "suspension"
    | "engine"
    | "neon";
  label: string;
  shortLabel: string;
  icon: string;
  focus: TuningFocusPreset;
  bodyKitOnly?: boolean;
}

export const TUNING_CATEGORIES: readonly TuningCategoryDef[] = [
  { id: "services", label: "Serviços & Extras", shortLabel: "Serviços", icon: "🔧", focus: "overview" },
  { id: "paint", label: "Pintura & Verniz", shortLabel: "Pintura", icon: "🎨", focus: "overview" },
  { id: "frontBumper", label: "Para-choque Dianteiro", shortLabel: "Dianteira", icon: "🚘", focus: "front", bodyKitOnly: true },
  { id: "rearBumper", label: "Traseira & Escapamento", shortLabel: "Traseira", icon: "💨", focus: "rear", bodyKitOnly: true },
  { id: "sideSkirts", label: "Saias & Paralamas", shortLabel: "Laterais", icon: "📐", focus: "side", bodyKitOnly: true },
  { id: "hood", label: "Capô & Blower", shortLabel: "Capô", icon: "🔥", focus: "hood", bodyKitOnly: true },
  { id: "spoiler", label: "Aerofólio Traseiro", shortLabel: "Aerofólio", icon: "🏁", focus: "roof_rear", bodyKitOnly: true },
  { id: "rims", label: "Rodas & Aros", shortLabel: "Rodas", icon: "🛞", focus: "wheels", bodyKitOnly: true },
  { id: "suspension", label: "Suspensão & Altura", shortLabel: "Suspensão", icon: "⬇️", focus: "side", bodyKitOnly: true },
  { id: "engine", label: "Motor, Turbo & Freios", shortLabel: "Motor/Freio", icon: "⚡", focus: "hood" },
  { id: "neon", label: "Neon & Insulfilm", shortLabel: "Neon/Vidro", icon: "💜", focus: "underglow" },
];

export const TUNING_PAINT_SWATCHES: readonly { hex: string; name: string }[] = [
  { hex: "#f9c80e", name: "Amarelo Solar" },
  { hex: "#e11d48", name: "Vermelho Ferrari" },
  { hex: "#2563eb", name: "Azul Riviera" },
  { hex: "#16a34a", name: "Verde Esmeralda" },
  { hex: "#f8fafc", name: "Branco Pérola" },
  { hex: "#18181b", name: "Preto Ônix" },
  { hex: "#7c3aed", name: "Roxo Midnight" },
  { hex: "#ea580c", name: "Laranja Lava" },
  { hex: "#06b6d4", name: "Turquesa Ciano" },
  { hex: "#7f1d1d", name: "Vinho Candy" },
  { hex: "#64748b", name: "Cinza Nardo" },
  { hex: "#cbd5e1", name: "Prata Titânio" },
  { hex: "#ec4899", name: "Rosa Choque" },
  { hex: "#38bdf8", name: "Azul Celeste" },
  { hex: "#ca8a04", name: "Ouro Velho" },
  { hex: "#3f6212", name: "Verde Tático" },
];

export const NEON_SWATCHES: readonly { hex: string; name: string }[] = [
  { hex: "#00f5d4", name: "Ciano Neon" },
  { hex: "#ff2a85", name: "Rosa Synth" },
  { hex: "#3b82f6", name: "Azul Elétrico" },
  { hex: "#a855f7", name: "Roxo Rave" },
  { hex: "#facc15", name: "Ouro LED" },
  { hex: "#22c55e", name: "Verde Tóxico" },
  { hex: "#ff5500", name: "Laranja Fogo" },
];

export const PAINT_FINISH_OPTIONS: readonly TuningOptionDef<PaintFinishKind>[] = [
  { value: "solid", label: "Pintura Sólida Original", desc: "Brilho automotivo tradicional de fábrica", price: 0 },
  { value: "metallic", label: "Verniz Metálico Gloss", desc: "Reflexo profundo de alto brilho com pigmento metálico", price: 110, badge: "PBR" },
  { value: "matte", label: "Preto/Cor Fosco Matte", desc: "Acabamento acetinado sem brilho estilo drift/tunado", price: 130, badge: "Fosco" },
  { value: "pearlescent", label: "Perolizado Showroom", desc: "Verniz espelhado de exposição com reflexo intenso", price: 170, badge: "VIP" },
];

export const TUNING_OPTIONS: Record<NumericTuningKey, readonly TuningOptionDef<number>[]> = {
  engine: [
    { value: 0, label: "Motor Original de Fábrica", desc: "Acerto padrão sem preparação", price: 0 },
    { value: 1, label: "Stage 1 · Filtro & Remap ECU", desc: "+10% veloc. máxima · +12% arrancada", price: 140, badge: "+10%" },
    { value: 2, label: "Stage 2 · Comando & Intercooler", desc: "+20% veloc. máxima · +24% arrancada", price: 280, badge: "+20%" },
    { value: 3, label: "Stage 3 · Bi-Turbo Forjado", desc: "+32% veloc. máxima · +38% arrancada", price: 460, badge: "TURBO" },
  ],
  brakes: [
    { value: 0, label: "Freios Originais", desc: "Discos simples de fábrica", price: 0 },
    { value: 1, label: "Discos Ventilados Esportivos", desc: "+20% poder de frenagem", price: 110, badge: "+20%" },
    { value: 2, label: "Pinças Cerâmica Racing (6 Pistões)", desc: "+40% frenagem instantânea e precisa", price: 230, badge: "+40%" },
  ],
  suspension: [
    { value: 0, label: "Altura Original", desc: "Suspensão padrão confortável", price: 0 },
    { value: 1, label: "Molas Esportivas (Rebaixada)", desc: "Carro mais baixo e +10% aderência em curvas", price: 150, badge: "Baixo" },
    { value: 2, label: "Suspensão a Ar / Coilover (Socada)", desc: "Socado no chão com +18% grip de pista", price: 270, badge: "Socado" },
    { value: 3, label: "Kit Lift Rally Off-Road", desc: "Suspensão elevada + tração extra na terra/areia", price: 210, badge: "Rally" },
  ],
  frontBumper: [
    { value: 0, label: "Para-choque Original", desc: "Frente original do veículo", price: 0 },
    { value: 1, label: "Splitter Street + Tow Hook", desc: "Lâmina frontal esportiva, tirantes cromados e gancho", price: 130, badge: "+3% Vel" },
    { value: 2, label: "Para-choque Aero + Canards", desc: "Defletores laterais duplos e dutos de carbono", price: 220, badge: "Aero" },
    { value: 3, label: "Intercooler Frontal Exposto", desc: "Radiador de alumínio exposto com dutos pressurizados", price: 320, badge: "Track" },
  ],
  rearBumper: [
    { value: 0, label: "Para-choque Traseiro Original", desc: "Traseira e escapamento originais", price: 0 },
    { value: 1, label: "Difusor Esportivo + Escape Duplo", desc: "Extrator aletado e 2 ponteiras cromadas (+4% arrancada)", price: 150, badge: "2x" },
    { value: 2, label: "Difusor Track + Quad Titânio", desc: "Extrator Racing F1 + 4 ponteiras queimadas (+6% arrancada)", price: 260, badge: "4x Ti" },
  ],
  sideSkirts: [
    { value: 0, label: "Laterais Originais", desc: "Caixa de ar original", price: 0 },
    { value: 1, label: "Saias Laterais Street", desc: "Saias estendidas na parte inferior (+4% curva)", price: 120 },
    { value: 2, label: "Kit Widebody + Paralamas", desc: "Saias carbono e alargadores de roda nas 4 caixas (+9% curva)", price: 260, badge: "Wide" },
  ],
  hood: [
    { value: 0, label: "Capô Original", desc: "Capô liso de fábrica", price: 0 },
    { value: 1, label: "Capô com Entrada Scoop", desc: "Tomada de ar alta esportiva (+4% aceleração)", price: 140, badge: "Scoop" },
    { value: 2, label: "Capô Fibra de Carbono Ventilado", desc: "Leve, preto carbono com travas prateadas (+6% acel.)", price: 230, badge: "Carbon" },
    { value: 3, label: "Blower V8 Supercharger Exposto", desc: "Compressor cromado saindo do capô (+10% arrancada!)", price: 380, badge: "V8!" },
  ],
  spoiler: [
    { value: 0, label: "Sem Aerofólio", desc: "Traseira limpa original", price: 0 },
    { value: 1, label: "Ducktail Lip Esportivo", desc: "Pequeno ressalto aerodinâmico (+5% grip · +2% vel.)", price: 110 },
    { value: 2, label: "Aerofólio GT na Cor", desc: "Asa traseira esportiva média (+12% grip)", price: 200, badge: "GT" },
    { value: 3, label: "Asa Racing Dupla Carbono", desc: "Aerofólio alto em fibra de carbono (+20% grip!)", price: 320, badge: "PRO" },
  ],
  rims: [
    { value: 0, label: "Rodas Originais do Modelo", desc: "Conjunto original de fábrica", price: 0 },
    { value: 1, label: "Aço Preto Motorsport", desc: "Preto fosco esportivo com porcas cromadas", price: 95 },
    { value: 2, label: "Liga Leve 5 Pontas Prata", desc: "Esportiva clássica (+4% aderência)", price: 145 },
    { value: 3, label: "Clássica Cromada Espelhada", desc: "Brilho cromado tradicional (+4% aderência)", price: 175 },
    { value: 4, label: "JDM Gunmetal 6 Raios + Pinça", desc: "Titânio escuro com pinça vermelha (+5% aderência)", price: 230, badge: "JDM" },
    { value: 5, label: "BBS Esportiva Dourada", desc: "Roda multiponto dourada com borda polida (+5% aderência)", price: 280, badge: "BBS" },
  ],
  windowTint: [
    { value: 0, label: "Vidros Originais", desc: "Transparência padrão", price: 0 },
    { value: 1, label: "Insulfilm Fumê G20", desc: "Vidros escurecidos médios", price: 65 },
    { value: 2, label: "Insulfilm Lacrado G5 (Black)", desc: "Vidro super escuro (despista 1★-2★ da PM!)", price: 115, badge: "G5" },
    { value: 3, label: "Película Camaleão Azul", desc: "Reflexo azulado metálico nos vidros (despista 1★-2★!)", price: 150, badge: "Show" },
  ],
};

export function supportsFullBodyTuning(def: VehicleDef): boolean {
  if (def.kind !== "car") return false;
  return (
    def.model !== "trator" &&
    def.model !== "empilhadeira" &&
    def.model !== "carreta" &&
    def.model !== "caminhao" &&
    def.model !== "guincho"
  );
}

export interface ComputedTuningStats {
  topSpeedMul: number;
  accelMul: number;
  brakeMul: number;
  gripMul: number;
  rideHeightOffset: number;
  offroadBonus: boolean;
  /** Barras normalizadas 0..100 para UI */
  speedBar: number;
  accelBar: number;
  brakeBar: number;
  gripBar: number;
}

export function computeTuningStats(
  def: VehicleDef,
  v: Pick<VehicleComp, "tuned" | "offroad" | "nitro" | "armored" | "tuning">,
): ComputedTuningStats {
  const t = v.tuning ?? {};
  const engLvl = t.engine ?? 0;
  const engSpeedAdd = engLvl === 1 ? 0.1 : engLvl === 2 ? 0.2 : engLvl === 3 ? 0.32 : v.tuned ? 0.24 : 0;
  const engAccelAdd = engLvl === 1 ? 0.12 : engLvl === 2 ? 0.24 : engLvl === 3 ? 0.38 : v.tuned ? 0.24 : 0;

  const front = t.frontBumper ?? 0;
  const rear = t.rearBumper ?? 0;
  const side = t.sideSkirts ?? 0;
  const hood = t.hood ?? 0;
  const spoiler = t.spoiler ?? 0;
  const rims = t.rims ?? 0;
  const susp = t.suspension ?? 0;
  const brakes = t.brakes ?? 0;

  const topSpeedMul =
    1 +
    engSpeedAdd +
    (front >= 1 ? 0.03 : 0) +
    (spoiler === 1 ? 0.02 : spoiler === 2 ? 0.01 : 0);

  const accelMul =
    1 +
    engAccelAdd +
    (hood === 1 ? 0.04 : hood === 2 ? 0.06 : hood === 3 ? 0.1 : 0) +
    (rear === 1 ? 0.04 : rear === 2 ? 0.06 : 0);

  const brakeMul =
    1 +
    (brakes === 1 ? 0.2 : brakes === 2 ? 0.4 : v.tuned ? 0.24 : 0);

  const gripMul =
    1 +
    (susp === 1 ? 0.1 : susp === 2 ? 0.18 : susp === 3 ? 0.06 : 0) +
    (spoiler === 1 ? 0.05 : spoiler === 2 ? 0.12 : spoiler === 3 ? 0.2 : 0) +
    (side === 1 ? 0.04 : side === 2 ? 0.09 : 0) +
    (rims >= 4 ? 0.05 : rims >= 2 ? 0.04 : 0);

  const canBody = supportsFullBodyTuning(def);
  const rideHeightOffset = !canBody
    ? 0
    : susp === 1
      ? -0.055
      : susp === 2
        ? -0.095
        : susp === 3
          ? 0.075
          : 0;

  const offroadBonus = !!v.offroad || susp === 3;

  const effSpeed = def.maxSpeed * topSpeedMul * (v.nitro ? 1.12 : 1);
  const effAccel = def.accel * accelMul * (v.nitro ? 1.15 : 1);
  const effBrake = def.brake * brakeMul;
  const effGrip = def.grip * gripMul;

  return {
    topSpeedMul,
    accelMul,
    brakeMul,
    gripMul,
    rideHeightOffset,
    offroadBonus,
    speedBar: Math.min(100, Math.round((effSpeed / 40) * 100)),
    accelBar: Math.min(100, Math.round((effAccel / 22) * 100)),
    brakeBar: Math.min(100, Math.round((effBrake / 36) * 100)),
    gripBar: Math.min(100, Math.round((effGrip / 10.5) * 100)),
  };
}
