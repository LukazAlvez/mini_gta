import "./customizer.css";
import {
  ACCESSORY_COLORS,
  ACCESSORY_OPTIONS,
  BOTTOM_COLORS,
  BOTTOM_STYLE_OPTIONS,
  DEFAULT_APPEARANCE,
  HAIR_COLORS,
  HAIR_STYLE_OPTIONS,
  makeRng,
  randomAppearance,
  sanitizeAppearance,
  SHOE_COLORS,
  SHOE_STYLE_OPTIONS,
  SKIN_OPTIONS,
  TOP_COLORS,
  TOP_STYLE_OPTIONS,
  type CharacterAppearance,
} from "@cc/shared";
import type { CharacterSpriteComposer } from "../render/characterComposer";
import type { SpriteDir } from "../render/spriteSheet";
import { renderVoxelCharPreview } from "../render/voxelCharacter";
import { deleteOutfit, loadSavedOutfits, saveOutfit } from "./profile";

const APPEARANCE_STORAGE_KEY = "cc_appearance";
const DIRS: readonly SpriteDir[] = ["south", "east", "north", "west"];
const DIR_LABELS: Record<SpriteDir, string> = {
  south: "Frente",
  east: "Direita",
  north: "Costas",
  west: "Esquerda",
};

type PreviewPose = "idle" | "walk" | "run" | "moto";
type TabId = "body" | "clothes" | "acc";

export function loadSavedAppearance(): CharacterAppearance {
  try {
    const raw = localStorage.getItem(APPEARANCE_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_APPEARANCE };
    return sanitizeAppearance(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_APPEARANCE };
  }
}

export function saveAppearance(a: CharacterAppearance) {
  try {
    localStorage.setItem(APPEARANCE_STORAGE_KEY, JSON.stringify(sanitizeAppearance(a)));
  } catch {
    // Ignorar falha de armazenamento em modo privado
  }
}

export interface CustomizerOptions {
  hidePreviewBox?: boolean;
  onPoseChange?: (pose: PreviewPose) => void;
}

export class CharacterCustomizer {
  private appearance: CharacterAppearance;
  private dirIdx = 0;
  private pose: PreviewPose = "idle";
  private animStep = 0;
  private activeTab: TabId = "body";
  private disposed = false;

  private canvas: HTMLCanvasElement;
  private dirLabel: HTMLSpanElement;
  private tabButtons = new Map<TabId, HTMLButtonElement>();
  private tabPanels = new Map<TabId, HTMLDivElement>();
  private poseButtons = new Map<PreviewPose, HTMLButtonElement>();
  private optionSyncFns: Array<() => void> = [];
  private rafId = 0;
  private dragYaw = 0;
  private dragging = false;
  private dragStartX = 0;
  private dragStartYaw = 0;
  private closeUpBlend = 0.85;
  private hidePreviewBox = false;
  private onPoseChange?: (pose: PreviewPose) => void;
  private rng = makeRng((Date.now() ^ 0x5f3759df) >>> 0);

