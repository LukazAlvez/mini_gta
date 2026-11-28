import {
  SANDBOX_CATALOG,
  type NetEntity,
  type SandboxMapJson,
  type SandboxSavedEntry,
} from "@cc/shared";

export interface BuilderCallbacks {
  onClear(): void;
  onLoadMap(items: SandboxSavedEntry[]): void;
  getEntities(): NetEntity[];
  getSeed(): number;
  onNotify(text: string, color?: string): void;
}

export class BuilderUI {
  private root: HTMLDivElement;
  private gridEl: HTMLDivElement;
  private rotLabel: HTMLSpanElement;
  private removeBtn: HTMLButtonElement;
  private fileInput: HTMLInputElement;

  private _open = false;
  private _selectedId = SANDBOX_CATALOG[0].id;
  private _rot = 0;
  private _removeMode = false;
  private itemButtons = new Map<string, HTMLButtonElement>();

  constructor(container: HTMLElement, private cb: BuilderCallbacks) {
    this.root = document.createElement("div");
    this.root.id = "builder-panel";
    this.root.className = "hidden";

    const header = document.createElement("div");
    header.className = "builder-header";

    const title = document.createElement("span");
    title.className = "builder-title";
    title.textContent = "🛠️ CONSTRUTOR SANDBOX (B)";

    const tools = document.createElement("div");
    tools.className = "builder-tools";

    const rotBtn = document.createElement("button");
    rotBtn.type = "button";
    rotBtn.className = "builder-tool-btn";
    rotBtn.title = "Rotacionar 45° (Q / E / R / Scroll)";
    this.rotLabel = document.createElement("span");
    this.rotLabel.textContent = "🔄 0°";
    rotBtn.append(this.rotLabel);
    rotBtn.addEventListener("click", () => this.rotateBy(Math.PI / 4));

    this.removeBtn = document.createElement("button");
    this.removeBtn.type = "button";
    this.removeBtn.className = "builder-tool-btn";
    this.removeBtn.textContent = "🗑️ Remover (X)";
    this.removeBtn.addEventListener("click", () => this.toggleRemoveMode());

    const clearBtn = document.createElement("button");
    clearBtn.type = "button";
    clearBtn.className = "builder-tool-btn danger";
    clearBtn.textContent = "🧹 Limpar";
    clearBtn.addEventListener("click", () => this.cb.onClear());

    const saveBtn = document.createElement("button");
    saveBtn.type = "button";
    saveBtn.className = "builder-tool-btn primary";
    saveBtn.textContent = "💾 Salvar JSON";
    saveBtn.addEventListener("click", () => this.exportJson());

    const loadBtn = document.createElement("button");
    loadBtn.type = "button";
    loadBtn.className = "builder-tool-btn primary";
    loadBtn.textContent = "📂 Carregar JSON";
    loadBtn.addEventListener("click", () => this.fileInput.click());

    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "builder-tool-btn";
    closeBtn.textContent = "✖";
    closeBtn.addEventListener("click", () => this.setOpen(false));

    tools.append(rotBtn, this.removeBtn, clearBtn, saveBtn, loadBtn, closeBtn);
    header.append(title, tools);

    this.gridEl = document.createElement("div");
    this.gridEl.className = "builder-grid";

    for (const item of SANDBOX_CATALOG) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "builder-item";
      if (item.id === this._selectedId) btn.classList.add("active");
      btn.innerHTML = `<span class="b-ico">${item.icon}</span><span class="b-lbl">${item.label}</span>`;
      btn.addEventListener("click", () => {
        this._removeMode = false;
        this._selectedId = item.id;
        this.syncSelection();
      });
      this.itemButtons.set(item.id, btn);
      this.gridEl.append(btn);
    }

    const hint = document.createElement("div");
    hint.className = "builder-hint";
    hint.textContent =
      "Clique Esq: Colocar · Clique Dir / X: Remover · Q / E / Scroll: Girar · Rampa: salte com veículos p/ ganhar bônus em R$!";

    this.fileInput = document.createElement("input");
    this.fileInput.type = "file";
    this.fileInput.accept = ".json,application/json";
    this.fileInput.style.display = "none";
    this.fileInput.addEventListener("change", () => this.importJson());

    this.root.append(header, this.gridEl, hint, this.fileInput);
    for (const evName of ["mousedown", "mouseup", "click", "wheel"] as const) {
      this.root.addEventListener(evName, (e) => e.stopPropagation());
    }
    container.replaceChildren(this.root);
    this.syncSelection();
  }

  get isOpen(): boolean {
    return this._open;
  }

  get selectedId(): string {
    return this._selectedId;
  }

  get rotation(): number {
    return this._rot;
  }

  get removeMode(): boolean {
    return this._removeMode;
  }

  setOpen(open: boolean) {
    if (this._open === open) return;
    this._open = open;
    this.root.classList.toggle("hidden", !open);
  }

  toggle(): boolean {
    this.setOpen(!this._open);
    return this._open;
  }

  toggleRemoveMode() {
    this._removeMode = !this._removeMode;
    this.syncSelection();
  }

  rotateBy(deltaRad: number) {
    const twoPi = Math.PI * 2;
    this._rot = ((this._rot + deltaRad) % twoPi + twoPi) % twoPi;
    const deg = Math.round((this._rot * 180) / Math.PI) % 360;
    this.rotLabel.textContent = `🔄 ${deg}°`;
  }

  private syncSelection() {
    for (const [id, btn] of this.itemButtons) {
      btn.classList.toggle("active", !this._removeMode && id === this._selectedId);
    }
    this.removeBtn.classList.toggle("active-danger", this._removeMode);
  }

  private exportJson() {
    const entities = this.cb.getEntities();
    const items: SandboxSavedEntry[] = [];
    for (const e of entities) {
      if (e.kind === "prop" && e.tags.sandboxKind) {
        items.push({
          kind: "prop",
          id: String(e.tags.sandboxKind),
          x: Math.round(e.t.x * 100) / 100,
          y: Math.round(e.t.y * 100) / 100,
          rot: Math.round(e.t.rot * 1000) / 1000,
        });
      } else if (e.kind === "vehicle" && e.tags.sandbox && e.vehicle) {
        items.push({
          kind: "vehicle",
          id: e.vehicle.defId,
          x: Math.round(e.t.x * 100) / 100,
          y: Math.round(e.t.y * 100) / 100,
          rot: Math.round(e.t.rot * 1000) / 1000,
          color: e.vehicle.color,
        });
      }
    }
    const payload: SandboxMapJson = {
      version: 1,
      seed: this.cb.getSeed(),
      savedAt: new Date().toISOString(),
      items,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `capim-dourado-mapa-${this.cb.getSeed()}.json`;
    a.click();
    URL.revokeObjectURL(url);
    this.cb.onNotify(`💾 Mapa salvo (${items.length} itens)!`, "#22c55e");
  }

  private async importJson() {
    const file = this.fileInput.files?.[0];
    this.fileInput.value = "";
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as Partial<SandboxMapJson>;
      if (!parsed || !Array.isArray(parsed.items)) {
        this.cb.onNotify("Arquivo JSON inválido.", "#ef4444");
        return;
      }
      this.cb.onLoadMap(parsed.items);
    } catch {
      this.cb.onNotify("Erro ao ler o arquivo JSON.", "#ef4444");
    }
  }
}
