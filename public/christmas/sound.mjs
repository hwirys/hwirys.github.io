// A short original sequence of tuned bells and mechanical taps, synthesized locally.
export class Chimes {
  enabled = true;

  unlock() {
    if (!this.enabled) return;
    const Audio = window.AudioContext ?? window.webkitAudioContext;
    if (!Audio) {
      this.enabled = false;
      return;
    }
    try {
      if (!this.context) {
        this.context = new Audio();
        this.master = this.context.createGain();
        this.master.gain.value = 0.46;
        this.master.connect(this.context.destination);
      }
      if (this.context.state === 'suspended') this.context.resume().catch(() => {});
    } catch {
      this.enabled = false;
    }
  }

  toggle() {
    this.enabled = !this.enabled;
    if (this.enabled) this.unlock();
    if (this.master) this.master.gain.setTargetAtTime(this.enabled ? 0.46 : 0, this.context.currentTime, 0.01);
    if (this.enabled) this.bell(783.99, 0, 0.27);
  }

  tone(frequency, delay, duration, loudness, type = 'sine', end) {
    const ctx = this.context;
    if (!ctx || !this.enabled || document.hidden) return;
    const osc = ctx.createOscillator(),
      out = ctx.createGain();
    const t = ctx.currentTime + delay;
    osc.type = type;
    osc.frequency.setValueAtTime(frequency, t);
    if (end) osc.frequency.exponentialRampToValueAtTime(end, t + duration);
    out.gain.setValueAtTime(0.0001, t);
    out.gain.exponentialRampToValueAtTime(loudness, t + 0.006);
    out.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    osc.connect(out);
    out.connect(this.master);
    osc.start(t);
    osc.stop(t + duration + 0.01);
  }
  bell(note, delay, duration) {
    this.tone(note, delay, duration, 0.3);
    this.tone(note * 2.01, delay, duration * 0.6, 0.085);
    this.tone(note * 3.98, delay, duration * 0.21, 0.035);
  }
  pull() {
    this.tone(172, 0, 0.18, 0.4, 'triangle', 57);
    this.tone(410, 0.14, 0.13, 0.14, 'triangle', 228);
    this.bell(659.25, 0.21, 0.4);
  }
  impact({ speed, kind, x }) {
    if (!this.enabled || !this.context) return;
    const time = this.context.currentTime;
    if (time < (this.nextImpact ?? 0)) return;
    // A busy tray produces hundreds of contacts per second. Only accent
    // separated transients so they do not mask speech or the winning bell.
    this.nextImpact = time + 0.089;
    const volume = Math.min(0.115, speed / 6500);
    if (kind === 'bell') {
      this.tone([659.25, 783.99, 880, 987.77, 1174.66][Math.floor(x / 195)], 0, 0.28, volume * 0.78);
    } else if (kind === 'mill') {
      this.tone(490, 0, 0.11, volume * 0.76, 'triangle', 830);
    } else if (kind === 'pin') {
      this.tone(990 + x * 0.64, 0, 0.084, volume * 0.61);
    } else {
      const pitch = kind === 'ball' ? 394 : 261;
      this.tone(pitch + x * 0.13, 0, 0.061, volume, 'triangle', pitch * 0.48);
    }
  }
  checkpoint(n) {
    const chord = [392, 493.88, 587.33, 659.25, 783.99, 987.77];
    this.tone(120 + n * 28, 0, 0.23, 0.21, 'triangle', 48);
    this.tone(chord[n] * 0.5, 0.01, 0.24, 0.08, 'triangle');
    this.bell(chord[n], 0.03, 0.38);
    this.bell(chord[n + 1], 0.15, 0.49);
    if (n === 4) this.bell(1567.98, 0.29, 0.54);
  }
  stop(team) {
    this.tone(192, 0, 0.14, 0.28, 'triangle', 66);
    const note = [523.25, 659.25, 783.99][team - 1];
    this.bell(note, 0.04, 0.66);
    this.bell(note * 1.5, 0.153, 0.54);
  }
  signal(n) {
    this.tone(166, 0, 0.22, 0.27, 'sine', 48);
    this.tone(n === 3 ? 1174.66 : 587.33, 0, n === 3 ? 0.41 : 0.162, 0.24);
    if (n === 3) {
      this.tone(69, 0, 0.28, 0.18, 'triangle', 260);
      this.bell(1567.98, 0.05, 0.3);
    }
  }
  finale() {
    [523.25, 659.25, 783.99, 1174.66, 1046.5].forEach((note, i) => this.bell(note, i * 0.129, i === 4 ? 1.45 : 0.59));
    this.tone(261.63, 0.5, 1.35, 0.27, 'triangle');
    this.tone(392.0, 0.5, 1.25, 0.18);
  }
}
