import {
  clamp,
  lerp,
  lerpAngle,
  PROTOCOL_VERSION,
  TICK_RATE,
  type BilliardsClientAction,
  type BilliardsServerPacket,
  type BarJukeboxState,
  type JukeboxClientAction,
  type CharacterAppearance,
  type ClientMsg,
  type InputMsg,
  type JoinProfile,
  type NetEntity,
  type NetEvent,
  type ServerMsg,
  type ShopKind,
  type WeatherState,
} from "@cc/shared";

export type SnapshotMsg = Extract<ServerMsg, { t: "snapshot" }>;
export type WelcomeMsg = Extract<ServerMsg, { t: "welcome" }>;

export interface NetHandlers {
  onWelcome(msg: WelcomeMsg): void;
  onWorldReset?(seed: number): void;
  onReject(reason: string): void;
  onDisconnect(): void;
  onEvents(events: NetEvent[]): void;
}

interface BufferedSnapshot {
  snap: SnapshotMsg;
  serverMs: number;
  recvMs: number;
  byId: Map<number, NetEntity>;
}

const MAX_SNAPSHOT_BUFFER = 12;

/** Interpolação cúbica de Hermite (continuidade C1 de posição e velocidade). */
export function hermite(p0: number, v0: number, p1: number, v1: number, dt: number, t: number): number {
  const u = clamp(t, 0, 1);
  const t2 = u * u;
  const t3 = t2 * u;
  const h00 = 2 * t3 - 3 * t2 + 1;
  const h10 = t3 - 2 * t2 + u;
  const h01 = -2 * t3 + 3 * t2;
  const h11 = t3 - t2;
  return h00 * p0 + h10 * (v0 * dt) + h01 * p1 + h11 * (v1 * dt);
}

export class NetClient {
  private ws: WebSocket | null = null;
  private intentionalClose = false;
  private ring: BufferedSnapshot[] = [];
  private lastSnapTick = -1;
  private lastRecvMs = -1;
  private lastServerMs = -1;
  private clockOffsetMs = 0;
  private avgIntervalMs = 1000 / TICK_RATE;
  private jitterMs = 4;
  private renderDelayMs = 52;

  playerId: string | null = null;
  tickRate = TICK_RATE;
  connected = false;
  private billiardsListener: ((packet: BilliardsServerPacket) => void) | null = null;
  private jukeboxListener: ((bars: BarJukeboxState[]) => void) | null = null;

  setBilliardsHandler(handler: ((packet: BilliardsServerPacket) => void) | null) {
    this.billiardsListener = handler;
  }

  setJukeboxHandler(handler: ((bars: BarJukeboxState[]) => void) | null) {
    this.jukeboxListener = handler;
  }

  connect(
    name: string,
    appearance: CharacterAppearance,
    handlers: NetHandlers,
    opts?: { requestedSeed?: number; profile?: JoinProfile },
  ) {
    this.disconnect();
    this.intentionalClose = false;
    this.resetBuffer();
    const proto = location.protocol === "https:" ? "wss:" : "ws:";
    const ws = new WebSocket(`${proto}//${location.host}/ws`);
    this.ws = ws;

    ws.onopen = () => {
      this.connected = true;
      this.send({
        t: "join",
        name,
        version: PROTOCOL_VERSION,
        appearance,
        requestedSeed: opts?.requestedSeed,
        profile: opts?.profile,
      });
    };

    ws.onmessage = (ev) => {
      let msg: ServerMsg;
      try { msg = JSON.parse(String(ev.data)); } catch { return; }
      if (msg.t === "welcome") {
        this.playerId = msg.playerId;
        this.tickRate = msg.tickRate;
        this.avgIntervalMs = 1000 / Math.max(1, msg.tickRate);
        handlers.onWelcome(msg);
      } else if (msg.t === "world_reset") {
        this.resetBuffer();
        handlers.onWorldReset?.(msg.seed);
      } else if (msg.t === "reject") {
        handlers.onReject(msg.reason);
      } else if (msg.t === "snapshot") {
        this.pushSnapshot(msg, performance.now());
        if (msg.events.length > 0) handlers.onEvents(msg.events);
      } else if (msg.t === "billiards") {
        this.billiardsListener?.(msg.packet);
      } else if (msg.t === "jukeboxSync") {
        this.jukeboxListener?.(msg.bars);
      }
    };

    ws.onclose = () => {
      const wasConnected = this.connected;
      this.connected = false;
      if (this.ws === ws) this.ws = null;
      if (this.intentionalClose) {
        this.intentionalClose = false;
        return;
      }
      if (wasConnected) handlers.onDisconnect();
      else handlers.onReject("Não foi possível conectar ao servidor.");
    };

    ws.onerror = () => {
      // onclose cuidará do callback
    };
  }

