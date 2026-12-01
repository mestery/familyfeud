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

// The Family Feud theme, played on the display by the room. The file is a
// real audio asset served same-origin from this port — the host toggles it
// on and off from the master screen, so this module just starts and stops it.
// Safari allows the media to play once the display page itself has gotten a
// user gesture (the Enable sound button); without it play() is a silent no-op.
let themeAudio = null;

export function playTheme() {
  try {
    if (!themeAudio) {
      themeAudio = new Audio("assets/Family_Feud_Theme.mp3");
      themeAudio.preload = "auto";
    }
    if (!themeAudio.paused) return; // already playing — keep the groove going
    themeAudio.currentTime = 0;
    themeAudio.play().catch(() => {}); // Safari autoplay-block: silent
  } catch {
    // Audio unavailable — silent.
  }
}

export function stopTheme() {
  try {
    if (themeAudio) {
      themeAudio.pause();
      themeAudio.currentTime = 0;
    }
  } catch {
    // Audio unavailable — silent.
  }
}
