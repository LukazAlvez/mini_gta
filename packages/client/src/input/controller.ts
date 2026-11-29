import type { InputAction, InputMsg } from "@cc/shared";

export interface InputOverlayHooks {
  onTogglePhone?: () => void;
  onToggleMap?: () => void;
  onInteractShop?: () => void;
  onCycleRadio?: () => void;
  onNextRadioTrack?: () => void;
  onToggleQuickChat?: () => void;
  onQuickChatDigit?: (index: number) => boolean;
  onQuickPing?: () => void;
  onToggleBuilder?: () => void;
  isBuilderOpen?: () => boolean;
  onBuilderClick?: (button: number) => void;
  onBuilderRotate?: (deltaRad: number) => void;
  onBuilderToggleRemove?: () => void;
  onVehicleForkKey?: (dir: "up" | "down") => boolean;
  /** Fecha guarda-roupa, lojas, chat rápido, fullMap ou celular se abertos; retorna true se consumiu o Escape. */
  onEscape?: () => boolean;
  isMapOpen?: () => boolean;
  isWardrobeOpen?: () => boolean;
  isShopOpen?: () => boolean;
  isQuickChatOpen?: () => boolean;
  isDialogueOpen?: () => boolean;
  isBilliardsOpen?: () => boolean;
  onDialogueKey?: (code: string) => boolean;
  onUiHoverChange?: () => void;
  isThirdPerson?: () => boolean;
  getThirdPersonSensitivity?: () => number;
  onThirdPersonLook?: (dxRad: number, dyRad: number) => void;
  onToggleCameraMode?: () => void;
  isAnyUiOpen?: () => boolean;
}

const UI_INTERACT_SELECTOR = "#phone-root, #fullmap-root, #wardrobe-root, #shop-root, #tuning-root, #quickchat-root, #builder-root, #dialogue-root, #billiards-root, #phone-btn, #chat, #chat-wrap";

function isUiEventTarget(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest(UI_INTERACT_SELECTOR) !== null;
}

function isMenuVisible(): boolean {
  const menu = document.getElementById("menu");
  return !!menu && !menu.classList.contains("hidden");
}

function isTextInputFocused(): boolean {
  const el = document.activeElement;
  return (
    el instanceof HTMLInputElement ||
    el instanceof HTMLTextAreaElement ||
    (el instanceof HTMLElement && el.isContentEditable)
  );
}

export class InputController {
  private keys = new Set<string>();
  private actions: InputAction[] = [];
  private seq = 0;
  private fireDown = false;
  private aimDown = false;
  private wasMapOpen = false;
  private urgentDirty = false;
  private lastMouseClient = { x: -1, y: -1 };
  private ac = new AbortController();

  chatting = false;
  scoreboardOpen = false;
  pointerOverUi = false;
  readonly mouseNdc = { x: 0, y: 0 };

