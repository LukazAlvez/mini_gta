const AMBIENCE_VOL_KEY = "cc_ambience_vol_v1";

interface AmbDeck {
  sectorKey: string;
  urls: string[];
  trackIdx: number;
  audio: HTMLAudioElement;
  fadeGain: number;
  onEnded: () => void;
}

/**
 * Reprodutor de som ambiente MP3 por setor do mapa, com streaming via Range,
 * transição suave (crossfade) entre setores e suporte a múltiplas faixas por setor.
 */
export class SectorAmbience {
  private tracksBySector = new Map<string, string[]>();
  private sectorCount = 0;
  private activeDeck: AmbDeck | null = null;
  private fadingDeck: AmbDeck | null = null;
  private volume = 0.45;
  private muted = false;
  private unlocked = false;
  private pendingKey = "";
  private switchStableTimer = 0;
  private lastCandidates: readonly string[] = [];

  constructor() {
    try {
      const saved = localStorage.getItem(AMBIENCE_VOL_KEY);
      if (saved != null) {
        const v = Number.parseFloat(saved);
        if (Number.isFinite(v)) this.volume = Math.max(0, Math.min(1, v));
      }
    } catch {
      // ignora erro de localStorage
    }
  }

  async refresh(): Promise<{ sectorCount: number; folder?: string }> {
    try {
      const res = await fetch("/api/ambience", { cache: "no-store" });
      if (!res.ok) return { sectorCount: 0 };
      const data = (await res.json()) as {
        folder?: string;
        sectors?: Record<string, unknown>;
      };
      const next = new Map<string, string[]>();
      if (data.sectors && typeof data.sectors === "object") {
        for (const [k, v] of Object.entries(data.sectors)) {
          if (!Array.isArray(v)) continue;
          const urls = v.filter((u): u is string => typeof u === "string" && u.length > 0);
          if (urls.length > 0) next.set(k.toLowerCase(), urls);
        }
      }
      this.tracksBySector = next;
      this.sectorCount = next.size;

      // Se a faixa atual deixou de existir após refresh, encerra e escolhe novamente
      if (this.activeDeck && !next.has(this.activeDeck.sectorKey)) {
        this.disposeDeck(this.activeDeck);
        this.activeDeck = null;
      }
      if (this.sectorCount > 0 && this.lastCandidates.length > 0) {
        const picked = this.pickSectorKey(this.lastCandidates);
        if (picked && picked !== this.activeDeck?.sectorKey) {
          this.beginCrossfadeTo(picked);
        }
      }
      return { sectorCount: this.sectorCount, folder: data.folder };
    } catch {
      return { sectorCount: 0 };
    }
  }

  getSectorCount(): number {
    return this.sectorCount;
  }

  getVolume(): number {
    return this.volume;
  }

  setVolume(vol: number) {
    this.volume = Math.max(0, Math.min(1, Number.isFinite(vol) ? vol : 0.45));
    try {
      localStorage.setItem(AMBIENCE_VOL_KEY, String(this.volume));
    } catch {
      // ignora erro de quota
    }
    this.applyVolumes(1);
  }

  setMuted(muted: boolean) {
    this.muted = muted;
    this.applyVolumes(1);
  }

  unlock() {
    this.unlocked = true;
    for (const d of [this.activeDeck, this.fadingDeck]) {
      if (d && d.audio.paused && !this.muted) {
        d.audio.play().catch(() => {});
      }
    }
  }

  isPlayingCustom(): boolean {
    return !this.muted && this.volume > 0.01 && !!this.activeDeck && this.activeDeck.fadeGain > 0.05;
  }

  stopAll() {
    this.pendingKey = "";
    this.switchStableTimer = 0;
    this.disposeDeck(this.activeDeck);
    this.activeDeck = null;
    this.disposeDeck(this.fadingDeck);
    this.fadingDeck = null;
  }

