import {
  BAG_DEFS,
  CONSUMABLE_ITEMS,
  getAmmoBoxRounds,
  getBagCapacity,
  type BagTier,
  type ContentRegistry,
  type InvItem,
  type WeaponSlot,
} from "@cc/shared";
import { getItem3DPreview } from "../render/itemPreview3d";

export interface InventoryViewState {
  bag: BagTier;
  inventory: InvItem[];
  weapons: WeaponSlot[];
  currentWeapon: number;
  nearbyVehicle: {
    id: number;
    name: string;
    trunk: InvItem[];
    capacity: number;
  } | null;
}

export interface InventoryCallbacks {
  onAction(
    action: "use" | "drop" | "to_trunk" | "from_trunk" | "equip_weapon" | "store_weapon",
    index: number,
    vehicleId?: number,
  ): void;
  onClose?: () => void;
}

type DragPayload =
  | { from: "inv"; index: number; kind: string }
  | { from: "trunk"; index: number; vehicleId: number }
  | { from: "hotbar"; index: number };

let styleInjected = false;
function injectInventoryStyles() {
  if (styleInjected) return;
  styleInjected = true;
  const st = document.createElement("style");
  st.textContent = `
    .inv-backdrop {
      position: fixed;
      inset: 0;
      z-index: 65;
      background: linear-gradient(90deg, rgba(6, 10, 18, 0.0) 0%, rgba(6, 10, 18, 0.42) 40%, rgba(6, 10, 18, 0.78) 100%);
      display: flex;
      align-items: center;
      justify-content: flex-end;
      padding: 18px 24px;
    }
    .inv-backdrop.hidden { display: none; }
    .inv-modal {
      width: min(680px, 64vw);
      max-height: 92vh;
      background: rgba(13, 18, 28, 0.96);
      border: 1px solid rgba(255, 255, 255, 0.14);
      border-radius: 16px;
      box-shadow: 0 24px 64px rgba(0, 0, 0, 0.7);
      color: #f1f5f9;
      display: flex;
      flex-direction: column;
      overflow: hidden;
      font-family: system-ui, -apple-system, sans-serif;
    }
    .inv-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 11px 16px;
      border-bottom: 1px solid rgba(255, 255, 255, 0.08);
      background: rgba(255, 255, 255, 0.02);
    }
    .inv-title {
      font-size: 15px;
      font-weight: 800;
      color: #f9c80e;
      display: flex;
      align-items: center;
      gap: 8px;
    }
    .inv-close {
      background: rgba(255, 255, 255, 0.08);
      border: 1px solid rgba(255, 255, 255, 0.14);
      color: #e2e8f0;
      border-radius: 8px;
      padding: 5px 12px;
      cursor: pointer;
      font-weight: 700;
      font-size: 12px;
    }
    .inv-close:hover { background: rgba(239, 68, 68, 0.35); border-color: rgba(239, 68, 68, 0.6); }
    .inv-grid {
      display: grid;
      grid-template-columns: 1.05fr 1fr;
      gap: 14px;
      padding: 14px;
      overflow-y: auto;
    }
    @media (max-width: 780px) {
      .inv-grid { grid-template-columns: 1fr; }
    }
    .inv-panel {
      background: rgba(255, 255, 255, 0.03);
      border: 1px solid rgba(255, 255, 255, 0.09);
      border-radius: 12px;
      padding: 12px;
      display: flex;
      flex-direction: column;
      gap: 10px;
      transition: border-color 0.15s ease, background 0.15s ease;
    }
    .inv-panel.drag-over,
    .inv-dropzone.drag-over {
      border-color: #22c55e;
      background: rgba(34, 197, 94, 0.12);
    }
    .inv-panel-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding-bottom: 6px;
      border-bottom: 1px solid rgba(255, 255, 255, 0.08);
    }
    .inv-panel-title { font-weight: 800; font-size: 13px; color: #f8fafc; display: flex; align-items: center; gap: 6px; }
    .inv-cap-badge {
      font-size: 11px;
      font-weight: 800;
      padding: 3px 8px;
      border-radius: 999px;
      background: rgba(249, 200, 14, 0.15);
      color: #f9c80e;
      border: 1px solid rgba(249, 200, 14, 0.3);
    }
    .inv-slots-grid {
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: 9px;
    }
    .inv-slot {
      position: relative;
      aspect-ratio: 1 / 1;
      border-radius: 12px;
      background: radial-gradient(circle at 50% 42%, rgba(38, 52, 78, 0.85), rgba(14, 20, 34, 0.92));
      border: 1px solid rgba(255, 255, 255, 0.14);
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      padding: 6px;
      cursor: grab;
      transition: transform 0.1s ease, border-color 0.12s ease, box-shadow 0.12s ease;
      user-select: none;
    }
    .inv-slot:active { cursor: grabbing; }
    .inv-slot:hover {
      border-color: rgba(249, 200, 14, 0.72);
      transform: translateY(-2px);
    }
    .inv-slot.selected {
      border-color: #f9c80e;
      box-shadow: 0 0 0 2px rgba(249, 200, 14, 0.3);
    }
    .inv-slot.empty {
      background: rgba(10, 14, 24, 0.42);
      border: 1px dashed rgba(255, 255, 255, 0.11);
      cursor: default;
    }
    .inv-slot.empty:hover { transform: none; border-color: rgba(255, 255, 255, 0.16); }
    .inv-slot-num {
      position: absolute;
      top: 5px;
      left: 7px;
      font-size: 9px;
      font-weight: 700;
      color: rgba(148, 163, 184, 0.7);
    }
    .inv-slot-qty {
      position: absolute;
      top: 5px;
      right: 6px;
      font-size: 11px;
      font-weight: 800;
      padding: 1px 6px;
      border-radius: 6px;
      background: rgba(249, 200, 14, 0.22);
      color: #fde047;
    }
    .inv-slot-icon {
      width: 64px;
      height: 64px;
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 36px;
    }
    .inv-slot-icon img {
      width: 62px;
      height: 62px;
      object-fit: contain;
      filter: drop-shadow(0 4px 6px rgba(0, 0, 0, 0.55));
      pointer-events: none;
    }
    .inv-slot-label {
      font-size: 10px;
      font-weight: 700;
      color: #e2e8f0;
      text-align: center;
      max-width: 100%;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      margin-top: 2px;
    }
    .inv-action-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 8px 10px;
      border-radius: 10px;
      background: rgba(24, 33, 50, 0.8);
      border: 1px solid rgba(255, 255, 255, 0.08);
      min-height: 40px;
    }
    .inv-action-desc {
      font-size: 12px;
      font-weight: 700;
      color: #f8fafc;
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .inv-actions { display: flex; align-items: center; gap: 6px; flex-shrink: 0; }
    .inv-btn {
      font-size: 11px;
      font-weight: 700;
      padding: 5px 10px;
      border-radius: 7px;
      border: 1px solid rgba(255, 255, 255, 0.14);
      background: rgba(255, 255, 255, 0.08);
      color: #e2e8f0;
      cursor: pointer;
    }
    .inv-btn:hover { background: rgba(59, 130, 246, 0.35); border-color: rgba(96, 165, 250, 0.65); }
    .inv-btn.primary { background: rgba(34, 197, 94, 0.22); border-color: rgba(34, 197, 94, 0.5); color: #86efac; }
    .inv-btn.primary:hover { background: rgba(34, 197, 94, 0.42); }
    .inv-btn.danger:hover { background: rgba(239, 68, 68, 0.35); border-color: rgba(239, 68, 68, 0.6); }
    .inv-empty {
      text-align: center;
      padding: 42px 16px;
      color: #94a3b8;
      font-size: 13px;
      font-weight: 600;
      border: 1px dashed rgba(255, 255, 255, 0.12);
      border-radius: 12px;
    }
    .inv-subhead {
      font-size: 11px;
      font-weight: 800;
      text-transform: uppercase;
      letter-spacing: 0.6px;
      color: #94a3b8;
    }
    .inv-hotbar-grid {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 7px;
    }
    .inv-hotbar-slot {
      position: relative;
      border-radius: 10px;
      padding: 6px 4px;
      background: rgba(15, 23, 42, 0.78);
      border: 1px solid rgba(255, 255, 255, 0.1);
      display: flex;
      flex-direction: column;
      align-items: center;
      cursor: grab;
    }
    .inv-hotbar-slot.active { border-color: #f9c80e; }
    .inv-hotbar-slot:hover { border-color: #60a5fa; background: rgba(30, 41, 59, 0.9); }
    .inv-dropzone {
      border: 1px dashed rgba(239, 68, 68, 0.4);
      border-radius: 10px;
      padding: 8px;
      text-align: center;
      font-size: 11px;
      font-weight: 700;
      color: #fca5a5;
      background: rgba(239, 68, 68, 0.08);
      transition: background 0.15s ease, border-color 0.15s ease;
    }
  `;
  document.head.appendChild(st);
}

