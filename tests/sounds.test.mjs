// Regression checks for the display's audio on iOS Safari, covering both sound
// engines:
//
//   1. Web Audio (the synthesized chime + UI tick) must resume from ANY
//      non-running state. An iOS audio-route change — starting AirPlay to an
//      Apple TV — or a screen lock can leave the AudioContext in the iOS-specific
//      "interrupted" state, which the old `=== "suspended"` check never resumed,
//      leaving every later sound silently dead.
//   2. The recorded sounds (theme, buzzer, dinger) play through HTML5 <audio>
//      elements, which ride the system audio route and survive that interruption.
//      They must be created and unlocked in the Enable-sound gesture and played
//      from the top on demand, degrading to a silent no-op when audio is absent.
//
// The browser audio APIs are stubbed; no real sound is produced.
let failures = 0;
const check = (label, cond) => {
  if (!cond) { failures++; console.log(`FAIL  ${label}`); }
};

const tick = () => new Promise((r) => setTimeout(r, 0)); // let promise callbacks run

// ---- Engine 1: Web Audio ----
const waInstances = [];
class FakeAudioContext {
  constructor() {
    this.state = globalThis.__waStartState ?? "running";
    this.resumeCount = 0;
    this.currentTime = 0;
    this.destination = {};
    this._listeners = {};
    waInstances.push(this);
  }
  addEventListener(type, fn) { (this._listeners[type] ??= []).push(fn); }
  emit(type) { for (const fn of this._listeners[type] ?? []) fn(); }
  resume() { this.resumeCount++; this.state = "running"; return Promise.resolve(); }
  createOscillator() {
    return {
      type: "",
      frequency: { value: 0, setValueAtTime() {}, exponentialRampToValueAtTime() {} },
      connect(node) { return node; },
      start() {}, stop() {},
    };
  }
  createGain() {
    return {
      gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} },
      connect(node) { return node; },
    };
  }
}

// The bug: a context left "interrupted" by an AirPlay route change. A sound must
// resume it. (A fresh module instance per scenario, via the import query, keeps
// the module-level context cache clean.)
globalThis.window = { AudioContext: FakeAudioContext };
globalThis.__waStartState = "interrupted";
const s1 = await import("../js/sounds.js?wa-interrupted");
s1.revealSound();
check("interrupted Web Audio context is resumed by a sound", waInstances[0].resumeCount === 1);
check("interrupted Web Audio context is running after the resume", waInstances[0].state === "running");

// A later suspension is resumed too, a running context is left alone, and
// statechange retries the resume on its own.
waInstances[0].state = "suspended";
s1.uiBlip();
check("suspended Web Audio context is resumed by a sound", waInstances[0].resumeCount === 2);
s1.uiBlip();
check("running Web Audio context is not resumed again", waInstances[0].resumeCount === 2);
waInstances[0].state = "interrupted";
waInstances[0].emit("statechange");
check("statechange resumes an interrupted context on its own",
  waInstances[0].resumeCount === 3 && waInstances[0].state === "running");

// ---- Engine 2: HTML5 <audio> ----
const audioInstances = [];
class FakeAudio {
  constructor() {
    this.src = "";
    this.preload = "";
    this.muted = false;
    this.paused = true;
    this.currentTime = 0;
    this.playCount = 0;
    this.pauseCount = 0;
    this.loadCount = 0;
    this.__rejectPlay = false;
    audioInstances.push(this);
  }
  load() { this.loadCount++; }
  play() {
    this.playCount++;
    if (this.__rejectPlay) return Promise.reject(new Error("blocked"));
    this.paused = false;
    return Promise.resolve();
  }
  pause() { this.pauseCount++; this.paused = true; }
}

// The recorded sounds are created, unlocked, and played from the top. These must
// not touch Web Audio at all.
globalThis.window = {}; // no AudioContext
globalThis.Audio = FakeAudio;
const s2 = await import("../js/sounds.js?html5");

s2.prepareBuzzer();
s2.prepareDinger();
s2.prepareTheme();
check("prepare created one audio element per recorded sound", audioInstances.length === 3);
const [buzzer, dinger, theme] = audioInstances;
check("buzzer element points at its mp3, preloads, and loads",
  buzzer.src === "assets/Family_Feud_Buzzer.mp3" && buzzer.preload === "auto" && buzzer.loadCount === 1);
check("dinger element points at its mp3", dinger.src === "assets/correct_dinger.mp3");
check("theme element points at its mp3", theme.src === "assets/Family_Feud_Theme.mp3");
check("each element was unlocked with a muted play inside the gesture",
  [buzzer, dinger, theme].every((el) => el.playCount === 1 && el.muted === true));

// The unlock's silent start is rewound and unmuted once it resolves (no real play
// has happened yet).
await tick();
check("unlock rewound and unmuted the elements after the silent start",
  [buzzer, dinger, theme].every((el) => el.paused === true && el.currentTime === 0 && el.muted === false));

// A real play restarts from the top, unmuted, and stops throwing once unlocked.
s2.playBuzzer();
s2.playDinger();
s2.playTheme();
check("play restarts each element from the top, unmuted",
  [buzzer, dinger, theme].every((el) => el.currentTime === 0 && el.muted === false && el.paused === false && el.playCount === 2));

// stopTheme pauses and rewinds the theme.
s2.stopTheme();
check("stopTheme pauses and rewinds the theme", theme.paused === true && theme.currentTime === 0);

// A play() that rejects (an interruption) is swallowed — no throw, no unhandled
// rejection.
buzzer.__rejectPlay = true;
s2.playBuzzer();
await tick();
check("a rejected play (an interruption) is swallowed", true);

// No HTML5 audio and no Web Audio: every sound stays a silent no-op.
globalThis.Audio = undefined;
const s3 = await import("../js/sounds.js?noaudio");
s3.prepareTheme();
s3.prepareBuzzer();
s3.prepareDinger();
s3.playTheme();
s3.playBuzzer();
s3.playDinger();
s3.stopTheme();
s3.revealSound();
s3.uiBlip();
check("missing audio is a silent no-op", true);

if (failures) {
  console.log(`\n${failures} FAILURES`);
  process.exit(1);
}
console.log("\nAll checks pass.");