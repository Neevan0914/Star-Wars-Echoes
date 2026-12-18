/**
 * Fully synthesized Web Audio SFX — no audio files. Everything is kept subtle
 * and routed through a master compressor.
 */
class AudioEngine {
  ctx: AudioContext | null = null;
  private master!: GainNode;
  private noiseBuf!: AudioBuffer;
  private humOsc: OscillatorNode[] = [];
  private humGain!: GainNode;
  private humFilter!: BiquadFilterNode;
  private windGain: GainNode | null = null;
  volume = 0.7;

  init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const Ctx = window.AudioContext || (window as any).webkitAudioContext;
    this.ctx = new Ctx();
    const comp = this.ctx.createDynamicsCompressor();
    comp.threshold.value = -18; comp.ratio.value = 4;
    this.master = this.ctx.createGain();
    this.master.gain.value = this.volume;
    this.master.connect(comp); comp.connect(this.ctx.destination);
    const len = this.ctx.sampleRate * 2;
    this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;

    // Saber hum bed (gain driven each frame)
    this.humGain = this.ctx.createGain(); this.humGain.gain.value = 0;
    this.humFilter = this.ctx.createBiquadFilter(); this.humFilter.type = 'lowpass'; this.humFilter.frequency.value = 400; this.humFilter.Q.value = 3;
    for (const [f, type] of [[88, 'sawtooth'], [90.5, 'sawtooth'], [176, 'triangle']] as const) {
      const o = this.ctx.createOscillator(); o.type = type; o.frequency.value = f;
      o.connect(this.humFilter); o.start(); this.humOsc.push(o);
    }
    this.humFilter.connect(this.humGain); this.humGain.connect(this.master);
  }

  private get t() { return this.ctx!.currentTime; }

  private noise(dur: number, filterType: BiquadFilterType, f0: number, f1: number, gain: number, q = 1, attack = 0.005) {
    if (!this.ctx) return;
    const src = this.ctx.createBufferSource(); src.buffer = this.noiseBuf;
    src.playbackRate.value = 0.8 + Math.random() * 0.4;
    const flt = this.ctx.createBiquadFilter(); flt.type = filterType; flt.Q.value = q;
    flt.frequency.setValueAtTime(f0, this.t); flt.frequency.exponentialRampToValueAtTime(Math.max(20, f1), this.t + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, this.t);
    g.gain.exponentialRampToValueAtTime(gain, this.t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, this.t + dur);
    src.connect(flt); flt.connect(g); g.connect(this.master);
    src.start(this.t, Math.random()); src.stop(this.t + dur + 0.05);
  }

  private tone(type: OscillatorType, f0: number, f1: number, dur: number, gain: number, attack = 0.005, delay = 0) {
    if (!this.ctx) return;
    const o = this.ctx.createOscillator(); o.type = type;
    const t0 = this.t + delay;
    o.frequency.setValueAtTime(f0, t0); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t0 + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(gain, t0 + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g); g.connect(this.master);
    o.start(t0); o.stop(t0 + dur + 0.05);
  }

  setHum(level: number, swing: number) {
    if (!this.ctx) return;
    this.humGain.gain.setTargetAtTime(level * (0.05 + swing * 0.08), this.t, 0.05);
    this.humFilter.frequency.setTargetAtTime(300 + swing * 900, this.t, 0.05);
    const bend = 1 + swing * 0.12;
    this.humOsc.forEach((o, i) => o.frequency.setTargetAtTime([88, 90.5, 176][i] * bend, this.t, 0.06));
  }

  ignite() { this.noise(0.5, 'bandpass', 200, 1800, 0.12, 2, 0.02); this.tone('sawtooth', 60, 180, 0.45, 0.06, 0.03); }
  retract() { this.noise(0.4, 'bandpass', 1500, 150, 0.08, 2); this.tone('sawtooth', 180, 50, 0.35, 0.05); }
  swing(power = 1) { this.noise(0.28, 'bandpass', 300, 1400, 0.09 * power, 1.5, 0.06); this.tone('sawtooth', 110, 150, 0.25, 0.025 * power, 0.05); }
  clash() {
    this.noise(0.25, 'highpass', 3000, 1500, 0.22, 1);
    this.tone('square', 1200 + Math.random() * 300, 600, 0.18, 0.05);
    this.tone('sawtooth', 220, 80, 0.3, 0.08);
  }
  parry() { this.clash(); this.tone('sine', 1760, 1700, 0.6, 0.08, 0.002); this.tone('sine', 2640, 2600, 0.5, 0.04, 0.002); }
  hit() { this.noise(0.18, 'lowpass', 2400, 300, 0.25, 1); this.tone('sawtooth', 160, 60, 0.15, 0.08); }
  hurt() { this.noise(0.2, 'lowpass', 1200, 200, 0.25, 1); this.tone('triangle', 200, 90, 0.25, 0.1); }
  blaster() { this.tone('square', 1800, 220, 0.16, 0.05, 0.002); this.tone('sawtooth', 900, 120, 0.18, 0.04, 0.002); }
  deflect() { this.tone('square', 2400, 700, 0.12, 0.05, 0.002); this.noise(0.1, 'highpass', 4000, 2000, 0.1); }
  forcePush() { this.noise(0.7, 'lowpass', 1600, 120, 0.35, 1, 0.03); this.tone('sine', 120, 40, 0.6, 0.15, 0.02); }
  heal() { [523, 659, 784, 1046].forEach((f, i) => this.tone('sine', f, f * 1.01, 0.9, 0.04, 0.05, i * 0.08)); }
  dodge() { this.noise(0.3, 'bandpass', 500, 200, 0.12, 1, 0.02); }
  step() { this.noise(0.09, 'lowpass', 900, 200, 0.035, 1, 0.005); }
  dash() { this.noise(0.35, 'bandpass', 600, 2500, 0.15, 2, 0.02); }
  slam() { this.noise(0.8, 'lowpass', 900, 60, 0.45, 1, 0.01); this.tone('sine', 90, 30, 0.7, 0.25, 0.01); }
  lightning() { for (let i = 0; i < 4; i++) setTimeout(() => this.noise(0.12, 'bandpass', 3000 + Math.random() * 2000, 800, 0.12, 4), i * 60); }
  orb() { this.tone('sine', 300, 600, 0.4, 0.06, 0.05); this.noise(0.4, 'bandpass', 400, 900, 0.05, 6); }
  explode() { this.noise(0.6, 'lowpass', 1800, 80, 0.35, 1, 0.005); this.tone('sine', 80, 30, 0.5, 0.2); }
  levelUp() { [392, 523, 659, 784].forEach((f, i) => this.tone('triangle', f, f, 0.5, 0.07, 0.01, i * 0.09)); }
  checkpoint() { [659, 988].forEach((f, i) => this.tone('sine', f, f, 0.6, 0.06, 0.01, i * 0.12)); }
  pickup() { this.tone('sine', 880, 1320, 0.2, 0.06); }
  ui() { this.tone('sine', 660, 700, 0.08, 0.04); }
  uiConfirm() { this.tone('sine', 520, 780, 0.18, 0.06); }
  death() { this.tone('sawtooth', 220, 50, 1.4, 0.1, 0.02); this.noise(1.2, 'lowpass', 600, 60, 0.2, 1, 0.05); }
  roar() { this.tone('sawtooth', 70, 45, 1.4, 0.2, 0.1); this.noise(1.4, 'lowpass', 500, 80, 0.3, 2, 0.1); }
  /** Film-style hyperspace jump: rising motivator whine, a deep "thoom" on the jump, then a flanged rushing roar. */
  hyperspace() {
    if (!this.ctx) return;
    const ctx = this.ctx, t0 = this.t;
    // flanger bus (short modulated delay with feedback) for the metallic, phasing quality
    const bus = ctx.createGain(); bus.gain.value = 1;
    const dly = ctx.createDelay(0.05); dly.delayTime.value = 0.004;
    const fb = ctx.createGain(); fb.gain.value = 0.55;
    const lfo = ctx.createOscillator(); lfo.frequency.value = 0.35;
    const lfoG = ctx.createGain(); lfoG.gain.value = 0.0032;
    lfo.connect(lfoG); lfoG.connect(dly.delayTime);
    bus.connect(this.master); bus.connect(dly); dly.connect(fb); fb.connect(dly); dly.connect(this.master);
    lfo.start(t0); lfo.stop(t0 + 4.5);
    // 1) spool-up: detuned saws sweeping up through an opening low-pass
    const spool = 1.15;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 6;
    lp.frequency.setValueAtTime(180, t0); lp.frequency.exponentialRampToValueAtTime(3200, t0 + spool);
    const g1 = ctx.createGain();
    g1.gain.setValueAtTime(0.0001, t0); g1.gain.exponentialRampToValueAtTime(0.16, t0 + spool * 0.9); g1.gain.exponentialRampToValueAtTime(0.0001, t0 + spool + 0.25);
    for (const det of [1, 1.012, 0.5]) {
      const o = ctx.createOscillator(); o.type = 'sawtooth';
      o.frequency.setValueAtTime(55 * det, t0); o.frequency.exponentialRampToValueAtTime(520 * det, t0 + spool);
      o.connect(lp); o.start(t0); o.stop(t0 + spool + 0.3);
    }
    lp.connect(g1); g1.connect(bus);
    const air = ctx.createBufferSource(); air.buffer = this.noiseBuf;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 2.5;
    bp.frequency.setValueAtTime(300, t0); bp.frequency.exponentialRampToValueAtTime(5000, t0 + spool);
    const ga = ctx.createGain(); ga.gain.setValueAtTime(0.0001, t0); ga.gain.exponentialRampToValueAtTime(0.14, t0 + spool); ga.gain.exponentialRampToValueAtTime(0.0001, t0 + spool + 0.15);
    air.connect(bp); bp.connect(ga); ga.connect(bus); air.start(t0); air.stop(t0 + spool + 0.2);
    // 2) the jump: sub "thoom" + bright crack
    const tj = t0 + spool;
    const sub = ctx.createOscillator(); sub.type = 'sine';
    sub.frequency.setValueAtTime(110, tj); sub.frequency.exponentialRampToValueAtTime(28, tj + 0.9);
    const gs = ctx.createGain(); gs.gain.setValueAtTime(0.0001, tj); gs.gain.exponentialRampToValueAtTime(0.55, tj + 0.02); gs.gain.exponentialRampToValueAtTime(0.0001, tj + 1.0);
    sub.connect(gs); gs.connect(this.master); sub.start(tj); sub.stop(tj + 1.05);
    const crack = ctx.createBufferSource(); crack.buffer = this.noiseBuf;
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 1800;
    const gc = ctx.createGain(); gc.gain.setValueAtTime(0.0001, tj); gc.gain.exponentialRampToValueAtTime(0.3, tj + 0.01); gc.gain.exponentialRampToValueAtTime(0.0001, tj + 0.45);
    crack.connect(hp); hp.connect(gc); gc.connect(bus); crack.start(tj); crack.stop(tj + 0.5);
    // 3) tunnel roar: low-passed rush with a slowly breathing filter, fading out
    const roar = ctx.createBufferSource(); roar.buffer = this.noiseBuf; roar.loop = true;
    const rl = ctx.createBiquadFilter(); rl.type = 'lowpass'; rl.Q.value = 1.5;
    rl.frequency.setValueAtTime(2400, tj); rl.frequency.exponentialRampToValueAtTime(380, tj + 3);
    const gr = ctx.createGain(); gr.gain.setValueAtTime(0.0001, tj); gr.gain.exponentialRampToValueAtTime(0.22, tj + 0.08); gr.gain.exponentialRampToValueAtTime(0.0001, tj + 3.2);
    roar.connect(rl); rl.connect(gr); gr.connect(bus); roar.start(tj); roar.stop(tj + 3.3);
  }
  /** Dropping out of hyperspace: a descending whoosh into a soft thump. */
  hyperspaceExit() {
    if (!this.ctx) return;
    this.noise(0.9, 'bandpass', 4200, 160, 0.22, 2.5, 0.02);
    this.tone('sawtooth', 600, 60, 0.7, 0.07, 0.01);
    this.tone('sine', 90, 30, 0.7, 0.35, 0.01, 0.55);
  }
  /** Ships tearing out of a Nihil Path: harsher, detuned version of the exit. */
  pathJump() { this.noise(1.1, 'bandpass', 3000, 120, 0.3, 3, 0.02); this.tone('square', 420, 50, 0.9, 0.06, 0.01); this.tone('sine', 70, 25, 1.0, 0.4, 0.01, 0.4); }

  // ---- starfighter
  private engineNodes: { g: GainNode; f: BiquadFilterNode; o: OscillatorNode[] } | null = null;
  setEngine(level: number, throttle: number, boost: number) {
    if (!this.ctx) return;
    if (!this.engineNodes) {
      const g = this.ctx.createGain(); g.gain.value = 0;
      const f = this.ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 300; f.Q.value = 2;
      const o = [55, 82.5, 110.6].map((fr, i) => { const os = this.ctx!.createOscillator(); os.type = i === 2 ? 'square' : 'sawtooth'; os.frequency.value = fr; os.connect(f); os.start(); return os; });
      const n = this.ctx.createBufferSource(); n.buffer = this.noiseBuf; n.loop = true;
      const nf = this.ctx.createBiquadFilter(); nf.type = 'bandpass'; nf.frequency.value = 900; nf.Q.value = 0.8;
      const ng = this.ctx.createGain(); ng.gain.value = 0.25;
      n.connect(nf); nf.connect(ng); ng.connect(f); n.start();
      f.connect(g); g.connect(this.master);
      this.engineNodes = { g, f, o };
    }
    const e = this.engineNodes;
    e.g.gain.setTargetAtTime(level * (0.05 + throttle * 0.04 + boost * 0.05), this.t, 0.1);
    e.f.frequency.setTargetAtTime(220 + throttle * 400 + boost * 900, this.t, 0.1);
    e.o.forEach((o, i) => o.frequency.setTargetAtTime([55, 82.5, 110.6][i] * (1 + throttle * 0.25 + boost * 0.3), this.t, 0.15));
  }
  laser(enemy = false) {
    if (enemy) { this.tone('square', 900, 180, 0.14, 0.035, 0.002); return; }
    this.tone('sawtooth', 1500, 240, 0.13, 0.04, 0.002); this.tone('sine', 2400, 600, 0.1, 0.03, 0.002);
  }
  torpedo() { this.noise(0.8, 'bandpass', 400, 2000, 0.18, 2, 0.03); this.tone('sawtooth', 120, 300, 0.6, 0.06, 0.05); }
  lockBeep(locked: boolean) { this.tone('square', locked ? 1760 : 1320, locked ? 1760 : 1320, locked ? 0.25 : 0.05, 0.03, 0.002); }
  shieldHit() { this.tone('sine', 520, 260, 0.25, 0.08, 0.005); this.noise(0.15, 'highpass', 3000, 1500, 0.08); }
  hullHit() { this.noise(0.3, 'lowpass', 1500, 120, 0.3, 1); this.tone('square', 140, 60, 0.25, 0.06); }
  bigExplosion() { this.noise(2.2, 'lowpass', 1400, 40, 0.5, 1, 0.01); this.tone('sine', 60, 20, 2.0, 0.45, 0.01); this.noise(0.6, 'highpass', 2500, 800, 0.15, 1, 0.005); }
  alarm() { [0, 0.25].forEach((d) => this.tone('square', 880, 660, 0.2, 0.03, 0.01, d)); }
  // ---- ground additions
  gasHiss() { this.noise(1.2, 'highpass', 2500, 1200, 0.1, 1, 0.08); }
  grenadeThrow() { this.noise(0.25, 'bandpass', 600, 1400, 0.08, 1.5, 0.02); }
  screech() { this.tone('sawtooth', 900, 1500, 0.9, 0.09, 0.08); this.tone('sawtooth', 930, 1380, 0.9, 0.07, 0.08); this.noise(1.0, 'bandpass', 2500, 3500, 0.12, 6, 0.1); }
  growl() { this.tone('sawtooth', 70, 55, 1.0, 0.1, 0.1); this.noise(0.9, 'lowpass', 400, 120, 0.12, 3, 0.1); }
  blink() { this.tone('sine', 300, 2400, 0.25, 0.06, 0.01); this.noise(0.3, 'bandpass', 2000, 600, 0.1, 4, 0.01); }
  engine(dur = 2) { this.noise(dur, 'lowpass', 300, 200, 0.12, 1, 0.5); }
  victory() { [523, 659, 784, 1046, 1318].forEach((f, i) => this.tone('triangle', f, f, 1.2, 0.07, 0.02, i * 0.18)); }
  bossIntro() { this.tone('sawtooth', 55, 52, 2.2, 0.12, 0.3); this.tone('sawtooth', 82, 78, 2.2, 0.08, 0.3); }

  private rainGain: GainNode | null = null;
  /** Steady rainfall ambience. */
  rain(on: boolean) {
    if (!this.ctx) return;
    if (on && !this.rainGain) {
      const src = this.ctx.createBufferSource(); src.buffer = this.noiseBuf; src.loop = true;
      const hp = this.ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 1200;
      const lp = this.ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 6500;
      this.rainGain = this.ctx.createGain(); this.rainGain.gain.value = 0;
      this.rainGain.gain.setTargetAtTime(0.05, this.t, 1.2);
      src.connect(hp); hp.connect(lp); lp.connect(this.rainGain); this.rainGain.connect(this.master); src.start();
    } else if (!on && this.rainGain) {
      this.rainGain.gain.setTargetAtTime(0, this.t, 0.5);
      this.rainGain = null;
    }
  }

  /** Low desert wind ambience. */
  wind(on: boolean) {
    if (!this.ctx) return;
    if (on && !this.windGain) {
      const src = this.ctx.createBufferSource(); src.buffer = this.noiseBuf; src.loop = true;
      const f = this.ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 400; f.Q.value = 0.6;
      const lfo = this.ctx.createOscillator(); lfo.frequency.value = 0.08;
      const lfoG = this.ctx.createGain(); lfoG.gain.value = 180; lfo.connect(lfoG); lfoG.connect(f.frequency); lfo.start();
      this.windGain = this.ctx.createGain(); this.windGain.gain.value = 0;
      this.windGain.gain.setTargetAtTime(0.06, this.t, 1.5);
      src.connect(f); f.connect(this.windGain); this.windGain.connect(this.master); src.start();
    } else if (!on && this.windGain) {
      this.windGain.gain.setTargetAtTime(0, this.t, 0.5);
      this.windGain = null;
    }
  }
}

export const sfx = new AudioEngine();
