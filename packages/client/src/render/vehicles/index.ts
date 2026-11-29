import type * as THREE from "three";
import type { VehicleDef } from "@cc/shared";
import {
  disposeOwnedMaterials,
  setVehicleLightsNight,
  setVehicleWrecked,
  type VehicleBuilder,
  type VehicleVisual,
  type VehicleWheelRig,
} from "./parts";
import {
  applyVisualTuningToVehicle,
  clearVisualTuningParts,
  getTuningVisualKey,
  updateVehicleTuningAnim,
} from "./tuningParts";
import { buildUno } from "./uno";
import { buildGol } from "./gol";
import { buildFusca } from "./fusca";
import { buildChevette } from "./chevette";
import { buildOpala } from "./opala";
import { buildSkyline } from "./skyline";
import { buildGt86 } from "./gt86";
import { buildMoto } from "./moto";
import { buildViatura } from "./viatura";
import { buildKombi } from "./kombi";
import { buildCaminhonete } from "./caminhonete";
import { buildCaminhao } from "./caminhao";
import { buildCarreta } from "./carreta";
import { buildTrator } from "./trator";
import { buildGuincho } from "./guincho";
import { buildEmpilhadeira } from "./empilhadeira";
import { buildLancha } from "./lancha";
import { VehicleGlbLibrary, type GlbModelConfig } from "./glbLoader";
import {
  applySpriteStackToVehicle,
  buildSpriteStackVehicle,
  VehicleStackLibrary,
  type SpriteStackBlueprint,
  type SpriteStackMeta,
} from "./spriteStack";

const registry = new Map<string, VehicleBuilder>([
  ["uno", buildUno],
  ["gol", buildGol],
  ["fusca", buildFusca],
  ["chevette", buildChevette],
  ["opala", buildOpala],
  ["skyline", buildSkyline],
  ["gt86", buildGt86],
  ["moto", buildMoto],
  ["viatura", buildViatura],
  ["kombi", buildKombi],
  ["caminhonete", buildCaminhonete],
  ["caminhao", buildCaminhao],
  ["carreta", buildCarreta],
  ["trator", buildTrator],
  ["guincho", buildGuincho],
  ["empilhadeira", buildEmpilhadeira],
  ["lancha", buildLancha],
]);

/** Registra um novo modelo 3D procedural por nome (usado pelo campo `model` do JSON). */
export function registerVehicleModel(name: string, builder: VehicleBuilder) {
  registry.set(name, builder);
}

/** Constrói modelo 3D procedural orientado para +X (fallback imediato enquanto .glb carrega). */
export function buildVehicleMesh(def: VehicleDef, color: string, variant: number): VehicleVisual {
  const builder = registry.get(def.model) ?? buildUno;
  return builder(def, color, variant);
}

/** Substitui a malha procedural pelo modelo `.glb` carregado, mantendo o grupo e o anel intactos. */
export function applyGlbToVehicle(
  vis: VehicleVisual,
  glbs: VehicleGlbLibrary,
  template: THREE.Group,
  cfg: GlbModelConfig,
) {
  const wasWrecked = vis.wrecked;
  vis.group.remove(vis.modelRoot);
  disposeOwnedMaterials(vis);

  const inst = glbs.instantiate(template, vis.def, cfg);
  vis.modelRoot = inst.root;
  vis.bodyMeshes = inst.bodyMeshes;
  vis.origColors = inst.origColors;
  vis.ownedMaterials = inst.ownedMaterials;
  vis.wheels = [];
  vis.usingGlb = true;
  vis.wrecked = false;
  vis.group.add(vis.modelRoot);

  if (wasWrecked) setVehicleWrecked(vis, true);
}

export {
  applySpriteStackToVehicle,
  applyVisualTuningToVehicle,
  buildSpriteStackVehicle,
  clearVisualTuningParts,
  disposeOwnedMaterials,
  getTuningVisualKey,
  setVehicleLightsNight,
  setVehicleWrecked,
  updateVehicleTuningAnim,
  VehicleGlbLibrary,
  VehicleStackLibrary,
  type GlbModelConfig,
  type SpriteStackBlueprint,
  type SpriteStackMeta,
  type VehicleBuilder,
  type VehicleVisual,
  type VehicleWheelRig,
};
export type { VehicleWheelSpec } from "./wheels";
