// Sound effects for the host's device, synthesized with the Web Audio API.
// No files, no network. Everything is created and resumed inside the click
// gesture that triggers it — this is the pattern Safari requires. An
// AudioContext created in page setup, or without a resume() from a gesture,
// silently produces nothing on Safari (and on iOS it stays suspended), so the
// context is lazily created here and resumed synchronously every call.
//
// Callers (the master screen) invoke these synchronously inside the click
// handler, before any await. Each sound degrades to a silent no-op if the
// browser blocks or lacks audio.

let ctx = null;

function audioCtx() {
  try {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
    }
    if (ctx.state === "suspended") ctx.resume();
    return ctx;
  } catch {
    return null; // audio unavailable — the action works silently
  }
}

// A short chime for an answer being revealed: a warm pad plus a rising
// arpeggio, ending on a sparkle. Roughly 0.9s.
export function revealSound() {
  try {
    const c = audioCtx();
    if (!c) return;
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

    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
      const t = t0 + 0.06 + i * 0.1; // C5 E5 G5 C6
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
    // Audio unavailable — silent.
  }
}

// A harsh little buzz for the buzzer: a sawtooth thunk that falls and dies.
// Roughly 0.4s.
export function buzzerSound() {
  try {
    const c = audioCtx();
    if (!c) return;
    const t0 = c.currentTime + 0.02;

    const thunk = c.createOscillator();
    const thunkGain = c.createGain();
    const filter = c.createBiquadFilter();
    thunk.type = "sawtooth";
    thunk.frequency.setValueAtTime(196, t0); // G3
    thunk.frequency.linearRampToValueAtTime(110, t0 + 0.28);
    filter.type = "lowpass";
    filter.frequency.value = 950;
    thunkGain.gain.setValueAtTime(0.0001, t0);
    thunkGain.gain.exponentialRampToValueAtTime(0.42, t0 + 0.02);
    thunkGain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.34);
    thunk.connect(filter).connect(thunkGain).connect(c.destination);
    thunk.start(t0);
    thunk.stop(t0 + 0.4);

    // a low clunk underneath
    const clunk = c.createOscillator();
    const clunkGain = c.createGain();
    clunk.type = "square";
    clunk.frequency.setValueAtTime(70, t0);
    clunkGain.gain.setValueAtTime(0.0001, t0);
    clunkGain.gain.exponentialRampToValueAtTime(0.2, t0 + 0.01);
    clunkGain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.2);
    clunk.connect(clunkGain).connect(c.destination);
    clunk.start(t0);
    clunk.stop(t0 + 0.25);
  } catch {
    // Audio unavailable — silent.
  }
}

// A light tick for ordinary controls (start, next, new, play again).
// Roughly 0.15s.
export function uiBlip() {
  try {
    const c = audioCtx();
    if (!c) return;
    const t0 = c.currentTime + 0.015;
    const osc = c.createOscillator();
    const gain = c.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(660, t0);
    osc.frequency.exponentialRampToValueAtTime(880, t0 + 0.05);
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(0.16, t0 + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.13);
    osc.connect(gain).connect(c.destination);
    osc.start(t0);
    osc.stop(t0 + 0.15);
  } catch {
    // Audio unavailable — silent.
  }
}

// A short pluck — a quick, warm note that rises and dies.
function pluck(c, f, t, dur, level = 0.24) {
  const osc = c.createOscillator();
  const gain = c.createGain();
  osc.type = "triangle";
  osc.frequency.value = f;
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.exponentialRampToValueAtTime(level, t + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  osc.connect(gain).connect(c.destination);
  osc.start(t);
  osc.stop(t + dur + 0.1);
}

// A warm pad — a slowly-swelling note that holds and fades.
function padNote(c, f, t, dur, level = 0.11) {
  const osc = c.createOscillator();
  const gain = c.createGain();
  osc.type = "triangle";
  osc.frequency.value = f;
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.exponentialRampToValueAtTime(level, t + 0.09);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  osc.connect(gain).connect(c.destination);
  osc.start(t);
  osc.stop(t + dur + 0.1);
}

// A rising fanfare — the Family Feud moment at the end. Original notes, not
// the copyrighted recording: short plucks climbing the scale into a bold
// major chord with a warm pad underneath, then a final sparkle. Roughly 2.4s.
export function playTheme() {
  try {
    const c = audioCtx();
    if (!c) return;
    const t0 = c.currentTime + 0.03;

    const plucks = [523.25, 659.25, 783.99, 1046.5, 1318.51]; // C5 E5 G5 C6 E6
    plucks.forEach((f, i) => pluck(c, f, t0 + i * 0.13, 0.26, 0.24));

    // final bold chord: C major (C4 E4 G4 C5) with a warm pad and sparkle
    const finalT = t0 + 0.68;
    [130.81, 261.63, 329.63, 523.25].forEach((f) => padNote(c, f, finalT, 1.7, 0.11));
    [1046.5, 1568].forEach((f, i) => pluck(c, f, finalT + 0.12 + i * 0.14, 0.55, 0.14));
  } catch {
    // Audio unavailable — silent.
  }
}
