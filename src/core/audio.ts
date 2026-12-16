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
  hyperspace() { this.tone('sawtooth', 40, 600, 1.2, 0.15, 0.4); this.noise(1.5, 'bandpass', 200, 3000, 0.2, 1, 0.5); }
  engine(dur = 2) { this.noise(dur, 'lowpass', 300, 200, 0.12, 1, 0.5); }
  victory() { [523, 659, 784, 1046, 1318].forEach((f, i) => this.tone('triangle', f, f, 1.2, 0.07, 0.02, i * 0.18)); }
  bossIntro() { this.tone('sawtooth', 55, 52, 2.2, 0.12, 0.3); this.tone('sawtooth', 82, 78, 2.2, 0.08, 0.3); }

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
