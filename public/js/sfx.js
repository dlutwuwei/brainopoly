class Sound {
  constructor() {
    this.ctx = null;
    this.muted = localStorage.getItem('brainopoly_muted') === '1';
  }

  ensure() {
    if (this.muted) return null;
    if (!this.ctx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return null;
      this.ctx = new Ctx();
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
    return this.ctx;
  }

  tone(freq, duration = 0.16, type = 'sine', volume = 0.12, delay = 0) {
    const ctx = this.ensure();
    if (!ctx) return;
    const t0 = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(volume, t0 + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
    osc.connect(gain).connect(ctx.destination);
    osc.start(t0);
    osc.stop(t0 + duration + 0.03);
  }

  slide(from, to, duration = 0.22, volume = 0.1) {
    const ctx = this.ensure();
    if (!ctx) return;
    const t0 = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(from, t0);
    osc.frequency.exponentialRampToValueAtTime(to, t0 + duration);
    gain.gain.setValueAtTime(volume, t0);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
    osc.connect(gain).connect(ctx.destination);
    osc.start(t0);
    osc.stop(t0 + duration + 0.03);
  }

  click() {
    this.tone(520, 0.06, 'sine', 0.06);
  }

  correct() {
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => this.tone(f, 0.2, 'triangle', 0.11, i * 0.07));
  }

  wrong() {
    this.slide(330, 180, 0.3, 0.1);
    this.slide(240, 140, 0.35, 0.08);
  }

  move() {
    this.tone(660, 0.05, 'sine', 0.05);
    this.tone(880, 0.05, 'sine', 0.035, 0.04);
  }

  dice() {
    for (let i = 0; i < 6; i++) this.tone(900 + i * 120, 0.03, 'square', 0.03, i * 0.11);
    this.slide(320, 620, 0.18, 0.06);
  }

  coin() {
    this.tone(1318.5, 0.12, 'triangle', 0.09);
    this.tone(1760, 0.3, 'triangle', 0.07, 0.06);
  }

  event() {
    [659.25, 880, 1108.73].forEach((f, i) => this.tone(f, 0.22, 'sine', 0.09, i * 0.09));
  }

  win() {
    const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5];
    notes.forEach((f, i) => this.tone(f, 0.38, 'triangle', 0.11, i * 0.11));
    this.tone(1046.5, 0.8, 'sine', 0.08, 0.6);
  }

  lose() {
    [392, 349.23, 293.66].forEach((f, i) => this.tone(f, 0.32, 'triangle', 0.09, i * 0.14));
  }

  toggle() {
    this.muted = !this.muted;
    localStorage.setItem('brainopoly_muted', this.muted ? '1' : '0');
    if (!this.muted) this.click();
    return this.muted;
  }
}

export const sfx = new Sound();
