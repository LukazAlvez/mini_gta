import { clamp, type VehicleDef } from "@cc/shared";

export interface SpeedometerState {
  def: VehicleDef;
  speed: number;
  hpRatio: number;
  burning: boolean;
  wrecked: boolean;
  handbrake: boolean;
  fuel?: number;
  nitro?: boolean;
  nitroCharge?: number;
  boosting?: boolean;
  flatTires?: number;
}

const GEAR_THRESHOLDS_4 = [0.26, 0.52, 0.78, 1.0];
const GEAR_THRESHOLDS_5 = [0.22, 0.44, 0.66, 0.85, 1.0];
const GEAR_THRESHOLDS_6 = [0.16, 0.32, 0.49, 0.67, 0.84, 1.0];

/** Quantidade de marchas à frente conforme a categoria do veículo. */
export function getVehicleMaxGears(def: Pick<VehicleDef, "id" | "model" | "kind">): number {
  if (def.kind === "boat") return 1;
  if (def.model === "skyline" || def.model === "caminhao" || def.model === "carreta" || def.model === "guincho") {
    return 6;
  }
  if (def.model === "fusca" || def.model === "kombi" || def.model === "trator" || def.model === "empilhadeira") {
    return 4;
  }
  return 5;
}

/** Calcula a marcha atual (R, N, D, 1..maxGears) e o giro relativo (0..1) a partir da velocidade. */
export function computeGear(
  speedMs: number,
  maxSpeedMs: number,
  maxGears = 5,
): { gear: string; rpmRatio: number } {
  if (speedMs < -0.35) {
    return {
      gear: "R",
      rpmRatio: clamp(0.24 + (Math.abs(speedMs) / 6) * 0.72, 0.2, 0.96),
    };
  }
  if (Math.abs(speedMs) < 0.35) {
    return { gear: "N", rpmRatio: 0.14 };
  }

  const safeMax = Math.max(1, maxSpeedMs);
  const ratio = clamp(speedMs / safeMax, 0, 1);
  if (maxGears <= 1) {
    return { gear: "D", rpmRatio: clamp(0.22 + ratio * 0.76, 0.2, 0.98) };
  }

  const gears = Math.max(2, Math.min(6, Math.round(maxGears)));
  const table = gears === 4 ? GEAR_THRESHOLDS_4 : gears === 5 ? GEAR_THRESHOLDS_5 : gears === 6 ? GEAR_THRESHOLDS_6 : null;

  let g = gears;
  let prevCut = 0;
  for (let i = 0; i < gears; i++) {
    const cut = table ? table[i] : (i + 1) / gears;
    if (ratio <= cut || i === gears - 1) {
      g = i + 1;
      const seg = clamp((ratio - prevCut) / Math.max(0.05, cut - prevCut), 0, 1);
      return {
        gear: String(g),
        rpmRatio: clamp(0.28 + seg * 0.68, 0.18, 0.98),
      };
    }
    prevCut = cut;
  }

  return { gear: String(g), rpmRatio: 0.95 };
}

const CSS_W = 172;
const CSS_H = 124;
const START_ANG = (5 * Math.PI) / 6; // 150 deg (baixo-esquerda)
const SWEEP_ANG = (4 * Math.PI) / 3; // 240 deg até baixo-direita

export class Speedometer {
  private card: HTMLDivElement;
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private kmhEl: HTMLSpanElement;
  private gearEl: HTMLSpanElement;
  private ledBrake: HTMLSpanElement;
  private ledLight: HTMLSpanElement;
  private ledWarn: HTMLSpanElement;
  private nameEl: HTMLSpanElement;
  private hpPctEl: HTMLSpanElement;
  private hpFillEl: HTMLDivElement;
  private fuelPctEl: HTMLSpanElement;
  private fuelFillEl: HTMLDivElement;
  private nitroMetaEl: HTMLDivElement;
  private nitroPctEl: HTMLSpanElement;
  private nitroTrackEl: HTMLDivElement;
  private nitroFillEl: HTMLDivElement;
  private tireWarnEl: HTMLDivElement;

  private smoothKmh = 0;
  private smoothRpm = 0.14;
  private visible = false;
  private lastKmhText = "";
  private lastGearText = "";
  private lastGearClass = "speedo-gear";
  private lastName = "";
  private lastHpPct = -1;
  private lastHpColor = "";
  private lastFuelPct = -1;
  private lastNitroPct = -1;
  private lastNitroVisible = false;
  private lastFlatTires = -1;
  private lastBrake = false;
  private lastLight = false;
  private lastWarnState = "";

