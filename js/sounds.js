// Sound effects. Two engines, each where it is strongest — especially on the
// iPhone-as-display setup AirPlay-mirrored to an Apple TV:
//
//   - The synthesized chime and UI tick play through Web Audio, created and
//     resumed inside the tap that triggers them (the pattern Safari requires),
//     and resumed from any non-running state so an iOS audio interruption does
//     not leave them permanently silent.
//   - The three recorded files — the theme, the buzzer, the correct-answer
//     dinger — play through HTML5 <audio> elements. An audio-route change
//     (starting AirPlay to the TV) or a screen lock interrupts the Web Audio
//     context, and reviving it can need a fresh tap the read-only display never
//     gets; a media element follows the system audio route on its own and keeps
//     working across the interruption. Each element is unlocked once, inside the
//     Enable sound gesture, and the poll can then play it any time without a
//     gesture.
//
// Every sound degrades to a silent no-op if the browser blocks or lacks audio.

let ctx = null;

function resumeCtx() {
  try {
    // resume() rejects on a closed context — swallow it so a dead context
    // never turns into an unhandled rejection.
    const p = ctx.resume();
    if (p && typeof p.catch === "function") p.catch(() => {});
  } catch {
    // Still not running — the next call tries again.
  }
}

// Resume from any non-running state, not just "suspended": on iOS Safari an
// audio route change — starting AirPlay to an Apple TV, a Bluetooth speaker —
// or a screen lock can leave the context in the iOS-specific "interrupted"
// state, which the old `=== "suspended"` check never resumed, so every sound
// after the route change was silently dead. The statechange listener retries
// the resume the moment iOS takes the context down, so it is running again
// before the next sound asks for it.
function audioCtx() {
  try {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
      if (typeof ctx.addEventListener === "function") {
        ctx.addEventListener("statechange", () => {
          if (ctx && ctx.state !== "running") resumeCtx();
        });
      }
    }
    if (ctx.state !== "running") resumeCtx();
    return ctx;
  } catch {
    return null; // audio unavailable — the action works silently
  }
}

// ---- Recorded sounds: HTML5 <audio> elements ----
//
// iOS only lets media start from a user gesture. The Enable sound tap is that
// gesture: each element gets a muted play() there, which carries the activation
// and unlocks it, so the first real play (from the poll) is allowed without a
// gesture. A media element rides the system audio route, so it survives the
// AirPlay route change that stops the Web Audio context dead.

function makeSoundEl(src) {
  try {
    if (typeof Audio !== "function") return null;
    const el = new Audio();
    el.preload = "auto"; // buffer the file now, in the gesture, not at play time
    el.src = src;
    el.load();
    return el;
  } catch {
    return null; // no HTML5 audio — the sound stays silent
  }
}

function unlockEl(el) {
  if (!el) return;
  try {
    el.muted = true; // the unlock play is silent
    const p = el.play();
    if (p && typeof p.then === "function") {
      p.then(() => {
        // The gesture has unlocked this element. If nothing has played for real
        // yet, stop the silent start and rewind so the first real sound plays
        // clean from the top; a real play that already started is left alone.
        if (!el.__realPlayed) {
          try { el.pause(); el.currentTime = 0; } catch { /* not loadable yet */ }
        }
        el.muted = false;
      }, () => { el.muted = false; });
    } else {
      el.muted = false;
    }
  } catch {
    el.muted = false; // unlock blocked — the element may stay silent
  }
}

function playEl(el) {
  if (!el) return;
  try {
    el.__realPlayed = true;
    el.muted = false;
    try { el.currentTime = 0; } catch { /* not loadable yet — play from wherever */ }
    const p = el.play();
    if (p && typeof p.catch === "function") p.catch(() => {}); // interrupted — skip this sound
  } catch {
    // Audio unavailable — silent.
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

// The Family Feud buzzer, played on the display (the room's screen). An HTML5
// audio element unlocked in the Enable sound gesture, so it plays from the poll
// the moment the host buzzes and rides the AirPlay route to the TV.
let buzzerEl = null;

export function prepareBuzzer() {
  buzzerEl = buzzerEl || makeSoundEl("assets/Family_Feud_Buzzer.mp3");
  unlockEl(buzzerEl);
}

export function playBuzzer() {
  playEl(buzzerEl);
}

// The correct-answer dinger, played on the display (the room's screen) the
// moment a card flips — an HTML5 audio element, same as the buzzer.
let dingerEl = null;

export function prepareDinger() {
  dingerEl = dingerEl || makeSoundEl("assets/correct_dinger.mp3");
  unlockEl(dingerEl);
}

export function playDinger() {
  playEl(dingerEl);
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

// Resume the shared Web Audio context (e.g. after the tab wakes from the
// background). The HTML5 audio elements need no resume — they ride the system
// route and keep working across interruptions on their own.
export function resumeAudio() {
  try {
    audioCtx();
  } catch {
    // Audio unavailable — silent.
  }
}

// The Family Feud theme, played on the display by the room. An HTML5 audio
// element, buffered in the Enable sound gesture so it is ready the moment the
// host flips the theme on from the master screen.
let themeEl = null;

export function prepareTheme() {
  themeEl = themeEl || makeSoundEl("assets/Family_Feud_Theme.mp3");
  unlockEl(themeEl);
}

export function playTheme() {
  playEl(themeEl);
}

export function stopTheme() {
  try {
    if (themeEl) {
      themeEl.pause();
      themeEl.currentTime = 0;
    }
  } catch {
    // Audio unavailable — silent.
  }
}