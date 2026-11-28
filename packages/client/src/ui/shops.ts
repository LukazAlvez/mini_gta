import {
  BAG_DEFS,
  CONSUMABLE_ITEMS,
  DEALERSHIP_PRICES,
  getBagCapacity,
  getVehicleTrunkCapacity,
  type BagTier,
  type BuyableHouse,
  type ContentRegistry,
  type ShopKind,
} from "@cc/shared";

export interface ShopStateView {
  money: number;
  armor: number;
  bag?: BagTier;
  ownedWeapons: string[];
  ownedVehicles?: string[];
  houseOffer?: BuyableHouse | null;
  vehicle: {
    name: string;
    hpRatio: number;
    color: string;
    tuned: boolean;
    variant: number;
    fuel: number;
    nitro: boolean;
    armored: boolean;
    offroad: boolean;
    flatTires: number;
  } | null;
}

export interface ShopCallbacks {
  onBuy(shop: ShopKind, item: string, color?: string): void;
  onFarmAction?(action: "sell_crops" | "sell_illicit" | "buy_seed", itemId?: string): void;
  onBuyVehicle?(defId: string, color: string): void;
  onBuyHouse?(houseId: string): void;
  onClose?: () => void;
}

const REPAINT_SWATCHES = [
  "#f9c80e",
  "#e74c3c",
  "#2e86de",
  "#2ecc71",
  "#f4f6f8",
  "#1c1e24",
  "#9b59b6",
  "#e67e22",
  "#16a085",
  "#7f1d1d",
];

const SHOP_WEAPON_ORDER = [
  "faca",
  "taco",
  "facao",
  "katana",
  "motosserra",
  "pistola9mm",
  "silenciada",
  "magnum",
  "submetralhadora",
  "cartucheira",
  "escopeta_tatica",
  "ak47",
  "carabina",
  "scar",
  "sniper",
  "metralhadora",
  "rpg",
  "molotov",
];

export class ShopModal {
  private _isOpen = false;
  private mode: "oficina" | "armas" | "mercado" | "ilicito" | "concessionaria" | "casa_compra" = "oficina";
  private selectedCarColor = "#e74c3c";
  private lastRenderKey = "";
  private backdrop: HTMLDivElement;
  private titleEl: HTMLDivElement;
  private subEl: HTMLDivElement;
  private moneyEl: HTMLSpanElement;
  private bodyEl: HTMLDivElement;

