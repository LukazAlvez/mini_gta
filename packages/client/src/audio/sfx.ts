import { SectorAmbience } from "./ambience";

/** Sintetizador procedural de áudio (Web Audio API) — zero assets externos + suporte a sons/ambiente MP3. */
export class Sfx {
  readonly sectorAmbience = new SectorAmbience();
  private ctx: AudioContext | null = null;
  private noiseBuf: AudioBuffer | null = null;
  private engineOsc: OscillatorNode | null = null;
  private engineGain: GainNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private rainSrc: AudioBufferSourceNode | null = null;
  private rainFilter: BiquadFilterNode | null = null;
  private rainGain: GainNode | null = null;
  private skidSrc: AudioBufferSourceNode | null = null;
  private skidGain: GainNode | null = null;
  private sirenOsc: OscillatorNode | null = null;
  private sirenLfo: OscillatorNode | null = null;
  private sirenGain: GainNode | null = null;
  private oceanSrc: AudioBufferSourceNode | null = null;
  private oceanLfo: OscillatorNode | null = null;
  private oceanGain: GainNode | null = null;
  private cricketOsc: OscillatorNode | null = null;
  private cricketLfo: OscillatorNode | null = null;
  private cricketGain: GainNode | null = null;

  private lastRainIntensity = 0;
  private lastSeaProximity = 0;
  private lastNightFactor = 0;
  private lastShotAt = 0;
  private lastImpactAt = 0;
  private lastExplosionAt = 0;
  private lastCrashAt = 0;
  private lastPropSmashAt = 0;
  private lastSlashAt = 0;
  private activeVoices = 0;
  private muted = false;
  private rawSoundData = new Map<string, ArrayBuffer>();
  private customBuffers = new Map<string, AudioBuffer>();
  private customCount = 0;

  async loadCustomSounds(): Promise<{ count: number; folder?: string }> {
    void this.sectorAmbience.refresh();
    try {
      const res = await fetch("/api/sounds", { cache: "no-store" });
      if (!res.ok) return { count: 0 };
      const data = (await res.json()) as {
        folder?: string;
        sounds?: Array<{ key: string; name: string; url: string }>;
      };
      const list = Array.isArray(data.sounds) ? data.sounds : [];
      this.rawSoundData.clear();
      this.customBuffers.clear();
      await Promise.all(
        list.map(async (item) => {
          try {
            const r = await fetch(item.url, { cache: "no-store" });
            if (!r.ok) return;
            const buf = await r.arrayBuffer();
            this.rawSoundData.set(item.key.toLowerCase(), buf);
          } catch {
            // ignora arquivo inválido
          }
        }),
      );
      this.customCount = this.rawSoundData.size;
      if (this.ctx) void this.decodePendingCustomSounds();
      return { count: this.customCount, folder: data.folder };
    } catch {
      return { count: 0 };
    }
  }

  getCustomSoundCount(): number {
    return this.customCount;
  }

  private async decodePendingCustomSounds() {
    if (!this.ctx || this.rawSoundData.size === 0) return;
    const entries = [...this.rawSoundData.entries()];
    for (const [key, buf] of entries) {
      if (this.customBuffers.has(key)) continue;
      try {
        const decoded = await this.ctx.decodeAudioData(buf.slice(0));
        this.customBuffers.set(key, decoded);
      } catch {
        // ignora áudio corrompido ou formato não suportado pelo navegador
      }
    }
  }

  private playCustom(key: string, volume = 0.7, playbackRate = 1, fallbackKey?: string): boolean {
    if (this.muted || !this.ctx || this.ctx.state !== "running" || volume <= 0.002 || this.activeVoices >= 20) {
      return false;
    }
    const buf = this.customBuffers.get(key) ?? (fallbackKey ? this.customBuffers.get(fallbackKey) : undefined);
    if (!buf) return false;
    this.activeVoices++;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = Math.max(0.35, Math.min(2.2, playbackRate));
    const gain = this.ctx.createGain();
    gain.gain.value = Math.min(1.5, volume);
    src.connect(gain).connect(this.ctx.destination);
    src.onended = () => {
      this.activeVoices = Math.max(0, this.activeVoices - 1);
    };
    src.start();
    return true;
  }

