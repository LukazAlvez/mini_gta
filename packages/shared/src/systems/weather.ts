import type { System } from "../ecs/simulation";
import type { GameWorld } from "../ecs/world";
import type { WeatherKind, WeatherState } from "../net/protocol";

const TARGET_INTENSITY: Record<WeatherKind, number> = {
  clear: 0,
  cloudy: 0.25,
  rain: 0.7,
  storm: 1.0,
};

const r2 = (n: number) => Math.round(n * 100) / 100;
const r3 = (n: number) => Math.round(n * 1000) / 1000;

/**
 * Sistema de clima dinâmico do Tocantins:
 * transita suavemente entre sol, nublado, chuva e temporal com raios.
 */
export class WeatherSystem implements System {
  name = "weather";

  private kind: WeatherKind = "clear";
  private prevKind: WeatherKind = "clear";
  private nextKind: WeatherKind = "cloudy";
  private intensity = 0;
  private changeIn = 115;
  private lightningAt = 0;
  private lightningTimer = 8;
  private world: GameWorld | null = null;

  init(world: GameWorld) {
    this.world = world;
    this.changeIn = world.rng.range(90, 140);
    this.nextKind = this.pickNext(this.kind);
  }

  update(world: GameWorld, dt: number) {
    this.world = world;

    // Transição automática de estado
    this.changeIn -= dt;
    if (this.changeIn <= 0) {
      this.prevKind = this.kind;
      this.kind = this.nextKind;
      this.nextKind = this.pickNext(this.kind);
      this.changeIn = world.rng.range(90, 140);
      if (this.kind === "storm") {
        this.lightningTimer = world.rng.range(4, 10);
      }
    }

    // Rampa suave da intensidade (chuva, vento e piso molhado)
    const target = TARGET_INTENSITY[this.kind];
    const diff = target - this.intensity;
    if (Math.abs(diff) < 0.002) {
      this.intensity = target;
    } else {
      this.intensity += diff * Math.min(1, dt * 0.35);
    }

    // Relâmpagos periódicos durante temporal (~6–14s)
    if (this.kind === "storm") {
      this.lightningTimer -= dt;
      if (this.lightningTimer <= 0) {
        this.lightningAt = Math.max(0.01, world.time);
        this.lightningTimer = world.rng.range(6, 14);
      }
    }

    world.wetness = this.kind === "rain" || this.kind === "storm" ? this.intensity : this.intensity * 0.2;
  }

  setWeather(kind: WeatherKind) {
    this.prevKind = this.kind;
    this.kind = kind;
    this.nextKind = this.pickNext(kind);
    this.changeIn = 110;
    if (kind === "storm") {
      this.lightningTimer = 2.5;
    }
  }

  getState(): WeatherState {
    return {
      kind: this.kind,
      intensity: r3(this.intensity),
      nextKind: this.nextKind,
      changeIn: Math.max(0, Math.round(this.changeIn * 10) / 10),
      lightningAt: r2(this.lightningAt),
    };
  }

  private pickNext(current: WeatherKind): WeatherKind {
    const roll = this.world ? this.world.rng.next() : Math.random();
    switch (current) {
      case "clear":
        return roll < 0.9 ? "cloudy" : "rain";
      case "cloudy":
        // Tendência natural: vindo de chuva/temporal tende a abrir; vindo de sol tende a chover
        if (this.prevKind === "rain" || this.prevKind === "storm") {
          return roll < 0.72 ? "clear" : "rain";
        }
        return roll < 0.68 ? "rain" : "clear";
      case "rain":
        return roll < 0.55 ? "storm" : "cloudy";
      case "storm":
        return roll < 0.8 ? "cloudy" : "rain";
    }
  }
}
