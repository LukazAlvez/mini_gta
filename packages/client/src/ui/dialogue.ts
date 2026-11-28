import type { MissionNpcState } from "@cc/shared";

export interface DialogueCallbacks {
  onAction: (npcId: string, action: "accept" | "continue" | "decline") => void;
  onClose?: () => void;
}

/** Caixa de diálogo cinematográfica para conversar com NPCs de missão. */
export class DialogueModal {
  isOpen = false;
  private npc: MissionNpcState | null = null;
  private lineIndex = 0;
  private cb: DialogueCallbacks | null = null;

  constructor(private root: HTMLElement) {
    this.injectStyles();
  }

  private injectStyles() {
    if (document.getElementById("dialogue-styles")) return;
    const style = document.createElement("style");
    style.id = "dialogue-styles";
    style.textContent = `
      #dialogue-root {
        position: fixed;
        inset: 0;
        pointer-events: none;
        z-index: 65;
        display: flex;
        align-items: flex-end;
        justify-content: center;
        padding: 24px 20px 36px;
      }
      .dlg-card {
        pointer-events: auto;
        width: min(680px, 94vw);
        background: linear-gradient(165deg, rgba(16, 22, 34, 0.94), rgba(10, 14, 22, 0.96));
        border: 1.5px solid rgba(249, 200, 14, 0.45);
        border-radius: 16px;
        padding: 18px 22px;
        box-shadow: 0 20px 60px rgba(0, 0, 0, 0.65), 0 0 0 1px rgba(255, 255, 255, 0.06);
        backdrop-filter: blur(8px);
        color: #f8fafc;
        font-family: "Rubik", system-ui, sans-serif;
        animation: dlgPop 0.18s ease-out;
      }
      @keyframes dlgPop {
        from { opacity: 0; transform: translateY(14px) scale(0.98); }
        to { opacity: 1; transform: translateY(0) scale(1); }
      }
      .dlg-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        margin-bottom: 10px;
      }
      .dlg-npc-meta {
        display: flex;
        align-items: baseline;
        gap: 10px;
        flex-wrap: wrap;
      }
      .dlg-speaker {
        font-size: 16px;
        font-weight: 800;
        color: #f9c80e;
        letter-spacing: 0.3px;
      }
      .dlg-role {
        font-size: 12px;
        font-weight: 600;
        color: #94a3b8;
        background: rgba(148, 163, 184, 0.12);
        padding: 2px 8px;
        border-radius: 999px;
      }
      .dlg-mission-tag {
        font-size: 12px;
        font-weight: 700;
        color: #cbd5e1;
      }
      .dlg-text {
        font-size: 15px;
        line-height: 1.55;
        color: #e2e8f0;
        min-height: 52px;
        margin-bottom: 14px;
      }
      .dlg-foot {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        flex-wrap: wrap;
      }
      .dlg-counter {
        font-size: 12px;
        font-weight: 700;
        color: #94a3b8;
      }
      .dlg-reward {
        font-size: 13px;
        font-weight: 800;
        color: #2ecc71;
        background: rgba(46, 204, 113, 0.14);
        border: 1px solid rgba(46, 204, 113, 0.35);
        padding: 4px 10px;
        border-radius: 8px;
      }
      .dlg-actions {
        display: flex;
        align-items: center;
        gap: 8px;
        margin-left: auto;
      }
      .dlg-btn {
        border: none;
        border-radius: 10px;
        padding: 9px 16px;
        font-family: inherit;
        font-size: 13px;
        font-weight: 700;
        cursor: pointer;
        transition: transform 0.1s ease, filter 0.12s ease;
      }
      .dlg-btn:hover { filter: brightness(1.08); transform: translateY(-1px); }
      .dlg-btn:active { transform: translateY(0); }
      .dlg-btn-primary {
        background: linear-gradient(135deg, #f9c80e, #f59e0b);
        color: #0f172a;
      }
      .dlg-btn-ghost {
        background: rgba(255, 255, 255, 0.08);
        color: #cbd5e1;
        border: 1px solid rgba(255, 255, 255, 0.14);
      }
    `;
    document.head.appendChild(style);
  }

  open(npc: MissionNpcState, cb: DialogueCallbacks) {
    if (!npc.dialogue) return;
    this.npc = npc;
    this.cb = cb;
    this.lineIndex = 0;
    this.isOpen = true;
    this.render();
  }

