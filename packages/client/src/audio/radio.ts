export type RadioStationId =
  | "off"
  | "cerrado_fm"
  | "orla_lounge"
  | "periferia_beats"
  | "rock_estrada"
  | "lofi_noite"
  | "local_mix";

export interface RadioStationInfo {
  id: RadioStationId;
  name: string;
  subtitle: string;
  isOff: boolean;
}

const DEFAULT_STATIONS: RadioStationId[] = [
  "off",
  "cerrado_fm",
  "orla_lounge",
  "periferia_beats",
  "rock_estrada",
  "lofi_noite",
  "local_mix",
];

const STATION_META: Record<RadioStationId, { name: string; subtitle: string }> = {
  off: { name: "Rádio Desligada", subtitle: "Som ambiente da cidade" },
  cerrado_fm: { name: "98.5 Cerrado FM", subtitle: "Modão & Viola de Palma" },
  orla_lounge: { name: "102.1 Orla Tropical", subtitle: "Bossa Nova & Brisa" },
  periferia_beats: { name: "106.9 Baile do Cerrado", subtitle: "Batidão Automotivo" },
  rock_estrada: { name: "104.3 Rock da Estrada", subtitle: "Clássicos de Rodovia" },
  lofi_noite: { name: "91.7 Lo-Fi da Madrugada", subtitle: "Batida Calma & Chuva" },
  local_mix: { name: "Pendrive MP3", subtitle: "Coloque .mp3 na pasta musicas/" },
};

/** Rádio veicular com estações procedurais brasileiras + músicas locais da pasta musicas/. */
export class VehicleRadio {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private stations: RadioStationId[] = [...DEFAULT_STATIONS];
  private stationIdx = 0;
  private inVehicle = false;
  private muted = false;
  private volume = 0.5; // Volume de 0 a 1 (padrão 50%)
  private spatialFactor = 1.0; // Atenuação por distância quando fora do carro
  private step = 0;
  private nextNoteTime = 0;
  private timer: number | null = null;

  private musicFetched = false;
  private lastFetchMs = 0;
  private folderTracks: string[] = [];
  private blobTracks: Array<{ url: string; name: string }> = [];
  private localIdx = 0;
  private currentAudioUrl = "";
  private audioEl: HTMLAudioElement | null = null;

  constructor(private onStationChange?: (info: RadioStationInfo) => void) {}