  constructor(container: HTMLElement) {
    this.card = document.createElement("div");
    this.card.className = "speedo-card hidden";

    const dialWrap = document.createElement("div");
    dialWrap.className = "speedo-dial-wrap";

    this.canvas = document.createElement("canvas");
    this.canvas.className = "speedo-canvas";
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.round(CSS_W * dpr);
    this.canvas.height = Math.round(CSS_H * dpr);
    this.ctx = this.canvas.getContext("2d")!;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const digitalRow = document.createElement("div");
    digitalRow.className = "speedo-digital-row";

    const kmhBox = document.createElement("div");
    kmhBox.className = "speedo-kmh-box";
    this.kmhEl = document.createElement("span");
    this.kmhEl.className = "speedo-kmh";
    this.kmhEl.textContent = "0";
    const unitEl = document.createElement("span");
    unitEl.className = "speedo-unit";
    unitEl.textContent = "KM/H";
    kmhBox.append(this.kmhEl, unitEl);

    this.gearEl = document.createElement("span");
    this.gearEl.className = "speedo-gear neutral";
    this.gearEl.textContent = "N";
    digitalRow.append(kmhBox, this.gearEl);

    dialWrap.append(this.canvas, digitalRow);

    const leds = document.createElement("div");
    leds.className = "speedo-leds";
    this.ledBrake = document.createElement("span");
    this.ledBrake.className = "speedo-led";
    this.ledBrake.textContent = "P";
    this.ledLight = document.createElement("span");
    this.ledLight.className = "speedo-led";
    this.ledLight.textContent = "💡";
    this.ledWarn = document.createElement("span");
    this.ledWarn.className = "speedo-led";
    this.ledWarn.textContent = "⚠";
    leds.append(this.ledBrake, this.ledLight, this.ledWarn);

    const meta = document.createElement("div");
    meta.className = "speedo-meta";
    this.nameEl = document.createElement("span");
    this.nameEl.className = "speedo-name";
    this.hpPctEl = document.createElement("span");
    this.hpPctEl.className = "speedo-hp-pct";
    meta.append(this.nameEl, this.hpPctEl);

    const track = document.createElement("div");
    track.className = "speedo-hp-track";
    this.hpFillEl = document.createElement("div");
    this.hpFillEl.className = "speedo-hp-fill";
    track.append(this.hpFillEl);

    const fuelMeta = document.createElement("div");
    fuelMeta.className = "speedo-meta";
    fuelMeta.style.marginTop = "4px";
    const fuelLbl = document.createElement("span");
    fuelLbl.className = "speedo-name";
    fuelLbl.textContent = "⛽ Combustível";
    this.fuelPctEl = document.createElement("span");
    this.fuelPctEl.className = "speedo-hp-pct";
    fuelMeta.append(fuelLbl, this.fuelPctEl);

    const fuelTrack = document.createElement("div");
    fuelTrack.className = "speedo-hp-track";
    this.fuelFillEl = document.createElement("div");
    this.fuelFillEl.className = "speedo-hp-fill";
    fuelTrack.append(this.fuelFillEl);

    this.nitroMetaEl = document.createElement("div");
    this.nitroMetaEl.className = "speedo-meta";
    this.nitroMetaEl.style.marginTop = "4px";
    this.nitroMetaEl.style.display = "none";
    const nitroLbl = document.createElement("span");
    nitroLbl.className = "speedo-name";
    nitroLbl.textContent = "⚡ NITRO (SHIFT)";
    this.nitroPctEl = document.createElement("span");
    this.nitroPctEl.className = "speedo-hp-pct";
    this.nitroMetaEl.append(nitroLbl, this.nitroPctEl);

    this.nitroTrackEl = document.createElement("div");
    this.nitroTrackEl.className = "speedo-hp-track";
    this.nitroTrackEl.style.display = "none";
    this.nitroFillEl = document.createElement("div");
    this.nitroFillEl.className = "speedo-hp-fill";
    this.nitroTrackEl.append(this.nitroFillEl);

    this.tireWarnEl = document.createElement("div");
    this.tireWarnEl.style.cssText =
      "display:none;margin-top:4px;font-size:10px;font-weight:800;color:#fb923c;text-align:center;";

    this.card.append(dialWrap, leds, meta, track, fuelMeta, fuelTrack, this.nitroMetaEl, this.nitroTrackEl, this.tireWarnEl);
    container.replaceChildren(this.card);
  }

  hide() {
    if (!this.visible) return;
    this.visible = false;
    this.smoothKmh = 0;
    this.smoothRpm = 0.14;
    this.card.classList.add("hidden");
  }

