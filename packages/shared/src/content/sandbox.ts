export type SandboxObjectKind = "ramp" | "house" | "tent" | "pole" | "fence" | "tree" | "crate";

export type SandboxCategory = "acrobacia" | "estrutura" | "urbano" | "natureza" | "veiculo";

export interface SandboxCatalogItem {
  id: string;
  kind: "prop" | "vehicle";
  propKind?: SandboxObjectKind;
  vehicleDefId?: string;
  label: string;
  icon: string;
  category: SandboxCategory;
  w: number;
  d: number;
  h: number;
  solid: boolean;
}

export interface SandboxSavedEntry {
  kind: "prop" | "vehicle";
  id: string;
  x: number;
  y: number;
  rot: number;
  color?: string;
}

export interface SandboxMapJson {
  version: 1;
  seed: number;
  savedAt: string;
  items: SandboxSavedEntry[];
}

export const SANDBOX_MAX_ITEMS = 200;

export const SANDBOX_CATALOG: SandboxCatalogItem[] = [
  { id: "ramp", kind: "prop", propKind: "ramp", label: "Rampa", icon: "📐", category: "acrobacia", w: 4.6, d: 2.8, h: 1.65, solid: false },
  { id: "house", kind: "prop", propKind: "house", label: "Casa", icon: "🏠", category: "estrutura", w: 5.2, d: 4.4, h: 3.4, solid: true },
  { id: "tent", kind: "prop", propKind: "tent", label: "Barraca", icon: "⛺", category: "estrutura", w: 3.2, d: 2.6, h: 2.3, solid: true },
  { id: "pole", kind: "prop", propKind: "pole", label: "Poste", icon: "💡", category: "urbano", w: 0.6, d: 0.6, h: 5.0, solid: true },
  { id: "fence", kind: "prop", propKind: "fence", label: "Cerca", icon: "🚧", category: "urbano", w: 2.8, d: 0.5, h: 1.15, solid: true },
  { id: "crate", kind: "prop", propKind: "crate", label: "Caixote", icon: "📦", category: "urbano", w: 1.1, d: 1.1, h: 1.1, solid: true },
  { id: "tree", kind: "prop", propKind: "tree", label: "Árvore", icon: "🌳", category: "natureza", w: 0.9, d: 0.9, h: 4.4, solid: true },
  { id: "veh_uno", kind: "vehicle", vehicleDefId: "uninho", label: "Uno", icon: "🚗", category: "veiculo", w: 3.4, d: 1.6, h: 1.5, solid: true },
  { id: "veh_gol", kind: "vehicle", vehicleDefId: "golzinho", label: "Gol", icon: "🚙", category: "veiculo", w: 3.6, d: 1.65, h: 1.45, solid: true },
  { id: "veh_fusca", kind: "vehicle", vehicleDefId: "fuskinha", label: "Fusca", icon: "🪲", category: "veiculo", w: 3.5, d: 1.6, h: 1.5, solid: true },
  { id: "veh_moto", kind: "vehicle", vehicleDefId: "motoca", label: "Moto", icon: "🏍️", category: "veiculo", w: 2.1, d: 0.85, h: 1.15, solid: true },
  { id: "veh_caminhonete", kind: "vehicle", vehicleDefId: "caminhonete", label: "Picape", icon: "🛻", category: "veiculo", w: 4.5, d: 1.9, h: 1.8, solid: true },
  { id: "veh_kombi", kind: "vehicle", vehicleDefId: "kombi", label: "Kombi", icon: "🚐", category: "veiculo", w: 4.2, d: 1.8, h: 1.95, solid: true },
  { id: "veh_viatura", kind: "vehicle", vehicleDefId: "viatura", label: "Viatura", icon: "🚓", category: "veiculo", w: 3.9, d: 1.75, h: 1.55, solid: true },
  { id: "veh_caminhao", kind: "vehicle", vehicleDefId: "caminhao", label: "Caminhão", icon: "🚚", category: "veiculo", w: 5.8, d: 2.2, h: 2.6, solid: true },
  { id: "veh_lancha", kind: "vehicle", vehicleDefId: "lancha", label: "Lancha", icon: "🚤", category: "veiculo", w: 4.4, d: 1.8, h: 1.2, solid: true },
];

export const SANDBOX_CATALOG_MAP = new Map<string, SandboxCatalogItem>(
  SANDBOX_CATALOG.map((item) => [item.id, item]),
);