  unlock() {
    if (!this.ctx) {
      const AC =
        window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      const len = Math.floor(this.ctx.sampleRate * 1.5);
      this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    }
    void this.decodePendingCustomSounds();
    this.sectorAmbience.unlock();
    if (this.ctx.state === "suspended") {
      this.ctx
        .resume()
        .then(() => {
          if (!this.muted) {
            if (this.lastRainIntensity > 0.02) this.setRain(this.lastRainIntensity);
            if (this.lastSeaProximity > 0.02 || this.lastNightFactor > 0.4) {
              this.setAmbience(this.lastSeaProximity, this.lastNightFactor);
            }
          }
        })
        .catch(() => {});
    }
  }

  setMuted(muted: boolean) {
    this.muted = muted;
    this.sectorAmbience.setMuted(muted);
    if (muted) {
      if (this.ctx) {
        const now = this.ctx.currentTime;
        for (const g of [
          this.engineGain,
          this.rainGain,
          this.skidGain,
          this.sirenGain,
          this.oceanGain,
          this.cricketGain,
        ]) {
          if (g) {
            g.gain.cancelScheduledValues(now);
            g.gain.setTargetAtTime(0, now, 0.04);
          }
        }
      }
    } else {
      if (this.lastRainIntensity > 0.02) this.setRain(this.lastRainIntensity);
      this.setAmbience(this.lastSeaProximity, this.lastNightFactor);
    }
  }

  isMuted(): boolean {
    return this.muted;
  }

  private gainFor(dist: number, maxDist = 48): number {
    if (this.muted || !this.ctx || this.ctx.state !== "running") return 0;
    const g = Math.max(0, 1 - dist / maxDist);
    return g * g;
  }

