export type CarPartId =
  | "chassis"
  | "bodyShell"
  | "roof"
  | "glass"
  | "doorLeft"
  | "doorRight"
  | "hood"
  | "trunk"
  | "interior"
  | "steeringWheel"
  | "engine"
  | "wheelFL"
  | "wheelFR"
  | "wheelRL"
  | "wheelRR";

export type CarMaterialId =
  | "paint"
  | "paintAccent"
  | "matteTrim"
  | "carbonTrim"
  | "chrome"
  | "glass"
  | "leatherPrimary"
  | "leatherAccent"
  | "carpet"
  | "rubber"
  | "alloy"
  | "brakeRed"
  | "headlight"
  | "taillight"
  | "turnSignal"
  | "dashDisplay"
  | "screenDisplay"
  | "domeLight"
  | "engineMetal"
  | "engineAccent";

export interface CarModelStats {
  totalComponents: number;
  interiorComponents: number;
  articulatedAssemblies: number;
}
