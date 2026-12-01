// Sound effects, synthesized with the Web Audio API. No files, no network.
// Both effects are played once per host action, never on page load.

function ctx() {
  if (!window.__audioCtx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    window.__audioCtx = new AC();
  }
  return window.__audioCtx;
}

// A short chime sting for revealing the clue: a rising arpeggio with a warm
// pad underneath, ending on a soft sparkle. Roughly 0.9s.
export function revealSound() {
  try {
    const c = ctx();
    if (c.state === "suspended") c.resume();
    const t0 = c.currentTime + 0.02;

    const pad = c.createOscillator();
    const padGain = c.createGain();
    pad.type = "triangle";
    pad.frequency.value = 130.81; // C3
    padGain.gain.setValueAtTime(0.0001, t0);
    padGain.gain.exponentialRampToValueAtTime(0.16, t0 + 0.06);
    padGain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.85);
    pad.connect(padGain).connect(c.destination);
    pad.start(t0);
    pad.stop(t0 + 0.9);

    const notes = [523.25, 659.25, 783.99, 1046.5]; // C5 E5 G5 C6
    notes.forEach((f, i) => {
      const t = t0 + 0.06 + i * 0.1;
      const osc = c.createOscillator();
      const gain = c.createGain();
      osc.type = "sine";
      osc.frequency.value = f;
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(0.28, t + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.34);
      osc.connect(gain).connect(c.destination);
      osc.start(t);
      osc.stop(t + 0.4);
    });
  } catch {
    // Audio unavailable — the reveal works silently.
  }
}

// A small trumpet-like fanfare for the round winner: rising triad, then a long
// low octave "ta-da". Roughly 1.6s.
export function winnerSound() {
  try {
    const c = ctx();
    if (c.state === "suspended") c.resume();
    const t0 = c.currentTime + 0.02;

    const brass = (f, t, dur, vol) => {
      const osc = c.createOscillator();
      const gain = c.createGain();
      osc.type = "sawtooth";
      osc.frequency.value = f;
      const filter = c.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.value = 1800;
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(vol, t + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      osc.connect(filter).connect(gain).connect(c.destination);
      osc.start(t);
      osc.stop(t + dur + 0.1);
    };

    brass(392.0, t0, 0.16, 0.22);      // G4
    brass(523.25, t0 + 0.14, 0.16, 0.22); // C5
    brass(659.25, t0 + 0.28, 0.16, 0.24); // E5
    brass(783.99, t0 + 0.42, 0.9, 0.26);  // G5, long
    brass(196.0, t0 + 0.42, 0.9, 0.2);    // G3, the "ta-da"
  } catch {
    // Audio unavailable — the winner banner works silently.
  }
}
