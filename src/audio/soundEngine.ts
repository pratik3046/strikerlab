/**
 * Zero-latency procedural Web Audio API foley synthesizer for Carrom.
 * Uses pre-generated noise buffers and a master compressor so heavy rack breaks stay crisp.
 */
export class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private muted = false;

  // Per-category timestamps (ms) to prevent clipping during simultaneous rack impacts
  private lastCoinHitMs = 0;
  private lastRailHitMs = 0;
  private lastPocketMs = 0;

  public unlock(): void {
    if (this.ctx === null) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) {
        return;
      }
      const ctx = new AudioCtx();
      const compressor = ctx.createDynamicsCompressor();
      compressor.threshold.setValueAtTime(-14, ctx.currentTime);
      compressor.knee.setValueAtTime(18, ctx.currentTime);
      compressor.ratio.setValueAtTime(6, ctx.currentTime);
      compressor.attack.setValueAtTime(0.002, ctx.currentTime);
      compressor.release.setValueAtTime(0.12, ctx.currentTime);

      const masterGain = ctx.createGain();
      masterGain.gain.setValueAtTime(this.muted ? 0 : 0.82, ctx.currentTime);

      compressor.connect(masterGain);
      masterGain.connect(ctx.destination);

      this.ctx = ctx;
      this.compressor = compressor;
      this.masterGain = masterGain;
      this.noiseBuffer = this.createNoiseBuffer(ctx, 0.14);
    }

    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.ctx && this.masterGain) {
      const now = this.ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.82, now, 0.015);
    }
  }

  public toggleMute(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  public destroy(): void {
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
      this.masterGain = null;
      this.compressor = null;
      this.noiseBuffer = null;
    }
  }

  /**
   * Crisp wooden/acrylic coin collision clack scaled by impact velocity.
   */
  public playCoinHit(speed: number, isStrikerImpact: boolean): void {
    if (this.muted || !this.ctx || !this.compressor || !this.noiseBuffer) {
      return;
    }
    const nowMs = performance.now();
    if (nowMs - this.lastCoinHitMs < 14) {
      return;
    }
    this.lastCoinHitMs = nowMs;

    const norm = Math.min(1, Math.max(0.08, speed / 950));
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const pitchJitter = 0.94 + Math.random() * 0.12;

    // 1. Resonant woody body tap
    const osc = ctx.createOscillator();
    const oscGain = ctx.createGain();
    osc.type = isStrikerImpact ? 'triangle' : 'sine';
    const baseFreq = isStrikerImpact ? 640 * pitchJitter : 920 * pitchJitter;
    osc.frequency.setValueAtTime(baseFreq * (0.95 + norm * 0.25), t);
    osc.frequency.exponentialRampToValueAtTime(baseFreq * 0.42, t + 0.032);

    oscGain.gain.setValueAtTime(0.001, t);
    oscGain.gain.linearRampToValueAtTime(norm * (isStrikerImpact ? 0.42 : 0.28), t + 0.0015);
    oscGain.gain.exponentialRampToValueAtTime(0.0008, t + (isStrikerImpact ? 0.048 : 0.034));

    osc.connect(oscGain);
    oscGain.connect(this.compressor);
    osc.start(t);
    osc.stop(t + 0.055);

    // 2. High-frequency acrylic/hardwood transient click
    const noise = ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime((isStrikerImpact ? 2400 : 3200) * pitchJitter, t);
    filter.Q.setValueAtTime(isStrikerImpact ? 2.8 : 4.2, t);

    const noiseGain = ctx.createGain();
    noiseGain.gain.setValueAtTime(norm * 0.36, t);
    noiseGain.gain.exponentialRampToValueAtTime(0.001, t + 0.024);

    noise.connect(filter);
    filter.connect(noiseGain);
    noiseGain.connect(this.compressor);
    noise.start(t);
    noise.stop(t + 0.03);
  }

  /**
   * Warm hollow rosewood rail bounce thud.
   */
  public playRailHit(speed: number): void {
    if (this.muted || !this.ctx || !this.compressor || !this.noiseBuffer) {
      return;
    }
    const nowMs = performance.now();
    if (nowMs - this.lastRailHitMs < 24) {
      return;
    }
    this.lastRailHitMs = nowMs;

    const norm = Math.min(1, Math.max(0.08, speed / 850));
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const pitchJitter = 0.92 + Math.random() * 0.16;

    const osc = ctx.createOscillator();
    const oscGain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(215 * pitchJitter, t);
    osc.frequency.exponentialRampToValueAtTime(92 * pitchJitter, t + 0.075);

    oscGain.gain.setValueAtTime(0.001, t);
    oscGain.gain.linearRampToValueAtTime(norm * 0.52, t + 0.002);
    oscGain.gain.exponentialRampToValueAtTime(0.0008, t + 0.085);

    osc.connect(oscGain);
    oscGain.connect(this.compressor);
    osc.start(t);
    osc.stop(t + 0.095);

    const noise = ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(680 + norm * 900, t);

    const noiseGain = ctx.createGain();
    noiseGain.gain.setValueAtTime(norm * 0.22, t);
    noiseGain.gain.exponentialRampToValueAtTime(0.001, t + 0.045);

    noise.connect(filter);
    filter.connect(noiseGain);
    noiseGain.connect(this.compressor);
    noise.start(t);
    noise.stop(t + 0.055);
  }

  /**
   * Satisfying two-stage pocket drop (rim brush + netted hollow plop).
   */
  public playPocketDrop(speed: number): void {
    if (this.muted || !this.ctx || !this.compressor) {
      return;
    }
    const nowMs = performance.now();
    if (nowMs - this.lastPocketMs < 40) {
      return;
    }
    this.lastPocketMs = nowMs;

    const norm = Math.min(1, Math.max(0.28, speed / 700));
    const ctx = this.ctx;
    const t = ctx.currentTime;

    // Initial wooden rim tap
    const tap = ctx.createOscillator();
    const tapGain = ctx.createGain();
    tap.type = 'sine';
    tap.frequency.setValueAtTime(420, t);
    tap.frequency.exponentialRampToValueAtTime(190, t + 0.045);
    tapGain.gain.setValueAtTime(0.001, t);
    tapGain.gain.linearRampToValueAtTime(norm * 0.3, t + 0.003);
    tapGain.gain.exponentialRampToValueAtTime(0.001, t + 0.055);
    tap.connect(tapGain);
    tapGain.connect(this.compressor);
    tap.start(t);
    tap.stop(t + 0.06);

    // Delayed hollow pocket drop plop
    const dropT = t + 0.068;
    const drop = ctx.createOscillator();
    const dropGain = ctx.createGain();
    drop.type = 'sine';
    drop.frequency.setValueAtTime(240, dropT);
    drop.frequency.exponentialRampToValueAtTime(105, dropT + 0.14);
    dropGain.gain.setValueAtTime(0.001, dropT);
    dropGain.gain.linearRampToValueAtTime(norm * 0.38, dropT + 0.008);
    dropGain.gain.exponentialRampToValueAtTime(0.0008, dropT + 0.16);
    drop.connect(dropGain);
    dropGain.connect(this.compressor);
    drop.start(dropT);
    drop.stop(dropT + 0.18);
  }

  /**
   * Subtle crisp finger-flick release when launching the striker.
   */
  public playFlick(powerRatio: number): void {
    if (this.muted || !this.ctx || !this.compressor || !this.noiseBuffer) {
      return;
    }
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const norm = Math.min(1, Math.max(0.18, powerRatio));

    const noise = ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1500 + norm * 1600, t);
    filter.Q.setValueAtTime(1.8, t);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(norm * 0.2, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.042);

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(this.compressor);
    noise.start(t);
    noise.stop(t + 0.05);
  }

  private createNoiseBuffer(ctx: AudioContext, durationSec: number): AudioBuffer {
    const sampleCount = Math.floor(ctx.sampleRate * durationSec);
    const buffer = ctx.createBuffer(1, sampleCount, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < sampleCount; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }
}