  update(dt: number, vehicle: SpeedometerState | null, nightFactor = 0) {
    if (!vehicle) {
      this.hide();
      return;
    }
    if (!this.visible) {
      this.visible = true;
      this.card.classList.remove("hidden");
    }

    const rawKmh = Math.abs(vehicle.speed) * 3.6;
    const damp = 1 - Math.exp(-16 * Math.max(0.001, dt));
    this.smoothKmh += (rawKmh - this.smoothKmh) * damp;
    if (rawKmh < 0.2 && this.smoothKmh < 0.2) this.smoothKmh = 0;

    const { gear, rpmRatio } = computeGear(vehicle.speed, vehicle.def.maxSpeed, getVehicleMaxGears(vehicle.def));
    this.smoothRpm += (rpmRatio - this.smoothRpm) * (1 - Math.exp(-14 * Math.max(0.001, dt)));

    const dialMax = Math.max(80, Math.ceil((vehicle.def.maxSpeed * 3.6) / 20) * 20);
    this.drawDial(dialMax, nightFactor);

    // Digital km/h + marcha
    const kmhText = String(Math.round(this.smoothKmh));
    if (kmhText !== this.lastKmhText) {
      this.lastKmhText = kmhText;
      this.kmhEl.textContent = kmhText;
    }
    if (gear !== this.lastGearText) {
      this.lastGearText = gear;
      this.gearEl.textContent = gear;
    }
    const gearCls = gear === "R" ? "speedo-gear reverse" : gear === "N" ? "speedo-gear neutral" : "speedo-gear";
    if (gearCls !== this.lastGearClass) {
      this.lastGearClass = gearCls;
      this.gearEl.className = gearCls;
    }

    // Luzes espia do painel
    const brakeOn = vehicle.handbrake && !vehicle.wrecked;
    if (brakeOn !== this.lastBrake) {
      this.lastBrake = brakeOn;
      this.ledBrake.className = brakeOn ? "speedo-led on-brake" : "speedo-led";
    }
    const lightsOn = nightFactor > 0.08 && !vehicle.wrecked;
    if (lightsOn !== this.lastLight) {
      this.lastLight = lightsOn;
      this.ledLight.className = lightsOn ? "speedo-led on-light" : "speedo-led";
    }
    const warnState = vehicle.burning || vehicle.wrecked ? "crit" : vehicle.hpRatio < 0.45 ? "warn" : "ok";
    if (warnState !== this.lastWarnState) {
      this.lastWarnState = warnState;
      this.ledWarn.className =
        warnState === "crit" ? "speedo-led on-crit" : warnState === "warn" ? "speedo-led on-warn" : "speedo-led";
    }

    // Nome do carro e lataria
    if (vehicle.def.name !== this.lastName) {
      this.lastName = vehicle.def.name;
      this.nameEl.textContent = vehicle.def.name;
    }
    const hpPct = Math.max(0, Math.min(100, Math.round(vehicle.hpRatio * 100)));
    if (hpPct !== this.lastHpPct) {
      this.lastHpPct = hpPct;
      this.hpPctEl.textContent = `Lataria ${hpPct}%`;
      this.hpFillEl.style.width = `${hpPct}%`;
      const hpColor = hpPct <= 30 || vehicle.burning ? "#e74c3c" : hpPct <= 60 ? "#f39c12" : "#2ecc71";
      if (hpColor !== this.lastHpColor) {
        this.lastHpColor = hpColor;
        this.hpFillEl.style.backgroundColor = hpColor;
      }
    }

    const fuelPct = Math.max(0, Math.min(100, Math.round(vehicle.fuel ?? 100)));
    if (fuelPct !== this.lastFuelPct) {
      this.lastFuelPct = fuelPct;
      this.fuelPctEl.textContent = `${fuelPct}%`;
      this.fuelFillEl.style.width = `${fuelPct}%`;
      this.fuelFillEl.style.backgroundColor = fuelPct <= 18 ? "#ef4444" : fuelPct <= 40 ? "#f59e0b" : "#38bdf8";
    }

    const showNitro = !!vehicle.nitro;
    if (showNitro !== this.lastNitroVisible) {
      this.lastNitroVisible = showNitro;
      this.nitroMetaEl.style.display = showNitro ? "" : "none";
      this.nitroTrackEl.style.display = showNitro ? "" : "none";
    }
    if (showNitro) {
      const nPct = Math.max(0, Math.min(100, Math.round(vehicle.nitroCharge ?? 100)));
      if (nPct !== this.lastNitroPct || vehicle.boosting) {
        this.lastNitroPct = nPct;
        this.nitroPctEl.textContent = vehicle.boosting ? "ATIVO!" : `${nPct}%`;
        this.nitroFillEl.style.width = `${nPct}%`;
        this.nitroFillEl.style.backgroundColor = vehicle.boosting ? "#67e8f9" : "#3b82f6";
      }
    }

    const flat = vehicle.flatTires ?? 0;
    if (flat !== this.lastFlatTires) {
      this.lastFlatTires = flat;
      this.tireWarnEl.style.display = flat > 0 ? "block" : "none";
      if (flat > 0) this.tireWarnEl.textContent = `🛞 ${flat} pneu(s) furado(s)`;
    }
  }

