import { ContentRegistry, createDefaultContent } from "./content/registry";
import { GameWorld } from "./ecs/world";
import { Simulation } from "./ecs/simulation";
import { generateCity } from "./world/cityGen";
import { characterSystem, interactionSystem } from "./systems/character";
import { createVehicleLifecycleSystem, vehicleSystem } from "./systems/vehicle";
import { aiSystem, createCollisionSystem, createFireZoneSystem, createHealthSystem, weaponSystem } from "./systems/combat";
import { createTrafficSystem } from "./systems/traffic";
import { createPropInteractionSystem } from "./systems/props";
import { policePlugin } from "./systems/police";
import { createAllySystem, createShopClerkSystem } from "./systems/worldLife";
import { WeatherSystem } from "./systems/weather";
import { MissionSystem, type MissionDef } from "./missions/mission";
import { compileMissionScript } from "./missions/scriptEngine";
import { SCRIPTED_MISSIONS } from "./missions/scripts";
import { defaultJobRegistry } from "./jobs/jobRegistry";
import { DEFAULT_JOBS } from "./jobs/defaultJobs";
import { JobSystem } from "./jobs/jobSystem";
import { FarmingSystem } from "./systems/farming";

/**
 * Plugin = pacote de conteúdo + sistemas + missões.
 * `policePlugin` adiciona sistema de procurado (1–5 estrelas) e patrulhas PM.
 */
export interface GamePlugin {
  id: string;
  content?(registry: ContentRegistry): void;
  systems?(sim: Simulation): void;
  missions?: MissionDef[];
}

export const basePlugin: GamePlugin = {
  id: "base",
  missions: SCRIPTED_MISSIONS.map(compileMissionScript),
};

export interface GameInstance {
  world: GameWorld;
  sim: Simulation;
  missions: MissionSystem;
  jobs: JobSystem;
  farming: FarmingSystem;
  weather: WeatherSystem;
}

/** Monta mundo + pipeline de sistemas na ordem correta. */
export function createGame(seed: number, plugins: GamePlugin[] = [basePlugin, policePlugin]): GameInstance {
  const content = createDefaultContent();
  for (const p of plugins) p.content?.(content);
  const world = new GameWorld(generateCity(seed), content);
  const sim = new Simulation(world);
  const missions = new MissionSystem();
  for (const job of DEFAULT_JOBS) defaultJobRegistry.register(job);
  const jobs = new JobSystem(defaultJobRegistry);
  const farming = new FarmingSystem();
  const weather = new WeatherSystem();
  sim
    .add(aiSystem)
    .add(createAllySystem())
    .add(createShopClerkSystem())
    .add(createTrafficSystem())
    .add(interactionSystem)
    .add(vehicleSystem)
    .add(characterSystem)
    .add(createCollisionSystem())
    .add(createPropInteractionSystem())
    .add(createFireZoneSystem())
    .add(weaponSystem)
    .add(createVehicleLifecycleSystem())
    .add(createHealthSystem())
    .add(weather)
    .add(missions)
    .add(jobs)
    .add(farming);
  for (const p of plugins) {
    p.systems?.(sim);
    p.missions?.forEach((m) => missions.register(m));
  }
  return { world, sim, missions, jobs, farming, weather };
}