  close(notify = true) {
    if (!this.isOpen) return;
    this.isOpen = false;
    this.root.replaceChildren();
    const onClose = this.cb?.onClose;
    this.npc = null;
    this.cb = null;
    if (notify) onClose?.();
  }

  handleKey(code: string): boolean {
    if (!this.isOpen || !this.npc?.dialogue) return false;
    if (code === "Escape") {
      this.finish("decline");
      return true;
    }
    if (code === "Enter" || code === "Space") {
      this.advance();
      return true;
    }
    return false;
  }

  private advance() {
    if (!this.npc?.dialogue) return;
    const total = Math.max(1, this.npc.dialogue.lines.length);
    if (this.lineIndex < total - 1) {
      this.lineIndex++;
      this.render();
      return;
    }
    this.finish(this.npc.dialogue.mode === "offer" ? "accept" : "continue");
  }

  private finish(action: "accept" | "continue" | "decline") {
    const npc = this.npc;
    const cb = this.cb;
    if (!npc || !cb) return;
    const mode = npc.dialogue?.mode;
    this.close(false);
    if (!(mode === "step" && action === "decline")) {
      cb.onAction(npc.id, action);
    }
    cb.onClose?.();
  }

  private render() {
    if (!this.npc?.dialogue) {
      this.root.replaceChildren();
      return;
    }
    const dlg = this.npc.dialogue;
    const lines = dlg.lines.length > 0 ? dlg.lines : [{ speaker: this.npc.name, text: "..." }];
    const idx = Math.min(this.lineIndex, lines.length - 1);
    const cur = lines[idx];
    const isLast = idx >= lines.length - 1;

    const card = document.createElement("div");
    card.className = "dlg-card";

    const head = document.createElement("div");
    head.className = "dlg-head";

    const meta = document.createElement("div");
    meta.className = "dlg-npc-meta";
    const speaker = document.createElement("span");
    speaker.className = "dlg-speaker";
    speaker.textContent = cur.speaker || this.npc.name;
    meta.appendChild(speaker);

    if (this.npc.role) {
      const role = document.createElement("span");
      role.className = "dlg-role";
      role.textContent = this.npc.role;
      meta.appendChild(role);
    }

    const missionTag = document.createElement("div");
    missionTag.className = "dlg-mission-tag";
    missionTag.textContent = dlg.title;
    head.append(meta, missionTag);

    const body = document.createElement("div");
    body.className = "dlg-text";
    body.textContent = cur.text;

    const foot = document.createElement("div");
    foot.className = "dlg-foot";

    const counter = document.createElement("div");
    counter.className = "dlg-counter";
    counter.textContent = `${idx + 1}/${lines.length}`;
    foot.appendChild(counter);

    if (isLast && dlg.mode === "offer" && dlg.reward != null && dlg.reward > 0) {
      const reward = document.createElement("div");
      reward.className = "dlg-reward";
      reward.textContent = `Recompensa: +R$ ${dlg.reward}`;
      foot.appendChild(reward);
    }

    const actions = document.createElement("div");
    actions.className = "dlg-actions";

    if (!isLast) {
      const nextBtn = document.createElement("button");
      nextBtn.type = "button";
      nextBtn.className = "dlg-btn dlg-btn-primary";
      nextBtn.textContent = "Próximo (Enter)";
      nextBtn.addEventListener("click", () => this.advance());
      actions.appendChild(nextBtn);
    } else if (dlg.mode === "offer") {
      const declineBtn = document.createElement("button");
      declineBtn.type = "button";
      declineBtn.className = "dlg-btn dlg-btn-ghost";
      declineBtn.textContent = dlg.declineLabel ?? "Recusar";
      declineBtn.addEventListener("click", () => this.finish("decline"));

      const acceptBtn = document.createElement("button");
      acceptBtn.type = "button";
      acceptBtn.className = "dlg-btn dlg-btn-primary";
      acceptBtn.textContent = dlg.acceptLabel ?? "Aceitar";
      acceptBtn.addEventListener("click", () => this.finish("accept"));

      actions.append(declineBtn, acceptBtn);
    } else {
      const contBtn = document.createElement("button");
      contBtn.type = "button";
      contBtn.className = "dlg-btn dlg-btn-primary";
      contBtn.textContent = dlg.continueLabel ?? "Continuar";
      contBtn.addEventListener("click", () => this.finish("continue"));
      actions.appendChild(contBtn);
    }

    foot.appendChild(actions);
    card.append(head, body, foot);
    this.root.replaceChildren(card);
  }
}
