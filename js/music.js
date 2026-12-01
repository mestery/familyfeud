// Background theme for the Family Feud game. Original, game-show-style
// fanfare: a bright lead (sawtooth through a low-pass filter, brass-like)
// over a warm bass (triangle), looping at ~100 BPM. Synthesized with the Web
// Audio API — no files, no network, no samples.
//
// The theme only starts from a user gesture (an action, a toggle). It is a
// background layer at low volume; the reveal chime and winner fanfare sit on
// top. stopTheme is called on transitions to the summary/game-over screens so
// the fanfare is the showpiece there.

const BPM = 100;
const BEAT_SEC = 60 / BPM;
const LOOP_BEATS = 16; // four 4-beat bars

// MIDI numbers. A4 = 69.
const NOTE = {
  G2: 43, A2: 45, C3: 48, F3: 53,
  D5: 74, E5: 76, F5: 77, G5: 79, A5: 81,
  C5: 72, C6: 84,
};

// [beat, midi, lengthBeats] — a four-bar fanfare.
const LEAD = [
  [0, NOTE.C5, 1], [1, NOTE.E5, 1], [2, NOTE.G5, 1], [3, NOTE.C6, 1],
  [4, NOTE.A5, 1], [5, NOTE.G5, 1], [6, NOTE.E5, 1], [7, NOTE.D5, 1],
  [8, NOTE.C5, 1], [9, NOTE.E5, 1], [10, NOTE.G5, 1], [11, NOTE.A5, 1],
  [12, NOTE.G5, 1], [13, NOTE.F5, 1], [14, NOTE.E5, 1], [15, NOTE.C5, 1],
];

// Warm root movement: C / G / C / F-G.
const BASS = [
  [0, NOTE.C3, 2], [2, NOTE.C3, 2],
  [4, NOTE.G2, 2], [6, NOTE.G2, 2],
  [8, NOTE.C3, 2], [10, NOTE.C3, 2],
  [12, NOTE.F3, 1], [13, NOTE.F3, 1], [14, NOTE.G2, 1], [15, NOTE.G2, 1],
];

const MASTER_GAIN = 0.4;

// midi → frequency
function freq(midi) {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

let ctx = null;
let master = null;
let timer = null;
let anchor = 0;
let cursor = 0; // in beats, absolute (loop position = cursor % LOOP_BEATS)

function ensureCtx() {
  if (ctx) return ctx;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  ctx = new AC();
  master = ctx.createGain();
  master.gain.value = MASTER_GAIN;
  master.connect(ctx.destination);
  return ctx;
}

function playLead(midi, t, dur) {
  const osc = ctx.createOscillator();
  osc.type = "sawtooth";
  osc.frequency.value = freq(midi);
  const filter = ctx.createBiquadFilter();
  filter.type = "lowpass";
  filter.frequency.value = 1600;
  filter.Q.value = 0.7;
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.exponentialRampToValueAtTime(0.11, t + 0.03);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(0.06, dur * 0.94));
  osc.connect(filter).connect(gain).connect(master);
  osc.start(t);
  osc.stop(t + dur + 0.1);
}

function playBass(midi, t, dur) {
  const osc = ctx.createOscillator();
  osc.type = "triangle";
  osc.frequency.value = freq(midi);
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.exponentialRampToValueAtTime(0.15, t + 0.03);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(0.1, dur * 0.94));
  osc.connect(gain).connect(master);
  osc.start(t);
  osc.stop(t + dur + 0.1);
}

function scheduleAhead() {
  if (!ctx || !timer) return;
  const ahead = ctx.currentTime + 0.5;
  while (anchor + cursor * BEAT_SEC < ahead) {
    const t = anchor + cursor * BEAT_SEC;
    const loopBeat = cursor % LOOP_BEATS;
    for (const [b, midi, dur] of LEAD) {
      if (b === loopBeat) playLead(midi, t, dur * BEAT_SEC);
    }
    for (const [b, midi, dur] of BASS) {
      if (b === loopBeat) playBass(midi, t, dur * BEAT_SEC);
    }
    cursor += 1;
  }
}

export function startTheme() {
  try {
    if (!ensureCtx()) return;
    if (ctx.state === "suspended") {
      try { ctx.resume(); } catch { /* will start on a later gesture */ }
    }
    if (timer) return; // already running
    anchor = ctx.currentTime + 0.15;
    cursor = 0;
    timer = setInterval(scheduleAhead, 60);
    scheduleAhead();
  } catch {
    // Audio unavailable — the game works silently.
  }
}

export function stopTheme() {
  if (timer) {
    clearInterval(timer);
    timer = null;
  }
  // The AudioContext stays open: it is also used to resume the theme on the
  // next gesture, and closing it mid-game causes stricter browser teardown.
}

export function themeRunning() {
  return Boolean(timer);
}
