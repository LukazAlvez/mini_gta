const QUICK_MESSAGES = [
  "Entra no carro!",
  "Segura a polícia!",
  "Vamos fazer o Assalto ao Porto!",
  "Bora pra Oficina do Seu Raimundo!",
  "Alguém chama o Zé Guincho / SAMU!",
  "Tô marcando no mapa (Ping)!",
];

/** Painel compacto de falas rápidas (tecla C, envia com 1-6 ou clique). */
export class QuickChatUI {
  private _isOpen = false;
  private box: HTMLDivElement;

  constructor(
    container: HTMLElement,
    private onSend: (text: string) => void,
    private onStateChange?: () => void,
  ) {
    this.box = document.createElement("div");
    this.box.className = "quickchat-box hidden";

    const hdr = document.createElement("div");
    hdr.className = "quickchat-header";
    hdr.textContent = "💬 CHAT RÁPIDO (1-6 ou clique · C/Esc fecha)";
    this.box.append(hdr);

    QUICK_MESSAGES.forEach((msg, idx) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "quickchat-btn";
      btn.innerHTML = `<b>${idx + 1}</b> <span>${msg}</span>`;
      btn.addEventListener("click", () => this.sendIndex(idx));
      this.box.append(btn);
    });

    for (const evName of ["mousedown", "mouseup", "click"] as const) {
      this.box.addEventListener(evName, (e) => e.stopPropagation());
    }

    container.replaceChildren(this.box);
  }

  get isOpen(): boolean {
    return this._isOpen;
  }

  toggle() {
    if (this._isOpen) this.close();
    else this.open();
  }

  open() {
    this._isOpen = true;
    this.box.classList.remove("hidden");
    this.onStateChange?.();
  }

  close() {
    if (!this._isOpen) return;
    this._isOpen = false;
    this.box.classList.add("hidden");
    this.onStateChange?.();
  }

  sendIndex(idx: number): boolean {
    const text = QUICK_MESSAGES[idx];
    if (!text) return false;
    this.onSend(text);
    this.close();
    return true;
  }
}