  constructor(
    private canvas: HTMLCanvasElement,
    private crosshairEl: HTMLElement,
    private chatInputEl: HTMLInputElement,
    private onChatSend: (text: string) => void,
    private onFirstInteract: () => void,
    private hooks: InputOverlayHooks = {},
  ) {
    const { signal } = this.ac;

    window.addEventListener("keydown", (e) => this.onKeyDown(e), { signal });
    window.addEventListener("keyup", (e) => this.onKeyUp(e), { signal });
    window.addEventListener(
      "blur",
      () => {
        this.releaseGameplayInputs();
      },
      { signal },
    );

    window.addEventListener(
      "mousemove",
      (e) => {
        if (document.pointerLockElement === this.canvas) {
          if (
            this.hooks.isThirdPerson?.() &&
            !this.chatting &&
            !this.isOverlayBlocking() &&
            !this.hooks.isAnyUiOpen?.()
          ) {
            const sens = 0.0022 * (this.hooks.getThirdPersonSensitivity?.() ?? 1);
            this.hooks.onThirdPersonLook?.(e.movementX * sens, e.movementY * sens);
          }
          const cx = window.innerWidth * 0.5;
          const cy = window.innerHeight * 0.5;
          this.lastMouseClient.x = cx;
          this.lastMouseClient.y = cy;
          this.crosshairEl.style.left = `${cx}px`;
          this.crosshairEl.style.top = `${cy}px`;
          this.mouseNdc.x = 0;
          this.mouseNdc.y = 0;
          if (this.pointerOverUi) {
            this.pointerOverUi = false;
            this.hooks.onUiHoverChange?.();
          }
          return;
        }
        this.lastMouseClient.x = e.clientX;
        this.lastMouseClient.y = e.clientY;
        this.crosshairEl.style.left = `${e.clientX}px`;
        this.crosshairEl.style.top = `${e.clientY}px`;
        this.mouseNdc.x = (e.clientX / window.innerWidth) * 2 - 1;
        this.mouseNdc.y = -(e.clientY / window.innerHeight) * 2 + 1;
        const over = isUiEventTarget(e.target);
        if (over !== this.pointerOverUi) {
          this.pointerOverUi = over;
          this.hooks.onUiHoverChange?.();
        }
      },
      { capture: true, signal },
    );

    document.addEventListener(
      "pointerlockchange",
      () => {
        if (document.pointerLockElement === this.canvas) {
          const cx = window.innerWidth * 0.5;
          const cy = window.innerHeight * 0.5;
          this.lastMouseClient.x = cx;
          this.lastMouseClient.y = cy;
          this.crosshairEl.style.left = `${cx}px`;
          this.crosshairEl.style.top = `${cy}px`;
          this.mouseNdc.x = 0;
          this.mouseNdc.y = 0;
          this.pointerOverUi = false;
        }
        this.hooks.onUiHoverChange?.();
      },
      { signal },
    );

    this.canvas.addEventListener("contextmenu", (e) => e.preventDefault(), { signal });
    this.canvas.addEventListener(
      "auxclick",
      (e) => {
        if (e.button === 1) e.preventDefault();
      },
      { signal },
    );
    this.canvas.addEventListener(
      "mousedown",
      (e) => {
        this.onFirstInteract();
        if (this.chatting || this.isOverlayBlocking() || isMenuVisible()) return;
        if (
          document.pointerLockElement !== this.canvas &&
          (isUiEventTarget(e.target) || isUiEventTarget(document.elementFromPoint(e.clientX, e.clientY)))
        ) {
          return;
        }
        if (this.hooks.isThirdPerson?.() && !this.hooks.isAnyUiOpen?.()) {
          this.syncPointerLock(true);
        }
        if (e.button === 1) {
          e.preventDefault();
          this.hooks.onQuickPing?.();
          return;
        }
        if (this.hooks.isBuilderOpen?.()) {
          if (e.button === 0 || e.button === 2) {
            this.hooks.onBuilderClick?.(e.button);
          }
          return;
        }
        if (e.button === 0) {
          this.fireDown = true;
          this.urgentDirty = true;
        } else if (e.button === 2) {
          this.aimDown = true;
          this.urgentDirty = true;
          this.crosshairEl.classList.add("aiming");
        }
      },
      { signal },
    );

    window.addEventListener(
      "mouseup",
      (e) => {
        if (e.button === 0) {
          this.fireDown = false;
          this.urgentDirty = true;
        } else if (e.button === 2) {
          this.aimDown = false;
          this.urgentDirty = true;
          this.crosshairEl.classList.remove("aiming");
        }
      },
      { capture: true, signal },
    );

    this.canvas.addEventListener(
      "wheel",
      (e) => {
        if (this.chatting || this.isOverlayBlocking() || isMenuVisible()) return;
        if (isUiEventTarget(e.target) || isUiEventTarget(document.elementFromPoint(e.clientX, e.clientY))) return;
        if (this.hooks.isBuilderOpen?.()) {
          this.hooks.onBuilderRotate?.(e.deltaY > 0 ? Math.PI / 8 : -Math.PI / 8);
          return;
        }
        this.actions.push({ a: "cycle", d: e.deltaY > 0 ? 1 : -1 });
        this.urgentDirty = true;
      },
      { passive: true, signal },
    );

    this.chatInputEl.addEventListener(
      "keydown",
      (e) => {
        e.stopPropagation();
        if (e.key === "Enter") {
          const text = this.chatInputEl.value.trim();
          if (text) this.onChatSend(text);
          this.closeChat();
        } else if (e.key === "Escape") {
          this.closeChat();
        }
      },
      { signal },
    );
  }

  releaseGameplayInputs() {
    this.keys.clear();
    this.fireDown = false;
    this.aimDown = false;
    this.actions.length = 0;
    this.scoreboardOpen = false;
    this.crosshairEl.classList.remove("aiming");
  }

  refreshPointerOverUi(): boolean {
    if (this.lastMouseClient.x < 0 || this.lastMouseClient.y < 0) return this.pointerOverUi;
    this.pointerOverUi = isUiEventTarget(
      document.elementFromPoint(this.lastMouseClient.x, this.lastMouseClient.y),
    );
    return this.pointerOverUi;
  }