  constructor(
    container: HTMLElement,
    private composer: CharacterSpriteComposer,
    initial: CharacterAppearance = DEFAULT_APPEARANCE,
    private onChange?: (a: CharacterAppearance) => void,
    private onViewChange?: (yawOffset: number, closeUp: boolean) => void,
    opts?: CustomizerOptions,
  ) {
    this.appearance = sanitizeAppearance(initial);
    this.hidePreviewBox = !!opts?.hidePreviewBox;
    this.onPoseChange = opts?.onPoseChange;

    const wrap = document.createElement("div");
    wrap.className = "cust-wrap";

    // Prévia ao vivo + controles de rotação/pose/sortear
    const top = document.createElement("div");
    top.className = "cust-top";

    const stage = document.createElement("div");
    stage.className = "cust-stage";

    const canvasBox = document.createElement("div");
    canvasBox.className = "cust-canvas-box";
    this.canvas = document.createElement("canvas");
    this.canvas.className = "cust-canvas";
    this.canvas.width = 64;
    this.canvas.height = 64;
    canvasBox.append(this.canvas);

    const dirRow = document.createElement("div");
    dirRow.className = "cust-dir-row";
    const prevBtn = document.createElement("button");
    prevBtn.type = "button";
    prevBtn.className = "cust-mini-btn";
    prevBtn.textContent = "◀";
    this.dirLabel = document.createElement("span");
    this.dirLabel.className = "cust-dir-label";
    const nextBtn = document.createElement("button");
    nextBtn.type = "button";
    nextBtn.className = "cust-mini-btn";
    nextBtn.textContent = "▶";
    dirRow.append(prevBtn, this.dirLabel, nextBtn);

    prevBtn.addEventListener("click", () => {
      this.dirIdx = (this.dirIdx + DIRS.length - 1) % DIRS.length;
      this.dragYaw = 0;
      this.emitViewChange();
      this.renderPreview();
    });
    nextBtn.addEventListener("click", () => {
      this.dirIdx = (this.dirIdx + 1) % DIRS.length;
      this.dragYaw = 0;
      this.emitViewChange();
      this.renderPreview();
    });

    // Arrastar no preview gira o personagem em 360° em tempo real
    canvasBox.title = "Arraste para girar o personagem";
    canvasBox.addEventListener("pointerdown", (ev) => {
      this.dragging = true;
      this.dragStartX = ev.clientX;
      this.dragStartYaw = this.dragYaw;
      canvasBox.setPointerCapture?.(ev.pointerId);
    });
    canvasBox.addEventListener("pointermove", (ev) => {
      if (!this.dragging) return;
      this.dragYaw = this.dragStartYaw + (ev.clientX - this.dragStartX) * 0.018;
      this.emitViewChange();
    });
    const endDrag = () => {
      this.dragging = false;
    };
    canvasBox.addEventListener("pointerup", endDrag);
    canvasBox.addEventListener("pointercancel", endDrag);

    if (this.hidePreviewBox) {
      canvasBox.style.display = "none";
    }
    stage.append(canvasBox, dirRow);

    const poseCol = document.createElement("div");
    poseCol.className = "cust-pose-col";

    const titleRow = document.createElement("div");
    titleRow.className = "cust-title-row";
    const title = document.createElement("span");
    title.className = "cust-title";
    title.textContent = "PERSONAGEM";
    const randBtn = document.createElement("button");
    randBtn.type = "button";
    randBtn.className = "cust-rand-btn";
    randBtn.textContent = "🎲 Sortear";
    randBtn.addEventListener("click", () => {
      this.setAppearance(randomAppearance(this.rng), true);
    });
    titleRow.append(title, randBtn);

    const poseGrid = document.createElement("div");
    poseGrid.className = "cust-pose-grid";
    const poses: Array<[PreviewPose, string]> = [
      ["idle", "Parado"],
      ["walk", "Andando"],
      ["run", "Correndo"],
      ["moto", "Na Moto"],
    ];
    for (const [id, label] of poses) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "cust-pose-btn";
      btn.textContent = label;
      btn.addEventListener("click", () => {
        this.pose = id;
        this.animStep = 0;
        this.onPoseChange?.(id);
        this.syncUiStates();
        this.renderPreview();
      });
      this.poseButtons.set(id, btn);
      poseGrid.append(btn);
    }

    poseCol.append(titleRow, poseGrid);
    top.append(stage, poseCol);

    // Abas: Corpo & Cabelo / Roupas / Acessórios
    const tabs = document.createElement("div");
    tabs.className = "cust-tabs";
    const tabDefs: Array<[TabId, string]> = [
      ["body", "Corpo e Cabelo"],
      ["clothes", "Roupas"],
      ["acc", "Acessórios"],
    ];
    for (const [id, label] of tabDefs) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "cust-tab-btn";
      btn.textContent = label;
      btn.addEventListener("click", () => {
        this.activeTab = id;
        this.syncUiStates();
      });
      this.tabButtons.set(id, btn);
      tabs.append(btn);

