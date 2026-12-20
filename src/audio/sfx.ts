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

/** What exists once sound is unlocked: the context, the master bus, and a second of white noise. */
interface Unlocked {
  ctx: AudioContext;
  master: GainNode;
  noise: AudioBuffer;
}

/** Where one sound plays: the context, its own trim gain into the master bus, and the noise. */
interface Out {
  ctx: AudioContext;
  bus: AudioNode;
  noise: AudioBuffer;
}

export class Sfx {
  /** Null until a user gesture unlocks sound. */
  private audio: Unlocked | null = null;
  private hum: { gain: GainNode; osc: OscillatorNode[]; filter: BiquadFilterNode } | null = null;
  /** Crackling arcs, one voice each, placed in space. */
  private arcVoices: { panner: PannerNode; gain: GainNode; src: AudioBufferSourceNode }[] = [];
  private crackleBuffer: AudioBuffer | null = null;
  private _muted = false;

  /** The shared context and master bus, once unlocked. Music plays through the same bus. */
  get output(): { ctx: AudioContext; out: AudioNode } | null {
    return this.audio && { ctx: this.audio.ctx, out: this.audio.master };
  }

  get muted(): boolean {
    return this._muted;
  }

  set muted(m: boolean) {
    this._muted = m;
    if (this.audio) this.audio.master.gain.setTargetAtTime(m ? 0 : 0.5, this.audio.ctx.currentTime, 0.05);
  }

  /** Call from a user gesture (key or click). Creates or resumes the context. */
  unlock(): void {
    if (!this.audio) {
      const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return;
      const ctx = new Ctx();
      const master = ctx.createGain();
      master.gain.value = this._muted ? 0 : 0.5;
      // A limiter, so stacked sounds over the music never clip.
      const limiter = ctx.createDynamicsCompressor();
      limiter.threshold.value = -6;
      limiter.knee.value = 0;
      limiter.ratio.value = 20;
      limiter.attack.value = 0.002;
      limiter.release.value = 0.15;
      master.connect(limiter).connect(ctx.destination);
      const len = ctx.sampleRate;
      const noise = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = noise.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      this.audio = { ctx, master, noise };
      this.hum = createHum(this.audio);
    }
    if (this.audio.ctx.state === 'suspended') void this.audio.ctx.resume();
  }

  /** The beam's hum: 0 silent, up to 1 when lit. Call every frame. */
  setBeam(level: number): void {
    if (!this.audio || !this.hum) return;
    const t = this.audio.ctx.currentTime;
    this.hum.gain.gain.setTargetAtTime(0.12 * level, t, 0.15);
    this.hum.filter.frequency.setTargetAtTime(200 + 1400 * level, t, 0.15);
  }

  /** A sound's own output: a trim gain at its level (TRIM) into the master bus; null while silent. */
  private out(name: SfxName): Out | null {
    if (!this.audio || this._muted) return null;
    const { ctx, master, noise } = this.audio;
    const trim = ctx.createGain();
    trim.gain.value = 10 ** (TRIM[name] / 20);
    trim.connect(master);
    return { ctx, bus: trim, noise };
  }

  play(name: SfxName): void {
    const v = this.out(name);
    if (!v) return;
    const t = v.ctx.currentTime;
    switch (name) {
      case 'harvest':
        harvestSwoosh(v, t, 1, 0.6, 0.12);
        break;
      case 'snap':
        // A sharp crack, a zap falling away, and a low thump.
        noise(v, t, 0.09, 5000, 0.6, 2500);
        tone(v, 2400, t, 0.35, 'sawtooth', 0.12, 120);
        tone(v, 90, t, 0.3, 'sine', 0.3, 45);
        break;
      case 'swat':
        noise(v, t, 0.12, 3000, 0.3, 800);
        tone(v, 1200, t, 0.1, 'square', 0.1, 600);
        break;
      case 'place':
        tone(v, 220, t, 0.12, 'triangle', 0.3, 110);
        noise(v, t, 0.05, 1200, 0.15);
        break;
      case 'feed':
        tone(v, 330, t, 0.25, 'sine', 0.2, 660);
        break;
      case 'transfer':
        noise(v, t, 0.45, 300, 0.35, 4000);
        tone(v, 200, t, 0.4, 'sine', 0.2, 800);
        break;
      case 'scatter':
        tone(v, 900, t, 0.5, 'sawtooth', 0.15, 80);
        noise(v, t, 0.5, 4000, 0.2, 200);
        break;
      case 'fail':
        tone(v, 140, t, 0.14, 'square', 0.12);
        tone(v, 110, t + 0.1, 0.14, 'square', 0.12);
        break;
      case 'relay':
        [523, 659, 784].forEach((f, i) => tone(v, f, t + i * 0.06, 0.6, 'triangle', 0.14));
        break;
      case 'dark':
        [784, 622, 523, 392, 262].forEach((f, i) => tone(v, f, t + i * 0.16, 0.8, 'triangle', 0.14));
        noise(v, t, 1.5, 600, 0.15, 100);
        break;
      case 'win':
        [392, 523, 659, 784, 1047].forEach((f, i) => tone(v, f, t + i * 0.12, 0.5, 'square', 0.08));
        [523, 659, 784].forEach((f) => tone(v, f, t + 0.6, 1.4, 'triangle', 0.12));
        break;
      case 'lose':
        tone(v, 330, t, 1.6, 'sawtooth', 0.15, 55);
        noise(v, t, 1.2, 800, 0.15, 100);
        break;
      case 'drained':
        tone(v, 160, t, 0.18, 'sawtooth', 0.18, 90);
        break;
      case 'leeched':
        tone(v, 90, t, 0.12, 'sine', 0.35, 60);
        tone(v, 90, t + 0.16, 0.1, 'sine', 0.25, 60);
        break;
      case 'grew':
        tone(v, 262, t, 0.3, 'triangle', 0.12, 392);
        break;
      case 'click':
        tone(v, 1500, t, 0.03, 'square', 0.06);
        break;
    }
  }