  private playNoise(dur: number, freq: number, type: BiquadFilterType, vol: number, delay = 0, q = 1) {
    if (this.muted || !this.ctx || !this.noiseBuf || vol <= 0.002 || this.activeVoices >= 16) return;
    this.activeVoices++;
    const now = this.ctx.currentTime + delay;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const filter = this.ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.setValueAtTime(freq, now);
    filter.Q.value = q;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(vol, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
    src.connect(filter).connect(gain).connect(this.ctx.destination);
    src.onended = () => {
      this.activeVoices = Math.max(0, this.activeVoices - 1);
    };
    src.start(now, Math.random() * 0.4);
    src.stop(now + dur + 0.03);
  }

  private playTone(
    oscType: OscillatorType,
    f0: number,
    f1: number,
    dur: number,
    vol: number,
    delay = 0,
  ) {
    if (this.muted || !this.ctx || vol <= 0.002 || this.activeVoices >= 16) return;
    this.activeVoices++;
    const now = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    osc.type = oscType;
    osc.frequency.setValueAtTime(f0, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, f1), now + dur);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(vol, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
    osc.connect(gain).connect(this.ctx.destination);
    osc.onended = () => {
      this.activeVoices = Math.max(0, this.activeVoices - 1);
    };
    osc.start(now);
    osc.stop(now + dur + 0.02);
  }

  playShot(weaponId: string, dist: number) {
    const att = this.gainFor(dist, 55);
    if (att <= 0) return;
    const nowMs = performance.now();
    if (nowMs - this.lastShotAt < 35) return;
    this.lastShotAt = nowMs;
    if (weaponId === "facao" || weaponId === "faca" || weaponId === "katana") {
      this.playSlash(dist);
      return;
    }
    const shotKey = `tiro_${weaponId.toLowerCase()}`;
    if (this.playCustom(shotKey, 0.72 * att, 1, "tiro")) return;
    if (weaponId === "cartucheira") {
      this.playNoise(0.32, 950, "lowpass", 0.35 * att);
      this.playTone("triangle", 170, 42, 0.24, 0.32 * att);
    } else if (weaponId === "garrucha") {
      this.playNoise(0.2, 1300, "bandpass", 0.28 * att);
      this.playTone("sawtooth", 260, 65, 0.16, 0.24 * att);
    } else if (weaponId === "pistola9mm") {
      this.playNoise(0.11, 2100, "bandpass", 0.21 * att);
      this.playTone("triangle", 640, 150, 0.085, 0.18 * att);
    } else if (weaponId === "submetralhadora") {
      this.playNoise(0.085, 2300, "bandpass", 0.18 * att);
      this.playTone("sawtooth", 560, 175, 0.065, 0.14 * att);
    } else if (weaponId === "motosserra") {
      this.playNoise(0.11, 880, "bandpass", 0.22 * att, 0, 2.2);
      this.playTone("sawtooth", 145, 110, 0.1, 0.16 * att);
    } else if (weaponId === "ak47" || weaponId === "carabina" || weaponId === "metralhadora") {
      this.playNoise(0.13, 1500, "bandpass", 0.24 * att);
      this.playTone("sawtooth", 420, 110, 0.09, 0.19 * att);
    } else if (weaponId === "sniper") {
      this.playNoise(0.28, 1200, "lowpass", 0.34 * att);
      this.playTone("sawtooth", 310, 58, 0.22, 0.28 * att);
    } else if (weaponId === "rpg") {
      this.playNoise(0.36, 750, "lowpass", 0.32 * att);
      this.playTone("triangle", 220, 75, 0.28, 0.26 * att);
    } else if (weaponId === "molotov") {
      this.playTone("sine", 340, 210, 0.09, 0.1 * att);
    } else {
      // Revólver .38
      this.playNoise(0.14, 1800, "bandpass", 0.24 * att);
      this.playTone("triangle", 520, 120, 0.11, 0.2 * att);
    }
  }

  playSlash(dist: number) {
    const att = this.gainFor(dist, 28);
    if (att <= 0) return;
    const nowMs = performance.now();
    if (nowMs - this.lastSlashAt < 45) return;
    this.lastSlashAt = nowMs;
    if (this.playCustom("golpe_branca", 0.6 * att)) return;
    this.playNoise(0.12, 2600, "bandpass", 0.16 * att, 0, 1.8);
    this.playTone("sine", 820, 290, 0.09, 0.09 * att);
  }

  playMolotov(dist: number) {
    const att = this.gainFor(dist, 55);
    if (att <= 0) return;
    if (this.playCustom("molotov_explosao", 0.72 * att)) return;
    this.playNoise(0.16, 3600, "highpass", 0.22 * att);
    this.playNoise(0.75, 620, "lowpass", 0.28 * att, 0.04);
    this.playTone("sawtooth", 180, 52, 0.35, 0.18 * att);
  }

  playPing() {
    if (this.muted || !this.ctx || this.ctx.state !== "running") return;
    if (this.playCustom("ping_mapa", 0.45)) return;
    this.playTone("sine", 880, 1046, 0.08, 0.08, 0);
    this.playTone("sine", 1318, 1567, 0.12, 0.085, 0.07);
  }

  playCash() {
    if (this.muted || !this.ctx || this.ctx.state !== "running") return;
    if (this.playCustom("dinheiro", 0.55)) return;
    this.playTone("triangle", 987, 987, 0.07, 0.08, 0);
    this.playTone("triangle", 1318, 1318, 0.14, 0.09, 0.06);
  }

  playImpact(dist: number, blood: boolean, metal = false) {
    const att = this.gainFor(dist, 34);
    if (att <= 0) return;
    const nowMs = performance.now();
    if (nowMs - this.lastImpactAt < 40) return;
    this.lastImpactAt = nowMs;
    const impKey = blood ? "impacto_sangue" : metal ? "impacto_metal" : "impacto_parede";
    if (this.playCustom(impKey, 0.52 * att)) return;
    if (blood) {
      this.playTone("sine", 140, 55, 0.08, 0.14 * att);
    } else if (metal) {
      this.playTone("sine", 1920 + Math.random() * 280, 880, 0.095, 0.12 * att);
      this.playNoise(0.055, 3200, "highpass", 0.09 * att);
    } else {
      this.playNoise(0.05, 2600, "highpass", 0.08 * att);
    }
  }

  playCrash(dist: number, force: number) {
    const att = this.gainFor(dist, 45) * Math.min(1, force / 16);
    if (att <= 0.02) return;
    const nowMs = performance.now();
    if (nowMs - this.lastCrashAt < 55) return;
    this.lastCrashAt = nowMs;
    if (this.playCustom("batida", 0.72 * att)) return;
    this.playNoise(0.22, 650, "lowpass", 0.3 * att);
    this.playTone("sawtooth", 120, 38, 0.18, 0.22 * att);
  }

  playExplosion(dist: number) {
    const att = this.gainFor(dist, 75);
    if (att <= 0) return;
    const nowMs = performance.now();
    if (nowMs - this.lastExplosionAt < 55) return;
    this.lastExplosionAt = nowMs;
    if (this.playCustom("explosao", 0.9 * att)) return;
    this.playNoise(0.85, 420, "lowpass", 0.45 * att);
    this.playTone("sine", 110, 28, 0.7, 0.4 * att);
  }

  playHorn(dist: number, pitch = 1) {
    const att = this.gainFor(dist, 55);
    if (att <= 0.01 || !this.ctx) return;
    const p = Math.max(0.45, Math.min(1.6, pitch));
    if (this.playCustom("buzina", 0.52 * att, p)) return;
    const now = this.ctx.currentTime;
    const dur = 0.26;

    const filter = this.ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(1600 * p, now);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.11 * att, now + 0.02);
    gain.gain.setValueAtTime(0.095 * att, now + dur - 0.05);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);