  syncPointerLock(allowAcquire = false) {
    const wantLock = !!(
      this.hooks.isThirdPerson?.() &&
      !this.chatting &&
      !isMenuVisible() &&
      !this.isOverlayBlocking() &&
      !this.hooks.isAnyUiOpen?.()
    );
    if (!wantLock) {
      if (document.pointerLockElement === this.canvas) {
        try {
          document.exitPointerLock();
        } catch {
          // ignora
        }
      }
      return;
    }
    if (allowAcquire && document.pointerLockElement !== this.canvas) {
      try {
        const req = this.canvas.requestPointerLock?.() as unknown as Promise<void> | undefined;
        req?.catch?.(() => {});
      } catch {
        // ignora rejeição do navegador
      }
    }
  }

  dispose() {
    if (document.pointerLockElement === this.canvas) {
      try {
        document.exitPointerLock();
      } catch {
        // ignora
      }
    }
    this.ac.abort();
    this.releaseGameplayInputs();
    if (this.chatting) this.closeChat();
  }

  private openChat() {
    this.chatting = true;
    this.releaseGameplayInputs();
    this.syncPointerLock(false);
    this.chatInputEl.value = "";
    this.chatInputEl.classList.remove("hidden");
    this.chatInputEl.focus();
    this.hooks.onUiHoverChange?.();
  }

  private closeChat() {
    this.chatting = false;
    this.chatInputEl.value = "";
    this.chatInputEl.classList.add("hidden");
    this.chatInputEl.blur();
    this.hooks.onUiHoverChange?.();
  }

  private isOverlayBlocking(): boolean {
    return !!(
      this.hooks.isMapOpen?.() ||
      this.hooks.isWardrobeOpen?.() ||
      this.hooks.isShopOpen?.() ||
      this.hooks.isDialogueOpen?.() ||
      this.hooks.isBilliardsOpen?.()
    );
  }

  private onKeyDown(e: KeyboardEvent) {
    if (this.chatting || isMenuVisible() || isTextInputFocused()) return;
    this.onFirstInteract();

    if (this.hooks.isDialogueOpen?.() && !e.repeat) {
      if (this.hooks.onDialogueKey?.(e.code)) {
        e.preventDefault();
        return;
      }
    }

    if (e.code === "Escape" && !e.repeat) {
      if (this.hooks.onEscape?.()) {
        e.preventDefault();
        return;
      }
    }

    if (
      this.hooks.isWardrobeOpen?.() ||
      this.hooks.isShopOpen?.() ||
      this.hooks.isDialogueOpen?.() ||
      this.hooks.isBilliardsOpen?.()
    ) {
      return;
    }

    if (e.code === "KeyM" && !e.repeat) {
      e.preventDefault();
      this.hooks.onToggleMap?.();
      if (this.isOverlayBlocking()) this.releaseGameplayInputs();
      return;
    }

    if (e.code === "KeyP" && !e.repeat) {
      e.preventDefault();
      this.hooks.onTogglePhone?.();
      return;
    }

    if (e.code === "KeyV" && !e.repeat) {
      e.preventDefault();
      this.hooks.onToggleCameraMode?.();
      return;
    }

    if (this.hooks.isMapOpen?.()) return;

    if (e.code === "KeyE" && !e.repeat) {
      this.hooks.onInteractShop?.();
      return;
    }

    if (e.code === "KeyG" && !e.repeat) {
      this.hooks.onCycleRadio?.();
      return;
    }

    if (e.code === "KeyN" && !e.repeat) {
      this.hooks.onNextRadioTrack?.();
      return;
    }

    if (e.code === "KeyC" && !e.repeat) {
      e.preventDefault();
      this.hooks.onToggleQuickChat?.();
      return;
    }

    if (e.code === "KeyZ" && !e.repeat) {
      e.preventDefault();
      this.hooks.onQuickPing?.();
      return;
    }

    if (e.code === "KeyB" && !e.repeat) {
      e.preventDefault();
      this.hooks.onToggleBuilder?.();
      return;
    }

    if (this.hooks.isBuilderOpen?.() && !e.repeat) {
      if (e.code === "KeyQ") {
        this.hooks.onBuilderRotate?.(-Math.PI / 4);
        return;
      }
      if (e.code === "KeyR") {
        this.hooks.onBuilderRotate?.(Math.PI / 4);
        return;
      }
      if (e.code === "KeyX") {
        this.hooks.onBuilderToggleRemove?.();
        return;
      }
    }

    if (e.code === "Space") {
      e.preventDefault();
    }

    if (e.code === "Tab") {
      e.preventDefault();
      this.scoreboardOpen = true;
      return;
    }

    if (e.code === "KeyT" && !e.repeat) {
      e.preventDefault();
      this.openChat();
      return;
    }

    if (!this.keys.has(e.code)) this.urgentDirty = true;
    this.keys.add(e.code);
    if (e.repeat) return;

    if (e.code === "KeyF") { this.actions.push({ a: "use" }); this.urgentDirty = true; }
    else if (e.code === "Space") { this.actions.push({ a: "jump" }); this.urgentDirty = true; }
    else if (e.code === "KeyH") { this.actions.push({ a: "siren" }); this.urgentDirty = true; }
    else if (e.code === "KeyR") {
      if (this.hooks.onVehicleForkKey?.("up")) return;
      this.actions.push({ a: "reload" });
      this.urgentDirty = true;
    } else if (e.code === "Digit0" || e.code === "KeyQ") {
      if (e.code === "KeyQ" && this.hooks.onVehicleForkKey?.("down")) return;
      this.actions.push({ a: "slot", i: -1 });
      this.urgentDirty = true;
    }
    else if (e.code >= "Digit1" && e.code <= "Digit9") {
      const idx = Number(e.code.slice(5)) - 1;
      if (idx >= 0 && idx < 6 && this.hooks.isQuickChatOpen?.() && this.hooks.onQuickChatDigit?.(idx)) {
        return;
      }
      this.actions.push({ a: "slot", i: idx });
      this.urgentDirty = true;
    }
  }