  constructor(
    container: HTMLElement,
    private content: ContentRegistry,
    private cb: ShopCallbacks,
  ) {
    this.backdrop = document.createElement("div");
    this.backdrop.className = "shop-backdrop hidden";

    const panel = document.createElement("div");
    panel.className = "shop-panel";

    const header = document.createElement("div");
    header.className = "shop-header";
    const headLeft = document.createElement("div");
    this.titleEl = document.createElement("div");
    this.titleEl.className = "shop-title";
    this.subEl = document.createElement("div");
    this.subEl.className = "shop-sub";
    headLeft.append(this.titleEl, this.subEl);

    const headRight = document.createElement("div");
    headRight.className = "shop-header-right";
    this.moneyEl = document.createElement("span");
    this.moneyEl.className = "shop-money-pill";
    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "shop-close-btn";
    closeBtn.textContent = "Fechar (Esc)";
    closeBtn.addEventListener("click", () => this.close());
    headRight.append(this.moneyEl, closeBtn);

    header.append(headLeft, headRight);

    this.bodyEl = document.createElement("div");
    this.bodyEl.className = "shop-body";

    panel.append(header, this.bodyEl);
    this.backdrop.append(panel);
    container.replaceChildren(this.backdrop);

    for (const evName of ["mousedown", "mouseup", "click", "wheel"] as const) {
      this.backdrop.addEventListener(evName, (e) => e.stopPropagation());
    }
    this.backdrop.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      e.stopPropagation();
    });
    this.backdrop.addEventListener("click", (e) => {
      if (e.target === this.backdrop) this.close();
    });
  }

  get isOpen(): boolean {
    return this._isOpen;
  }

  open(mode: "oficina" | "armas" | "mercado" | "ilicito" | "concessionaria" | "casa_compra", state: ShopStateView) {
    this.mode = mode;
    this._isOpen = true;
    this.lastRenderKey = "";
    this.backdrop.classList.remove("hidden");
    this.render(state);
  }

  refresh(state: ShopStateView) {
    if (!this._isOpen) return;
    this.render(state);
  }

  close() {
    if (!this._isOpen) return;
    this._isOpen = false;
    this.lastRenderKey = "";
    this.backdrop.classList.add("hidden");
    this.cb.onClose?.();
  }

  private computeRenderKey(state: ShopStateView): string {
    const v = state.vehicle;
    const vKey = v
      ? `${v.name}|${Math.round(v.hpRatio * 100)}|${v.hpRatio < 0.99 ? 1 : 0}|${Math.round(v.fuel)}|${v.fuel >= 99 ? 1 : 0}|${v.color}|${v.tuned ? 1 : 0}|${v.nitro ? 1 : 0}|${v.armored ? 1 : 0}|${v.offroad ? 1 : 0}|${v.variant ?? 0}|${v.flatTires}`
      : "none";
    const hKey = state.houseOffer ? `${state.houseOffer.id}:${state.houseOffer.price}` : "";
    return `${this.mode}|${this.selectedCarColor}|${state.money}|${Math.round(state.armor)}|${state.armor >= 100 ? 1 : 0}|${state.bag}|${state.ownedWeapons.join(",")}|${(state.ownedVehicles ?? []).join(",")}|${hKey}|${vKey}`;
  }

  private render(state: ShopStateView) {
    const key = this.computeRenderKey(state);
    if (key === this.lastRenderKey) return;
    this.lastRenderKey = key;

    this.moneyEl.textContent = `R$ ${state.money}`;
    const nodes: HTMLElement[] = [];

    if (this.mode === "oficina") {
      this.titleEl.textContent = "🔧 OFICINA DO SEU RAIMUNDO";
      const extras = state.vehicle
        ? [
            state.vehicle.tuned ? "⚡ TURBO" : "",
            state.vehicle.nitro ? "🔥 NITRO" : "",
            state.vehicle.armored ? "🛡️ BLINDADO" : "",
            state.vehicle.offroad ? "🛞 OFF-ROAD" : "",
          ].filter(Boolean).join(" · ")
        : "";
      this.subEl.textContent = state.vehicle
        ? `Veículo na rampa: ${state.vehicle.name} · Lataria ${Math.round(state.vehicle.hpRatio * 100)}% · Gasolina ${Math.round(state.vehicle.fuel)}%${extras ? ` · ${extras}` : ""}`
        : "Estacione um veículo inteiro perto da oficina para mexer.";

      const v = state.vehicle;
      const needsRepair = !!v && (v.hpRatio < 0.99 || v.flatTires > 0);
      nodes.push(
        this.makeActionRow(
          "🔨 Consertar Lataria & Pneus",
          v?.flatTires ? `Restaura 100% do HP e troca ${v.flatTires} pneu(s) furado(s)` : "Restaura 100% do HP, apaga incêndio e troca pneus furados",
          "R$ 60",
          !needsRepair || state.money < 60,
          () => this.cb.onBuy("oficina", "repair"),
        ),
        this.makeActionRow(
          "⛽ Abastecer Tanque (100%)",
          v ? `Tanque atual: ${Math.round(v.fuel)}%` : "Enche completamente o tanque de combustível",
          v && v.fuel >= 99 ? "CHEIO" : "R$ 40",
          !v || v.fuel >= 99 || state.money < 40,
          () => this.cb.onBuy("oficina", "refuel"),
        ),
        this.makeActionRow(
          "⚡ Turbinar Motor e Freios",
          v?.tuned ? "Kit turbo já instalado (+24% força/velocidade)" : "+24% velocidade máxima, arrancada e frenagem",
          v?.tuned ? "ATIVO" : "R$ 150",
          !v || v.tuned || state.money < 150,
          () => this.cb.onBuy("oficina", "tune"),
        ),
        this.makeActionRow(
          "🔥 Instalar Kit Nitro (SHIFT)",
          v?.nitro ? "Nitro instalado! Segure SHIFT dirigindo" : "Boost explosivo segurando SHIFT com chama no escapamento",
          v?.nitro ? "ATIVO" : "R$ 220",
          !v || v.nitro || state.money < 220,
          () => this.cb.onBuy("oficina", "nitro"),
        ),
        this.makeActionRow(
          "🛡️ Blindagem Pesada (+80% HP)",
          v?.armored ? "Veículo blindado contra balas" : "Aumenta +80% a resistência da lataria e reduz dano de tiros",
          v?.armored ? "ATIVO" : "R$ 280",
          !v || v.armored || state.money < 280,
          () => this.cb.onBuy("oficina", "armor_veh"),
        ),
        this.makeActionRow(
          "🛞 Pneus Off-Road",
          v?.offroad ? "Tração máxima na terra e areia" : "Mantém 100% da velocidade fora do asfalto (terra, grama, areia)",
          v?.offroad ? "ATIVO" : "R$ 180",
          !v || v.offroad || state.money < 180,
          () => this.cb.onBuy("oficina", "offroad"),
        ),
        this.makeActionRow(
          "🪜 Trocar Acessório de Teto",
          "Alterna escada no Uninho / bagageiro na Kombi",
          "R$ 40",
          !v || state.money < 40,
          () => this.cb.onBuy("oficina", "variant"),
        ),
      );

      const paintCard = document.createElement("div");
      paintCard.className = "shop-paint-card";
      const paintHdr = document.createElement("div");
      paintHdr.className = "shop-paint-header";
      paintHdr.innerHTML = "<span>🎨 Repintar Veículo + Despistar Polícia</span><b>R$ 90</b>";
      const swatches = document.createElement("div");
      swatches.className = "shop-swatches";
      for (const hex of REPAINT_SWATCHES) {
        const sw = document.createElement("button");
        sw.type = "button";
        sw.className = "shop-swatch";
        if (v && v.color.toLowerCase() === hex.toLowerCase()) sw.classList.add("active");
        sw.style.background = hex;
        sw.disabled = !v || state.money < 90;
        sw.title = `Pintar de ${hex} (zera estrelas de procurado)`;
        sw.addEventListener("click", () => this.cb.onBuy("oficina", "repaint", hex));
        swatches.append(sw);
      }
      paintCard.append(paintHdr, swatches);
      nodes.push(paintCard);
    } else if (this.mode === "armas") {
      this.titleEl.textContent = "🔫 BANCA TÁTICA & POSTO";
      this.subEl.textContent = `Armamento urbano · Colete atual: ${Math.round(state.armor)}%`;

      nodes.push(
        this.makeActionRow(
          "🦺 Colete Balístico (100%)",
          "Absorve 70% do dano de tiros e explosões",
          state.armor >= 100 ? "CHEIO" : "R$ 120",
          state.armor >= 100 || state.money < 120,
          () => this.cb.onBuy("armas", "armor"),
        ),
        this.makeActionRow(
          "📦 Recarregar Todas as Munições",
          "Enche os pentes de todas as armas no inventário",
          "R$ 50",
          state.money < 50,
          () => this.cb.onBuy("armas", "ammo"),
        ),
      );

      // Bolsas e Mochilas para expandir o inventário
      const curBagSlots = getBagCapacity(state.bag);
      for (const bag of Object.values(BAG_DEFS)) {
        if (bag.tier === "none") continue;
        const ownedOrSmaller = curBagSlots >= bag.slots;
        nodes.push(
          this.makeActionRow(
            `${bag.icon} ${bag.name} (${bag.slots} slots)`,
            bag.description,
            ownedOrSmaller ? "EQUIPADA" : `R$ ${bag.price}`,
            ownedOrSmaller || state.money < bag.price,
            () => this.cb.onBuy("armas", bag.id),
          ),
        );
      }

      // Caixas de Munição e Suprimentos para guardar na mochila / porta-malas
      for (const item of Object.values(CONSUMABLE_ITEMS)) {
        if (
          item.kind === "seed" ||
          item.kind === "crop" ||
          item.kind === "illicit_raw" ||
          item.kind === "illicit_pack"
        ) {
          continue;
        }
        nodes.push(
          this.makeActionRow(
            `${item.icon} ${item.name}`,
            item.description,
            `R$ ${item.price}`,
            state.money < item.price,
            () => this.cb.onBuy("armas", item.id),
          ),
        );
      }

      const owned = new Set(state.ownedWeapons);
      for (const id of SHOP_WEAPON_ORDER) {
        const def = this.content.weapons.get(id);
        if (!def) continue;
        const price = def.price ?? 150;
        const has = owned.has(id);
        const tag = has ? (def.kind === "molotov" ? "REPÔR R$ 50" : "NO ARSENAL") : `R$ ${price}`;
        const disabled = has ? (def.kind === "molotov" ? state.money < 50 : false) : state.money < price;
        nodes.push(
          this.makeActionRow(def.name, def.description ?? "Equipamento tático", tag, disabled, () =>
            this.cb.onBuy("armas", id),
          ),
        );
      }
    } else if (this.mode === "mercado") {
      this.titleEl.textContent = "🌾 FEIRA & MERCADO AGRÍCOLA";
      this.subEl.textContent = "Compre sementes, recarregue energia com pastel e venda sua colheita (mochila + porta-malas)";
      nodes.push(
        this.makeActionRow(
          "💰 Vender Toda a Colheita",
          "Vende sacas de milho, tomate, soja e café da mochila e do porta-malas próximo",
          "VENDER",
          false,
          () => this.cb.onFarmAction?.("sell_crops"),
        ),
        this.makeActionRow(
          "🥟 Pastel com Caldo de Cana (+60 HP)",
          "Lanche tradicional da Feira Coberta de Palmas",
          "R$ 35",
          state.money < 35,
          () => this.cb.onBuy("comida", "pastel"),
        ),
      );
      for (const id of ["seed_milho", "seed_tomate", "seed_soja", "seed_cafe"]) {
        const item = CONSUMABLE_ITEMS[id];
        if (!item) continue;
        nodes.push(
          this.makeActionRow(
            `${item.icon} ${item.name}`,
            item.description,
            `R$ ${item.price}`,
            state.money < item.price,
            () => this.cb.onFarmAction?.("buy_seed", item.id),
          ),
        );
      }
    } else if (this.mode === "ilicito") {
      this.titleEl.textContent = "🕶️ CONTATO CLANDESTINO";
      this.subEl.textContent = "Alto retorno · Polícia pode flagrar e acionar perseguição!";
      const seed = CONSUMABLE_ITEMS.seed_erva;
      nodes.push(
        this.makeActionRow(
          "📦 Vender Pacotes Embalados",
          "Vende todos os Pacotes Clandestinos (R$ 360/un) na mochila e porta-malas",
          "R$ 360/un",
          false,
          () => this.cb.onFarmAction?.("sell_illicit"),
        ),
        this.makeActionRow(
          `${seed.icon} ${seed.name}`,
          seed.description,
          `R$ ${seed.price}`,
          state.money < seed.price,
          () => this.cb.onFarmAction?.("buy_seed", seed.id),
        ),
      );
    } else if (this.mode === "concessionaria") {
      this.titleEl.textContent = "🚗 CONCESSIONÁRIA CAPIM MOTORS";
      this.subEl.textContent = "Compre seu próprio veículo registrado no seu nome (a polícia não acusa furto!)";

      const colorCard = document.createElement("div");
      colorCard.className = "shop-paint-card";
      const colorHdr = document.createElement("div");
      colorHdr.className = "shop-paint-header";
      colorHdr.innerHTML = "<span>🎨 Escolha a cor do veículo</span><b>Incluso</b>";
      const swatches = document.createElement("div");
      swatches.className = "shop-swatches";
      for (const hex of REPAINT_SWATCHES) {
        const sw = document.createElement("button");
        sw.type = "button";
        sw.className = "shop-swatch";
        if (this.selectedCarColor.toLowerCase() === hex.toLowerCase()) sw.classList.add("active");
        sw.style.background = hex;
        sw.addEventListener("click", () => {
          this.selectedCarColor = hex;
          this.render(state);
        });
        swatches.append(sw);
      }
      colorCard.append(colorHdr, swatches);
      nodes.push(colorCard);

      const ownedSet = new Set(state.ownedVehicles ?? []);
      for (const [defId, price] of Object.entries(DEALERSHIP_PRICES)) {
        const vdef = this.content.vehicles.get(defId);
        if (!vdef) continue;
        const cap = getVehicleTrunkCapacity(vdef);
        const already = ownedSet.has(defId);
        nodes.push(
          this.makeActionRow(
            `${already ? "✓ " : ""}${vdef.name}`,
            `Porta-malas: ${cap} slots · ${vdef.seats} lug.`,
            `R$ ${price}`,
            state.money < price,
            () => this.cb.onBuyVehicle?.(defId, this.selectedCarColor),
          ),
        );
      }
    } else if (this.mode === "casa_compra") {
      const h = state.houseOffer;
      this.titleEl.textContent = "🏠 IMOBILIÁRIA DO CERRADO";
      this.subEl.textContent = h ? `${h.name} · ${h.district}` : "Imóvel residencial";
      if (h) {
        nodes.push(
          this.makeActionRow(
            `🏡 Comprar ${h.name}`,
            "Inclui interior exclusivo, descanso (100% HP), guarda-roupa e garagem própria",
            `R$ ${h.price}`,
            state.money < h.price,
            () => {
              this.cb.onBuyHouse?.(h.id);
              this.close();
            },
          ),
        );
      }
    }

    this.bodyEl.replaceChildren(...nodes);
  }

  private makeActionRow(
    title: string,
    sub: string,
    priceLabel: string,
    disabled: boolean,
    onClick: () => void,
  ): HTMLButtonElement {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "shop-item-btn";
    btn.disabled = disabled;

    const info = document.createElement("div");
    info.className = "shop-item-info";
    const t = document.createElement("div");
    t.className = "shop-item-title";
    t.textContent = title;
    const s = document.createElement("div");
    s.className = "shop-item-sub";
    s.textContent = sub;
    info.append(t, s);

    const tag = document.createElement("span");
    tag.className = "shop-item-price";
    tag.textContent = priceLabel;

    btn.append(info, tag);
    btn.addEventListener("click", onClick);
    return btn;
  }
}