export class InventoryModal {
  private root: HTMLDivElement;
  private bodyEl: HTMLDivElement;
  private openFlag = false;
  private lastRenderKey = "";
  private selectedInvIdx = -1;
  private selectedTrunkIdx = -1;
  private dragging: DragPayload | null = null;

  constructor(
    private content: ContentRegistry,
    private cb: InventoryCallbacks,
  ) {
    injectInventoryStyles();
    this.root = document.createElement("div");
    this.root.className = "inv-backdrop hidden";

    const modal = document.createElement("div");
    modal.className = "inv-modal";

    const head = document.createElement("div");
    head.className = "inv-header";
    const title = document.createElement("div");
    title.className = "inv-title";
    title.textContent = "🎒 INVENTÁRIO";
    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "inv-close";
    closeBtn.textContent = "✖";
    closeBtn.addEventListener("click", () => this.close());
    head.append(title, closeBtn);

    this.bodyEl = document.createElement("div");
    this.bodyEl.className = "inv-grid";

    modal.append(head, this.bodyEl);
    this.root.appendChild(modal);
    this.root.addEventListener("click", (ev) => {
      if (ev.target === this.root) this.close();
    });
    document.body.appendChild(this.root);
  }

  isOpen() {
    return this.openFlag;
  }

  open(state: InventoryViewState) {
    this.openFlag = true;
    this.selectedInvIdx = state.inventory.length > 0 ? 0 : -1;
    this.selectedTrunkIdx = -1;
    this.root.classList.remove("hidden");
    this.lastRenderKey = "";
    this.render(state);
  }

