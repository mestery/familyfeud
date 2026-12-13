// Regression check for the display audio on iOS Safari: an audio route change
// (starting AirPlay to an Apple TV) or a screen lock can take the AudioContext
// out of "running" into the iOS-specific "interrupted" state, and the old
// `state === "suspended"` check never resumed it — every sound after that was
// silently dead. These stub the browser audio API and verify playback resumes
// the context from any non-running state, reacts to statechange, and leaves a
// running context alone.
let failures = 0;
const check = (label, cond) => {
  if (!cond) { failures++; console.log(`FAIL  ${label}`); }
};

const instances = [];
class FakeAudioContext {
  constructor() {
    this.state = globalThis.__audioStartState ?? "running";
    this.resumeCount = 0;
    this.currentTime = 0;
    this.destination = {};
    this._listeners = {};
    instances.push(this);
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

globalThis.window = { AudioContext: FakeAudioContext };

// Scenario 1 — the bug: a context left "interrupted" by an AirPlay route
// change. Playing a sound must resume it. (A fresh module instance per
// scenario, via the import query, so the module-level context cache is clean.)
globalThis.__audioStartState = "interrupted";
const s1 = await import("../js/sounds.js?interrupted");
s1.revealSound();
check("interrupted context is resumed by a sound", instances[0].resumeCount === 1);
check("interrupted context is running after the resume", instances[0].state === "running");

// Scenario 2 — the same module: a later suspension (screen lock) is resumed
// too, a running context is not resumed needlessly, and statechange retries
// the resume on its own.
instances[0].state = "suspended";
s1.uiBlip();
check("suspended context is resumed by a sound", instances[0].resumeCount === 2);
s1.uiBlip();
check("running context is not resumed again", instances[0].resumeCount === 2);
instances[0].state = "interrupted";
instances[0].emit("statechange");
check("statechange resumes an interrupted context on its own",
  instances[0].resumeCount === 3 && instances[0].state === "running");

// Scenario 3 — no AudioContext at all: sounds stay silent no-ops.
globalThis.window = {};
const s3 = await import("../js/sounds.js?noaudio");
s3.revealSound(); // must not throw
check("missing AudioContext is a silent no-op", true);

if (failures) {
  console.log(`\n${failures} FAILURES`);
  process.exit(1);
}
console.log("\nAll checks pass.");
