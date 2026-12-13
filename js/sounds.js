// Sound effects, created inside the click gesture that triggers them — this is
// the pattern Safari requires. An AudioContext created in page setup, or
// without a resume() from a gesture, silently produces nothing on Safari (and
// on iOS it stays suspended), so the context is lazily created here and
// resumed synchronously every call.
//
// The display's reveal chime plays through the Web Audio path. The theme, the
// buzzer and the correct-answer dinger are real files, fetched and decoded inside the Enable sound
// gesture and then played through the same context — exactly like the chime —
// so they play when the room's display toggles the theme or the host buzzes,
// no matter where the gesture happened. The master keeps only the UI tick.
//
// Each sound degrades to a silent no-op if the browser blocks or lacks audio.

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

// The Family Feud buzzer, played on the display (the room's screen). A real
// file fetched and decoded inside the Enable sound gesture, then played from
// the poll the moment the host buzzes — the same pattern as the theme.
let buzzerBuffer = null;

export function prepareBuzzer() {
  try {
    const c = audioCtx();
    if (!c) return;
    fetch("assets/Family_Feud_Buzzer.mp3")
      .then((r) => {
        if (!r.ok) throw new Error("buzzer unavailable");
        return r.arrayBuffer();
      })
      .then((buf) => c.decodeAudioData(buf))
      .then((decoded) => {
        buzzerBuffer = decoded;
      })
      .catch(() => {
        buzzerBuffer = null; // the buzzer stays silent; the game works regardless
      });
  } catch {
    // Audio unavailable — silent.
  }
}

export function playBuzzer() {
  try {
    const c = audioCtx();
    if (!c || !buzzerBuffer) return; // decode may still be in flight
    const source = c.createBufferSource();
    source.buffer = buzzerBuffer;
    source.connect(c.destination);
    source.start(); // plays from the top on every buzz
  } catch {
    // Audio unavailable — silent.
  }
}


// The correct-answer dinger, played on the display (the room's screen) the
// moment a card flips. A real file fetched and decoded inside the Enable
// sound gesture, then played from the poll — the same pattern as the buzzer.
let dingerBuffer = null;

export function prepareDinger() {
  try {
    const c = audioCtx();
    if (!c) return;
    fetch("assets/correct_dinger.mp3")
      .then((r) => {
        if (!r.ok) throw new Error("dinger unavailable");
        return r.arrayBuffer();
      })
      .then((buf) => c.decodeAudioData(buf))
      .then((decoded) => {
        dingerBuffer = decoded;
      })
      .catch(() => {
        dingerBuffer = null; // the dinger stays silent; the game works regardless
      });
  } catch {
    // Audio unavailable — silent.
  }
}

export function playDinger() {
  try {
    const c = audioCtx();
    if (!c || !dingerBuffer) return; // decode may still be in flight
    const source = c.createBufferSource();
    source.buffer = dingerBuffer;
    source.connect(c.destination);
    source.start(); // plays from the top on every reveal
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

// Resume the shared context (e.g. after the tab wakes from the background).
export function resumeAudio() {
  try {
    audioCtx();
  } catch {
    // Audio unavailable — silent.
  }
}

// The Family Feud theme, played on the display by the room. It is a real file
// served same-origin from this port. The file is fetched and decoded inside the
// Enable sound gesture (which also creates the context), so by the time the
// host flips the theme on from the master screen the buffer is ready and the
// play call — made from the poll — is synchronous, exactly like the chime.
let themeBuffer = null;
let themeSource = null;
let themePending = false;

export function prepareTheme() {
  try {
    const c = audioCtx();
    if (!c) return;
    fetch("assets/Family_Feud_Theme.mp3")
      .then((r) => {
        if (!r.ok) throw new Error("theme unavailable");
        return r.arrayBuffer();
      })
      .then((buf) => c.decodeAudioData(buf))
      .then((decoded) => {
        themeBuffer = decoded;
        if (themePending) {
          themePending = false;
          playTheme();
        }
      })
      .catch(() => {
        themeBuffer = null; // the theme stays silent; the game works regardless
      });
  } catch {
    // Audio unavailable — silent.
  }
}

export function playTheme() {
  try {
    stopTheme(); // restart from the top on every play
    if (!themeBuffer) {
      themePending = true; // not decoded yet — play as soon as it is
      return;
    }
    themePending = false;
    const c = audioCtx();
    if (!c) return;
    themeSource = c.createBufferSource();
    themeSource.buffer = themeBuffer;
    themeSource.connect(c.destination);
    themeSource.start();
  } catch {
    // Audio unavailable — silent.
  }
}

export function stopTheme() {
  try {
    if (themeSource) {
      themeSource.stop();
      themeSource = null;
    }
    themePending = false; // a stop cancels any deferred play
  } catch {
    // Audio unavailable — silent.
  }
}
