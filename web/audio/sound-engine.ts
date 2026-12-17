const STORAGE_KEY = 'smw-sfx-muted';

class SoundEngine {
  private ctx: AudioContext | null = null;
  private muted: boolean;

  constructor() {
    try {
      this.muted =
        typeof window !== 'undefined' &&
        window.localStorage.getItem(STORAGE_KEY) === '1';
    } catch {
      this.muted = false;
    }
  }

  isMuted(): boolean {
    return this.muted;
  }

  setMuted(next: boolean): boolean {
    this.muted = next;
    try {
      if (typeof window !== 'undefined') {
        window.localStorage.setItem(STORAGE_KEY, next ? '1' : '0');
      }
    } catch {
      /* ignore storage errors */
    }
    return this.muted;
  }

  toggleMute(): boolean {
    return this.setMuted(!this.muted);
  }

  private ensureContext(): AudioContext | null {
    if (this.muted || typeof window === 'undefined') return null;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return null;
    if (!this.ctx) {
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private tone(
    freq: number,
    durationSec: number,
    options: {
      type?: OscillatorType;
      gain?: number;
      delaySec?: number;
      slideToFreq?: number;
    } = {},
  ): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const start = ctx.currentTime + (options.delaySec ?? 0);
    const osc = ctx.createOscillator();
    const amp = ctx.createGain();

    osc.type = options.type ?? 'sine';
    osc.frequency.setValueAtTime(freq, start);
    if (options.slideToFreq) {
      osc.frequency.exponentialRampToValueAtTime(
        options.slideToFreq,
        start + durationSec,
      );
    }

    const peak = options.gain ?? 0.08;
    amp.gain.setValueAtTime(0.0001, start);
    amp.gain.linearRampToValueAtTime(peak, start + 0.012);
    amp.gain.exponentialRampToValueAtTime(0.0001, start + durationSec);

    osc.connect(amp);
    amp.connect(ctx.destination);
    osc.start(start);
    osc.stop(start + durationSec + 0.02);
  }

  playDiceRoll(): void {
    [0, 0.055, 0.11, 0.17].forEach((delay, idx) => {
      this.tone(240 + idx * 65, 0.05, {
        type: 'triangle',
        gain: 0.07,
        delaySec: delay,
        slideToFreq: 180 + idx * 45,
      });
    });
  }

  playStepHop(stepIndex = 0): void {
    const scale = [523.25, 587.33, 659.25, 698.46, 783.99, 880];
    const freq = scale[stepIndex % scale.length];
    this.tone(freq, 0.09, {
      type: 'sine',
      gain: 0.07,
      slideToFreq: freq * 1.06,
    });
  }

  playStarGain(): void {
    [523.25, 659.25, 783.99, 1046.5].forEach((freq, i) => {
      this.tone(freq, 0.2, {
        type: 'triangle',
        gain: 0.09,
        delaySec: i * 0.07,
      });
    });
  }

  playCoinDelta(delta: number): void {
    if (delta >= 0) {
      this.tone(987.77, 0.09, { type: 'sine', gain: 0.065 });
      this.tone(1318.51, 0.16, { type: 'sine', gain: 0.07, delaySec: 0.07 });
    } else {
      this.tone(330, 0.12, {
        type: 'triangle',
        gain: 0.07,
        slideToFreq: 210,
      });
    }
  }

  playMarriage(): void {
    [523.25, 659.25, 783.99, 987.77].forEach((freq, i) => {
      this.tone(freq, 0.35, {
        type: 'sine',
        gain: 0.065,
        delaySec: i * 0.05,
      });
    });
  }

  playDramaAlert(): void {
    this.tone(392, 0.12, { type: 'sawtooth', gain: 0.045 });
    this.tone(587.33, 0.22, { type: 'triangle', gain: 0.08, delaySec: 0.09 });
  }

  playBubble(): void {
    this.tone(660, 0.065, {
      type: 'sine',
      gain: 0.04,
      slideToFreq: 880,
    });
  }

  playVictory(): void {
    const notes = [523.25, 659.25, 783.99, 1046.5, 1318.51];
    notes.forEach((freq, i) => {
      this.tone(freq, 0.28, {
        type: 'triangle',
        gain: 0.085,
        delaySec: i * 0.085,
      });
    });
  }
}

export const soundEngine = new SoundEngine();