  disconnect() {
    this.resetBuffer();
    this.connected = false;
    if (this.ws) {
      this.intentionalClose = true;
      try {
        this.ws.close();
      } catch {
        // ignora
      }
      this.ws = null;
    }
  }

  resetBuffer() {
    this.ring.length = 0;
    this.lastSnapTick = -1;
    this.lastRecvMs = -1;
    this.lastServerMs = -1;
    this.clockOffsetMs = 0;
    this.avgIntervalMs = 1000 / TICK_RATE;
    this.jitterMs = 4;
    this.renderDelayMs = 52;
  }

  /** Insere um snapshot no buffer de jitter adaptativo (ignora duplicados/fora de ordem). */
  pushSnapshot(msg: SnapshotMsg, recvMs = performance.now()) {
    if (msg.tick <= this.lastSnapTick) return;
    this.lastSnapTick = msg.tick;

    const serverMs = msg.time * 1000;
    const measuredOffset = recvMs - serverMs;
    if (this.ring.length === 0 || Math.abs(measuredOffset - this.clockOffsetMs) > 250) {
      this.clockOffsetMs = measuredOffset;
    } else {
      this.clockOffsetMs += (measuredOffset - this.clockOffsetMs) * 0.08;
    }

    if (this.lastRecvMs > 0 && this.lastServerMs >= 0) {
      const dtRecv = clamp(recvMs - this.lastRecvMs, 10, 150);
      const dtServ = clamp(serverMs - this.lastServerMs, 10, 150);
      this.avgIntervalMs += (dtServ - this.avgIntervalMs) * 0.15;
      const jitter = Math.abs(dtRecv - dtServ);
      this.jitterMs += (jitter - this.jitterMs) * 0.2;
      const targetDelay = clamp(this.avgIntervalMs * 1.4 + this.jitterMs * 1.2, 42, 180);
      this.renderDelayMs += (targetDelay - this.renderDelayMs) * 0.12;
    }
    this.lastRecvMs = recvMs;
    this.lastServerMs = serverMs;

    const byId = new Map<number, NetEntity>();
    for (const e of msg.entities) byId.set(e.id, e);
    this.ring.push({ snap: msg, serverMs, recvMs, byId });
    if (this.ring.length > MAX_SNAPSHOT_BUFFER) {
      this.ring.shift();
    }
  }

  get latestSnapshot(): SnapshotMsg | null {
    return this.ring.length > 0 ? this.ring[this.ring.length - 1].snap : null;
  }

  get latestWeather(): WeatherState | undefined {
    return this.latestSnapshot?.weather;
  }

  get currentRenderDelayMs(): number {
    return this.renderDelayMs;
  }

