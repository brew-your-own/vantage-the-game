/**
 * Sound effects, synthesized with WebAudio at runtime: no audio files.
 * The AudioContext starts on the first user gesture (browsers require it).
 */
export type SfxName =
  | 'harvest'
  | 'swat'
  | 'place'
  | 'feed'
  | 'transfer'
  | 'scatter'
  | 'fail'
  | 'relay'
  | 'dark'
  | 'win'
  | 'lose'
  | 'drained'
  | 'leeched'
  | 'grew'
  | 'snap'
  | 'click';

/**
 * Level trim per sound, in dB, from measuring each one's short-term loudness on the bus:
 * gameplay cues all land about 8 dB above the music's loud moments, the big events (a
 * Relay, the lamp going out, win, lose) a little louder, the menu click well below.
 */
const TRIM: Record<SfxName, number> = {
  harvest: 6.5,
  swat: 7.5,
  place: 3,
  feed: 1.5,
  transfer: 0.5,
  scatter: 5,
  fail: 4,
  relay: 6.5,
  dark: 6.5,
  win: 2.5,
  lose: 7.5,
  drained: 7,
  leeched: 0,
  grew: 5.5,
  snap: 6,
  click: 3.5,
};

export class Sfx {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  /** Where the sound being played connects: a trim gain into the master bus. */
  private bus: AudioNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private hum: { gain: GainNode; osc: OscillatorNode[]; filter: BiquadFilterNode } | null = null;
  /** Crackling arcs, one voice each, placed in space. */
  private arcVoices: { panner: PannerNode; gain: GainNode; src: AudioBufferSourceNode }[] = [];
  private crackleBuffer: AudioBuffer | null = null;
  private _muted = false;

  /** The shared context and master bus, once unlocked. Music plays through the same bus. */
  get output(): { ctx: AudioContext; out: AudioNode } | null {
    return this.ctx && this.master ? { ctx: this.ctx, out: this.master } : null;
  }

  get muted(): boolean {
    return this._muted;
  }

  set muted(m: boolean) {
    this._muted = m;
    if (this.master && this.ctx) this.master.gain.setTargetAtTime(m ? 0 : 0.5, this.ctx.currentTime, 0.05);
  }