  private drawDial(dialMax: number, nightFactor: number) {
    const ctx = this.ctx;
    ctx.clearRect(0, 0, CSS_W, CSS_H);

    const cx = CSS_W * 0.5;
    const cy = 66;
    const outerR = 56;
    const endAng = START_ANG + SWEEP_ANG;

    // Brilho âmbar noturno do painel
    if (nightFactor > 0.1) {
      const glow = ctx.createRadialGradient(cx, cy, 8, cx, cy, outerR + 4);
      glow.addColorStop(0, `rgba(249, 180, 32, ${(0.22 * nightFactor).toFixed(3)})`);
      glow.addColorStop(1, "rgba(249, 180, 32, 0)");
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(cx, cy, outerR + 4, 0, Math.PI * 2);
      ctx.fill();
    }

    // Fundo do mostrador circular
    ctx.beginPath();
    ctx.arc(cx, cy, outerR, START_ANG - 0.12, endAng + 0.12);
    ctx.lineWidth = 7;
    ctx.strokeStyle = "rgba(255, 224, 168, 0.1)";
    ctx.stroke();

    // Arco de fundo colorido (dourado -> âmbar -> vermelho)
    const split70 = START_ANG + SWEEP_ANG * 0.7;
    const split88 = START_ANG + SWEEP_ANG * 0.88;
    const segments: Array<[number, number, string]> = [
      [START_ANG, split70, "rgba(249, 200, 14, 0.25)"],
      [split70, split88, "rgba(243, 156, 18, 0.35)"],
      [split88, endAng, "rgba(231, 76, 60, 0.45)"],
    ];
    ctx.lineCap = "butt";
    for (const [a0, a1, col] of segments) {
      ctx.beginPath();
      ctx.arc(cx, cy, outerR - 1, a0, a1);
      ctx.lineWidth = 5;
      ctx.strokeStyle = col;
      ctx.stroke();
    }

    // Arco de RPM iluminado ativo
    const rpmAng = START_ANG + SWEEP_ANG * clamp(this.smoothRpm, 0, 1);
    ctx.beginPath();
    ctx.arc(cx, cy, outerR - 8, START_ANG, rpmAng);
    ctx.lineWidth = 3;
    ctx.strokeStyle = this.smoothRpm > 0.86 ? "#ff5b47" : "#f9c80e";
    ctx.stroke();

    // Marcações e números a cada 10 / 20 km/h
    ctx.font = '700 8.5px "Rubik", system-ui, sans-serif';
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    for (let v = 0; v <= dialMax; v += 10) {
      const t = v / dialMax;
      const ang = START_ANG + SWEEP_ANG * t;
      const major = v % 20 === 0;
      const rIn = outerR - (major ? 10 : 6);
      const rOut = outerR - 1;

      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(ang) * rIn, cy + Math.sin(ang) * rIn);
      ctx.lineTo(cx + Math.cos(ang) * rOut, cy + Math.sin(ang) * rOut);
      ctx.lineWidth = major ? 2 : 1;
      ctx.strokeStyle = t >= 0.85 ? "#ff7666" : major ? "#fff3c4" : "rgba(255, 226, 168, 0.55)";
      ctx.stroke();

      if (major) {
        const rLbl = outerR - 18;
        ctx.fillStyle = t >= 0.85 ? "#ff988c" : "#ffe9c0";
        ctx.fillText(String(v), cx + Math.cos(ang) * rLbl, cy + Math.sin(ang) * rLbl);
      }
    }

    // Ponteiro luminoso
    const speedRatio = clamp(this.smoothKmh / dialMax, 0, 1.04);
    const needleAng = START_ANG + SWEEP_ANG * speedRatio;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(needleAng);
    if (nightFactor > 0.1) {
      ctx.shadowColor = "rgba(255, 85, 50, 0.7)";
      ctx.shadowBlur = 6 * nightFactor;
    }
    ctx.beginPath();
    ctx.moveTo(-7, -2);
    ctx.lineTo(outerR - 6, 0);
    ctx.lineTo(-7, 2);
    ctx.closePath();
    ctx.fillStyle = "#ff4d36";
    ctx.fill();
    ctx.restore();

    // Cubo central do ponteiro
    ctx.beginPath();
    ctx.arc(cx, cy, 5.5, 0, Math.PI * 2);
    ctx.fillStyle = "#f9c80e";
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = "#1b1006";
    ctx.stroke();
  }
}