  /**
   * Energy flowing in: a breathy swoosh rising as the motes are drawn in, and a soft bright
   * blip as each unit arrives. `flight` and `stagger` match the motes on screen.
   */
  harvest(units: number, flight: number, stagger: number): void {
    const v = this.out('harvest');
    if (v) harvestSwoosh(v, v.ctx.currentTime, units, flight, stagger);
  }

  /** Where the player hears from (the camera). Call every frame. */
  setListener(pos: { x: number; y: number; z: number }, forward: { x: number; y: number; z: number }): void {
    if (!this.audio) return;
    const l = this.audio.ctx.listener;
    const t = this.audio.ctx.currentTime;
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
    const audio = this.audio;
    if (!audio) return;
    while (this.arcVoices.length < arcs.length) this.arcVoices.push(this.createArcVoice(audio));
    const t = audio.ctx.currentTime;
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

  private createArcVoice({ ctx, master }: Unlocked) {
    this.crackleBuffer ??= crackle(ctx);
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
    src.connect(hp).connect(gain).connect(panner).connect(master);
    return { panner, gain, src };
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

/** Harvest: a swoosh rising as the motes fly in, and a chime per unit (see Sfx.harvest). */
function harvestSwoosh(v: Out, at: number, units: number, flight: number, stagger: number): void {
  const { ctx, bus, noise } = v;
  const dur = flight + stagger * (units - 1);
  const src = ctx.createBufferSource();
  src.buffer = noise;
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
  src.connect(filter).connect(gain).connect(bus);
  src.start(at);
  src.stop(at + dur + 0.1);
  // The chimes ring at once, one per unit in a quick run, so the harvest answers the click.
  for (let u = 0; u < units; u++) {
    const ring = at + 0.03 + u * stagger * 0.6;
    tone(v, 1320 + 90 * u, ring, 0.16, 'sine', 0.12, 1980 + 90 * u);
    tone(v, 2640 + 180 * u, ring, 0.08, 'triangle', 0.04);
  }
}

/** A tone at `freq`, sliding to `slideTo`, `dur` seconds long from `at`. */
function tone({ ctx, bus }: Out, freq: number, at: number, dur: number, type: OscillatorType, vol: number, slideTo?: number): void {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, at);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, at + dur);
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.exponentialRampToValueAtTime(vol, at + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  osc.connect(gain).connect(bus);
  osc.start(at);
  osc.stop(at + dur + 0.02);
}

/** Band-passed noise around `freq`, sweeping to `sweepTo`, `dur` seconds long from `at`. */
function noise({ ctx, bus, noise: buffer }: Out, at: number, dur: number, freq: number, vol: number, sweepTo?: number): void {
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.Q.value = 1.2;
  filter.frequency.setValueAtTime(freq, at);
  if (sweepTo) filter.frequency.exponentialRampToValueAtTime(sweepTo, at + dur);
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(vol, at);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  src.connect(filter).connect(gain).connect(bus);
  src.start(at);
  src.stop(at + dur + 0.02);
}

/** The beam's hum: detuned saw waves through a low-pass, silent until setBeam. */
function createHum({ ctx, master }: Unlocked): { gain: GainNode; osc: OscillatorNode[]; filter: BiquadFilterNode } {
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
  filter.connect(gain).connect(master);
  return { gain, osc, filter };
}
