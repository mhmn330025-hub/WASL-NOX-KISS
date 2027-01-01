// Synthesized luxury sound FX for NOX KISS Spin the Bottle & gifts (no external audio assets required)

let sharedCtx: AudioContext | null = null;

function getAudioCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  try {
    const AudioCtor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtor) return null;
    if (!sharedCtx) sharedCtx = new AudioCtor();
    if (sharedCtx.state === 'suspended') {
      sharedCtx.resume().catch(() => {});
    }
    return sharedCtx;
  } catch {
    return null;
  }
}

function playTone(freq: number, startOffset: number, duration: number, type: OscillatorType = 'sine', peak = 0.04) {
  const ctx = getAudioCtx();
  if (!ctx) return;
  const now = ctx.currentTime + startOffset;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);
  gain.gain.setValueAtTime(0.0005, now);
  gain.gain.exponentialRampToValueAtTime(peak, now + 0.03);
  gain.gain.exponentialRampToValueAtTime(0.0005, now + duration);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + duration + 0.02);
}

export function playBottleSpinSound() {
  const notes = [330, 392, 493.88, 587.33, 659.25];
  notes.forEach((f, idx) => playTone(f, idx * 0.07, 0.12, 'triangle', 0.03));
}

export function playBottleStopSound() {
  playTone(587.33, 0, 0.14, 'sine', 0.045);
  playTone(783.99, 0.1, 0.25, 'sine', 0.05);
}

export function playVirtualKissSound() {
  playTone(523.25, 0, 0.16, 'sine', 0.05);
  playTone(659.25, 0.08, 0.18, 'sine', 0.05);
  playTone(783.99, 0.16, 0.22, 'sine', 0.055);
  playTone(1046.5, 0.24, 0.35, 'triangle', 0.05);
}

export function playPassSound() {
  playTone(392, 0, 0.12, 'sine', 0.03);
  playTone(311.13, 0.09, 0.18, 'sine', 0.025);
}

export function playGiftSound() {
  playTone(659.25, 0, 0.14, 'triangle', 0.045);
  playTone(880, 0.08, 0.16, 'triangle', 0.05);
  playTone(1174.66, 0.16, 0.26, 'sine', 0.05);
}

export function playPkStartSound() {
  playTone(392.0, 0, 0.12, 'sawtooth', 0.03);
  playTone(523.25, 0.09, 0.14, 'sawtooth', 0.035);
  playTone(659.25, 0.18, 0.22, 'triangle', 0.045);
  playTone(783.99, 0.26, 0.3, 'triangle', 0.05);
}

export function playPkVictorySound() {
  playTone(523.25, 0, 0.14, 'triangle', 0.045);
  playTone(659.25, 0.1, 0.14, 'triangle', 0.045);
  playTone(783.99, 0.2, 0.18, 'triangle', 0.05);
  playTone(1046.5, 0.32, 0.42, 'sine', 0.055);
}

export function playWheelTickSound() {
  playTone(880, 0, 0.035, 'triangle', 0.022);
}

export function playJackpotChime() {
  const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5];
  notes.forEach((f, idx) => playTone(f, idx * 0.075, 0.22, 'triangle', 0.05));
}

export function playDiceRollSound() {
  [220, 310, 260, 390, 280].forEach((f, idx) => playTone(f, idx * 0.06, 0.06, 'square', 0.018));
}

export function playTriviaCorrectSound() {
  playTone(587.33, 0, 0.11, 'sine', 0.04);
  playTone(880, 0.08, 0.22, 'triangle', 0.045);
}

export function playTriviaWrongSound() {
  playTone(260, 0, 0.12, 'sawtooth', 0.025);
  playTone(196, 0.1, 0.2, 'sawtooth', 0.02);
}

export function playQuestClaimSound() {
  playTone(659.25, 0, 0.12, 'sine', 0.04);
  playTone(987.77, 0.09, 0.16, 'triangle', 0.045);
  playTone(1318.5, 0.18, 0.28, 'sine', 0.05);
}
