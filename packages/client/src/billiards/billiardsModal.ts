import "./billiards.css";
import {
  BALL_VISUALS,
  BILLIARDS_BETS,
  type BallGroup,
  type BallState,
  type BilliardsAimState,
  type BilliardsBet,
  type BilliardsClientAction,
  type BilliardsMode,
  type BilliardsSeatId,
  type BilliardsSeatSlot,
  type BilliardsServerPacket,
  type BilliardsTableState,
  type PhysicsEvent,
} from "@cc/shared";
import { BilliardsScene3D, type CameraPreset, type PointerInteractionMode } from "./scene3d";
import { billiardsSoundEngine } from "./soundEngine";

export interface BilliardsModalCallbacks {
  onAction(action: BilliardsClientAction): void;
  onClose(): void;
  getLocalMoney(): number;
  getLocalPlayerId(): string | null;
}

const MODE_LABELS: Record<BilliardsMode, string> = {
  vs_ai: "🤖 Contra Máquina",
  "1v1": "⚔️ 1x1",
  "2v2": "👥 2x2 Duplas",
  ffa: "🎯 Todos vs Todos",
};

const RULE_DESCRIPTIONS: Record<BilliardsMode, string> = {
  vs_ai: "Regra Bola 8: escolha Lisas (1–7) ou Listradas (9–15) e encaçape a Bola 8 por último contra a máquina.",
  "1v1": "Regra Bola 8: 2 jogadores disputam Lisas vs Listradas e decidem na Bola 8.",
  "2v2": "2x2 em Duplas (Bola 8): Dupla A vs Dupla B. Quem encaçapa continua tacando até errar; ao passar a vez, na próxima rodada joga o parceiro.",
  ffa: "Todos contra Todos (3 jogadores): 5 bolas para cada (J1: 1–5, J2: 6–10, J3: 11–15). Vence quem encaçapar todas as suas 5 bolas primeiro!",
};

function renderMiniBallsHtml(ids: readonly number[], balls: BallState[]): string {
  return ids
    .map((id) => {
      const b = balls.find((x) => x.id === id);
      const pocketed = b?.pocketed ?? false;
      const spec = BALL_VISUALS[id];
      const bg = spec?.stripe
        ? `linear-gradient(180deg, #f5f1e6 22%, ${spec.color} 22%, ${spec.color} 78%, #f5f1e6 78%)`
        : (spec?.color ?? "#fff");
      return `<span class="bil-mini-ball ${pocketed ? "pocketed" : ""}" style="background:${bg}" title="${spec?.label ?? id}"><span class="bil-mini-ball-num">${id}</span></span>`;
    })
    .join("");
}

function renderGroupHtml(group: BallGroup | null, balls: BallState[]): string {
  if (!group) return `<span style="font-size:11px;color:#9ca3af">Mesa aberta</span>`;
  const ids = group === "solids" ? [1, 2, 3, 4, 5, 6, 7] : [9, 10, 11, 12, 13, 14, 15];
  const label = group === "solids" ? "Lisas" : "Listradas";
  return `<div style="display:flex;align-items:center;gap:6px"><span style="font-size:11px;color:#d1d5db">${label}</span><div class="bil-ball-rack">${renderMiniBallsHtml(ids, balls)}</div></div>`;
}

export class BilliardsModal {
  private _isOpen = false;
  private table: BilliardsTableState | null = null;
  private yourSeat: BilliardsSeatId | "spectator" | null = null;
  private scene3d: BilliardsScene3D | null = null;

  private spinX = 0;
  private spinY = 0;
  private power = 0.55;
  private showGuide = true;
  private interactionMode: PointerInteractionMode = "aim";
  private cameraPreset: CameraPreset = "free";
  private lastSoundStep = -1;
  private lastPayout = 0;
  private toastTimer: number | null = null;

  // DOM nodes
  private wrap: HTMLDivElement;
  private canvasHost: HTMLDivElement;
  private topbarMain: HTMLDivElement;
  private pullGauge: HTMLDivElement;
  private pullBarFill: HTMLDivElement;
  private pullPctEl: HTMLSpanElement;
  private toastEl: HTMLDivElement;
  private bottombar: HTMLDivElement;
  private spinPad: HTMLDivElement;
  private spinDot: HTMLSpanElement;
  private spinLabelEl: HTMLSpanElement;
  private spinZeroBtn: HTMLButtonElement;
  private powerSlider: HTMLInputElement;
  private powerValEl: HTMLSpanElement;
  private shootBtn: HTMLButtonElement;
  private modeAimBtn: HTMLButtonElement;
  private modeOrbitBtn: HTMLButtonElement;
  private guideBtn: HTMLButtonElement;
  private camBtns = new Map<CameraPreset, HTMLButtonElement>();
  private modalOverlay: HTMLDivElement;
  private cardEl: HTMLDivElement;

