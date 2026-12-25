import type { PieceKind } from '../engine/types';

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

  // Per-pair rate limits (ms) to prevent audio clipping during heavy cluster breaks
  private readonly lastPairHitMs = new Map<string, number>();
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
   * Material-distinct collision synthesis for every pair of Carrom bodies:
   * white-white, black-black, black-white, striker-white, striker-black, queen sheen,
   * striker-rail, and coin-rail — velocity scaled with ±4% pitch jitter and >=25ms pair cooldown.
   */
  public playPairCollision(
    kindA: PieceKind,
    kindB: PieceKind | 'rail',
    speed: number,
  ): void {
    if (this.muted || !this.ctx || !this.compressor || !this.noiseBuffer) {
      return;
    }

    const pairKey = kindA < kindB ? `${kindA}:${kindB}` : `${kindB}:${kindA}`;
    const nowMs = performance.now();
    const prevMs = this.lastPairHitMs.get(pairKey) ?? 0;
    if (nowMs - prevMs < 25) {
      return;
    }
    this.lastPairHitMs.set(pairKey, nowMs);

    const isRail = kindB === 'rail';
    const hasStriker = kindA === 'striker' || kindB === 'striker';
    const hasQueen = kindA === 'queen' || kindB === 'queen';
    const hasWhite = kindA === 'white' || kindB === 'white';
    const hasBlack = kindA === 'black' || kindB === 'black';

    const ctx = this.ctx;
    const t = ctx.currentTime;
    const jitter = 0.96 + Math.random() * 0.08;
    const queenSheen = hasQueen ? 120 : 0;

    if (isRail) {
      const norm = Math.min(1, Math.max(0.08, speed / 850));
      const baseFreq = (hasStriker ? 275 : 395) * jitter;
      const decay = hasStriker ? 0.062 : 0.045;

      // Hollow hardwood frame knock
      const osc = ctx.createOscillator();
      const oscGain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(baseFreq, t);
      osc.frequency.exponentialRampToValueAtTime(baseFreq * 0.48, t + decay);
      oscGain.gain.setValueAtTime(0.001, t);
      oscGain.gain.linearRampToValueAtTime(norm * (hasStriker ? 0.48 : 0.34), t + 0.002);
      oscGain.gain.exponentialRampToValueAtTime(0.0008, t + decay + 0.01);
      osc.connect(oscGain);
      oscGain.connect(this.compressor);
      osc.start(t);
      osc.stop(t + decay + 0.016);

      // Frame snap overtone
      const noise = ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime((hasStriker ? 940 : 1220) * jitter + queenSheen, t);
      filter.Q.setValueAtTime(2.4, t);
      const noiseGain = ctx.createGain();
      noiseGain.gain.setValueAtTime(norm * (hasStriker ? 0.24 : 0.16), t);
      noiseGain.gain.exponentialRampToValueAtTime(0.001, t + 0.036);
      noise.connect(filter);
      filter.connect(noiseGain);
      noiseGain.connect(this.compressor);
      noise.start(t);
      noise.stop(t + 0.042);
      return;
    }

    const norm = Math.min(1, Math.max(0.08, speed / 950));
    let bodyFreq = 1500;
    let clickFreq = 2550;
    let decay = 0.028;
    let bodyGainPeak = 0.3;
    let clickGainPeak = 0.32;

    if (hasStriker && hasBlack) {
      // Punchy acrylic snap + tight low-mid charcoal thock
      bodyFreq = 1320;
      clickFreq = 2250;
      decay = 0.036;
      bodyGainPeak = 0.38;
      clickGainPeak = 0.4;
    } else if (hasStriker) {
      // Sharp acrylic snap + bright beechwood ring (striker-white / striker-queen)
      bodyFreq = 1900;
      clickFreq = 2420;
      decay = 0.038;
      bodyGainPeak = 0.34;
      clickGainPeak = 0.42;
    } else if (hasBlack && !hasWhite) {
      // Dense charcoal-on-charcoal knock
      bodyFreq = 1250;
      clickFreq = 2100;
      decay = 0.024;
      bodyGainPeak = 0.28;
      clickGainPeak = 0.28;
    } else if (hasWhite && !hasBlack) {
      // Bright hollow beechwood-on-beechwood knock
      bodyFreq = 1850;
      clickFreq = 2900;
      decay = 0.028;
      bodyGainPeak = 0.28;
      clickGainPeak = 0.32;
    } else {
      // Mixed black-white blended clack
      bodyFreq = 1500;
      clickFreq = 2550;
      decay = 0.026;
      bodyGainPeak = 0.29;
      clickGainPeak = 0.32;
    }

    const finalBody = (bodyFreq + queenSheen) * jitter;
    const finalClick = (clickFreq + queenSheen * 1.4) * jitter;

    // 1. Woody body ping
    const osc = ctx.createOscillator();
    const oscGain = ctx.createGain();
    osc.type = hasStriker ? 'triangle' : 'sine';
    osc.frequency.setValueAtTime(finalBody * (0.97 + norm * 0.14), t);
    osc.frequency.exponentialRampToValueAtTime(finalBody * 0.46, t + decay);
    oscGain.gain.setValueAtTime(0.001, t);
    oscGain.gain.linearRampToValueAtTime(norm * bodyGainPeak, t + 0.0015);
    oscGain.gain.exponentialRampToValueAtTime(0.0008, t + decay + 0.008);
    osc.connect(oscGain);
    oscGain.connect(this.compressor);
    osc.start(t);
    osc.stop(t + decay + 0.012);

    // 2. Dual bandpass-filtered transient click
    const noise = ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(finalClick, t);
    bp.Q.setValueAtTime(hasStriker ? 3.2 : 4.2, t);
    const noiseGain = ctx.createGain();
    noiseGain.gain.setValueAtTime(norm * clickGainPeak, t);
    noiseGain.gain.exponentialRampToValueAtTime(0.001, t + decay * 0.85);
    noise.connect(bp);
    bp.connect(noiseGain);
    noiseGain.connect(this.compressor);
    noise.start(t);
    noise.stop(t + decay + 0.006);
  }

  /**
   * Muted emerald-felt pocket drop thud (played immediately when any coin enters a pocket).
   */
  public playPocketThud(speed: number): void {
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

    const drop = ctx.createOscillator();
    const dropGain = ctx.createGain();
    drop.type = 'sine';
    drop.frequency.setValueAtTime(195, t);
    drop.frequency.exponentialRampToValueAtTime(92, t + 0.14);
    dropGain.gain.setValueAtTime(0.001, t);
    dropGain.gain.linearRampToValueAtTime(norm * 0.36, t + 0.006);
    dropGain.gain.exponentialRampToValueAtTime(0.0008, t + 0.16);
    drop.connect(dropGain);
    dropGain.connect(this.compressor);
    drop.start(t);
    drop.stop(t + 0.18);
  }

  private playTone(freq: number, startTime: number, duration: number, peak: number): void {
    if (!this.ctx || !this.compressor) {
      return;
    }
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, startTime);
    gain.gain.setValueAtTime(0.0008, startTime);
    gain.gain.linearRampToValueAtTime(peak, startTime + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0008, startTime + duration);
    osc.connect(gain);
    gain.connect(this.compressor);
    osc.start(startTime);
    osc.stop(startTime + duration + 0.02);
  }

  /** Warm ascending two-note marimba/brass confirmation chime (E5 → A5). */
  public playScoreChime(): void {
    if (this.muted || !this.ctx || !this.compressor) {
      return;
    }
    const t = this.ctx.currentTime;
    this.playTone(659.25, t, 0.18, 0.18); // E5
    this.playTone(880.0, t + 0.09, 0.28, 0.22); // A5
  }

  /** Rich three-note shimmer chime for pocketing the Queen (E5 → G#5 → B5). */
  public playQueenPocketChime(): void {
    if (this.muted || !this.ctx || !this.compressor) {
      return;
    }
    const t = this.ctx.currentTime;
    this.playTone(659.25, t, 0.2, 0.18); // E5
    this.playTone(830.61, t + 0.08, 0.24, 0.19); // G#5
    this.playTone(987.77, t + 0.16, 0.36, 0.22); // B5
  }

  /** Celebratory warm brass-wood chord swell for covering the Queen or winning. */
  public playQueenCoveredChord(): void {
    if (this.muted || !this.ctx || !this.compressor) {
      return;
    }
    const t = this.ctx.currentTime;
    this.playTone(659.25, t, 0.48, 0.14); // E5
    this.playTone(830.61, t + 0.03, 0.5, 0.14); // G#5
    this.playTone(987.77, t + 0.06, 0.54, 0.15); // B5
    this.playTone(1318.51, t + 0.1, 0.62, 0.13); // E6
  }

  /** Soft low descending tone (C4 → G3) for striker foul / scratch. */
  public playFoulSound(): void {
    if (this.muted || !this.ctx || !this.compressor) {
      return;
    }
    const t = this.ctx.currentTime;
    this.playTone(261.63, t, 0.16, 0.2); // C4
    this.playTone(196.0, t + 0.11, 0.24, 0.22); // G3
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

  /**
   * Crisp mechanical club-clock tick for the final 5 seconds of a turn.
   * 5s-3s: subtle single tick; 2s-1s: sharper double-urgency tick.
   */
  public playClockTick(secondsLeft: number): void {
    if (this.muted || !this.ctx || !this.compressor) {
      return;
    }
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const urgent = secondsLeft <= 2;

    const triggerTick = (startTime: number, freq: number, gainPeak: number) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, startTime);
      osc.frequency.exponentialRampToValueAtTime(freq * 0.52, startTime + 0.028);

      gain.gain.setValueAtTime(0.0008, startTime);
      gain.gain.linearRampToValueAtTime(gainPeak, startTime + 0.002);
      gain.gain.exponentialRampToValueAtTime(0.0008, startTime + 0.036);

      osc.connect(gain);
      gain.connect(this.compressor!);
      osc.start(startTime);
      osc.stop(startTime + 0.042);
    };

    if (urgent) {
      triggerTick(t, secondsLeft === 1 ? 1600 : 1480, 0.24);
      triggerTick(t + 0.065, secondsLeft === 1 ? 1320 : 1220, 0.14);
    } else {
      const freq = 1120 + (5 - secondsLeft) * 85;
      triggerTick(t, freq, 0.15);
    }
  }

  /**
   * Distinct muted wooden/brass chime-thud played when a player's shot timer expires.
   */
  public playTimeoutBuzzer(): void {
    if (this.muted || !this.ctx || !this.compressor) {
      return;
    }
    const ctx = this.ctx;
    const t = ctx.currentTime;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(220, t);
    osc.frequency.exponentialRampToValueAtTime(140, t + 0.18);

    gain.gain.setValueAtTime(0.001, t);
    gain.gain.linearRampToValueAtTime(0.32, t + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0008, t + 0.21);

    osc.connect(gain);
    gain.connect(this.compressor);
    osc.start(t);
    osc.stop(t + 0.23);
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