  unlock() {
    if (!this.ctx) {
      const AC =
        window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AC) {
        this.ctx = new AC();
        this.masterGain = this.ctx.createGain();
        this.masterGain.gain.value = this.muted || !this.inVehicle ? 0 : 0.35 * this.volume;
        this.masterGain.connect(this.ctx.destination);
      }
    }
    if (this.ctx?.state === "suspended") {
      this.ctx.resume().catch(() => {});
    }
    if (!this.musicFetched) {
      void this.refreshFolderTracks(false);
    }
  }

  private trackNameFromUrl(url: string): string {
    const raw = url.replace(/^\/music\//, "");
    const parts = raw.split("/").map((seg) => {
      try {
        return decodeURIComponent(seg);
      } catch {
        return seg;
      }
    });
    return parts.join(" / ").replace(/\.[a-z0-9]+$/i, "");
  }

  private getPlaylist(): Array<{ url: string; name: string }> {
    const out: Array<{ url: string; name: string }> = [];
    for (const url of this.folderTracks) {
      out.push({ url, name: this.trackNameFromUrl(url) });
    }
    for (const b of this.blobTracks) {
      out.push(b);
    }
    return out;
  }

  getTrackCount(): number {
    return this.folderTracks.length + this.blobTracks.length;
  }

  async refreshFolderTracks(force = false): Promise<number> {
    const now = Date.now();
    if (!force && this.musicFetched && now - this.lastFetchMs < 4000) {
      return this.getTrackCount();
    }
    this.musicFetched = true;
    this.lastFetchMs = now;
    try {
      const res = await fetch("/api/music", { cache: "no-store" });
      if (!res.ok) return this.getTrackCount();
      const data = (await res.json()) as { tracks?: unknown };
      if (!Array.isArray(data.tracks)) return this.getTrackCount();
      const list = data.tracks
        .filter((x): x is string => typeof x === "string" && x.length > 0)
        .map((x) => (x.startsWith("/music/") ? x : `/music/${encodeURIComponent(x)}`));
      const changed = list.length !== this.folderTracks.length || list.some((t, i) => t !== this.folderTracks[i]);
      this.folderTracks = list;
      const total = this.getTrackCount();
      if (total > 0) this.localIdx %= total;
      else this.localIdx = 0;

      if (changed && this.stations[this.stationIdx] === "local_mix") {
        this.currentAudioUrl = "";
        this.syncPlayback();
        if (this.inVehicle) {
          this.onStationChange?.(this.getCurrentStation());
        }
      }
    } catch {
      // Sem servidor ou erro momentâneo — segue com faixas em memória / procedurais
    }
    return this.getTrackCount();
  }

  addLocalFiles(files: FileList | File[]) {
    const arr = Array.from(files);
    let added = 0;
    for (const f of arr) {
      if (!f.type.startsWith("audio/") && !/\.(mp3|wav|ogg|opus|m4a|aac|flac|webm)$/i.test(f.name)) continue;
      const blobUrl = URL.createObjectURL(f);
      this.blobTracks.push({ url: blobUrl, name: f.name.replace(/\.[a-z0-9]+$/i, "") });
      added++;
    }
    if (added === 0) return 0;
    this.localIdx = Math.max(0, this.getTrackCount() - added);
    this.stationIdx = this.stations.indexOf("local_mix");
    this.currentAudioUrl = "";
    this.unlock();
    this.syncPlayback();
    this.onStationChange?.(this.getCurrentStation());
    return added;
  }

  getCurrentStation(): RadioStationInfo {
    const id = this.stations[this.stationIdx] ?? "off";
    const meta = STATION_META[id];
    let subtitle = meta.subtitle;
    if (id === "local_mix") {
      const playlist = this.getPlaylist();
      if (playlist.length > 0) {
        const idx = this.localIdx % playlist.length;
        subtitle = `🎵 ${playlist[idx].name} (${idx + 1}/${playlist.length}) · [N] Próx.`;
      } else {
        subtitle = "Coloque .mp3 na pasta musicas/";
      }
    }
    return { id, name: meta.name, subtitle, isOff: id === "off" };
  }

  setMuted(muted: boolean) {
    this.muted = muted;
    this.syncPlayback();
  }

  setVolume(volume: number) {
    this.volume = Math.max(0, Math.min(1, volume));
    this.syncPlayback();
  }

  getVolume(): number {
    return this.volume;
  }

  setInVehicle(inVehicle: boolean) {
    if (this.inVehicle === inVehicle) return;
    this.inVehicle = inVehicle;
    if (inVehicle) {
      void this.refreshFolderTracks(false);
    }
    this.syncPlayback();
  }

  setSpatialFactor(factor: number) {
    const clamped = Math.max(0, Math.min(1, factor));
    if (Math.abs(this.spatialFactor - clamped) < 0.01) return;
    this.spatialFactor = clamped;
    this.syncPlayback();
  }

  cycleStation(): RadioStationInfo {
    this.unlock();
    this.stationIdx = (this.stationIdx + 1) % this.stations.length;
    this.step = 0;
    const nextId = this.stations[this.stationIdx];
    if (nextId === "local_mix" && this.getTrackCount() === 0) {
      void this.refreshFolderTracks(false);
    }
    this.playTuningClick();
    this.syncPlayback();
    const info = this.getCurrentStation();
    this.onStationChange?.(info);
    return info;
  }

  nextTrack(): RadioStationInfo | null {
    const total = this.getTrackCount();
    if (total === 0) return null;
    this.unlock();
    const mixIdx = this.stations.indexOf("local_mix");
    if (this.stationIdx === mixIdx) {
      this.localIdx = (this.localIdx + 1) % total;
    } else if (mixIdx >= 0) {
      this.stationIdx = mixIdx;
    }
    this.currentAudioUrl = "";
    this.playTuningClick();
    this.syncPlayback();
    const info = this.getCurrentStation();
    this.onStationChange?.(info);
    return info;
  }

  private playTuningClick() {
    if (this.muted || !this.ctx || !this.masterGain || this.ctx.state !== "running") return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(1600, now);
    osc.frequency.exponentialRampToValueAtTime(420, now + 0.055);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.14, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
    osc.connect(g).connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.07);
  }

  private syncPlayback() {
    const id = this.stations[this.stationIdx] ?? "off";
    const effVolume = this.volume * this.spatialFactor;
    const shouldPlay = this.inVehicle && !this.muted && id !== "off" && effVolume > 0.001;

    if (this.masterGain && this.ctx) {
      const targetGain = shouldPlay && id !== "local_mix" ? 0.35 * effVolume : 0;
      this.masterGain.gain.setTargetAtTime(
        targetGain,
        this.ctx.currentTime,
        0.05,
      );
    }

    if (shouldPlay && id !== "local_mix") {
      this.stopLocalAudio();
      this.startProceduralLoop();
    } else if (shouldPlay && id === "local_mix") {
      this.stopProceduralLoop();
      this.startLocalAudio();
    } else {
      this.stopProceduralLoop();
      this.stopLocalAudio();
    }
  }

  private startLocalAudio() {
    const playlist = this.getPlaylist();
    if (playlist.length === 0) return;
    const targetUrl = playlist[this.localIdx % playlist.length].url;
    if (!this.audioEl) {
      const el = new Audio();
      el.preload = "auto";
      el.addEventListener("ended", () => {
        const list = this.getPlaylist();
        if (list.length === 0) return;
        this.currentAudioUrl = "";
        this.localIdx = (this.localIdx + 1) % list.length;
        this.startLocalAudio();
        if (this.stations[this.stationIdx] === "local_mix" && this.inVehicle) {
          this.onStationChange?.(this.getCurrentStation());
        }
      });
      el.addEventListener("error", () => {
        const list = this.getPlaylist();
        this.currentAudioUrl = "";
        if (list.length <= 1) return;
        this.localIdx = (this.localIdx + 1) % list.length;
        this.startLocalAudio();
      });
      this.audioEl = el;
    }
    if (this.currentAudioUrl !== targetUrl) {
      this.currentAudioUrl = targetUrl;
      this.audioEl.src = targetUrl;
    } else if (this.audioEl.ended) {
      this.audioEl.currentTime = 0;
    }
    const effVolume = this.volume * this.spatialFactor;
    this.audioEl.volume = this.muted || !this.inVehicle || effVolume <= 0.001 ? 0 : Math.max(0, Math.min(1, 0.45 * effVolume));
    void this.audioEl.play().catch(() => {});
  }

  private stopLocalAudio() {
    if (this.audioEl && !this.audioEl.paused) {
      this.audioEl.pause();
    }
  }

  private startProceduralLoop() {
    if (!this.ctx || !this.masterGain) return;
    if (this.timer !== null) return;
    this.nextNoteTime = this.ctx.currentTime + 0.04;
    this.timer = window.setInterval(() => this.scheduler(), 45);
  }

  private stopProceduralLoop() {
    if (this.timer !== null) {
      window.clearInterval(this.timer);
      this.timer = null;
    }
  }

  private scheduler() {
    if (!this.ctx || !this.masterGain || this.ctx.state !== "running") return;
    const id = this.stations[this.stationIdx];
    if (!this.inVehicle || this.muted || id === "off" || id === "local_mix") return;

    const stepDur =
      id === "cerrado_fm" ? 0.145
      : id === "orla_lounge" ? 0.165
      : id === "rock_estrada" ? 0.135
      : id === "lofi_noite" ? 0.21
      : 0.115;
    while (this.nextNoteTime < this.ctx.currentTime + 0.16) {
      this.scheduleStep(id, this.step, this.nextNoteTime);
      this.nextNoteTime += stepDur;
      this.step = (this.step + 1) % 32;
    }
  }

  private playSynthNote(
    time: number,
    freq: number,
    dur: number,
    type: OscillatorType,
    vol: number,
    cutoff = 2400,
  ) {
    if (!this.ctx || !this.masterGain) return;
    const osc = this.ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, time);
    const flt = this.ctx.createBiquadFilter();
    flt.type = "lowpass";
    flt.frequency.setValueAtTime(cutoff, time);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.linearRampToValueAtTime(vol, time + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0008, time + dur);
    osc.connect(flt).connect(gain).connect(this.masterGain);
    osc.start(time);
    osc.stop(time + dur + 0.02);
  }

  private playKick(time: number, vol: number) {
    if (!this.ctx || !this.masterGain) return;
    const osc = this.ctx.createOscillator();
    osc.type = "sine";
    osc.frequency.setValueAtTime(140, time);
    osc.frequency.exponentialRampToValueAtTime(42, time + 0.12);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(vol, time);
    gain.gain.exponentialRampToValueAtTime(0.001, time + 0.15);
    osc.connect(gain).connect(this.masterGain);
    osc.start(time);
    osc.stop(time + 0.16);
  }

  private scheduleStep(station: RadioStationId, step: number, time: number) {
    if (station === "cerrado_fm") {
      // Viola caipira & sertanejo modão em Ré maior (D - A - Bm - G)
      const bassBar = [73.42, 55.0, 61.74, 49.0];
      const violaPat = [293.66, 369.99, 440.0, 587.33, 440.0, 369.99, 329.63, 440.0];
      const bar = Math.floor(step / 8);
      if (step % 4 === 0) {
        this.playSynthNote(time, bassBar[bar], 0.24, "triangle", 0.34, 650);
      }
      const n = violaPat[step % 8];
      this.playSynthNote(time, n, 0.18, "sawtooth", 0.16, 1750);
      this.playSynthNote(time, n * 1.498, 0.15, "triangle", 0.08, 1900);
      if (step % 4 === 2) {
        this.playSynthNote(time, 920, 0.04, "triangle", 0.08, 1200);
      }
      return;
    }

    if (station === "orla_lounge") {
      // Bossa / Chill (Cmaj7 - A7 - Dm7 - G13)
      const chords: number[][] = [
        [261.63, 329.63, 392.0, 493.88],
        [220.0, 277.18, 329.63, 392.0],
        [293.66, 349.23, 440.0, 523.25],
        [196.0, 246.94, 349.23, 440.0],
      ];
      const bass = [130.81, 110.0, 146.83, 98.0];
      const bar = Math.floor(step / 8);
      const localStep = step % 8;
      if (localStep === 0 || localStep === 3 || localStep === 6) {
        for (const f of chords[bar]) {
          this.playSynthNote(time, f, 0.26, "sine", 0.12, 1600);
        }
      }
      if (localStep === 0 || localStep === 4) {
        this.playSynthNote(time, bass[bar], 0.28, "triangle", 0.28, 450);
      }
      if (localStep === 2 || localStep === 5) {
        this.playSynthNote(time, chords[bar][3] * 2, 0.14, "sine", 0.07, 1400);
      }
      return;
    }

    if (station === "periferia_beats") {
      // Batidão automotivo (kick + tamborzão + grave)
      const s16 = step % 16;
      const kickHits = s16 === 0 || s16 === 3 || s16 === 6 || s16 === 10 || s16 === 12;
      const snareHits = s16 === 4 || s16 === 8 || s16 === 14;
      if (kickHits) this.playKick(time, 0.55);
      if (snareHits) {
        this.playSynthNote(time, 230, 0.07, "square", 0.2, 1500);
        this.playSynthNote(time, 490, 0.05, "triangle", 0.15, 2200);
      }
      const lead = [220, 0, 233.08, 0, 261.63, 220, 0, 196, 220, 0, 293.66, 0, 261.63, 233.08, 220, 0];
      const note = lead[s16];
      if (note > 0) {
        this.playSynthNote(time, note, 0.14, "sawtooth", 0.17, 1900);
      }
      return;
    }

    if (station === "rock_estrada") {
      // Riff clássico em Mi menor (E - G - A - B)
      const s16 = step % 16;
      if (s16 % 4 === 0) this.playKick(time, 0.48);
      if (s16 === 4 || s16 === 12) this.playSynthNote(time, 260, 0.08, "square", 0.16, 1600);
      const riff = [164.81, 164.81, 196.0, 220.0, 0, 164.81, 246.94, 220.0, 164.81, 0, 196.0, 220.0, 246.94, 220.0, 196.0, 146.83];
      const note = riff[s16];
      if (note > 0) {
        this.playSynthNote(time, note, 0.15, "sawtooth", 0.16, 1500);
        this.playSynthNote(time, note * 0.5, 0.16, "triangle", 0.22, 650);
      }
      return;
    }

    if (station === "lofi_noite") {
      // Batida suave lo-fi (Fmaj7 - Em7 - Dm7 - Cmaj7)
      const chords = [
        [174.61, 220.0, 261.63, 329.63],
        [164.81, 196.0, 246.94, 293.66],
        [146.83, 174.61, 220.0, 261.63],
        [130.81, 164.81, 196.0, 246.94],
      ];
      const bar = Math.floor(step / 8);
      const ls = step % 8;
      if (ls === 0 || ls === 5) this.playKick(time, 0.32);
      if (ls === 4) this.playSynthNote(time, 320, 0.05, "triangle", 0.08, 1100);
      if (ls === 0 || ls === 4) {
        for (const f of chords[bar]) this.playSynthNote(time, f, 0.34, "sine", 0.1, 1100);
      }
    }
  }

  dispose() {
    this.inVehicle = false;
    this.stopProceduralLoop();
    this.stopLocalAudio();
    this.audioEl = null;
    this.currentAudioUrl = "";
    for (const b of this.blobTracks) {
      URL.revokeObjectURL(b.url);
    }
    this.blobTracks = [];
    if (this.ctx) {
      void this.ctx.close().catch(() => {});
      this.ctx = null;
      this.masterGain = null;
    }
  }
}
