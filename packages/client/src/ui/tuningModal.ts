import {
  computeTuningStats,
  NEON_SWATCHES,
  PAINT_FINISH_OPTIONS,
  supportsFullBodyTuning,
  TUNING_CATEGORIES,
  TUNING_OPTIONS,
  TUNING_PAINT_SWATCHES,
  type ContentRegistry,
  type NumericTuningKey,
  type ShopKind,
  type TuningCategoryDef,
  type TuningFocusPreset,
  type VehicleComp,
} from "@cc/shared";

export interface TuningViewState {
  vehicleId: number;
  money: number;
  v: VehicleComp;
}

export interface TuningModalCallbacks {
  onTunePart(part: string, value: number | string | null): void;
  onShopService(shop: ShopKind, item: string, color?: string): void;
  onCameraChange(focus: TuningFocusPreset, orbitYaw: number, zoomOffset: number): void;
  onClose(): void;
}

const CAMERA_SHORTCUTS: readonly { focus: TuningFocusPreset; label: string }[] = [
  { focus: "overview", label: "3/4 Geral" },
  { focus: "front", label: "Dianteira" },
  { focus: "hood", label: "Capô" },
  { focus: "wheels", label: "Rodas" },
  { focus: "rear", label: "Traseira" },
  { focus: "roof_rear", label: "Aerofólio" },
  { focus: "underglow", label: "Neon" },
];

export class TuningModal {
  private _isOpen = false;
  private activeCat: TuningCategoryDef["id"] = "services";
  private focusPreset: TuningFocusPreset = "overview";
  private orbitYaw = 0;
  private zoomOffset = 0;
  private dragging = false;
  private dragLastX = 0;
  private lastRenderKey = "";

  private rootEl: HTMLDivElement;
  private panelEl: HTMLDivElement;
  private titleEl: HTMLDivElement;
  private subEl: HTMLDivElement;
  private moneyEl: HTMLSpanElement;
  private statsEl: HTMLDivElement;
  private tabsEl: HTMLDivElement;
  private listEl: HTMLDivElement;
  private viewportStage: HTMLDivElement;
  private camBarEl: HTMLDivElement;