  update(dt: number, candidates: readonly string[], duckFactor = 1) {
    this.lastCandidates = candidates;
    if (this.tracksBySector.size === 0) {
      if (this.activeDeck || this.fadingDeck) this.stopAll();
      return;
    }

    const desired = this.pickSectorKey(candidates);
    const curKey = this.activeDeck?.sectorKey ?? "";

    if (desired !== curKey) {
      if (desired === this.pendingKey) {
        this.switchStableTimer += dt;
      } else {
        this.pendingKey = desired;
        this.switchStableTimer = 0;
      }
      // Histerese de 0.75s para evitar troca brusca na divisa exata entre dois setores
      const delay = curKey === "" ? 0 : 0.75;
      if (this.switchStableTimer >= delay) {
        this.pendingKey = "";
        this.switchStableTimer = 0;
        if (desired) this.beginCrossfadeTo(desired);
        else {
          if (this.activeDeck) {
            this.disposeDeck(this.fadingDeck);
            this.fadingDeck = this.activeDeck;
            this.activeDeck = null;
          }
        }
      }
    } else {
      this.pendingKey = "";
      this.switchStableTimer = 0;
    }

    const fadeRate = dt / 1.8;
    if (this.activeDeck) {
      this.activeDeck.fadeGain = Math.min(1, this.activeDeck.fadeGain + fadeRate);
      if (this.unlocked && !this.muted && this.activeDeck.audio.paused) {
        this.activeDeck.audio.play().catch(() => {});
      }
    }
    if (this.fadingDeck) {
      this.fadingDeck.fadeGain = Math.max(0, this.fadingDeck.fadeGain - fadeRate);
      if (this.fadingDeck.fadeGain <= 0.002) {
        this.disposeDeck(this.fadingDeck);
        this.fadingDeck = null;
      }
    }

    this.applyVolumes(duckFactor);
  }

  private pickSectorKey(candidates: readonly string[]): string {
    for (let i = 0; i < candidates.length; i++) {
      const k = candidates[i];
      const list = this.tracksBySector.get(k);
      if (list && list.length > 0) return k;
    }
    return "";
  }

  private beginCrossfadeTo(sectorKey: string) {
    const urls = this.tracksBySector.get(sectorKey);
    if (!urls || urls.length === 0) return;

    if (this.activeDeck) {
      this.disposeDeck(this.fadingDeck);
      this.fadingDeck = this.activeDeck;
      this.activeDeck = null;
    }

    const deck = this.createDeck(sectorKey, urls);
    this.activeDeck = deck;
    if (this.unlocked && !this.muted) {
      deck.audio.play().catch(() => {});
    }
  }

  private createDeck(sectorKey: string, urls: string[]): AmbDeck {
    const startIdx = urls.length > 1 ? Math.floor(Math.random() * urls.length) : 0;
    const audio = new Audio(urls[startIdx]);
    audio.preload = "auto";
    audio.loop = urls.length === 1;
    audio.volume = 0;

    const deck: AmbDeck = {
      sectorKey,
      urls,
      trackIdx: startIdx,
      audio,
      fadeGain: 0.001,
      onEnded: () => {
        if (deck.urls.length <= 1) return;
        deck.trackIdx = (deck.trackIdx + 1) % deck.urls.length;
        deck.audio.src = deck.urls[deck.trackIdx];
        if (this.unlocked && !this.muted) {
          deck.audio.play().catch(() => {});
        }
      },
    };
    audio.addEventListener("ended", deck.onEnded);
    return deck;
  }

  private disposeDeck(deck: AmbDeck | null) {
    if (!deck) return;
    deck.audio.removeEventListener("ended", deck.onEnded);
    try {
      deck.audio.pause();
      deck.audio.removeAttribute("src");
      deck.audio.load();
    } catch {
      // ignora erro de cleanup
    }
  }

  private applyVolumes(duckFactor: number) {
    const duck = Math.max(0.08, Math.min(1, duckFactor));
    const master = this.muted ? 0 : this.volume * 0.48 * duck;
    if (this.activeDeck) {
      this.activeDeck.audio.volume = Math.max(0, Math.min(1, master * this.activeDeck.fadeGain));
    }
    if (this.fadingDeck) {
      this.fadingDeck.audio.volume = Math.max(0, Math.min(1, master * this.fadingDeck.fadeGain));
    }
  }
}