  sendInput(msg: InputMsg) { this.send(msg); }
  sendChat(text: string) { this.send({ t: "chat", text }); }
  sendAppearance(appearance: CharacterAppearance) { this.send({ t: "appearance", appearance }); }
  sendPhone(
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
      | "cheat_ally",
    param?: string,
  ) {
    this.send({ t: "phone", action, param });
  }
  sendShop(shop: ShopKind, item: string, color?: string) {
    this.send({ t: "shop", shop, item, color });
  }
  sendInventory(
    action: "use" | "drop" | "to_trunk" | "from_trunk" | "equip_weapon" | "store_weapon",
    index: number,
    vehicleId?: number,
  ) {
    this.send({ t: "inv", action, index, vehicleId });
  }
  sendPing(x: number, y: number, label?: string) {
    this.send({ t: "ping", x, y, label });
  }
  sendChangeSeed(seed: number) {
    this.send({ t: "change_seed", seed });
  }
  sendSandboxPlace(itemId: string, x: number, y: number, rot: number) {
    this.send({ t: "sandbox_place", itemId, x, y, rot });
  }
  sendDialogue(npcId: string, action: "accept" | "continue" | "decline") {
    this.send({ t: "dialogue", npcId, action });
  }
  sendRefuel(vehicleId?: number) {
    this.send({ t: "refuel", vehicleId });
  }
  sendFarm(
    action: "interact_plot" | "process_illicit" | "sell_crops" | "sell_illicit" | "buy_seed",
    plotId?: string,
    itemId?: string,
  ) {
    this.send({ t: "farm", action, plotId, itemId });
  }
  sendBuyVehicle(defId: string, color?: string) {
    this.send({ t: "buy_vehicle", defId, color });
  }
  sendBuyHouse(houseId: string) {
    this.send({ t: "buy_house", houseId });
  }
  sendInterior(
    action: "enter" | "exit" | "rest" | "spawn_garage_car",
    interiorId?: string,
    defId?: string,
  ) {
    this.send({ t: "interior", action, interiorId, defId });
  }
  sendVehicleAction(action: "tow_toggle" | "fork_grab" | "fork_up" | "fork_down" | "tractor_farm") {
    this.send({ t: "vehicle_action", action });
  }
  sendTuneVehicle(part: string, value: number | string | null) {
    this.send({ t: "tune_vehicle", part, value });
  }
  sendSandboxRemove(entityId: number) {
    this.send({ t: "sandbox_remove", entityId });
  }
  sendSandboxClear() {
    this.send({ t: "sandbox_clear" });
  }
  sendSandboxLoad(items: { kind: "prop" | "vehicle"; id: string; x: number; y: number; rot: number; color?: string }[]) {
    this.send({ t: "sandbox_load", items });
  }
  sendBilliards(action: BilliardsClientAction) {
    this.send({ t: "billiards", action });
  }

  sendJukebox(action: JukeboxClientAction) {
    this.send({ t: "jukebox", action });
  }