      const panel = document.createElement("div");
      panel.className = "cust-panel";
      this.tabPanels.set(id, panel);
    }

    this.buildBodyPanel(this.tabPanels.get("body")!);
    this.buildClothesPanel(this.tabPanels.get("clothes")!);
    this.buildAccessoryPanel(this.tabPanels.get("acc")!);

    // Barra de favoritos persistentes (salva no perfil local do jogador)
    const favBar = document.createElement("div");
    favBar.className = "cust-fav-bar";
    const favHeader = document.createElement("div");
    favHeader.className = "cust-fav-header";
    const favLbl = document.createElement("span");
    favLbl.className = "cust-group-label";
    favLbl.textContent = "⭐ Visuais Favoritos";
    const saveFavBtn = document.createElement("button");
    saveFavBtn.type = "button";
    saveFavBtn.className = "cust-mini-btn";
    saveFavBtn.textContent = "+ Salvar atual";
    favHeader.append(favLbl, saveFavBtn);

    const favList = document.createElement("div");
    favList.className = "cust-fav-list";
    const renderFavs = () => {
      const list = loadSavedOutfits();
      if (list.length === 0) {
        const empty = document.createElement("span");
        empty.className = "cust-fav-empty";
        empty.textContent = "Nenhum visual salvo ainda.";
        favList.replaceChildren(empty);
        return;
      }
      favList.replaceChildren(
        ...list.map((o) => {
          const chip = document.createElement("div");
          chip.className = "cust-fav-chip";
          const useBtn = document.createElement("button");
          useBtn.type = "button";
          useBtn.className = "cust-fav-use";
          useBtn.textContent = o.name;
          useBtn.addEventListener("click", () => this.setAppearance(o.appearance, true));
          const delBtn = document.createElement("button");
          delBtn.type = "button";
          delBtn.className = "cust-fav-del";
          delBtn.textContent = "×";
          delBtn.title = "Remover favorito";
          delBtn.addEventListener("click", () => {
            deleteOutfit(o.id);
            renderFavs();
          });
          chip.append(useBtn, delBtn);
          return chip;
        }),
      );
    };
    saveFavBtn.addEventListener("click", () => {
      const idx = loadSavedOutfits().length + 1;
      saveOutfit(`Look #${idx}`, this.appearance);
      renderFavs();
    });
    renderFavs();
    favBar.append(favHeader, favList);

    wrap.append(
      top,
      tabs,
      this.tabPanels.get("body")!,
      this.tabPanels.get("clothes")!,
      this.tabPanels.get("acc")!,
      favBar,
    );
    container.replaceChildren(wrap);

    this.composer.preload(["/sprites/player.png", "/sprites/player_armless.png"]);
    this.composer.onReady(() => {
      if (!this.disposed) this.renderPreview();
    });

    if (!this.hidePreviewBox) {
      const tick = () => {
        if (this.disposed) return;
        if (this.canvas.offsetParent !== null) {
          const targetCloseUp = this.activeTab === "body" || this.activeTab === "acc" ? 0.88 : 0.22;
          this.closeUpBlend += (targetCloseUp - this.closeUpBlend) * 0.14;
          this.renderPreview(performance.now() * 0.001);
        }
        this.rafId = window.requestAnimationFrame(tick);
      };
      this.rafId = window.requestAnimationFrame(tick);
    }

    this.syncUiStates();
    this.emitViewChange();
    this.renderPreview(performance.now() * 0.001);
  }

  getAppearance(): CharacterAppearance {
    return { ...this.appearance };
  }

  setAppearance(next: CharacterAppearance, emit = false) {
    this.appearance = sanitizeAppearance(next);
    this.syncUiStates();
    this.renderPreview(performance.now() * 0.001);
    if (emit) this.onChange?.(this.getAppearance());
  }

  dispose() {
    this.disposed = true;
    window.cancelAnimationFrame(this.rafId);
  }

  private emitViewChange() {
    const baseYaw = this.dirIdx * (Math.PI / 2);
    const closeUp = this.activeTab === "body" || this.activeTab === "acc";
    this.onViewChange?.(baseYaw + this.dragYaw, closeUp);
  }

  private updateField<K extends keyof CharacterAppearance>(key: K, val: CharacterAppearance[K]) {
    this.appearance = sanitizeAppearance({ ...this.appearance, [key]: val });
    this.syncUiStates();
    this.renderPreview();
    this.onChange?.(this.getAppearance());
  }

  private addPillGroup<K extends keyof CharacterAppearance>(
    parent: HTMLElement,
    label: string,
    key: K,
    items: readonly { id: CharacterAppearance[K]; label: string }[],
  ) {
    const grp = document.createElement("div");
    grp.className = "cust-group";
    const lbl = document.createElement("span");
    lbl.className = "cust-group-label";
    lbl.textContent = label;
    const row = document.createElement("div");
    row.className = "cust-pills";

    const btns = items.map((item) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "cust-pill";
      btn.textContent = item.label;
      btn.addEventListener("click", () => this.updateField(key, item.id));
      row.append(btn);
      return { id: item.id, btn };
    });

    this.optionSyncFns.push(() => {
      for (const b of btns) b.btn.classList.toggle("active", this.appearance[key] === b.id);
    });

    grp.append(lbl, row);
    parent.append(grp);
  }

  private addSwatchGroup<K extends keyof CharacterAppearance>(
    parent: HTMLElement,
    label: string,
    key: K,
    swatches: readonly { val: CharacterAppearance[K]; hex: string; title?: string }[],
  ) {
    const grp = document.createElement("div");
    grp.className = "cust-group";
    const lbl = document.createElement("span");
    lbl.className = "cust-group-label";
    lbl.textContent = label;
    const row = document.createElement("div");
    row.className = "cust-swatches";

    const btns = swatches.map((s) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "cust-swatch";
      btn.style.background = s.hex;
      if (s.title) btn.title = s.title;
      btn.addEventListener("click", () => this.updateField(key, s.val));
      row.append(btn);
      return { val: s.val, btn };
    });

    this.optionSyncFns.push(() => {
      for (const b of btns) b.btn.classList.toggle("active", this.appearance[key] === b.val);
    });

    grp.append(lbl, row);
    parent.append(grp);
  }

  private buildBodyPanel(panel: HTMLDivElement) {
    this.addSwatchGroup(
      panel,
      "Tom de Pele",
      "skin",
      SKIN_OPTIONS.map((o) => ({ val: o.id, hex: o.swatch, title: o.label })),
    );
    this.addPillGroup(panel, "Estilo de Cabelo", "hairStyle", HAIR_STYLE_OPTIONS);
    this.addSwatchGroup(
      panel,
      "Cor do Cabelo",
      "hairColor",
      HAIR_COLORS.map((hex) => ({ val: hex, hex })),
    );
  }

  private buildClothesPanel(panel: HTMLDivElement) {
    this.addPillGroup(panel, "Parte de Cima", "topStyle", TOP_STYLE_OPTIONS);
    this.addSwatchGroup(
      panel,
      "Cor Principal",
      "topColor",
      TOP_COLORS.map((hex) => ({ val: hex, hex })),
    );
    this.addSwatchGroup(
      panel,
      "Detalhe / Gola / Camisa Interna",
      "topAccent",
      TOP_COLORS.map((hex) => ({ val: hex, hex })),
    );
    this.addPillGroup(panel, "Parte de Baixo", "bottomStyle", BOTTOM_STYLE_OPTIONS);
    this.addSwatchGroup(
      panel,
      "Cor da Calça / Bermuda / Saia",
      "bottomColor",
      BOTTOM_COLORS.map((hex) => ({ val: hex, hex })),
    );
    this.addPillGroup(panel, "Calçado", "shoeStyle", SHOE_STYLE_OPTIONS);
    this.addSwatchGroup(
      panel,
      "Cor do Calçado",
      "shoeColor",
      SHOE_COLORS.map((hex) => ({ val: hex, hex })),
    );
  }

  private buildAccessoryPanel(panel: HTMLDivElement) {
    this.addPillGroup(panel, "Acessório", "accessory", ACCESSORY_OPTIONS);
    this.addSwatchGroup(
      panel,
      "Cor do Acessório",
      "accessoryColor",
      ACCESSORY_COLORS.map((hex) => ({ val: hex, hex })),
    );
  }

  private syncUiStates() {
    for (const [id, btn] of this.tabButtons) btn.classList.toggle("active", id === this.activeTab);
    for (const [id, panel] of this.tabPanels) panel.classList.toggle("hidden", id !== this.activeTab);
    for (const [id, btn] of this.poseButtons) btn.classList.toggle("active", id === this.pose);
    for (const fn of this.optionSyncFns) fn();
    this.emitViewChange();
  }

  private renderPreview(elapsedSec = performance.now() * 0.001) {
    const dir = DIRS[this.dirIdx] ?? "south";
    this.dirLabel.textContent = DIR_LABELS[dir];
    if (this.hidePreviewBox) return;
    let col = 1;
    if (this.pose === "walk") col = 0;
    else if (this.pose === "run") col = 3;
    else if (this.pose === "moto") col = 5;
    if (this.canvas.width !== 280 || this.canvas.height !== 280) {
      this.canvas.width = 280;
      this.canvas.height = 280;
    }
    const subtleIdleSpin = this.dragging ? 0 : Math.sin(elapsedSec * 0.85) * 0.14;
    renderVoxelCharPreview(
      this.canvas,
      this.appearance,
      dir,
      col,
      this.dragYaw + subtleIdleSpin,
      elapsedSec,
      this.closeUpBlend,
    );
  }
}

