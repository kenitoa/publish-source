/** Original synthesized music and feedback. Starts only from a player gesture. */
export class GameAudio {
  private context: AudioContext | null = null;
  private master: GainNode | null = null;
  private music: GainNode | null = null;
  private effects: GainNode | null = null;
  private musicTimer: ReturnType<typeof setInterval> | null = null;
  private phrase = 0;
  private muted = true;
  private volume = 0.4;
  private musicVolume = 1;
  private effectsVolume = 1;
  private stage = 1;
  get state(): 'muted' | 'ready' | 'blocked' | 'idle' { return this.muted ? 'muted' : this.context?.state === 'running' ? 'ready' : this.context ? 'blocked' : 'idle'; }
  configure(muted: boolean, volume: number, musicVolume = 1, effectsVolume = 1, stage = 1): void {
    this.muted = muted; this.volume = Math.max(0, Math.min(1, volume));
    this.musicVolume = Math.max(0, Math.min(1, musicVolume)); this.effectsVolume = Math.max(0, Math.min(1, effectsVolume)); this.stage = stage;
    if (this.context) {
      this.master?.gain.setTargetAtTime(muted ? 0 : this.volume * .15, this.context.currentTime, .025);
      this.music?.gain.setTargetAtTime(this.musicVolume, this.context.currentTime, .025);
      this.effects?.gain.setTargetAtTime(this.effectsVolume, this.context.currentTime, .025);
    }
    if (muted && this.musicTimer) { clearInterval(this.musicTimer); this.musicTimer = null; }
  }
  async unlock(): Promise<void> {
    if (this.muted) return;
    this.context ??= new AudioContext();
    if (!this.master) {
      this.master = this.context.createGain(); this.master.gain.value = this.volume * .15; this.master.connect(this.context.destination);
      this.music = this.context.createGain(); this.music.gain.value = this.musicVolume; this.music.connect(this.master);
      this.effects = this.context.createGain(); this.effects.gain.value = this.effectsVolume; this.effects.connect(this.master);
    }
    if (this.context.state !== 'running') await this.context.resume();
    if (this.context.state !== 'running') throw new Error('AUDIO_GESTURE_REQUIRED');
    if (!this.musicTimer) { this.playPhrase(); this.musicTimer = setInterval(() => this.playPhrase(), 12000); }
  }
  private tone(frequency: number, time: number, duration: number, gain: number, channel: 'music' | 'effects', type: OscillatorType = 'sine'): void {
    const target = channel === 'music' ? this.music : this.effects;
    if (!this.context || !target || this.muted) return;
    const oscillator = this.context.createOscillator(); const amplitude = this.context.createGain();
    oscillator.type = type; oscillator.frequency.value = frequency;
    amplitude.gain.setValueAtTime(0, time); amplitude.gain.linearRampToValueAtTime(gain, time + .025); amplitude.gain.exponentialRampToValueAtTime(.0001, time + duration);
    oscillator.connect(amplitude); amplitude.connect(target); oscillator.start(time); oscillator.stop(time + duration + .05);
    oscillator.onended = () => { oscillator.disconnect(); amplitude.disconnect(); };
  }
  private playPhrase(): void {
    if (!this.context || this.muted || document.hidden || this.musicVolume === 0) return;
    const phrases = [[261.63, 329.63, 392, 329.63, 293.66, 261.63], [220, 261.63, 329.63, 293.66, 261.63, 220], [196, 246.94, 293.66, 392, 329.63, 293.66], [174.61, 220, 261.63, 329.63, 293.66, 220], [293.66, 349.23, 440, 392, 349.23, 293.66], [246.94, 293.66, 369.99, 329.63, 293.66, 246.94]];
    const notes = phrases[(this.phrase + this.stage - 1) % phrases.length]; this.phrase += 1;
    notes?.forEach((frequency, index) => this.tone(frequency, this.context!.currentTime + index * 1.5, 2.2, .16, 'music'));
    if (this.phrase % 3 === 0 && notes?.[0]) this.tone(notes[0] / 2, this.context.currentTime, 4, .09, 'music');
  }
  feedback(kind: 'success' | 'complete' | 'error' | 'milestone' | 'staff' | 'ending'): void {
    if (!this.context || this.muted || this.effectsVolume === 0) return;
    const patterns = { success: [392, 523.25], complete: [523.25, 659.25, 783.99], error: [164.81], milestone: [392, 493.88, 587.33, 783.99], staff: [329.63, 392, 523.25], ending: [261.63, 329.63, 392, 523.25, 659.25] };
    const now = this.context.currentTime;
    patterns[kind].forEach((frequency, index) => this.tone(frequency, now + index * .12, kind === 'ending' ? .7 : .35, .25, 'effects', 'triangle'));
  }
  dispose(): void { if (this.musicTimer) clearInterval(this.musicTimer); this.musicTimer = null; void this.context?.close(); }
}