  close() {
    if (!this.openFlag) return;
    this.openFlag = false;
    this.root.classList.add("hidden");
    this.cb.onClose?.();
  }

  update(state: InventoryViewState) {
    if (!this.openFlag) return;
    this.render(state);
  }

  private describeItem(item: InvItem): { name: string; iconHtml: string; badge: string } {
    if (item.kind === "weapon") {
      const wdef = this.content.weapons.get(item.id);
      const preview = getItem3DPreview("weapon", item.id);
      const iconHtml = preview ? `<img src="${preview}" alt="" />` : "🔫";
      const badge = wdef?.kind === "melee" ? "⚔️" : `${item.ammo ?? wdef?.magazine ?? 0}`;
      return {
        name: wdef?.name ?? item.id,
        iconHtml,
        badge,
      };
    }
    const def = CONSUMABLE_ITEMS[item.id];
    const preview = getItem3DPreview(item.kind, item.id);
    const badge = item.kind === "ammo_box" ? `${getAmmoBoxRounds(item)} bal.` : `x${item.qty}`;
    return {
      name: def?.name ?? item.id,
      iconHtml: preview ? `<img src="${preview}" alt="" />` : (def?.icon ?? "📦"),
      badge,
    };
  }

  private bindDropZone(el: HTMLElement, canDrop: (d: DragPayload) => boolean, onDrop: (d: DragPayload) => void) {
    el.addEventListener("dragover", (e) => {
      if (!this.dragging || !canDrop(this.dragging)) return;
      e.preventDefault();
      el.classList.add("drag-over");
    });
    el.addEventListener("dragleave", () => el.classList.remove("drag-over"));
    el.addEventListener("drop", (e) => {
      e.preventDefault();
      el.classList.remove("drag-over");
      if (!this.dragging || !canDrop(this.dragging)) return;
      const d = this.dragging;
      this.dragging = null;
      onDrop(d);
    });
  }