  private onKeyUp(e: KeyboardEvent) {
    if (e.code === "Tab") {
      this.scoreboardOpen = false;
      return;
    }
    if (this.keys.delete(e.code)) this.urgentDirty = true;
  }

  hasUrgentChange(): boolean {
    return this.urgentDirty;
  }

  isHandbrakeDown(): boolean {
    return !this.chatting && !this.isOverlayBlocking() && this.keys.has("Space");
  }

  pollInput(aim: number, opts?: { tpsOnFoot?: boolean; camHeading?: number; aimPitch?: number }): InputMsg {
    this.urgentDirty = false;
    const overlayBlocking = this.isOverlayBlocking();
    if (overlayBlocking && !this.wasMapOpen) {
      this.releaseGameplayInputs();
    }
    this.wasMapOpen = overlayBlocking;

    const actions = this.actions;
    this.actions = [];
    const blocked = this.chatting || overlayBlocking;
    const up = !blocked && (this.keys.has("KeyW") || this.keys.has("ArrowUp"));
    const down = !blocked && (this.keys.has("KeyS") || this.keys.has("ArrowDown"));
    const left = !blocked && (this.keys.has("KeyA") || this.keys.has("ArrowLeft"));
    const right = !blocked && (this.keys.has("KeyD") || this.keys.has("ArrowRight"));

    let moveX: number | undefined;
    let moveY: number | undefined;
    if (!blocked && opts?.tpsOnFoot && opts.camHeading !== undefined) {
      const fwd = (up ? 1 : 0) - (down ? 1 : 0);
      const str = (right ? 1 : 0) - (left ? 1 : 0);
      if (fwd !== 0 || str !== 0) {
        const fx = Math.cos(opts.camHeading);
        const fy = Math.sin(opts.camHeading);
        const rx = -fy;
        const ry = fx;
        let mx = fx * fwd + rx * str;
        let my = fy * fwd + ry * str;
        const len = Math.hypot(mx, my);
        if (len > 0) {
          mx /= len;
          my /= len;
        }
        moveX = Math.round(mx * 1000) / 1000;
        moveY = Math.round(my * 1000) / 1000;
      } else {
        moveX = 0;
        moveY = 0;
      }
    }

    return {
      t: "input",
      seq: ++this.seq,
      up,
      down,
      left,
      right,
      ...(moveX !== undefined && moveY !== undefined ? { moveX, moveY } : {}),
      fire: !blocked && this.fireDown,
      handbrake: !blocked && this.keys.has("Space"),
      horn: !blocked && this.keys.has("KeyH"),
      run: !blocked && (this.keys.has("ShiftLeft") || this.keys.has("ShiftRight")),
      aiming: !blocked && this.aimDown,
      aim,
      ...(opts?.aimPitch !== undefined ? { aimPitch: Math.round(opts.aimPitch * 10000) / 10000 } : {}),
      actions: blocked ? [] : actions,
    };
  }
}