  /** Call from a user gesture (key or click). Creates or resumes the context. */
  unlock(): void {
    if (!this.ctx) {
      const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return;
      this.ctx = new Ctx();
      this.master = this.ctx.createGain();
      this.master.gain.value = this._muted ? 0 : 0.5;
      // A limiter, so stacked sounds over the music never clip.
      const limiter = this.ctx.createDynamicsCompressor();
      limiter.threshold.value = -6;
      limiter.knee.value = 0;
      limiter.ratio.value = 20;
      limiter.attack.value = 0.002;
      limiter.release.value = 0.15;
      this.master.connect(limiter).connect(this.ctx.destination);
      const len = this.ctx.sampleRate;
      this.noiseBuffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = this.noiseBuffer.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      this.createHum();
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
  }

  /** The beam's hum: 0 silent, up to 1 when lit. Call every frame. */
  setBeam(level: number): void {
    if (!this.ctx || !this.hum) return;
    const t = this.ctx.currentTime;
    this.hum.gain.gain.setTargetAtTime(0.12 * level, t, 0.15);
    this.hum.filter.frequency.setTargetAtTime(200 + 1400 * level, t, 0.15);
  }

  play(name: SfxName): void {
    if (!this.ctx || this._muted) return;
    const t = this.ctx.currentTime;
    const trim = this.ctx.createGain();
    trim.gain.value = 10 ** (TRIM[name] / 20);
    trim.connect(this.master!);
    this.bus = trim;
    switch (name) {
      case 'harvest':
        this.harvestSwoosh(t, 1, 0.6, 0.12);
        break;
      case 'snap':
        // A sharp crack, a zap falling away, and a low thump.
        this.noise(t, 0.09, 5000, 0.6, 2500);
        this.tone(2400, t, 0.35, 'sawtooth', 0.12, 120);
        this.tone(90, t, 0.3, 'sine', 0.3, 45);
        break;
      case 'swat':
        this.noise(t, 0.12, 3000, 0.3, 800);
        this.tone(1200, t, 0.1, 'square', 0.1, 600);
        break;
      case 'place':
        this.tone(220, t, 0.12, 'triangle', 0.3, 110);
        this.noise(t, 0.05, 1200, 0.15);
        break;
      case 'feed':
        this.tone(330, t, 0.25, 'sine', 0.2, 660);
        break;
      case 'transfer':
        this.noise(t, 0.45, 300, 0.35, 4000);
        this.tone(200, t, 0.4, 'sine', 0.2, 800);
        break;
      case 'scatter':
        this.tone(900, t, 0.5, 'sawtooth', 0.15, 80);
        this.noise(t, 0.5, 4000, 0.2, 200);
        break;
      case 'fail':
        this.tone(140, t, 0.14, 'square', 0.12);
        this.tone(110, t + 0.1, 0.14, 'square', 0.12);
        break;
      case 'relay':
        [523, 659, 784].forEach((f, i) => this.tone(f, t + i * 0.06, 0.6, 'triangle', 0.14));
        break;
      case 'dark':
        [784, 622, 523, 392, 262].forEach((f, i) => this.tone(f, t + i * 0.16, 0.8, 'triangle', 0.14));
        this.noise(t, 1.5, 600, 0.15, 100);
        break;
      case 'win':
        [392, 523, 659, 784, 1047].forEach((f, i) => this.tone(f, t + i * 0.12, 0.5, 'square', 0.08));
        [523, 659, 784].forEach((f) => this.tone(f, t + 0.6, 1.4, 'triangle', 0.12));
        break;
      case 'lose':
        this.tone(330, t, 1.6, 'sawtooth', 0.15, 55);
        this.noise(t, 1.2, 800, 0.15, 100);
        break;
      case 'drained':
        this.tone(160, t, 0.18, 'sawtooth', 0.18, 90);
        break;
      case 'leeched':
        this.tone(90, t, 0.12, 'sine', 0.35, 60);
        this.tone(90, t + 0.16, 0.1, 'sine', 0.25, 60);
        break;
      case 'grew':
        this.tone(262, t, 0.3, 'triangle', 0.12, 392);
        break;
      case 'click':
        this.tone(1500, t, 0.03, 'square', 0.06);
        break;
    }
  }

  /**
   * Energy flowing in: a breathy swoosh rising as the motes are drawn in, and a soft bright
   * blip as each unit arrives. `flight` and `stagger` match the motes on screen.
   */
  harvest(units: number, flight: number, stagger: number): void {
    if (!this.ctx || this._muted) return;
    const trim = this.ctx.createGain();
    trim.gain.value = 10 ** (TRIM.harvest / 20);
    trim.connect(this.master!);
    this.bus = trim;
    this.harvestSwoosh(this.ctx.currentTime, units, flight, stagger);
  }

  private harvestSwoosh(at: number, units: number, flight: number, stagger: number): void {
    const ctx = this.ctx!;
    const dur = flight + stagger * (units - 1);
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    // An octave lower than the first version (500 → 3800 Hz), and a little wider so it stays full.
    filter.Q.value = 1.8;
    filter.frequency.setValueAtTime(250, at);
    filter.frequency.exponentialRampToValueAtTime(1900, at + dur);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, at);
    // Swells as the motes speed up, then stops as they arrive.
    gain.gain.exponentialRampToValueAtTime(0.35, at + dur * 0.9);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + dur + 0.08);
    src.connect(filter).connect(gain).connect(this.bus!);
    src.start(at);
    src.stop(at + dur + 0.1);
    // The chimes ring at once, one per unit in a quick run, so the harvest answers the click.
    for (let u = 0; u < units; u++) {
      const ring = at + 0.03 + u * stagger * 0.6;
      this.tone(1320 + 90 * u, ring, 0.16, 'sine', 0.12, 1980 + 90 * u);
      this.tone(2640 + 180 * u, ring, 0.08, 'triangle', 0.04);
    }
  }

  /** Where the player hears from (the camera). Call every frame. */
  setListener(pos: { x: number; y: number; z: number }, forward: { x: number; y: number; z: number }): void {
    if (!this.ctx) return;
    const l = this.ctx.listener;
    const t = this.ctx.currentTime;
    if (l.positionX) {
      l.positionX.setTargetAtTime(pos.x, t, 0.02);
      l.positionY.setTargetAtTime(pos.y, t, 0.02);
      l.positionZ.setTargetAtTime(pos.z, t, 0.02);
      l.forwardX.setTargetAtTime(forward.x, t, 0.02);
      l.forwardY.setTargetAtTime(forward.y, t, 0.02);
      l.forwardZ.setTargetAtTime(forward.z, t, 0.02);
      l.upX.value = 0;
      l.upY.value = 1;
      l.upZ.value = 0;
    } else {
      l.setPosition(pos.x, pos.y, pos.z);
      l.setOrientation(forward.x, forward.y, forward.z, 0, 1, 0);
    }
  }

  /**
   * The Relays' arcs crackling, each heard from its nearest point (`level` 1 normal, more
   * while a drained Relay's energy runs along it, 0 silent). Call every frame.
   */
  setArcs(arcs: { pos: { x: number; y: number; z: number }; level: number }[]): void {
    if (!this.ctx) return;
    while (this.arcVoices.length < arcs.length) this.arcVoices.push(this.createArcVoice());
    const t = this.ctx.currentTime;
    this.arcVoices.forEach((v, i) => {
      const a = arcs[i];
      const level = a ? a.level : 0;
      if (a) {
        v.panner.positionX.setTargetAtTime(a.pos.x, t, 0.05);
        v.panner.positionY.setTargetAtTime(a.pos.y, t, 0.05);
        v.panner.positionZ.setTargetAtTime(a.pos.z, t, 0.05);
      }
      v.gain.gain.setTargetAtTime(0.5 * level, t, 0.08);
    });
  }

  private createArcVoice() {
    const ctx = this.ctx!;
    if (!this.crackleBuffer) this.crackleBuffer = crackle(ctx);
    const src = ctx.createBufferSource();
    src.buffer = this.crackleBuffer;
    src.loop = true;
    // Each voice starts at its own point in the loop, so arcs don't crackle in step.
    src.start(ctx.currentTime, Math.random() * this.crackleBuffer.duration);
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 1400;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    const panner = ctx.createPanner();
    panner.panningModel = 'equalpower';
    panner.distanceModel = 'inverse';
    panner.refDistance = 2;
    panner.rolloffFactor = 1.3;
    panner.maxDistance = 60;
    src.connect(hp).connect(gain).connect(panner).connect(this.master!);
    return { panner, gain, src };
  }

  private tone(freq: number, at: number, dur: number, type: OscillatorType, vol: number, slideTo?: number): void {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, at);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, at + dur);
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(vol, at + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    osc.connect(gain).connect(this.bus!);
    osc.start(at);
    osc.stop(at + dur + 0.02);
  }

  private noise(at: number, dur: number, freq: number, vol: number, sweepTo?: number): void {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 1.2;
    filter.frequency.setValueAtTime(freq, at);
    if (sweepTo) filter.frequency.exponentialRampToValueAtTime(sweepTo, at + dur);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(vol, at);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    src.connect(filter).connect(gain).connect(this.bus!);
    src.start(at);
    src.stop(at + dur + 0.02);
  }

  private createHum(): void {
    const ctx = this.ctx!;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 200;
    const osc = [55, 55.6, 110.4].map((f) => {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = f;
      o.connect(filter);
      o.start();
      return o;
    });
    filter.connect(gain).connect(this.master!);
    this.hum = { gain, osc, filter };
  }
}

/** Two seconds of electric crackle: sparse snaps, now and then a sputtering burst. */
function crackle(ctx: AudioContext): AudioBuffer {
  const len = ctx.sampleRate * 2;
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  let i = 0;
  while (i < len) {
    // A burst: several snaps close together; otherwise one, after a gap.
    const snaps = Math.random() < 0.15 ? 4 + Math.floor(Math.random() * 10) : 1;
    for (let k = 0; k < snaps && i < len; k++) {
      const amp = 0.3 + Math.random() * 0.7;
      const n = 20 + Math.floor(Math.random() * 220);
      for (let j = 0; j < n && i + j < len; j++) d[i + j] += (Math.random() * 2 - 1) * amp * Math.exp((-6 * j) / n);
      i += n + Math.floor(Math.random() * 600);
    }
    i += Math.floor(Math.random() * ctx.sampleRate * 0.06);
  }
  return buf;
}
