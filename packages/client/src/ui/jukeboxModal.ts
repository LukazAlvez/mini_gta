import type { BarJukeboxState, JukeboxClientAction } from "../../../shared/src/net/protocol";

declare global {
  interface Window {
    YT?: {
      Player: new (
        el: HTMLElement | string,
        opts: {
          width?: string | number;
          height?: string | number;
          videoId?: string;
          playerVars?: Record<string, number | string>;
          events?: {
            onReady?: (e: { target: YTPlayer }) => void;
            onStateChange?: (e: { data: number; target: YTPlayer }) => void;
            onError?: (e: { data: number }) => void;
          };
        },
      ) => YTPlayer;
      PlayerState?: { ENDED: number; PLAYING: number; PAUSED: number };
    };
    onYouTubeIframeAPIReady?: () => void;
  }
}

interface YTPlayer {
  loadVideoById(opts: { videoId: string; startSeconds?: number }): void;
  playVideo(): void;
  pauseVideo(): void;
  stopVideo(): void;
  seekTo(seconds: number, allowSeekAhead: boolean): void;
  setVolume(volume: number): void;
  getCurrentTime(): number;
  getPlayerState(): number;
  mute(): void;
  unMute(): void;
}

export function extractYouTubeVideoId(input: string): string | null {
  const s = input.trim();
  if (!s) return null;
  if (/^[a-zA-Z0-9_-]{11}$/.test(s)) return s;
  try {
    const url = new URL(s.startsWith("http") ? s : `https://${s}`);
    if (url.hostname.includes("youtu.be")) {
      const id = url.pathname.replace(/^\//, "").split("/")[0];
      if (id && /^[a-zA-Z0-9_-]{11}$/.test(id)) return id;
    }
    const v = url.searchParams.get("v");
    if (v && /^[a-zA-Z0-9_-]{11}$/.test(v)) return v;
    const parts = url.pathname.split("/").filter(Boolean);
    const idx = parts.findIndex((p) => p === "shorts" || p === "embed" || p === "live");
    if (idx >= 0 && parts[idx + 1] && /^[a-zA-Z0-9_-]{11}$/.test(parts[idx + 1])) {
      return parts[idx + 1];
    }
  } catch {
    // ignore invalid URL
  }
  return null;
}

export class JukeboxModal {
  private root: HTMLElement;
  private onAction: (action: JukeboxClientAction) => void;
  private bars = new Map<string, BarJukeboxState>();
  private openBarId: string | null = null;
  private activeBarId: string | null = null;
  private player: YTPlayer | null = null;
  private playerReady = false;
  private apiLoading = false;
  private playerHost: HTMLElement;
  private currentVideoId: string | null = null;
  private lastVolume = -1;
  private muted = false;
  private masterVolume = 0.8;
  private errorMsg: string | null = null;

  get isOpen(): boolean {
    return this.openBarId !== null;
  }

  constructor(root: HTMLElement, onAction: (action: JukeboxClientAction) => void) {
    this.root = root;
    this.onAction = onAction;
    this.root.style.cssText =
      "position:fixed;inset:0;z-index:410;pointer-events:auto;display:flex;align-items:center;justify-content:center;background:rgba(10,8,16,0.72);backdrop-filter:blur(4px);font-family:Rubik,system-ui,sans-serif;color:#f5f1e6;";

    // Persistent off-screen host for YouTube iframe so audio keeps playing when modal is closed
    this.playerHost = document.createElement("div");
    this.playerHost.id = "jukebox-yt-host";
    this.playerHost.style.cssText =
      "position:fixed;left:-9999px;top:-9999px;width:480px;height:270px;pointer-events:none;opacity:0.01;";
    document.body.appendChild(this.playerHost);
  }

  setMuted(muted: boolean) {
    this.muted = muted;
    if (this.player && this.playerReady) {
      if (muted) this.player.mute();
      else this.player.unMute();
    }
  }

  setMasterVolume(vol: number) {
    this.masterVolume = Math.max(0, Math.min(1, vol));
    this.lastVolume = -1; // force update in next cycle
    if (this.player && this.playerReady && this.activeBarId) {
      const state = this.bars.get(this.activeBarId);
      if (state?.current && state.playing) {
        const v = this.muted ? 0 : Math.round(this.masterVolume * 100);
        this.player.setVolume(v);
        this.lastVolume = v;
      }
    }
  }

  getMasterVolume(): number {
    return this.masterVolume;
  }

  open(barId: string) {
    this.openBarId = barId;
    this.activeBarId = barId;
    this.errorMsg = null;
    this.ensureYouTubeAPI();
    this.root.classList.remove("hidden");
    this.render();
  }

  close() {
    if (!this.openBarId) return;
    this.openBarId = null;
    this.root.classList.add("hidden");
    // Move player off-screen without detaching from DOM so iframe never reloads
    this.playerHost.style.cssText =
      "position:fixed;left:-9999px;top:-9999px;width:480px;height:270px;pointer-events:none;opacity:0.01;z-index:-1;";
  }

  handleSync(bars: BarJukeboxState[]) {
    this.bars.clear();
    for (const b of bars) this.bars.set(b.barId, b);
    if (this.activeBarId) {
      this.syncPlayerToBar(this.activeBarId);
    }
    if (this.openBarId) {
      this.render();
    }
  }

  updateSpatialVolume(interiorId: string | null, playerX: number, playerY: number) {
    if (!interiorId || !interiorId.startsWith("bar_")) {
      if (this.activeBarId !== null) {
        this.activeBarId = null;
        if (this.player && this.playerReady) this.player.setVolume(0);
        this.lastVolume = 0;
      }
      return;
    }

    if (this.activeBarId !== interiorId) {
      this.activeBarId = interiorId;
      const state = this.bars.get(interiorId);
      if (state?.current) {
        this.ensureYouTubeAPI();
        this.syncPlayerToBar(interiorId);
      }
    }

    if (!this.player || !this.playerReady) return;
    const state = this.bars.get(interiorId);
    if (!state?.current || !state.playing) {
      if (this.lastVolume !== 0) {
        this.player.setVolume(0);
        this.lastVolume = 0;
      }
      return;
    }

    // Speakers are at (-6.3, -4.6)
    const dist = Math.hypot(playerX - -6.3, playerY - -4.6);
    const spatialFactor = Math.max(0.15, Math.min(1.0, 1.0 - (dist / 16) * 0.85));
    const vol = this.muted ? 0 : Math.round(this.masterVolume * spatialFactor * 100);
    if (Math.abs(vol - this.lastVolume) >= 2) {
      this.player.setVolume(vol);
      this.lastVolume = vol;
    }
  }

  private ensureYouTubeAPI() {
    if (this.player || this.apiLoading) return;
    if (window.YT?.Player) {
      this.createPlayer();
      return;
    }
    this.apiLoading = true;
    const prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      prev?.();
      this.apiLoading = false;
      this.createPlayer();
    };
    const script = document.createElement("script");
    script.src = "https://www.youtube.com/iframe_api";
    script.async = true;
    document.head.appendChild(script);
  }

  private createPlayer() {
    if (this.player || !window.YT?.Player) return;
    const inner = document.createElement("div");
    this.playerHost.innerHTML = "";
    this.playerHost.appendChild(inner);
    this.player = new window.YT.Player(inner, {
      width: "100%",
      height: "100%",
      playerVars: { autoplay: 1, controls: 1, rel: 0, modestbranding: 1 },
      events: {
        onReady: () => {
          this.playerReady = true;
          if (this.muted) this.player?.mute();
          if (this.activeBarId) this.syncPlayerToBar(this.activeBarId);
        },
        onStateChange: (e) => {
          // ENDED = 0 -> auto-advance if we are in the bar
          if (e.data === 0 && this.activeBarId) {
            this.onAction({ kind: "skip", barId: this.activeBarId });
          }
        },
        onError: (e) => {
          this.errorMsg =
            e.data === 101 || e.data === 150
              ? "Este vídeo bloqueia reprodução incorporada pelo dono."
              : "Não foi possível carregar este vídeo do YouTube.";
          if (this.openBarId) this.render();
        },
      },
    });
  }

  private syncPlayerToBar(barId: string) {
    if (!this.player || !this.playerReady) return;
    const state = this.bars.get(barId);
    if (!state || !state.current) {
      if (this.currentVideoId !== null) {
        this.currentVideoId = null;
        this.player.stopVideo();
      }
      return;
    }
    const targetSec = state.playing
      ? Math.max(0, (Date.now() - state.startedAt) / 1000)
      : state.pausedAtSec;

    if (this.currentVideoId !== state.current.videoId) {
      this.currentVideoId = state.current.videoId;
      this.errorMsg = null;
      this.player.loadVideoById({ videoId: state.current.videoId, startSeconds: Math.floor(targetSec) });
      if (!state.playing) {
        setTimeout(() => this.player?.pauseVideo(), 350);
      }
    } else {
      const cur = this.player.getCurrentTime?.() ?? 0;
      if (Math.abs(cur - targetSec) > 2.5) {
        this.player.seekTo(targetSec, true);
      }
      if (state.playing) this.player.playVideo();
      else this.player.pauseVideo();
    }
  }

  private render() {
    if (!this.openBarId) return;
    const barId = this.openBarId;
    const state = this.bars.get(barId);

    this.root.innerHTML = `
      <div style="width:min(560px,94vw);background:#181422;border:1px solid rgba(255,255,255,0.14);border-radius:14px;padding:18px;box-shadow:0 20px 50px rgba(0,0,0,0.65);display:flex;flex-direction:column;gap:12px;">
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <div>
            <div style="font-size:17px;font-weight:700;color:#fde68a;">PC do Bar · YouTube</div>
            <div style="font-size:12px;color:#a1a1aa;">Todos no bar ouvem pelas caixas de som</div>
          </div>
          <button id="jb-close" style="background:#272235;color:#fff;border:1px solid rgba(255,255,255,0.15);border-radius:8px;padding:6px 12px;cursor:pointer;font-weight:600;">Fechar (ESC)</button>
        </div>

        <div style="display:flex;gap:8px;">
          <input id="jb-url" type="text" placeholder="Cole o link do YouTube (ex: https://youtu.be/...)" style="flex:1;padding:9px 12px;border-radius:8px;border:1px solid rgba(255,255,255,0.18);background:#0f0d16;color:#fff;font-size:13px;outline:none;" />
          <button id="jb-play" style="background:#dc2626;color:#fff;border:none;border-radius:8px;padding:0 14px;font-weight:700;cursor:pointer;">Tocar</button>
          <button id="jb-queue" style="background:#272235;color:#fde68a;border:1px solid rgba(253,230,138,0.3);border-radius:8px;padding:0 12px;font-weight:600;cursor:pointer;">+ Fila</button>
        </div>

        ${this.errorMsg ? `<div style="font-size:12px;color:#f87171;background:rgba(248,113,113,0.12);padding:8px 10px;border-radius:8px;">${this.errorMsg}</div>` : ""}

        <div id="jb-video-slot" style="width:100%;aspect-ratio:16/9;background:#09080d;border-radius:10px;overflow:hidden;border:1px solid rgba(255,255,255,0.1);display:flex;align-items:center;justify-content:center;color:#71717a;font-size:13px;">
          ${state?.current ? "" : "Nenhum vídeo tocando no momento"}
        </div>

        <div style="display:flex;align-items:center;gap:10px;background:#110e19;padding:8px 12px;border-radius:8px;">
          <span style="font-size:12px;color:#fde68a;font-weight:600;white-space:nowrap;">🔊 Volume das Caixas:</span>
          <input id="jb-vol-slider" type="range" min="0" max="100" value="${Math.round(this.masterVolume * 100)}" style="flex:1;cursor:pointer;accent-color:#f9c80e;" />
          <span id="jb-vol-val" style="font-size:12px;color:#a1a1aa;min-width:35px;text-align:right;">${Math.round(this.masterVolume * 100)}%</span>
        </div>

        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;background:#110e19;padding:10px 12px;border-radius:10px;">
          <div style="min-width:0;flex:1;">
            <div style="font-size:13px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">
              ${state?.current ? `${state.playing ? "▶" : "⏸"} ${state.current.title}` : "Parado"}
            </div>
            <div style="font-size:11px;color:#a1a1aa;">
              ${state?.current ? `Pedido por: ${state.current.addedBy}` : "Cole um link acima para começar"}
            </div>
          </div>
          <div style="display:flex;gap:6px;">
            <button id="jb-toggle" style="background:#272235;color:#fff;border:1px solid rgba(255,255,255,0.12);border-radius:8px;padding:6px 10px;cursor:pointer;font-size:12px;">${state?.playing ? "Pausar" : "Continuar"}</button>
            <button id="jb-skip" style="background:#272235;color:#fff;border:1px solid rgba(255,255,255,0.12);border-radius:8px;padding:6px 10px;cursor:pointer;font-size:12px;">Pular</button>
            <button id="jb-stop" style="background:#272235;color:#f87171;border:1px solid rgba(248,113,113,0.25);border-radius:8px;padding:6px 10px;cursor:pointer;font-size:12px;">Parar</button>
          </div>
        </div>

        ${
          state && state.queue.length > 0
            ? `<div style="font-size:12px;color:#d4d4d8;max-height:90px;overflow-y:auto;display:flex;flex-direction:column;gap:4px;">
                <div style="font-weight:700;color:#fde68a;">Próximos na fila (${state.queue.length}):</div>
                ${state.queue.map((q, i) => `<div>${i + 1}. ${q.title} <span style="color:#71717a;">(${q.addedBy})</span></div>`).join("")}
              </div>`
            : ""
        }
      </div>
    `;

    // Position the persistent YouTube iframe over #jb-video-slot without moving it in the DOM
    const slot = this.root.querySelector("#jb-video-slot") as HTMLElement | null;
    if (slot && state?.current) {
      requestAnimationFrame(() => {
        if (!this.openBarId) return;
        const r = slot.getBoundingClientRect();
        this.playerHost.style.cssText = `position:fixed;left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px;z-index:415;pointer-events:auto;opacity:1;border-radius:10px;overflow:hidden;`;
      });
    } else {
      this.playerHost.style.cssText =
        "position:fixed;left:-9999px;top:-9999px;width:480px;height:270px;pointer-events:none;opacity:0.01;z-index:-1;";
    }

    const urlInput = this.root.querySelector("#jb-url") as HTMLInputElement;
    urlInput?.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (e.key === "Enter") submit("play");
    });
    const submit = (kind: "play" | "queue") => {
      const id = extractYouTubeVideoId(urlInput.value);
      if (!id) {
        this.errorMsg = "Link do YouTube inválido. Cole um link completo ou ID de 11 caracteres.";
        this.render();
        return;
      }
      this.errorMsg = null;
      this.onAction({ kind, barId, videoId: id, title: `YouTube (${id})` });
      urlInput.value = "";
    };

    const volSlider = this.root.querySelector("#jb-vol-slider") as HTMLInputElement | null;
    const volVal = this.root.querySelector("#jb-vol-val") as HTMLElement | null;
    volSlider?.addEventListener("input", () => {
      const v = parseInt(volSlider.value, 10);
      if (volVal) volVal.textContent = `${v}%`;
      this.setMasterVolume(v / 100);
      try {
        const raw = localStorage.getItem("cc_game_settings_v1");
        const parsed = raw ? JSON.parse(raw) : {};
        parsed.jukeboxVolume = v / 100;
        localStorage.setItem("cc_game_settings_v1", JSON.stringify(parsed));
      } catch {
        // ignore storage errors
      }
    });

    this.root.querySelector("#jb-close")?.addEventListener("click", () => this.close());
    this.root.querySelector("#jb-play")?.addEventListener("click", () => submit("play"));
    this.root.querySelector("#jb-queue")?.addEventListener("click", () => submit("queue"));
    this.root.querySelector("#jb-toggle")?.addEventListener("click", () => this.onAction({ kind: "toggle", barId }));
    this.root.querySelector("#jb-skip")?.addEventListener("click", () => this.onAction({ kind: "skip", barId }));
    this.root.querySelector("#jb-stop")?.addEventListener("click", () => this.onAction({ kind: "stop", barId }));
  }
}