  constructor(
    container: HTMLElement,
    private content: ContentRegistry,
    private cb: TuningModalCallbacks,
  ) {
    this.rootEl = document.createElement("div");
    this.rootEl.className = "tuning-overlay hidden";

    // Painel esquerdo dockado (sem borrar a área 3D à direita)
    this.panelEl = document.createElement("div");
    this.panelEl.className = "tuning-panel";

    const header = document.createElement("div");
    header.className = "tuning-header";
    const headLeft = document.createElement("div");
    this.titleEl = document.createElement("div");
    this.titleEl.className = "tuning-title";
    this.subEl = document.createElement("div");
    this.subEl.className = "tuning-sub";
    headLeft.append(this.titleEl, this.subEl);

    const headRight = document.createElement("div");
    headRight.className = "tuning-header-right";
    this.moneyEl = document.createElement("span");
    this.moneyEl.className = "shop-money-pill";
    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "shop-close-btn";
    closeBtn.textContent = "Sair (Esc)";
    closeBtn.addEventListener("click", () => this.close());
    headRight.append(this.moneyEl, closeBtn);
    header.append(headLeft, headRight);

    this.statsEl = document.createElement("div");
    this.statsEl.className = "tuning-stats-box";

    this.tabsEl = document.createElement("div");
    this.tabsEl.className = "tuning-tabs";

    this.listEl = document.createElement("div");
    this.listEl.className = "tuning-options";

    this.panelEl.append(header, this.statsEl, this.tabsEl, this.listEl);

    // Área direita transparente sobre a cena 3D (arraste para orbitar, scroll para zoom + atalhos de câmera)
    this.viewportStage = document.createElement("div");
    this.viewportStage.className = "tuning-viewport-stage";

    const tipBanner = document.createElement("div");
    tipBanner.className = "tuning-viewport-tip";
    tipBanner.textContent = "🖱️ Arraste para girar o carro · Scroll para aproximar · Clique nas peças à esquerda";

    this.camBarEl = document.createElement("div");
    this.camBarEl.className = "tuning-cam-bar";
    this.viewportStage.append(tipBanner, this.camBarEl);

    this.rootEl.append(this.panelEl, this.viewportStage);
    container.replaceChildren(this.rootEl);

    for (const evName of ["mousedown", "mouseup", "click", "wheel"] as const) {
      this.panelEl.addEventListener(evName, (e) => e.stopPropagation());
    }
    this.rootEl.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      e.stopPropagation();
    });

    this.viewportStage.addEventListener("mousedown", (e) => {
      e.stopPropagation();
      if ((e.target as HTMLElement).closest(".tuning-cam-btn")) return;
      this.dragging = true;
      this.dragLastX = e.clientX;
      this.viewportStage.classList.add("dragging");
    });
    window.addEventListener("mousemove", (e) => {
      if (!this.dragging || !this._isOpen) return;
      const dx = e.clientX - this.dragLastX;
      this.dragLastX = e.clientX;
      this.orbitYaw += dx * 0.0085;
      this.emitCamera();
    });
    window.addEventListener("mouseup", () => {
      if (!this.dragging) return;
      this.dragging = false;
      this.viewportStage.classList.remove("dragging");
    });
    this.viewportStage.addEventListener(
      "wheel",
      (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.zoomOffset = Math.max(-0.42, Math.min(0.45, this.zoomOffset + (e.deltaY > 0 ? 0.08 : -0.08)));
        this.emitCamera();
      },
      { passive: false },
    );
  }

  get isOpen(): boolean {
    return this._isOpen;
  }

  get cameraState(): { focus: TuningFocusPreset; orbitYaw: number; zoomOffset: number } {
    return { focus: this.focusPreset, orbitYaw: this.orbitYaw, zoomOffset: this.zoomOffset };
  }

  open(state: TuningViewState) {
    this._isOpen = true;
    this.activeCat = "frontBumper";
    const def = this.content.vehicles.get(state.v.defId);
    if (def && !supportsFullBodyTuning(def)) {
      this.activeCat = "services";
    } else {
      this.activeCat = "services";
    }
    this.focusPreset = "overview";
    this.orbitYaw = 0;
    this.zoomOffset = 0;
    this.lastRenderKey = "";
    this.rootEl.classList.remove("hidden");
    this.render(state);
    this.emitCamera();
  }

  refresh(state: TuningViewState) {
    if (!this._isOpen) return;
    this.render(state);
  }

  close() {
    if (!this._isOpen) return;
    this._isOpen = false;
    this.dragging = false;
    this.lastRenderKey = "";
    this.rootEl.classList.add("hidden");
    this.cb.onClose();
  }

  private setFocus(focus: TuningFocusPreset, resetOrbit = true) {
    this.focusPreset = focus;
    if (resetOrbit) {
      this.orbitYaw = 0;
      this.zoomOffset = 0;
    }
    this.lastRenderKey = "";
    this.emitCamera();
  }

  private emitCamera() {
    this.cb.onCameraChange(this.focusPreset, this.orbitYaw, this.zoomOffset);
  }

  private computeKey(state: TuningViewState): string {
    const v = state.v;
    const t = v.tuning ?? {};
    return [
      this.activeCat,
      this.focusPreset,
      state.vehicleId,
      Math.floor(state.money),
      v.defId,
      v.color,
      v.variant,
      Math.round(v.fuel),
      v.nitro ? 1 : 0,
      v.armored ? 1 : 0,
      v.offroad ? 1 : 0,
      v.tuned ? 1 : 0,
      v.flatTires,
      t.engine ?? 0,
      t.brakes ?? 0,
      t.suspension ?? 0,
      t.frontBumper ?? 0,
      t.rearBumper ?? 0,
      t.sideSkirts ?? 0,
      t.hood ?? 0,
      t.spoiler ?? 0,
      t.rims ?? 0,
      t.windowTint ?? 0,
      t.paintFinish ?? "solid",
      t.neonColor ?? "",
    ].join("|");
  }

  private render(state: TuningViewState) {
    const def = this.content.vehicles.get(state.v.defId);
    if (!def) return;
    const key = this.computeKey(state);
    if (key === this.lastRenderKey) return;
    this.lastRenderKey = key;

    const v = state.v;
    const t = v.tuning ?? {};
    const canBody = supportsFullBodyTuning(def);
    if (!canBody && TUNING_CATEGORIES.find((c) => c.id === this.activeCat)?.bodyKitOnly) {
      this.activeCat = "services";
      this.focusPreset = "overview";
    }

    this.titleEl.textContent = "🔧 OFICINA DO SEU RAIMUNDO";
    this.subEl.textContent = `${def.name} · Customização & Performance ao Vivo`;
    this.moneyEl.textContent = `R$ ${Math.floor(state.money)}`;

    // Barras de status em tempo real
    const stats = computeTuningStats(def, v);
    this.statsEl.replaceChildren(
      this.makeStatBar("Velocidade", stats.speedBar, "#f97316"),
      this.makeStatBar("Arrancada", stats.accelBar, "#facc15"),
      this.makeStatBar("Frenagem", stats.brakeBar, "#38bdf8"),
      this.makeStatBar("Aderência", stats.gripBar, "#4ade80"),
    );

    // Abas de categorias (clicou -> dá close-up na peça correspondente!)
    const tabNodes: HTMLElement[] = [];
    for (const cat of TUNING_CATEGORIES) {
      if (cat.bodyKitOnly && !canBody) continue;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "tuning-tab-btn";
      if (cat.id === this.activeCat) btn.classList.add("active");
      btn.innerHTML = `<span class="tuning-tab-ico">${cat.icon}</span><span>${cat.shortLabel}</span>`;
      btn.addEventListener("click", () => {
        this.activeCat = cat.id;
        this.setFocus(cat.focus, true);
        this.render(state);
      });
      tabNodes.push(btn);
    }
    this.tabsEl.replaceChildren(...tabNodes);

    // Atalhos de câmera na base direita
    const camNodes: HTMLElement[] = [];
    for (const c of CAMERA_SHORTCUTS) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "tuning-cam-btn";
      if (this.focusPreset === c.focus) btn.classList.add("active");
      btn.textContent = c.label;
      btn.addEventListener("click", () => {
        this.setFocus(c.focus, true);
        this.render(state);
      });
      camNodes.push(btn);
    }
    const resetBtn = document.createElement("button");
    resetBtn.type = "button";
    resetBtn.className = "tuning-cam-btn";
    resetBtn.textContent = "🔄 Resetar Giro";
    resetBtn.addEventListener("click", () => {
      this.orbitYaw = 0;
      this.zoomOffset = 0;
      this.emitCamera();
    });
    camNodes.push(resetBtn);
    this.camBarEl.replaceChildren(...camNodes);

    // Opções da categoria ativa
    const nodes: HTMLElement[] = [];
    const curCat = this.activeCat;

    if (curCat === "services") {
      nodes.push(
        this.makeOptionRow({
          title: "🔩 Consertar Lataria & Pneus",
          desc: "Restaura 100% do chassi, apaga fogo e troca pneus furados",
          priceLabel: "R$ 60",
          disabled: state.money < 60,
          onClick: () => this.cb.onShopService("oficina", "repair"),
        }),
        this.makeOptionRow({
          title: "⛽ Completar Tanque de Combustível",
          desc: `Tanque atual: ${Math.round(v.fuel)}% -> 100%`,
          priceLabel: v.fuel >= 99 ? "Cheio" : "R$ 40",
          equipped: v.fuel >= 99,
          disabled: v.fuel >= 99 || state.money < 40,
          onClick: () => this.cb.onShopService("oficina", "refuel"),
        }),
        this.makeOptionRow({
          title: "🔥 Kit Nitro (NOS)",
          desc: "Segure SHIFT dirigindo para +38% velocidade final e chamas azuis!",
          priceLabel: v.nitro ? "Equipado" : "R$ 220",
          equipped: !!v.nitro,
          disabled: !!v.nitro || state.money < 220,
          onClick: () => {
            this.setFocus("rear", false);
            this.cb.onShopService("oficina", "nitro");
          },
        }),
        this.makeOptionRow({
          title: "🛡️ Blindagem Pesada + Quebra-mato",
          desc: "+80% HP máximo do veículo, proteção frontal e resistência a tiros",
          priceLabel: v.armored ? "Equipado" : "R$ 280",
          equipped: !!v.armored,
          disabled: !!v.armored || state.money < 280,
          onClick: () => {
            this.setFocus("front", false);
            this.cb.onShopService("oficina", "armor_veh");
          },
        }),
        this.makeOptionRow({
          title: "🛞 Pneus Off-Road Reforçados",
          desc: "Mantém velocidade máxima na terra, grama e areia sem derrapar na chuva",
          priceLabel: v.offroad ? "Equipado" : "R$ 180",
          equipped: !!v.offroad,
          disabled: !!v.offroad || state.money < 180,
          onClick: () => {
            this.setFocus("wheels", false);
            this.cb.onShopService("oficina", "offroad");
          },
        }),
        this.makeOptionRow({
          title: "🪜 Acessório de Teto / Detalhe do Modelo",
          desc: `Alterna variação visual (Escada / Rack / Teto) [Atual: ${v.variant ? "B" : "A"}]`,
          priceLabel: "R$ 40",
          disabled: state.money < 40,
          onClick: () => {
            this.setFocus("overview", false);
            this.cb.onShopService("oficina", "variant");
          },
        }),
      );
    } else if (curCat === "paint") {
      const colorCard = document.createElement("div");
      colorCard.className = "shop-paint-card";
      const hdr = document.createElement("div");
      hdr.className = "shop-paint-header";
      hdr.innerHTML = "<span>🎨 Pintura Completa (despista a PM!)</span><b>R$ 90</b>";
      const swatches = document.createElement("div");
      swatches.className = "shop-swatches";
      for (const sw of TUNING_PAINT_SWATCHES) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "shop-swatch";
        btn.title = sw.name;
        const isCur = v.color.toLowerCase() === sw.hex.toLowerCase();
        if (isCur) btn.classList.add("active");
        btn.style.background = sw.hex;
        btn.disabled = isCur || state.money < 90;
        btn.addEventListener("click", () => {
          this.setFocus("overview", false);
          this.cb.onTunePart("color", sw.hex);
        });
        swatches.append(btn);
      }
      colorCard.append(hdr, swatches);
      nodes.push(colorCard);

      const curFinish = t.paintFinish ?? "solid";
      const finishLbl = document.createElement("div");
      finishLbl.className = "tuning-section-label";
      finishLbl.textContent = "Acabamento & Verniz";
      nodes.push(finishLbl);

      for (const opt of PAINT_FINISH_OPTIONS) {
        const equipped = curFinish === opt.value;
        nodes.push(
          this.makeOptionRow({
            title: opt.label,
            desc: opt.desc,
            badge: opt.badge,
            priceLabel: equipped ? "Equipado" : opt.price === 0 ? "Grátis" : `R$ ${opt.price}`,
            equipped,
            disabled: equipped || state.money < opt.price,
            onClick: () => this.cb.onTunePart("paintFinish", opt.value),
          }),
        );
      }
    } else if (curCat === "engine") {
      const engLbl = document.createElement("div");
      engLbl.className = "tuning-section-label";
      engLbl.textContent = "Preparação de Motor & Turbo (Foco: Capô / Cofre)";
      nodes.push(engLbl);
      this.appendNumericOptions(nodes, "engine", t.engine ?? (v.tuned ? 2 : 0), state.money, "hood");

      const brkLbl = document.createElement("div");
      brkLbl.className = "tuning-section-label";
      brkLbl.textContent = "Sistema de Freios (Foco: Rodas / Pinças)";
      nodes.push(brkLbl);
      this.appendNumericOptions(nodes, "brakes", t.brakes ?? 0, state.money, "wheels");
    } else if (curCat === "neon") {
      const neonCard = document.createElement("div");
      neonCard.className = "shop-paint-card";
      const hdr = document.createElement("div");
      hdr.className = "shop-paint-header";
      hdr.innerHTML = "<span>💜 Neon Sob o Chassi</span><b>R$ 160</b>";
      const swatches = document.createElement("div");
      swatches.className = "shop-swatches";

      const offBtn = document.createElement("button");
      offBtn.type = "button";
      offBtn.className = "tuning-neon-off-btn";
      if (!t.neonColor) offBtn.classList.add("active");
      offBtn.textContent = "Desligado";
      offBtn.disabled = !t.neonColor;
      offBtn.addEventListener("click", () => {
        this.setFocus("underglow", false);
        this.cb.onTunePart("neonColor", null);
      });
      swatches.append(offBtn);

      for (const sw of NEON_SWATCHES) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "shop-swatch";
        btn.title = sw.name;
        const isCur = (t.neonColor ?? "").toLowerCase() === sw.hex.toLowerCase();
        if (isCur) btn.classList.add("active");
        btn.style.background = sw.hex;
        btn.style.boxShadow = `0 0 10px ${sw.hex}`;
        btn.disabled = isCur || state.money < 160;
        btn.addEventListener("click", () => {
          this.setFocus("underglow", false);
          this.cb.onTunePart("neonColor", sw.hex);
        });
        swatches.append(btn);
      }
      neonCard.append(hdr, swatches);
      nodes.push(neonCard);

      if (def.kind === "car") {
        const tintLbl = document.createElement("div");
        tintLbl.className = "tuning-section-label";
        tintLbl.textContent = "Insulfilm / Película dos Vidros (Foco: Cabine)";
        nodes.push(tintLbl);
        this.appendNumericOptions(nodes, "windowTint", t.windowTint ?? 0, state.money, "cabin");
      }
    } else {
      const catDef = TUNING_CATEGORIES.find((c) => c.id === curCat)!;
      const numKey = curCat as NumericTuningKey;
      this.appendNumericOptions(nodes, numKey, t[numKey] ?? 0, state.money, catDef.focus);
    }

    this.listEl.replaceChildren(...nodes);
  }

  private appendNumericOptions(
    out: HTMLElement[],
    key: NumericTuningKey,
    curVal: number,
    money: number,
    focus: TuningFocusPreset,
  ) {
    for (const opt of TUNING_OPTIONS[key]) {
      const equipped = curVal === opt.value;
      out.push(
        this.makeOptionRow({
          title: opt.label,
          desc: opt.desc,
          badge: opt.badge,
          priceLabel: equipped ? "Equipado" : opt.price === 0 ? "Original (Grátis)" : `R$ ${opt.price}`,
          equipped,
          disabled: equipped || money < opt.price,
          onClick: () => {
            this.setFocus(focus, false);
            this.cb.onTunePart(key, opt.value);
          },
        }),
      );
    }
  }

  private makeStatBar(label: string, pct: number, color: string): HTMLDivElement {
    const row = document.createElement("div");
    row.className = "tuning-stat-row";
    const lbl = document.createElement("span");
    lbl.className = "tuning-stat-lbl";
    lbl.textContent = label;
    const track = document.createElement("div");
    track.className = "tuning-stat-track";
    const fill = document.createElement("div");
    fill.className = "tuning-stat-fill";
    fill.style.width = `${Math.max(4, Math.min(100, pct))}%`;
    fill.style.background = color;
    track.append(fill);
    const val = document.createElement("span");
    val.className = "tuning-stat-val";
    val.textContent = `${pct}`;
    row.append(lbl, track, val);
    return row;
  }

  private makeOptionRow(opts: {
    title: string;
    desc: string;
    priceLabel: string;
    badge?: string;
    equipped?: boolean;
    disabled?: boolean;
    onClick: () => void;
  }): HTMLButtonElement {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "shop-item-btn tuning-opt-btn";
    if (opts.equipped) btn.classList.add("equipped");
    btn.disabled = !!opts.disabled;

    const info = document.createElement("div");
    info.className = "shop-item-info";
    const tRow = document.createElement("div");
    tRow.className = "shop-item-title";
    tRow.textContent = opts.title + " ";
    if (opts.badge) {
      const b = document.createElement("span");
      b.className = "tuning-opt-badge";
      b.textContent = opts.badge;
      tRow.append(b);
    }
    const s = document.createElement("div");
    s.className = "shop-item-sub";
    s.textContent = opts.desc;
    info.append(tRow, s);

    const tag = document.createElement("span");
    tag.className = "shop-item-price";
    if (opts.equipped) tag.classList.add("equipped");
    tag.textContent = opts.priceLabel;

    btn.append(info, tag);
    btn.addEventListener("click", opts.onClick);
    return btn;
  }
}