  constructor(
    private readonly root: HTMLElement,
    private readonly cb: BilliardsModalCallbacks,
  ) {
    this.root.classList.add("hidden");

    this.wrap = document.createElement("div");
    this.wrap.className = "bil-wrap";

    this.canvasHost = document.createElement("div");
    this.canvasHost.className = "bil-canvas-host mode-aim";

    // Top bar
    const topbar = document.createElement("div");
    topbar.className = "bil-topbar";
    this.topbarMain = document.createElement("div");
    this.topbarMain.className = "bil-topbar-main";
    const exitTopBtn = document.createElement("button");
    exitTopBtn.type = "button";
    exitTopBtn.className = "bil-exit-top";
    exitTopBtn.textContent = "🚪 Sair [ESC]";
    exitTopBtn.addEventListener("click", () => this.requestClose());
    topbar.append(this.topbarMain, exitTopBtn);

    // Pull gauge
    this.pullGauge = document.createElement("div");
    this.pullGauge.className = "bil-pull-gauge hidden";
    const pullLbl = document.createElement("span");
    pullLbl.textContent = "Força da Tacada";
    const pullBarBg = document.createElement("div");
    pullBarBg.className = "bil-pull-bar-bg";
    this.pullBarFill = document.createElement("div");
    this.pullBarFill.className = "bil-pull-bar-fill";
    pullBarBg.append(this.pullBarFill);
    this.pullPctEl = document.createElement("span");
    this.pullPctEl.style.fontWeight = "700";
    this.pullPctEl.style.minWidth = "34px";
    this.pullPctEl.textContent = "0%";
    this.pullGauge.append(pullLbl, pullBarBg, this.pullPctEl);

    // Toast
    this.toastEl = document.createElement("div");
    this.toastEl.className = "bil-toast hidden";

    // Bottom bar
    this.bottombar = document.createElement("div");
    this.bottombar.className = "bil-bottombar hidden";

    // Left: Spin + aim/orbit toggle
    const leftGrp = document.createElement("div");
    leftGrp.className = "bil-spin-wrap";

    this.spinPad = document.createElement("div");
    this.spinPad.className = "bil-spin-pad";
    const chH = document.createElement("span");
    chH.className = "bil-spin-ch-h";
    const chV = document.createElement("span");
    chV.className = "bil-spin-ch-v";
    this.spinDot = document.createElement("span");
    this.spinDot.className = "bil-spin-dot";
    this.spinPad.append(chH, chV, this.spinDot);

    let spinDragging = false;
    const updateSpinFromPointer = (cx: number, cy: number) => {
      if (!this.canLocalPlay()) return;
      const rect = this.spinPad.getBoundingClientRect();
      const radius = rect.width / 2;
      let nx = (cx - (rect.left + radius)) / (radius * 0.78);
      let ny = -(cy - (rect.top + radius)) / (radius * 0.78);
      const mag = Math.hypot(nx, ny);
      if (mag > 1) {
        nx /= mag;
        ny /= mag;
      }
      this.spinX = Number(nx.toFixed(2));
      this.spinY = Number(ny.toFixed(2));
      this.syncSpinUi();
      if (this.scene3d) {
        this.cb.onAction({
          kind: "aim",
          angle: this.scene3d.aimAngle,
          power: this.power,
          spinX: this.spinX,
          spinY: this.spinY,
        });
      }
    };
    this.spinPad.addEventListener("pointerdown", (e) => {
      if (!this.canLocalPlay()) return;
      spinDragging = true;
      this.spinPad.setPointerCapture(e.pointerId);
      updateSpinFromPointer(e.clientX, e.clientY);
    });
    this.spinPad.addEventListener("pointermove", (e) => {
      if (spinDragging) updateSpinFromPointer(e.clientX, e.clientY);
    });
    this.spinPad.addEventListener("pointerup", (e) => {
      spinDragging = false;
      if (this.spinPad.hasPointerCapture(e.pointerId)) {
        this.spinPad.releasePointerCapture(e.pointerId);
      }
    });

    const spinTextBox = document.createElement("div");
    spinTextBox.style.display = "flex";
    spinTextBox.style.flexDirection = "column";
    spinTextBox.style.minWidth = "86px";
    const spinTop = document.createElement("div");
    spinTop.style.display = "flex";
    spinTop.style.justifyContent = "space-between";
    spinTop.style.fontSize = "11px";
    spinTop.style.color = "#b8b4a7";
    spinTop.innerHTML = "<span>Efeito</span>";
    this.spinZeroBtn = document.createElement("button");
    this.spinZeroBtn.type = "button";
    this.spinZeroBtn.textContent = "Zerar";
    this.spinZeroBtn.style.cssText = "background:none;border:none;color:#f59e0b;cursor:pointer;font-size:11px;padding:0;";
    this.spinZeroBtn.addEventListener("click", () => {
      this.spinX = 0;
      this.spinY = 0;
      this.syncSpinUi();
    });
    spinTop.append(this.spinZeroBtn);
    this.spinLabelEl = document.createElement("span");
    this.spinLabelEl.style.fontSize = "12px";
    this.spinLabelEl.style.fontWeight = "600";
    spinTextBox.append(spinTop, this.spinLabelEl);

    this.modeAimBtn = document.createElement("button");
    this.modeAimBtn.type = "button";
    this.modeAimBtn.className = "bil-btn active";
    this.modeAimBtn.textContent = "🎯 Mirar";
    this.modeAimBtn.addEventListener("click", () => this.setInteractionMode("aim"));

    this.modeOrbitBtn = document.createElement("button");
    this.modeOrbitBtn.type = "button";
    this.modeOrbitBtn.className = "bil-btn";
    this.modeOrbitBtn.textContent = "🔄 Câmera";
    this.modeOrbitBtn.addEventListener("click", () => this.setInteractionMode("orbit"));

    leftGrp.append(this.spinPad, spinTextBox, this.modeAimBtn, this.modeOrbitBtn);

    // Center: Power + Shoot
    const centerGrp = document.createElement("div");
    centerGrp.className = "bil-power-wrap";
    const pLbl = document.createElement("span");
    pLbl.textContent = "Força";
    pLbl.style.fontSize = "12px";
    pLbl.style.color = "#b8b4a7";
    this.powerSlider = document.createElement("input");
    this.powerSlider.type = "range";
    this.powerSlider.min = "5";
    this.powerSlider.max = "100";
    this.powerSlider.value = "55";
    this.powerSlider.className = "bil-power-slider";
    this.powerSlider.addEventListener("input", () => {
      const p = Math.max(5, Math.min(100, parseInt(this.powerSlider.value, 10) || 55)) / 100;
      this.power = p;
      this.powerValEl.textContent = `${Math.round(p * 100)}%`;
      this.scene3d?.setExternalPower(p);
    });
    this.powerValEl = document.createElement("span");
    this.powerValEl.style.cssText = "font-size:12px;font-weight:700;min-width:34px;";
    this.powerValEl.textContent = "55%";

    this.shootBtn = document.createElement("button");
    this.shootBtn.type = "button";
    this.shootBtn.className = "bil-btn primary";
    this.shootBtn.textContent = "⚡ Tacar [Espaço]";
    this.shootBtn.addEventListener("click", () => {
      if (!this.canLocalPlay() || !this.scene3d || this.table?.phase !== "AIMING") return;
      this.fireShot(this.scene3d.aimAngle, this.power);
    });
    centerGrp.append(pLbl, this.powerSlider, this.powerValEl, this.shootBtn);

    // Right: Camera Presets + Guide toggle
    const rightGrp = document.createElement("div");
    rightGrp.className = "bil-cam-group";
    const presets: Array<[CameraPreset, string]> = [
      ["free", "Livre"],
      ["behind_cue", "Atrás"],
      ["top_down", "Topo"],
      ["bar_view", "Bar"],
    ];
    for (const [id, lbl] of presets) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `bil-btn ${id === "free" ? "active" : ""}`;
      btn.textContent = lbl;
      btn.addEventListener("click", () => {
        this.cameraPreset = id;
        for (const [pid, b] of this.camBtns) {
          b.classList.toggle("active", pid === id);
        }
        this.scene3d?.setCameraPreset(id);
      });
      this.camBtns.set(id, btn);
      rightGrp.append(btn);
    }

