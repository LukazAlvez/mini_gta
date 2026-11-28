import type { MissionScript } from "../scriptEngine";
import { boasVindasScript } from "./boasVindas";

/**
 * Registro central de missões declaradas por script.
 * Para adicionar uma nova missão:
 *   1. Crie um arquivo em `packages/shared/src/missions/scripts/` usando `registerMissionScript({ ... })`
 *   2. Importe e adicione o script no array `SCRIPTED_MISSIONS` abaixo.
 *
 * Também é possível carregar scripts JSON externos em tempo de execução com `parseMissionScriptJson`.
 */
export const SCRIPTED_MISSIONS: MissionScript[] = [boasVindasScript];