  private send(msg: ClientMsg) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
    }
  }

  /** Interpola as entidades com Hermite (veículos) + buffer de jitter e extrapolação curta limitada. */
  getInterpolatedEntities(nowMs: number): NetEntity[] {
    const n = this.ring.length;
    if (n === 0) return [];
    if (n === 1) return this.ring[0].snap.entities;

    const renderServerMs = nowMs - this.clockOffsetMs - this.renderDelayMs;

    if (renderServerMs <= this.ring[0].serverMs) {
      return this.ring[0].snap.entities;
    }

    // Procura o par (a, b) que envolve renderServerMs
    for (let i = n - 2; i >= 0; i--) {
      const a = this.ring[i];
      const b = this.ring[i + 1];
      if (renderServerMs >= a.serverMs && renderServerMs <= b.serverMs) {
        const spanMs = Math.max(1, b.serverMs - a.serverMs);
        const alpha = clamp((renderServerMs - a.serverMs) / spanMs, 0, 1);
        const dtSec = spanMs / 1000;

        return b.snap.entities.map((curr) => {
          const prev = a.byId.get(curr.id);
          if (!prev) return curr;
          if (Math.hypot(curr.t.x - prev.t.x, curr.t.y - prev.t.y) > 14) return curr;

          if (curr.vehicle && prev.vehicle) {
            const dotVel = prev.vel.x * curr.vel.x + prev.vel.y * curr.vel.y;
            const linearFallback = dotVel < -0.5 || Math.hypot(curr.t.x - prev.t.x, curr.t.y - prev.t.y) < 0.001;
            const x = linearFallback
              ? lerp(prev.t.x, curr.t.x, alpha)
              : hermite(prev.t.x, prev.vel.x, curr.t.x, curr.vel.x, dtSec, alpha);
            const y = linearFallback
              ? lerp(prev.t.y, curr.t.y, alpha)
              : hermite(prev.t.y, prev.vel.y, curr.t.y, curr.vel.y, dtSec, alpha);
            return {
              ...curr,
              t: {
                x,
                y,
                rot: lerpAngle(prev.t.rot, curr.t.rot, alpha),
              },
              vel: {
                x: lerp(prev.vel.x, curr.vel.x, alpha),
                y: lerp(prev.vel.y, curr.vel.y, alpha),
              },
              vehicle: {
                ...curr.vehicle,
                speed: lerp(prev.vehicle.speed, curr.vehicle.speed, alpha),
                steer: lerp(prev.vehicle.steer, curr.vehicle.steer, alpha),
                airY: lerp(prev.vehicle.airY ?? 0, curr.vehicle.airY ?? 0, alpha),
                airPitch: lerp(prev.vehicle.airPitch ?? 0, curr.vehicle.airPitch ?? 0, alpha),
                ...(curr.vehicle.trailerAngle !== undefined && prev.vehicle.trailerAngle !== undefined
                  ? { trailerAngle: lerpAngle(prev.vehicle.trailerAngle, curr.vehicle.trailerAngle, alpha) }
                  : {}),
              },
            };
          }

          return {
            ...curr,
            t: {
              x: lerp(prev.t.x, curr.t.x, alpha),
              y: lerp(prev.t.y, curr.t.y, alpha),
              rot: lerpAngle(prev.t.rot, curr.t.rot, alpha),
            },
            vel: {
              x: lerp(prev.vel.x, curr.vel.x, alpha),
              y: lerp(prev.vel.y, curr.vel.y, alpha),
            },
            character:
              curr.character && prev.character
                ? {
                    ...curr.character,
                    aim: lerpAngle(prev.character.aim, curr.character.aim, alpha),
                    airY: lerp(prev.character.airY ?? 0, curr.character.airY ?? 0, alpha),
                    airVelY: lerp(prev.character.airVelY ?? 0, curr.character.airVelY ?? 0, alpha),
                    aimPitch:
                      curr.character.aimPitch !== undefined && prev.character.aimPitch !== undefined
                        ? lerp(prev.character.aimPitch, curr.character.aimPitch, alpha)
                        : curr.character.aimPitch,
                  }
                : curr.character,
          };
        });
      }
    }

    // Caso o pacote mais novo ainda esteja a caminho: extrapolação curta limitada (<= 50ms)
    const latest = this.ring[n - 1];
    const extraSec = clamp((renderServerMs - latest.serverMs) / 1000, 0, 0.05);
    if (extraSec <= 0.001) return latest.snap.entities;

    return latest.snap.entities.map((e) => {
      if (e.health?.dead) return e;
      const charAirborne = e.character && ((e.character.airY ?? 0) > 0.001 || (e.character.airVelY ?? 0) > 0.01);
      if (Math.abs(e.vel.x) < 0.02 && Math.abs(e.vel.y) < 0.02 && !charAirborne) return e;
      return {
        ...e,
        t: {
          ...e.t,
          x: e.t.x + e.vel.x * extraSec,
          y: e.t.y + e.vel.y * extraSec,
        },
        ...(charAirborne && e.character
          ? {
              character: {
                ...e.character,
                airY: Math.max(0, (e.character.airY ?? 0) + (e.character.airVelY ?? 0) * extraSec),
              },
            }
          : {}),
      };
    });
  }
}
