/**
 * Audio adapter. Browsers block audio until a user gesture, so the context is
 * created/resumed on the first pointer or key event (see unlockAudioOnGesture).
 * Alarms are synthesized, so there are no audio assets to load.
 */
let ctx: AudioContext | null = null;
let volume = 0.5;

export function setVolume(v: number) {
  volume = Math.min(1, Math.max(0, v));
}

export function unlockAudio(): void {
  try {
    ctx ??= new AudioContext();
    if (ctx.state === 'suspended') void ctx.resume();
  } catch {
    ctx = null;
  }
}

export function unlockAudioOnGesture(): () => void {
  const handler = () => unlockAudio();
  window.addEventListener('pointerdown', handler, { capture: true });
  window.addEventListener('keydown', handler, { capture: true });
  return () => {
    window.removeEventListener('pointerdown', handler, { capture: true });
    window.removeEventListener('keydown', handler, { capture: true });
  };
}

export function isAudioReady(): boolean {
  return !!ctx && ctx.state === 'running';
}

function beep(at: number, freq: number, dur: number, gain: number) {
  if (!ctx) return;
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.value = freq;
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), at + 0.015);
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  osc.connect(g).connect(ctx.destination);
  osc.start(at);
  osc.stop(at + dur + 0.02);
}

/** 'end' = timer finished (3 double-beeps), 'step' = phase change, 'soft' = gentle heads-up. */
export function playAlarm(kind: 'end' | 'step' | 'soft' = 'end'): void {
  if (!ctx || volume <= 0) return;
  if (ctx.state === 'suspended') void ctx.resume();
  const t = ctx.currentTime + 0.02;
  const v = volume * 0.6;
  if (kind === 'soft') {
    beep(t, 660, 0.25, v * 0.5);
  } else if (kind === 'step') {
    beep(t, 784, 0.18, v);
    beep(t + 0.22, 1046, 0.28, v);
  } else {
    for (let i = 0; i < 3; i++) {
      beep(t + i * 0.7, 880, 0.16, v);
      beep(t + i * 0.7 + 0.2, 880, 0.16, v);
    }
  }
}