export class WardrobeModal {
  private _isOpen = false;
  private backdrop: HTMLDivElement;
  private customizer: CharacterCustomizer;
  private lastYaw = 0;
  private lastCloseUp = true;

  constructor(
    container: HTMLElement,
    composer: CharacterSpriteComposer,
    private onSave: (appearance: CharacterAppearance) => void,
    private onCancel: () => void,
    private onPreview?: (appearance: CharacterAppearance) => void,
    private onCameraChange?: (active: boolean, yawOffset: number, closeUp: boolean) => void,
  ) {
    this.backdrop = document.createElement("div");
    this.backdrop.className = "wardrobe-backdrop hidden";

    const panel = document.createElement("div");
    panel.className = "wardrobe-panel";

    const header = document.createElement("div");
    header.className = "wardrobe-header";
    const headText = document.createElement("div");
    const title = document.createElement("div");
    title.className = "wardrobe-title";
    title.textContent = "MODA CERRADO · PALMAS";
    const sub = document.createElement("div");
    sub.className = "wardrobe-sub";
    sub.textContent = "Visualização em tempo real · Close-up no personagem";
    headText.append(title, sub);
    header.append(headText);

    const body = document.createElement("div");
    this.customizer = new CharacterCustomizer(
      body,
      composer,
      DEFAULT_APPEARANCE,
      (next) => {
        if (this._isOpen) this.onPreview?.(next);
      },
      (yaw, closeUp) => {
        this.lastYaw = yaw;
        this.lastCloseUp = closeUp;
        if (this._isOpen) this.onCameraChange?.(true, yaw, closeUp);
      },
      { hidePreviewBox: true },
    );

    const footer = document.createElement("div");
    footer.className = "wardrobe-footer";
    const cancelBtn = document.createElement("button");
    cancelBtn.type = "button";
    cancelBtn.className = "wardrobe-btn wardrobe-btn-cancel";
    cancelBtn.textContent = "Cancelar (Esc)";
    const saveBtn = document.createElement("button");
    saveBtn.type = "button";
    saveBtn.className = "wardrobe-btn wardrobe-btn-save";
    saveBtn.textContent = "Salvar Visual";
    footer.append(cancelBtn, saveBtn);

    panel.append(header, body, footer);
    this.backdrop.append(panel);
    container.replaceChildren(this.backdrop);

    for (const ev of ["mousedown", "mouseup", "wheel"] as const) {
      this.backdrop.addEventListener(ev, (e) => e.stopPropagation());
    }
    this.backdrop.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      e.stopPropagation();
    });
    this.backdrop.addEventListener("click", (e) => {
      e.stopPropagation();
      if (e.target === this.backdrop) {
        this.close();
        this.onCancel();
      }
    });
    cancelBtn.addEventListener("click", () => {
      this.close();
      this.onCancel();
    });
    saveBtn.addEventListener("click", () => {
      const next = this.customizer.getAppearance();
      this.close();
      this.onSave(next);
    });
  }

  get isOpen(): boolean {
    return this._isOpen;
  }

  open(current: CharacterAppearance) {
    this.customizer.setAppearance(current, false);
    this._isOpen = true;
    this.backdrop.classList.remove("hidden");
    this.onPreview?.(current);
    this.onCameraChange?.(true, this.lastYaw, this.lastCloseUp);
  }

  close() {
    this._isOpen = false;
    this.backdrop.classList.add("hidden");
    this.onCameraChange?.(false, 0, false);
  }

  dispose() {
    this.customizer.dispose();
  }
}