    const oscA = this.ctx.createOscillator();
    oscA.type = "sawtooth";
    oscA.frequency.setValueAtTime(415 * p, now);

    const oscB = this.ctx.createOscillator();
    oscB.type = "sawtooth";
    oscB.frequency.setValueAtTime(520 * p, now);

    oscA.connect(filter);
    oscB.connect(filter);
    filter.connect(gain).connect(this.ctx.destination);

    oscA.start(now);
    oscB.start(now);
    oscA.stop(now + dur + 0.02);
    oscB.stop(now + dur + 0.02);
  }

  playPropSmash(dist: number, isHydrant: boolean) {
    const att = this.gainFor(dist, 48);
    if (att <= 0.01) return;
    const nowMs = performance.now();
    if (nowMs - this.lastPropSmashAt < 45) return;
    this.lastPropSmashAt = nowMs;
    if (this.playCustom(isHydrant ? "quebra_hidrante" : "quebra_prop", 0.65 * att)) return;
    if (isHydrant) {
      this.playTone("square", 720, 260, 0.22, 0.16 * att);
      this.playTone("triangle", 1180, 740, 0.18, 0.12 * att, 0.02);
      this.playNoise(0.55, 1650, "bandpass", 0.19 * att, 0.04, 0.9);
    } else {
      this.playTone("triangle", 145, 48, 0.14, 0.14 * att);
      this.playNoise(0.18, 1200, "bandpass", 0.15 * att, 0, 1.1);
    }
  }

  playVehicleToggle() {
    if (this.muted || !this.ctx || this.ctx.state !== "running") return;
    if (this.playCustom("entrar_veiculo", 0.55)) return;
    this.playTone("triangle", 180, 95, 0.07, 0.12);
    this.playTone("triangle", 260, 140, 0.06, 0.08, 0.06);
  }

  playMission(kind: "start" | "win" | "fail") {
    if (this.muted || !this.ctx || this.ctx.state !== "running") return;
    const key = kind === "start" ? "missao_inicio" : kind === "win" ? "missao_vitoria" : "missao_derrota";
    if (this.playCustom(key, 0.65)) return;
    if (kind === "start") {
      this.playTone("triangle", 440, 440, 0.12, 0.12, 0);
      this.playTone("triangle", 554, 554, 0.18, 0.14, 0.1);
    } else if (kind === "win") {
      this.playTone("triangle", 523, 523, 0.14, 0.15, 0);
      this.playTone("triangle", 659, 659, 0.14, 0.15, 0.11);
      this.playTone("triangle", 784, 784, 0.32, 0.18, 0.22);
    } else {
      this.playTone("sawtooth", 240, 200, 0.18, 0.12, 0);
      this.playTone("sawtooth", 180, 130, 0.3, 0.12, 0.16);
    }
  }

  playPhoneBeep() {
    if (this.muted || !this.ctx || this.ctx.state !== "running") return;
    if (this.playCustom("celular_beep", 0.45)) return;
    this.playTone("sine", 1180, 1480, 0.045, 0.075);
  }

  playThunder() {
    if (this.muted || !this.ctx || this.ctx.state !== "running" || !this.noiseBuf) return;
    if (this.playCustom("trovao", 0.85)) return;
    const now = this.ctx.currentTime;

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;

    const filter = this.ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.Q.value = 0.9;
    filter.frequency.setValueAtTime(480, now);
    filter.frequency.exponentialRampToValueAtTime(140, now + 1.4);

    const noiseGain = this.ctx.createGain();
    noiseGain.gain.setValueAtTime(0.001, now);
    noiseGain.gain.linearRampToValueAtTime(0.36, now + 0.045);
    noiseGain.gain.linearRampToValueAtTime(0.24, now + 0.28);
    noiseGain.gain.linearRampToValueAtTime(0.28, now + 0.42);
    noiseGain.gain.exponentialRampToValueAtTime(0.001, now + 1.4);

    src.connect(filter).connect(noiseGain).connect(this.ctx.destination);
    src.start(now, Math.random() * 0.5);
    src.stop(now + 1.45);

    const osc = this.ctx.createOscillator();
    osc.type = "sine";
    osc.frequency.setValueAtTime(70, now);
    osc.frequency.exponentialRampToValueAtTime(28, now + 1.2);

    const subGain = this.ctx.createGain();
    subGain.gain.setValueAtTime(0.001, now);
    subGain.gain.linearRampToValueAtTime(0.28, now + 0.035);
    subGain.gain.exponentialRampToValueAtTime(0.001, now + 1.3);

    osc.connect(subGain).connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 1.35);
  }

  setRain(intensity: number) {
    const clamped = Math.max(0, Math.min(1, intensity));
    this.lastRainIntensity = clamped;
    if (!this.ctx || this.ctx.state !== "running" || !this.noiseBuf) return;

    const active = !this.muted && clamped > 0.02;
    if (!this.rainSrc || !this.rainGain || !this.rainFilter) {
      if (!active) return;
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      src.loop = true;

      const bandpass = this.ctx.createBiquadFilter();
      bandpass.type = "bandpass";
      bandpass.frequency.value = 1050;
      bandpass.Q.value = 0.65;

      const lowpass = this.ctx.createBiquadFilter();
      lowpass.type = "lowpass";
      lowpass.frequency.value = 2200;

      const gain = this.ctx.createGain();
      gain.gain.value = 0;

      src.connect(bandpass).connect(lowpass).connect(gain).connect(this.ctx.destination);
      src.start();
      this.rainSrc = src;
      this.rainFilter = bandpass;
      this.rainGain = gain;
    }

    const now = this.ctx.currentTime;
    const targetGain = active ? clamped * 0.09 : 0;
    const targetFreq = 850 + clamped * 600;
    this.rainFilter.frequency.setTargetAtTime(targetFreq, now, 0.18);
    this.rainGain.gain.setTargetAtTime(targetGain, now, 0.18);
  }

  setSkid(intensity: number) {
    const clamped = Math.max(0, Math.min(1, intensity));
    if (!this.ctx || this.ctx.state !== "running" || !this.noiseBuf) return;
    const active = !this.muted && clamped > 0.05;
    if (!this.skidSrc || !this.skidGain) {
      if (!active) return;
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      src.loop = true;
      const filter = this.ctx.createBiquadFilter();
      filter.type = "bandpass";
      filter.frequency.value = 1650;
      filter.Q.value = 5.5;
      const gain = this.ctx.createGain();
      gain.gain.value = 0;
      src.connect(filter).connect(gain).connect(this.ctx.destination);
      src.start();
      this.skidSrc = src;
      this.skidGain = gain;
    }
    const now = this.ctx.currentTime;
    this.skidGain.gain.setTargetAtTime(active ? clamped * 0.065 : 0, now, 0.045);
  }

  setSiren(active: boolean, dist: number) {
    if (!this.ctx || this.ctx.state !== "running") return;
    const att = active ? this.gainFor(dist, 85) : 0;
    if (!this.sirenOsc || !this.sirenGain || !this.sirenLfo) {
      if (att <= 0.005) return;
      const osc = this.ctx.createOscillator();
      osc.type = "sawtooth";
      osc.frequency.value = 840;

      const lfo = this.ctx.createOscillator();
      lfo.type = "sine";
      lfo.frequency.value = 1.15;
      const lfoGain = this.ctx.createGain();
      lfoGain.gain.value = 220;
      lfo.connect(lfoGain).connect(osc.frequency);

      const filter = this.ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.value = 1400;

      const gain = this.ctx.createGain();
      gain.gain.value = 0;

      osc.connect(filter).connect(gain).connect(this.ctx.destination);
      osc.start();
      lfo.start();
      this.sirenOsc = osc;
      this.sirenLfo = lfo;
      this.sirenGain = gain;
    }
    const now = this.ctx.currentTime;
    this.sirenGain.gain.setTargetAtTime(att * 0.072, now, 0.07);
  }

  setAmbience(
    seaProximity: number,
    nightFactor: number,
    dt = 0.016,
    sectorCandidates?: readonly string[],
    duckFactor = 1,
  ) {
    const sea = Math.max(0, Math.min(1, seaProximity));
    const night = Math.max(0, Math.min(1, nightFactor));
    this.lastSeaProximity = sea;
    this.lastNightFactor = night;

    if (sectorCandidates) {
      this.sectorAmbience.update(dt, sectorCandidates, duckFactor);
    } else if (sea === 0 && night === 0) {
      this.sectorAmbience.stopAll();
    }

    if (!this.ctx || this.ctx.state !== "running" || !this.noiseBuf) return;

    const wantOcean = !this.muted && !this.sectorAmbience.isPlayingCustom() && sea > 0.03;
    if ((wantOcean || this.oceanGain) && (!this.oceanSrc || !this.oceanGain || !this.oceanLfo)) {
      if (wantOcean) {
        const src = this.ctx.createBufferSource();
        src.buffer = this.noiseBuf;
        src.loop = true;

        const filter = this.ctx.createBiquadFilter();
        filter.type = "lowpass";
        filter.frequency.value = 430;
        filter.Q.value = 0.7;

        const lfo = this.ctx.createOscillator();
        lfo.type = "sine";
        lfo.frequency.value = 0.16;
        const lfoGain = this.ctx.createGain();
        lfoGain.gain.value = 150;
        lfo.connect(lfoGain).connect(filter.frequency);

        const gain = this.ctx.createGain();
        gain.gain.value = 0;

        src.connect(filter).connect(gain).connect(this.ctx.destination);
        src.start();
        lfo.start();
        this.oceanSrc = src;
        this.oceanLfo = lfo;
        this.oceanGain = gain;
      }
    }
    if (this.oceanGain) {
      this.oceanGain.gain.setTargetAtTime(wantOcean ? sea * 0.055 : 0, this.ctx.currentTime, 0.35);
    }

    // Som de grilos desativado (evita zumbido/piiii contínuo na cena noturna)
    if (this.cricketGain) {
      this.cricketGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.05);
    }
  }

  setEngine(active: boolean, speedRatio: number, kind: "car" | "moto" | "boat") {
    if (!this.ctx || this.ctx.state !== "running") return;
    if (!this.engineOsc || !this.engineGain || !this.engineFilter) {
      if (!active || this.muted) return;
      const osc = this.ctx.createOscillator();
      osc.type = "triangle";
      const filter = this.ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.value = 220;
      const gain = this.ctx.createGain();
      gain.gain.value = 0;
      osc.connect(filter).connect(gain).connect(this.ctx.destination);
      osc.start();
      this.engineOsc = osc;
      this.engineFilter = filter;
      this.engineGain = gain;
    }
    const now = this.ctx.currentTime;
    const isMoto = kind === "moto";
    const isBoat = kind === "boat";
    const base = isMoto ? 68 : isBoat ? 52 : 44;
    const span = isMoto ? 95 : isBoat ? 105 : 68;
    const freq = base + Math.min(1.25, Math.abs(speedRatio)) * span;
    this.engineFilter.frequency.setTargetAtTime(isMoto ? 280 : isBoat ? 300 : 230, now, 0.08);
    this.engineOsc.frequency.setTargetAtTime(freq, now, 0.06);
    const vol = isBoat ? 0.05 : 0.04;
    this.engineGain.gain.setTargetAtTime(active && !this.muted ? vol : 0, now, 0.08);
  }

  /** Som metálico de porta de enrolar subindo na entrada da oficina. */
  playGarageDoor() {
    if (this.muted || !this.ctx || this.ctx.state !== "running") return;
    if (this.playCustom("portao_oficina", 0.65)) return;
    this.playNoise(0.72, 340, "bandpass", 0.16, 0, 1.4);
    for (let i = 0; i < 6; i++) {
      const delay = i * 0.11;
      const now = this.ctx.currentTime + delay;
      const osc = this.ctx.createOscillator();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(145 + i * 18, now);
      osc.frequency.exponentialRampToValueAtTime(85, now + 0.08);
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.06, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
      osc.connect(gain).connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + 0.095);
    }
  }

  /** Som de chave pneumática de impacto apertando peça na oficina. */
  playWrenchRatchet() {
    if (this.muted || !this.ctx || this.ctx.state !== "running") return;
    if (this.playCustom("chave_mecanica", 0.65)) return;
    this.playNoise(0.16, 2100, "bandpass", 0.18, 0, 2.2);
    for (let i = 0; i < 3; i++) {
      const now = this.ctx.currentTime + i * 0.045;
      const osc = this.ctx.createOscillator();
      osc.type = "sawtooth";
      osc.frequency.setValueAtTime(420 + i * 70, now);
      osc.frequency.exponentialRampToValueAtTime(240, now + 0.04);
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.075, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.045);
      osc.connect(gain).connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + 0.05);
    }
  }

  /** Som curto de pistola de pintura / spray automotivo. */
  playSprayPaint() {
    if (this.muted || !this.ctx || this.ctx.state !== "running") return;
    if (this.playCustom("pintura_spray", 0.65)) return;
    this.playNoise(0.28, 3200, "highpass", 0.13, 0, 0.9);
    this.playNoise(0.24, 1400, "bandpass", 0.09, 0.03, 1.2);
  }

  /** Impulso suave ao pular. */
  playJump() {
    if (this.muted || !this.ctx || this.ctx.state !== "running") return;
    if (this.playCustom("pulo", 0.48)) return;
    this.playTone("sine", 140, 235, 0.09, 0.065);
    this.playNoise(0.08, 900, "bandpass", 0.055, 0, 1.1);
  }

  /** Impacto abafado nos pés ao aterrissar do pulo. */
  playLand(intensity = 1) {
    if (this.muted || !this.ctx || this.ctx.state !== "running") return;
    const vol = Math.max(0.2, Math.min(1, intensity));
    if (this.playCustom("pouso", 0.45 * vol)) return;
    this.playTone("triangle", 95, 42, 0.08, 0.09 * vol);
    this.playNoise(0.07, 420, "lowpass", 0.07 * vol);
  }
}