  private render(state: InventoryViewState) {
    if (this.selectedInvIdx >= state.inventory.length) {
      this.selectedInvIdx = state.inventory.length > 0 ? state.inventory.length - 1 : -1;
    }
    const trunkLen = state.nearbyVehicle?.trunk.length ?? 0;
    if (this.selectedTrunkIdx >= trunkLen) {
      this.selectedTrunkIdx = trunkLen > 0 ? trunkLen - 1 : -1;
    }

    const key = JSON.stringify({ state, si: this.selectedInvIdx, st: this.selectedTrunkIdx });
    if (key === this.lastRenderKey) return;
    this.lastRenderKey = key;

    const bagDef = BAG_DEFS[state.bag] ?? BAG_DEFS.none;
    const bagCap = getBagCapacity(state.bag);

    // Painel Esquerdo: Mochila
    const leftPanel = document.createElement("div");
    leftPanel.className = "inv-panel";
    this.bindDropZone(
      leftPanel,
      (d) => d.from === "trunk" || d.from === "hotbar",
      (d) => {
        if (d.from === "trunk") this.cb.onAction("from_trunk", d.index, d.vehicleId);
        else if (d.from === "hotbar") this.cb.onAction("store_weapon", d.index);
      },
    );

    const leftHead = document.createElement("div");
    leftHead.className = "inv-panel-head";
    const leftTitle = document.createElement("div");
    leftTitle.className = "inv-panel-title";
    leftTitle.textContent = `${bagDef.icon} ${bagDef.name}`;
    const leftCap = document.createElement("span");
    leftCap.className = "inv-cap-badge";
    leftCap.textContent = `${state.inventory.length}/${bagCap}`;
    leftHead.append(leftTitle, leftCap);
    leftPanel.appendChild(leftHead);

    const invSlots = document.createElement("div");
    invSlots.className = "inv-slots-grid";
    for (let i = 0; i < bagCap; i++) {
      const item = state.inventory[i];
      const slotEl = document.createElement("div");
      if (!item) {
        slotEl.className = "inv-slot empty";
        slotEl.innerHTML = `<span class="inv-slot-num">${i + 1}</span>`;
      } else {
        const info = this.describeItem(item);
        slotEl.className = `inv-slot${this.selectedInvIdx === i ? " selected" : ""}`;
        slotEl.draggable = true;
        slotEl.innerHTML = `
          <span class="inv-slot-num">${i + 1}</span>
          <span class="inv-slot-qty">${info.badge}</span>
          <div class="inv-slot-icon">${info.iconHtml}</div>
          <div class="inv-slot-label">${info.name}</div>
        `;
        slotEl.addEventListener("dragstart", () => {
          this.dragging = { from: "inv", index: i, kind: item.kind };
        });
        slotEl.addEventListener("dragend", () => {
          this.dragging = null;
        });
        slotEl.addEventListener("click", () => {
          this.selectedInvIdx = i;
          this.lastRenderKey = "";
          this.render(state);
        });
        slotEl.addEventListener("dblclick", () => this.cb.onAction("use", i));
      }
      invSlots.appendChild(slotEl);
    }
    leftPanel.appendChild(invSlots);

    const invBar = document.createElement("div");
    invBar.className = "inv-action-bar";
    const selInv = this.selectedInvIdx >= 0 ? state.inventory[this.selectedInvIdx] : undefined;
    if (selInv) {
      const info = this.describeItem(selInv);
      const desc = document.createElement("div");
      desc.className = "inv-action-desc";
      desc.textContent = info.name;
      const acts = document.createElement("div");
      acts.className = "inv-actions";

      const useBtn = document.createElement("button");
      useBtn.type = "button";
      useBtn.className = "inv-btn primary";
      useBtn.textContent = selInv.kind === "weapon" ? "Equipar" : "Usar";
      useBtn.addEventListener("click", () => this.cb.onAction("use", this.selectedInvIdx));
      acts.appendChild(useBtn);

      if (state.nearbyVehicle) {
        const toTrunkBtn = document.createElement("button");
        toTrunkBtn.type = "button";
        toTrunkBtn.className = "inv-btn";
        toTrunkBtn.textContent = "→ Carro";
        toTrunkBtn.addEventListener("click", () =>
          this.cb.onAction("to_trunk", this.selectedInvIdx, state.nearbyVehicle!.id),
        );
        acts.appendChild(toTrunkBtn);
      }

      const dropBtn = document.createElement("button");
      dropBtn.type = "button";
      dropBtn.className = "inv-btn danger";
      dropBtn.textContent = "🗑️";
      dropBtn.title = "Soltar item";
      dropBtn.addEventListener("click", () => this.cb.onAction("drop", this.selectedInvIdx));
      acts.appendChild(dropBtn);
      invBar.append(desc, acts);
    } else {
      invBar.innerHTML = `<div class="inv-action-desc" style="color:#94a3b8;font-weight:500;">Arraste itens para mover ou clique 2x para usar.</div>`;
    }
    leftPanel.appendChild(invBar);

    const eqHead = document.createElement("div");
    eqHead.className = "inv-subhead";
    eqHead.textContent = `Armas Equipadas (${state.weapons.length}/3)`;
    leftPanel.appendChild(eqHead);

    const eqGrid = document.createElement("div");
    eqGrid.className = "inv-hotbar-grid";
    this.bindDropZone(
      eqGrid,
      (d) => d.from === "inv" && d.kind === "weapon",
      (d) => {
        if (d.from === "inv") this.cb.onAction("equip_weapon", d.index);
      },
    );
    state.weapons.forEach((sl, idx) => {
      const wdef = this.content.weapons.get(sl.defId);
      const cell = document.createElement("div");
      cell.className = `inv-hotbar-slot${idx === state.currentWeapon ? " active" : ""}`;
      cell.draggable = true;
      const preview = getItem3DPreview("weapon", sl.defId);
      const iconHtml = preview ? `<img src="${preview}" alt="" style="width:48px;height:48px;object-fit:contain;pointer-events:none;" />` : "🔫";
      cell.innerHTML = `
        <span class="inv-slot-num">${idx + 1}</span>
        <div style="height:48px;display:flex;align-items:center;justify-content:center;">${iconHtml}</div>
        <div class="inv-slot-label">${wdef?.name ?? sl.defId}</div>
      `;
      cell.addEventListener("dragstart", () => {
        this.dragging = { from: "hotbar", index: idx };
      });
      cell.addEventListener("dragend", () => {
        this.dragging = null;
      });
      cell.addEventListener("click", () => this.cb.onAction("store_weapon", idx));
      eqGrid.appendChild(cell);
    });
    leftPanel.appendChild(eqGrid);

    const dropZone = document.createElement("div");
    dropZone.className = "inv-dropzone";
    dropZone.textContent = "🗑️ Soltar item aqui";
    this.bindDropZone(
      dropZone,
      (d) => d.from === "inv",
      (d) => {
        if (d.from === "inv") this.cb.onAction("drop", d.index);
      },
    );
    leftPanel.appendChild(dropZone);

    // Painel Direito: Porta-Malas
    const rightPanel = document.createElement("div");
    rightPanel.className = "inv-panel";

    const rightHead = document.createElement("div");
    rightHead.className = "inv-panel-head";
    const rightTitle = document.createElement("div");
    rightTitle.className = "inv-panel-title";
    const rightCap = document.createElement("span");
    rightCap.className = "inv-cap-badge";

    if (state.nearbyVehicle) {
      const v = state.nearbyVehicle;
      this.bindDropZone(
        rightPanel,
        (d) => d.from === "inv",
        (d) => {
          if (d.from === "inv") this.cb.onAction("to_trunk", d.index, v.id);
        },
      );

      rightTitle.textContent = `🚗 ${v.name}`;
      rightCap.textContent = `${v.trunk.length}/${v.capacity}`;
      rightHead.append(rightTitle, rightCap);
      rightPanel.appendChild(rightHead);

      const trunkSlots = document.createElement("div");
      trunkSlots.className = "inv-slots-grid";
      for (let i = 0; i < v.capacity; i++) {
        const item = v.trunk[i];
        const slotEl = document.createElement("div");
        if (!item) {
          slotEl.className = "inv-slot empty";
          slotEl.innerHTML = `<span class="inv-slot-num">${i + 1}</span>`;
        } else {
          const info = this.describeItem(item);
          slotEl.className = `inv-slot${this.selectedTrunkIdx === i ? " selected" : ""}`;
          slotEl.draggable = true;
          slotEl.innerHTML = `
            <span class="inv-slot-num">${i + 1}</span>
            <span class="inv-slot-qty">${info.badge}</span>
            <div class="inv-slot-icon">${info.iconHtml}</div>
            <div class="inv-slot-label">${info.name}</div>
          `;
          slotEl.addEventListener("dragstart", () => {
            this.dragging = { from: "trunk", index: i, vehicleId: v.id };
          });
          slotEl.addEventListener("dragend", () => {
            this.dragging = null;
          });
          slotEl.addEventListener("click", () => {
            this.selectedTrunkIdx = i;
            this.lastRenderKey = "";
            this.render(state);
          });
          slotEl.addEventListener("dblclick", () => this.cb.onAction("from_trunk", i, v.id));
        }
        trunkSlots.appendChild(slotEl);
      }
      rightPanel.appendChild(trunkSlots);

      const trunkBar = document.createElement("div");
      trunkBar.className = "inv-action-bar";
      const selTr = this.selectedTrunkIdx >= 0 ? v.trunk[this.selectedTrunkIdx] : undefined;
      if (selTr) {
        const info = this.describeItem(selTr);
        const desc = document.createElement("div");
        desc.className = "inv-action-desc";
        desc.textContent = info.name;
        const acts = document.createElement("div");
        acts.className = "inv-actions";
        const takeBtn = document.createElement("button");
        takeBtn.type = "button";
        takeBtn.className = "inv-btn primary";
        takeBtn.textContent = "← Pegar";
        takeBtn.addEventListener("click", () => this.cb.onAction("from_trunk", this.selectedTrunkIdx, v.id));
        acts.appendChild(takeBtn);
        trunkBar.append(desc, acts);
      } else {
        trunkBar.innerHTML = `<div class="inv-action-desc" style="color:#94a3b8;font-weight:500;">Arraste para a mochila ou clique 2x.</div>`;
      }
      rightPanel.appendChild(trunkBar);
    } else {
      rightTitle.textContent = "🚗 Porta-Malas";
      rightCap.textContent = "Fechado";
      rightHead.append(rightTitle, rightCap);
      rightPanel.appendChild(rightHead);

      const empty = document.createElement("div");
      empty.className = "inv-empty";
      empty.innerHTML = `<div style="font-size:32px;margin-bottom:8px;">🚗</div>Vá atrás de um veículo para abrir o porta-malas.`;
      rightPanel.appendChild(empty);
    }

    this.bodyEl.replaceChildren(leftPanel, rightPanel);
  }
}