    this.guideBtn = document.createElement("button");
    this.guideBtn.type = "button";
    this.guideBtn.className = "bil-btn active";
    this.guideBtn.textContent = "Guia: ON";
    this.guideBtn.addEventListener("click", () => {
      this.showGuide = !this.showGuide;
      this.guideBtn.classList.toggle("active", this.showGuide);
      this.guideBtn.textContent = this.showGuide ? "Guia: ON" : "Guia: OFF";
      this.scene3d?.setShowGuide(this.showGuide);
    });
    rightGrp.append(this.guideBtn);

    this.bottombar.append(leftGrp, centerGrp, rightGrp);

    // Modal Card container (Lobby & Game Over)
    this.modalOverlay = document.createElement("div");
    this.modalOverlay.className = "bil-modal-overlay hidden";
    this.cardEl = document.createElement("div");
    this.cardEl.className = "bil-card";
    this.modalOverlay.append(this.cardEl);

    this.wrap.append(
      this.canvasHost,
      topbar,
      this.pullGauge,
      this.toastEl,
      this.bottombar,
      this.modalOverlay,
    );
    this.root.append(this.wrap);
    this.syncSpinUi();
  }

  get isOpen(): boolean {
    return this._isOpen;
  }

  setMuted(muted: boolean) {
    billiardsSoundEngine.setMuted(muted);
  }

  openLoading() {
    this._isOpen = true;
    this.root.classList.remove("hidden");
    billiardsSoundEngine.unlock();
  }

  requestClose() {
    if (!this._isOpen) return;
    this.cb.onAction({ kind: "leave" });
    this.closeLocally();
  }

  handleEscape(): boolean {
    if (!this._isOpen) return false;
    if (this.scene3d?.isPullingActive()) {
      this.scene3d.cancelPull();
      return true;
    }
    this.requestClose();
    return true;
  }

  closeLocally() {
    if (!this._isOpen && !this.scene3d) return;
    this._isOpen = false;
    this.table = null;
    this.yourSeat = null;
    this.root.classList.add("hidden");
    this.pullGauge.classList.add("hidden");
    if (this.scene3d) {
      this.scene3d.dispose();
      this.scene3d = null;
    }
    this.cb.onClose();
  }

  handlePacket(pkt: BilliardsServerPacket) {
    switch (pkt.kind) {
      case "state": {
        this._isOpen = true;
        this.root.classList.remove("hidden");
        billiardsSoundEngine.unlock();
        if (pkt.table.phase === "LOBBY") this.lastPayout = 0;
        this.table = pkt.table;
        this.yourSeat = pkt.yourSeat;
        this.ensureScene(pkt.table);
        this.scene3d?.setTableState(pkt.table, pkt.yourSeat);
        this.renderUi();
        break;
      }
      case "aim": {
        if (this.table && this.table.tableId === pkt.tableId) {
          this.scene3d?.setRemoteAim(pkt.aim);
        }
        break;
      }
      case "shot_accepted": {
        if (this.table && this.table.tableId === pkt.tableId) {
          this.lastSoundStep = -1;
          this.table = { ...this.table, phase: "SIMULATING", aim: null };
          this.scene3d?.startSimulation(pkt.balls);
          billiardsSoundEngine.playCueStrike(pkt.shot.power);
          this.renderUi();
        }
        break;
      }
      case "physics_sync": {
        if (this.table && this.table.tableId === pkt.tableId) {
          this.playServerEvents(pkt.events);
          this.scene3d?.syncPhysics(pkt.balls);
        }
        break;
      }
      case "turn_resolved": {
        this.table = pkt.table;
        const myId = this.cb.getLocalPlayerId();
        this.lastPayout = myId && pkt.payoutByPlayer ? (pkt.payoutByPlayer[myId] ?? 0) : 0;
        this.scene3d?.setTableState(pkt.table, this.yourSeat);
        if (pkt.summary.winnerSeats.length > 0) {
          billiardsSoundEngine.playVictory();
        }
        this.renderUi();
        break;
      }
      case "error": {
        this.showError(pkt.message);
        break;
      }
      case "closed": {
        this.closeLocally();
        break;
      }
    }
  }

  private ensureScene(table: BilliardsTableState) {
    if (this.scene3d) return;
    this.scene3d = new BilliardsScene3D(this.canvasHost, table, {
      onPowerChange: (p) => {
        if (p > 0.01) {
          this.power = p;
          this.powerSlider.value = String(Math.round(p * 100));
          this.powerValEl.textContent = `${Math.round(p * 100)}%`;
        }
      },
      onPullReadout: (pct) => {
        if (pct > 2) {
          this.pullGauge.classList.remove("hidden");
          this.pullBarFill.style.width = `${pct}%`;
          this.pullPctEl.textContent = `${pct}%`;
        } else {
          this.pullGauge.classList.add("hidden");
        }
      },
      onAimChange: (angle, power) => {
        this.cb.onAction({
          kind: "aim",
          angle,
          power,
          spinX: this.spinX,
          spinY: this.spinY,
        });
      },
      onFireShot: (angle, power) => {
        this.fireShot(angle, power);
      },
      onPlaceCueBall: (x, y) => {
        this.cb.onAction({ kind: "place_cue", x, y });
      },
    });
    this.scene3d.setShowGuide(this.showGuide);
    this.scene3d.setExternalPower(this.power);
    this.scene3d.setInteractionMode(this.interactionMode);
  }

  private fireShot(angle: number, power: number) {
    billiardsSoundEngine.unlock();
    const seqId = `gta-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    this.cb.onAction({
      kind: "shot",
      shot: {
        seqId,
        angle,
        power: Math.max(0.04, Math.min(1, power)),
        spinX: this.spinX,
        spinY: this.spinY,
      },
    });
  }

  private setInteractionMode(mode: PointerInteractionMode) {
    this.interactionMode = mode;
    this.canvasHost.classList.toggle("mode-aim", mode === "aim");
    this.canvasHost.classList.toggle("mode-orbit", mode === "orbit");
    this.modeAimBtn.classList.toggle("active", mode === "aim");
    this.modeOrbitBtn.classList.toggle("active", mode === "orbit");
    this.scene3d?.setInteractionMode(mode);
  }

  private canLocalPlay(): boolean {
    if (!this.table) return false;
    if (this.table.phase !== "AIMING" && this.table.phase !== "BALL_IN_HAND") return false;
    return this.yourSeat !== null && this.yourSeat !== "spectator" && this.yourSeat === this.table.turnSeat;
  }

  private syncSpinUi() {
    this.spinDot.style.left = `${50 + this.spinX * 36}%`;
    this.spinDot.style.top = `${50 - this.spinY * 36}%`;
    const hasSpin = Math.abs(this.spinX) > 0.05 || Math.abs(this.spinY) > 0.05;
    this.spinZeroBtn.style.visibility = hasSpin ? "visible" : "hidden";
    if (!hasSpin) {
      this.spinLabelEl.textContent = "Centro";
    } else {
      const parts: string[] = [];
      if (this.spinY > 0.18) parts.push("Seguida");
      else if (this.spinY < -0.18) parts.push("Puxada");
      if (this.spinX > 0.18) parts.push("Dir.");
      else if (this.spinX < -0.18) parts.push("Esq.");
      this.spinLabelEl.textContent = parts.length > 0 ? parts.join(" · ") : "Sutil";
    }
  }

  private playServerEvents(events: PhysicsEvent[]) {
    let played = 0;
    for (const ev of events) {
      if (ev.step <= this.lastSoundStep) continue;
      if (played >= 3) break;
      if (ev.type === "pocket") {
        billiardsSoundEngine.playPocketDrop(ev.intensity);
        played++;
      } else if (ev.type === "ball_ball") {
        billiardsSoundEngine.playBallClack(ev.intensity);
        played++;
      } else if (ev.type === "ball_rail") {
        billiardsSoundEngine.playRailThud(ev.intensity);
        played++;
      }
      this.lastSoundStep = Math.max(this.lastSoundStep, ev.step);
    }
  }

  private showError(msg: string) {
    this.toastEl.textContent = msg;
    this.toastEl.classList.remove("hidden");
    if (this.toastTimer != null) window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => {
      this.toastEl.classList.add("hidden");
      this.toastTimer = null;
    }, 2800);
  }

  private renderUi() {
    const t = this.table;
    if (!t) return;

    this.renderTopBar(t);

    const canShoot = this.canLocalPlay() && t.phase === "AIMING";
    const canEdit = this.canLocalPlay();
    this.spinPad.classList.toggle("disabled", !canEdit);
    this.powerSlider.disabled = !canShoot;
    this.shootBtn.disabled = !canShoot;

    if (t.phase === "LOBBY") {
      this.bottombar.classList.add("hidden");
      this.modalOverlay.classList.remove("hidden");
      this.renderLobbyCard(t);
    } else if (t.phase === "GAME_OVER") {
      this.bottombar.classList.add("hidden");
      this.modalOverlay.classList.remove("hidden");
      this.renderGameOverCard(t);
    } else {
      this.modalOverlay.classList.add("hidden");
      this.bottombar.classList.remove("hidden");
    }
  }

  private renderTopBar(t: BilliardsTableState) {
    const turnSlot = t.seats.find((s) => s.seat === t.turnSeat);
    const headline =
      t.phase === "LOBBY"
        ? "Configurando mesa no lobby..."
        : t.phase === "GAME_OVER"
          ? t.winReason || "Partida encerrada"
          : t.phase === "BALL_IN_HAND"
            ? `${turnSlot?.name ?? "Jogador"}: posicione a bola branca na mesa`
            : t.lastTurnSummary?.message
              ? t.lastTurnSummary.message
              : t.isBreakShot
                ? `Tacada de saída · ${turnSlot?.name ?? "Jogador"}`
                : `Vez de ${turnSlot?.name ?? "Jogador"}`;

    const potPill = t.pot > 0 ? `<span class="bil-pill">💰 Pote R$ ${t.pot}</span>` : "";
    const specPill = this.yourSeat === "spectator" ? `<span class="bil-spec-pill">👁️ Espectador</span>` : "";
    const turnStatusBadge = (s: BilliardsSeatSlot) => {
      if (t.phase === "GAME_OVER") {
        return t.winnerSeats.includes(s.seat) ? "🏆 Campeão" : "Fim";
      }
      if (t.turnSeat !== s.seat) return "";
      if (t.phase === "BALL_IN_HAND") return "Bola na mão";
      if (t.phase === "SIMULATING") return "Rolando";
      return this.yourSeat === s.seat ? "▶ Sua vez" : "▶ Jogando";
    };

    if (t.mode === "ffa") {
      const cardsHtml = t.seats
        .map((s) => {
          const isTurn = t.phase !== "LOBBY" && t.phase !== "GAME_OVER" && t.turnSeat === s.seat;
          const balls = s.targetBalls ?? [];
          return `
            <div class="bil-score-card ${isTurn ? "active" : ""}">
              <div class="bil-score-head">
                <span class="bil-score-name">${this.esc(s.name)}</span>
                <span class="bil-score-turn">${turnStatusBadge(s)}</span>
                <span class="bil-score-num">${s.score}/5</span>
              </div>
              <div class="bil-ball-rack">${renderMiniBallsHtml(balls, t.balls)}</div>
            </div>
          `;
        })
        .join("");
      this.topbarMain.innerHTML = `
        <div class="bil-center-status" style="max-width:290px;text-align:left;align-items:flex-start;">
          <div class="bil-meta-row" style="justify-content:flex-start;">
            <span class="bil-pill">${this.esc(t.barName)}</span>
            <span class="bil-pill">${MODE_LABELS[t.mode]}</span>
            ${potPill}${specPill}
          </div>
          <div class="bil-headline">${this.esc(headline)}</div>
        </div>
        <div style="display:flex;gap:8px;flex:1;justify-content:flex-end;flex-wrap:wrap;">
          ${cardsHtml}
        </div>
      `;
      return;
    }

    if (t.mode === "2v2") {
      const teamA = t.seats.filter((s) => s.team === "teamA");
      const teamB = t.seats.filter((s) => s.team === "teamB");
      const activeA = teamA.some((s) => s.seat === t.turnSeat) && t.phase !== "GAME_OVER";
      const activeB = teamB.some((s) => s.seat === t.turnSeat) && t.phase !== "GAME_OVER";
      const namesA = teamA.map((s) => (s.seat === t.turnSeat && activeA ? `▶ ${s.name}` : s.name)).join(" & ");
      const namesB = teamB.map((s) => (s.seat === t.turnSeat && activeB ? `▶ ${s.name}` : s.name)).join(" & ");
      const scoreA = teamA[0]?.score ?? 0;
      const scoreB = teamB[0]?.score ?? 0;
      this.topbarMain.innerHTML = `
        <div class="bil-score-card ${activeA ? "active" : ""}">
          <div class="bil-score-head">
            <span class="bil-score-name">Dupla A · ${this.esc(namesA)}</span>
            <span class="bil-score-num">${scoreA}</span>
          </div>
          ${renderGroupHtml(teamA[0]?.group ?? null, t.balls)}
        </div>
        <div class="bil-center-status">
          <div class="bil-meta-row">
            <span>${this.esc(t.barName)}</span>
            <span class="bil-pill">${MODE_LABELS[t.mode]}</span>
            ${potPill}${specPill}
            <span>Jogada ${t.turnNumber}</span>
          </div>
          <div class="bil-headline">${this.esc(headline)}</div>
        </div>
        <div class="bil-score-card ${activeB ? "active" : ""}">
          <div class="bil-score-head">
            <span class="bil-score-name">Dupla B · ${this.esc(namesB)}</span>
            <span class="bil-score-num">${scoreB}</span>
          </div>
          ${renderGroupHtml(teamB[0]?.group ?? null, t.balls)}
        </div>
      `;
      return;
    }

    // vs_ai / 1v1
    const p1 = t.seats[0];
    const p2 = t.seats[1];
    this.topbarMain.innerHTML = `
      <div class="bil-score-card ${t.turnSeat === p1.seat && t.phase !== "GAME_OVER" ? "active" : ""}">
        <div class="bil-score-head">
          <span class="bil-score-name">${this.esc(p1.name)}</span>
          <span class="bil-score-turn">${turnStatusBadge(p1)}</span>
          <span class="bil-score-num">${p1.score}</span>
        </div>
        ${renderGroupHtml(p1.group, t.balls)}
      </div>
      <div class="bil-center-status">
        <div class="bil-meta-row">
          <span>${this.esc(t.barName)}</span>
          <span class="bil-pill">${MODE_LABELS[t.mode]}</span>
          ${potPill}${specPill}
          <span>Jogada ${t.turnNumber}</span>
        </div>
        <div class="bil-headline">${this.esc(headline)}</div>
      </div>
      <div class="bil-score-card ${t.turnSeat === p2.seat && t.phase !== "GAME_OVER" ? "active" : ""}">
        <div class="bil-score-head">
          <span class="bil-score-name">${this.esc(p2.name)}</span>
          <span class="bil-score-turn">${turnStatusBadge(p2)}</span>
          <span class="bil-score-num">${p2.score}</span>
        </div>
        ${renderGroupHtml(p2.group, t.balls)}
      </div>
    `;
  }

  private renderLobbyCard(t: BilliardsTableState) {
    const localId = this.cb.getLocalPlayerId();
    const isHost = localId !== null && t.hostPlayerId === localId;
    const myMoney = this.cb.getLocalMoney();
    const allFilled = t.seats.every((s) => s.isBot || s.playerId !== null);
    const estPot = t.bet * t.seats.length;

    const modes: BilliardsMode[] = ["vs_ai", "1v1", "2v2", "ffa"];
    const modeBtnsHtml = modes
      .map(
        (m) =>
          `<button type="button" class="bil-chip ${t.mode === m ? "selected" : ""}" data-mode="${m}" ${!isHost ? "disabled" : ""}>${MODE_LABELS[m]}</button>`,
      )
      .join("");

    const betBtnsHtml = BILLIARDS_BETS.map(
      (b) =>
        `<button type="button" class="bil-chip ${t.bet === b ? "selected" : ""}" data-bet="${b}" ${!isHost ? "disabled" : ""}>${b === 0 ? "Grátis" : `R$ ${b}`}</button>`,
    ).join("");

    const seatsHtml = t.seats
      .map((s) => {
        const teamCls = s.team === "teamA" ? "team-a" : s.team === "teamB" ? "team-b" : "";
        const subTag =
          t.mode === "2v2"
            ? s.team === "teamA"
              ? "Dupla A"
              : "Dupla B"
            : t.mode === "ffa"
              ? `Bolas ${Math.min(...(s.targetBalls ?? [1]))}–${Math.max(...(s.targetBalls ?? [5]))}`
              : s.seat.toUpperCase();
        const isMe = localId !== null && s.playerId === localId;
        const statusTag = s.isBot ? "🤖 Bot" : s.playerId ? (isMe ? "Você" : "Humano") : "Aberta";

        let actions = "";
        if (!s.playerId && !s.isBot) {
          actions += `<button type="button" class="bil-btn" data-join="${s.seat}">🪑 Sentar aqui</button>`;
        }
        if (isHost && t.mode !== "vs_ai" && !s.playerId) {
          actions += `<button type="button" class="bil-btn" data-bot="${s.seat}">${s.isBot ? "✕ Tirar Bot" : "🤖 Completar com Bot"}</button>`;
        }

        return `
          <div class="bil-seat-box ${teamCls}">
            <div class="bil-seat-title"><span>${subTag}</span><span>${statusTag}</span></div>
            <div class="bil-seat-player">${this.esc(s.name)}</div>
            <div class="bil-seat-actions">${actions}</div>
          </div>
        `;
      })
      .join("");

    this.cardEl.innerHTML = `
      <div class="bil-card-header">
        <div>
          <h2 class="bil-card-title">🎱 ${this.esc(t.barName)} · Sinuca Real</h2>
          <div class="bil-card-sub">Seu saldo: <b>R$ ${myMoney}</b> ${estPot > 0 ? `· Prêmio total da mesa: <b>R$ ${estPot}</b>` : "· Mesa amistosa"}</div>
        </div>
        <span class="bil-pill">${isHost ? "Você é o Host" : "Mesa de Amigo"}</span>
      </div>

      <div>
        <div class="bil-section-lbl">Modo de Jogo</div>
        <div class="bil-chip-row">${modeBtnsHtml}</div>
      </div>

      <div>
        <div class="bil-section-lbl">Aposta de Entrada</div>
        <div class="bil-chip-row">${betBtnsHtml}</div>
      </div>

      <div>
        <div class="bil-section-lbl">Vagas na Mesa</div>
        <div class="bil-seats-grid ${t.mode === "ffa" ? "cols-3" : ""}">${seatsHtml}</div>
      </div>

      <div class="bil-rule-note">${RULE_DESCRIPTIONS[t.mode]}</div>

      <div class="bil-card-footer">
        <button type="button" class="bil-btn" data-leave="1">🚪 Voltar ao Bar</button>
        ${
          isHost
            ? `<button type="button" class="bil-btn green" data-start="1" ${!allFilled ? "disabled" : ""}>🎱 ${allFilled ? "Iniciar Partida" : "Aguardando vagas..."}</button>`
            : `<span style="font-size:12px;color:#d1d5db;">Aguardando o host iniciar a partida...</span>`
        }
      </div>
    `;

    this.cardEl.querySelectorAll<HTMLButtonElement>("[data-mode]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const nextMode = btn.dataset.mode as BilliardsMode;
        this.cb.onAction({ kind: "configure", mode: nextMode, bet: t.bet });
      });
    });
    this.cardEl.querySelectorAll<HTMLButtonElement>("[data-bet]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const nextBet = Number(btn.dataset.bet) as BilliardsBet;
        this.cb.onAction({ kind: "configure", mode: t.mode, bet: nextBet });
      });
    });
    this.cardEl.querySelectorAll<HTMLButtonElement>("[data-join]").forEach((btn) => {
      btn.addEventListener("click", () => {
        this.cb.onAction({ kind: "join_seat", seat: btn.dataset.join as BilliardsSeatId });
      });
    });
    this.cardEl.querySelectorAll<HTMLButtonElement>("[data-bot]").forEach((btn) => {
      btn.addEventListener("click", () => {
        this.cb.onAction({ kind: "toggle_bot", seat: btn.dataset.bot as BilliardsSeatId });
      });
    });
    this.cardEl.querySelector("[data-start]")?.addEventListener("click", () => {
      this.cb.onAction({ kind: "start" });
    });
    this.cardEl.querySelector("[data-leave]")?.addEventListener("click", () => {
      this.requestClose();
    });
  }

  private renderGameOverCard(t: BilliardsTableState) {
    const canRematch = this.yourSeat !== null && this.yourSeat !== "spectator";
    const iWon = this.yourSeat !== null && this.yourSeat !== "spectator" && t.winnerSeats.includes(this.yourSeat);

    this.cardEl.innerHTML = `
      <div class="bil-card-header">
        <div>
          <h2 class="bil-card-title">${iWon ? "🏆 Vitória na Sinuca!" : "🎱 Fim de Partida"}</h2>
          <div class="bil-card-sub">${this.esc(t.barName)} · ${MODE_LABELS[t.mode]}</div>
        </div>
      </div>

      <div class="bil-rule-note" style="font-size:14px;color:#fef3c7;background:rgba(212,174,88,0.12);border-color:rgba(212,174,88,0.45);">
        <div><b>Vencedor:</b> ${this.esc(t.winnerLabel ?? "—")}</div>
        <div style="margin-top:4px;color:#e5e7eb;font-size:13px;">${this.esc(t.winReason ?? "")}</div>
        ${this.lastPayout > 0 ? `<div style="margin-top:6px;color:#4ade80;font-weight:700;">💰 Prêmio recebido: +R$ ${this.lastPayout}</div>` : ""}
      </div>

      <div class="bil-card-footer">
        <button type="button" class="bil-btn" data-leave="1">🚪 Voltar ao Bar</button>
        ${
          canRematch
            ? `<button type="button" class="bil-btn green" data-rematch="1">🔄 Nova Partida</button>`
            : ""
        }
      </div>
    `;

    this.cardEl.querySelector("[data-rematch]")?.addEventListener("click", () => {
      this.cb.onAction({ kind: "rematch" });
    });
    this.cardEl.querySelector("[data-leave]")?.addEventListener("click", () => {
      this.requestClose();
    });
  }

  private esc(str: string): string {
    return str
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }
}
