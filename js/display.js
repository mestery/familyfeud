// The display screen: the board for the room. It shows the current question
// at the top and the large board below it: the hidden answers for the current
// question (one card per slot), flipping over the moment they are revealed.
// It is read-only: the host drives it from the master screen.
//
// Two teams play: the left and right panels carry each team's cumulative
// total, updating live as scores are banked. The question stays hidden until
// the host pushes "Show question" on the master screen — the two teams ring
// in (external ringers) and try to answer first. Each buzzer press counts
// against the round's three buzzers and shows one on this screen.
//
// Sound: audio on any browser needs a click on that page itself, so the host
// taps "Enable sound" on the idle screen once — then the display plays the
// correct-answer dinger as each card flips, the buzzer when the room buzzes, and the
// Family Feud theme on demand: the host toggles it with a button on the master
// screen and the display follows. The theme and the buzzer are fetched and
// decoded in that same gesture, so both play from the poll exactly like the
// chime. The master keeps only the control ticks.
import { esc, poll, renderArch, boardMarkup } from "./common.js";
import { revealSound, playTheme, stopTheme, uiBlip, prepareTheme, playBuzzer, prepareBuzzer, prepareDinger, playDinger, resumeAudio } from "./sounds.js";

const app = document.getElementById("app");
const xFlash = document.getElementById("x-flash");
const soundToggle = document.getElementById("sound-toggle");
const stage = document.querySelector(".stage");
const snowOverlay = document.getElementById("snow-overlay");
const snowLayer = document.getElementById("snow-layer");
const sleighTrack = document.getElementById("sleigh-track");
const sleighBob = document.getElementById("sleigh-bob");

// Snowflakes are generated once at boot — negative delays spread the ones
// mid-fall so the snow is already falling on arrival, not just after it.
if (snowLayer) {
  const flakes = 84;
  const frag = document.createDocumentFragment();
  for (let i = 0; i < flakes; i++) {
    const f = document.createElement("span");
    const big = Math.random() < 0.16;
    f.className = big ? "flake flake-big" : "flake";
    f.style.setProperty("--left", `${(Math.random() * 100).toFixed(1)}%`);
    f.style.setProperty("--size", big
      ? `${(7 + Math.random() * 6).toFixed(1)}px`
      : `${(2.4 + Math.random() * 5.4).toFixed(1)}px`);
    f.style.setProperty("--duration", `${(6.5 + Math.random() * 8.5).toFixed(1)}s`);
    f.style.setProperty("--delay", `${(-Math.random() * 14).toFixed(1)}s`);
    f.style.setProperty("--sway", `${(Math.random() * 70 - 35).toFixed(0)}px`);
    frag.appendChild(f);
  }
  snowLayer.appendChild(frag);
}

// ---- Christmas scene ----
// One animation loop drives both Santa's sleigh (a slow back and forth, with
// a fresh random height and speed on each crossing) and a light wind that
// blows the snow curtain sideways. The loop only runs while the theme is on;
// stopping the theme hides the sleigh and freezes the snow back to still.
let sceneId = null;
let sleigh = null;
let wind = 0;
let windTarget = 0;
let windTargetAt = 0;

function rand(min, max) {
  return min + Math.random() * (max - min);
}

function startScene() {
  if (sceneId || !sleighTrack) return;
  const w = sleighTrack.offsetWidth || 240;
  sleigh = {
    x: -w - 40,
    y: rand(8, Math.min(160, Math.round(window.innerHeight * 0.16))),
    dir: 1,
    speed: rand(150, 240),
    last: performance.now(),
  };
  wind = 0;
  windTarget = rand(-60, 60);
  windTargetAt = performance.now();
  const loop = (now) => {
    sceneId = requestAnimationFrame(loop);
    const dt = Math.min(now - sleigh.last, 100); // clamp hitches
    sleigh.last = now;
    sleigh.x += sleigh.dir * sleigh.speed * (dt / 1000);
    const W = window.innerWidth;
    const S = sleighTrack.offsetWidth || 240;
    if (sleigh.dir === 1 && sleigh.x > W + 40) {
      sleigh.dir = -1;
      sleigh.y = rand(8, Math.min(160, Math.round(window.innerHeight * 0.16)));
      sleigh.speed = rand(150, 240);
    } else if (sleigh.dir === -1 && sleigh.x < -S - 40) {
      sleigh.dir = 1;
      sleigh.y = rand(8, Math.min(160, Math.round(window.innerHeight * 0.16)));
      sleigh.speed = rand(150, 240);
    }
    if (now - windTargetAt > 1600) {
      windTarget = rand(-60, 60);
      windTargetAt = now;
    }
    wind += (windTarget - wind) * Math.min(1, dt / 900);
    sleighTrack.style.transform = `translate3d(${sleigh.x.toFixed(1)}px, ${sleigh.y.toFixed(1)}px, 0)`;
    if (sleighBob) sleighBob.classList.toggle("is-reverse", sleigh.dir === -1);
    if (snowLayer) snowLayer.style.transform = `translate3d(${wind.toFixed(1)}px, 0, 0)`;
  };
  sceneId = requestAnimationFrame(loop);
}

function stopScene() {
  if (sceneId) cancelAnimationFrame(sceneId);
  sceneId = null;
  if (snowLayer) snowLayer.style.transform = "";
}

let lastSignature = "";
let seenReveals = new Set();
let flipKeys = new Set();
let lastPhase = null;
let audioReady = false;
let themePlaying = false;
let lastBuzzUntil = 0;

renderArch();
window.addEventListener("resize", () => renderArch());

// The host's one-time gesture on the room's screen unlocks its audio.
// pointerdown as well as click: iOS Safari reports a tap through either, and
// both land in the same gesture, so the context is created and resumed there.
function onSoundButtonTap(e) {
  if (!e.target.closest("#enable-sound, #sound-toggle")) return;
  enableSound();
}
document.addEventListener("pointerdown", onSoundButtonTap, { passive: true });
document.addEventListener("click", onSoundButtonTap);

// Any tap anywhere on the display retries the unlock: if iOS refused a
// gesture-less resume after an interruption (an AirPlay route change, a screen
// lock), this is the way the room gets the sound back without a reload.
document.addEventListener("pointerdown", () => {
  if (audioReady) resumeAudio();
}, { passive: true });

function enableSound() {
  if (audioReady) return;
  audioReady = true;
  uiBlip(); // unlock confirmation — creates and resumes the context in the gesture
  prepareTheme(); // fetch + decode the theme here, in the same gesture
  prepareBuzzer(); // same, for the buzzer
  prepareDinger(); // same, for the correct-answer dinger
  syncSoundPill();
  const big = document.getElementById("enable-sound");
  if (big) {
    big.textContent = "🔊 Sound on";
    big.setAttribute("aria-pressed", "true");
    big.disabled = true;
  }
  const pill = document.getElementById("sound-toggle");
  if (pill) {
    pill.textContent = "🔊 Sound on";
    pill.setAttribute("aria-pressed", "true");
    pill.disabled = true;
  }
}

// When the tab wakes up again (screen lock on a phone), make sure the
// context is running again — it may have been suspended in the background.
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && audioReady) resumeAudio();
});

function syncSoundPill(phase) {
  // the big idle-screen button covers the locked state there; the pill is the
  // fallback when the game starts before the host got the display unlocked.
  if (soundToggle) soundToggle.hidden = audioReady || phase === "idle";
}

poll((state) => {
  if (!state) {
    app.innerHTML = `<section class="screen shell-display screen-waiting" aria-label="Display"><p class="error-note">The display is not answering. Restart the server, then wait a moment.</p></section>`;
    if (xFlash) xFlash.dataset.on = "false";
    if (soundToggle) soundToggle.hidden = true;
    return;
  }
  document.title = `Family Feud — Display${state.phase === "playing" ? ` · Question ${state.current + 1}/${state.totalQuestions}` : ""}`;
  if (stage) stage.dataset.phase = state.phase;

  // The X-flash overlay is toggled directly — never re-rendered from a poll —
  // so it never wipes the board or replays the flips.
  if (xFlash) xFlash.dataset.on = state.buzzActive ? "true" : "false";

  // A fresh buzz: the buzzer sounds on this screen, the same moment the X
  // flash goes up (the buzzer file is decoded in the Enable sound gesture,
  // so this play from the poll is synchronous).
  const buzzNow = state.buzzActive === true;
  if (audioReady && buzzNow && state.buzzUntil !== lastBuzzUntil) {
    playBuzzer();
  }
  lastBuzzUntil = buzzNow ? state.buzzUntil ?? 0 : 0;

  syncSoundPill(state.phase);

  // The theme plays on the room's board, toggled from the master screen.
  // This must run on every poll — not only on render signature changes —
  // because a theme toggle does not change the revealed answers or the phase.
  if (audioReady) {
    if (state.themeOn && !themePlaying) {
      playTheme();
      themePlaying = true;
      startScene();
    } else if (!state.themeOn && themePlaying) {
      stopTheme();
      themePlaying = false;
      stopScene();
    }
  }
  if (snowOverlay) snowOverlay.hidden = !themePlaying;
  if (sleighTrack) sleighTrack.hidden = !themePlaying;

  const revealed = state.revealed ?? [];
  const currentKeys = revealed.map((a) => `${state.questionId}:${a.index}`);
  flipKeys = new Set(currentKeys.filter((k) => !seenReveals.has(k)));
  const justEnded = lastPhase === "playing" && state.phase === "over";
  lastPhase = state.phase;

  const signature = `${state.phase}|${state.questionId}|${state.questionHidden ? "hidden" : "shown"}|${revealed.map((a) => `${a.index}:${a.text}`).join(",")}|${state.roundPoints}|${state.teamScores?.A ?? 0}|${state.teamScores?.B ?? 0}|${state.activeTeam}|${state.buzzes}|${JSON.stringify(state.teams ?? null)}`;
  if (signature === lastSignature && !justEnded) return;
  lastSignature = signature;

  if (audioReady) {
    // a reveal just arrived: chime + flip, landing together
    if (state.phase === "playing" && flipKeys.size > 0) playDinger();
    // the game is over: the reveal chime as the finale (the theme is manual)
    if (justEnded) revealSound();
  }
  seenReveals = new Set(currentKeys);
  render(state);
}, 400);

function render(state) {
  if (state.phase === "idle") return renderIdle();
  if (state.phase === "over") return renderOver(state);
  if (state.questionHidden === true) return renderHidden(state);
  return renderPlaying(state);
}

function renderIdle() {
  seenReveals = new Set();
  flipKeys = new Set();
  app.innerHTML = `
    <section class="screen shell-display screen-idle" aria-label="Display">
      <p class="kicker">Family Feud</p>
      <h2 class="start-title">Get ready</h2>
      <p class="start-sub">Two teams, ten rounds. The host starts the game from the master screen.<br />The room watches the question and the answers as they are got right.</p>
      <button id="enable-sound" class="btn btn-gold btn-start" type="button" ${audioReady ? "disabled aria-pressed=\"true\"" : "aria-pressed=\"false\""}>${audioReady ? "🔊 Sound on" : "🔊 Enable sound"}</button>
      <p class="sound-hint">${audioReady ? "The room will now hear the chime, the theme and the buzzer." : "Tap “Enable sound” once on this screen — the browser only allows the room to hear audio after that tap."}</p>
    </section>`;
}

// The random team roster: three headshots per team, drawn when the game
// starts. Empty roster (no headshots on the server) renders nothing.
function rosterMarkup(team, teams) {
  const players = teams?.[team] ?? [];
  if (players.length === 0) return "";
  const figs = players.map((p) => `
        <figure class="player" role="listitem">
          <img src="/headshots/${encodeURIComponent(p.file)}" alt="${esc(p.name)}" />
          <figcaption>${esc(p.name)}</figcaption>
        </figure>`).join("");
  return `<div class="team-roster" role="list" aria-label="Team ${team} players">${figs}
      </div>`;
}

function cardMarkup(entry, index, flip) {
  if (entry) {
    return `
      <div class="card is-revealed ${flip ? "flip" : ""}" data-index="${index}" role="listitem">
        <div class="card-inner">
          <div class="face face-back" aria-hidden="true"><span class="card-mark">?</span></div>
          <div class="face face-front">
            <span class="card-rank">${entry.rank}</span>
            <span class="card-text">${esc(entry.text)}</span>
            <span class="card-points">${entry.points}<em>pts</em></span>
          </div>
        </div>
      </div>`;
  }
  return `
    <div class="card" data-index="${index}" role="listitem" aria-label="Answer ${index + 1}, hidden">
      <div class="card-inner">
        <div class="face face-back"><span class="card-slot">${String(index + 1).padStart(2, "0")}</span><span class="card-mark">?</span></div>
        <div class="face face-front" aria-hidden="true"><span class="card-text">&nbsp;</span></div>
      </div>
    </div>`;
}

function renderHidden(state) {
  // The question is hidden on the room's screen until the host reveals it —
  // the two teams ring in (external ringers) and try to answer first. No
  // question, no answer cards: only the team totals and a waiting board.
  const unit = String(state.current + 1).padStart(2, "0");
  app.innerHTML = `
    <section class="screen shell-display screen-playing screen-hidden" aria-label="Display board">
      <div class="question-card display-question-card is-hidden">
        <p class="question-kicker">Question ${state.current + 1} of ${state.totalQuestions}</p>
        <p class="question-text q-hidden-text">Question hidden</p>
        <p class="q-hidden-sub">The host will reveal it — the teams are ringing in first</p>
      </div>
      <div class="display-meta">
        <span class="meta-pill meta-team">Team ${esc(state.activeTeam ?? "A")} answering</span>
        <span class="meta-pill">Round ${unit}</span>
      </div>
      <div class="board-wrap">
        <aside class="panel-side left panel-team" aria-label="Team A total score">
          <span class="panel-label">Team A</span>
          <span class="panel-number">${state.teamScores?.A ?? 0}</span>
          ${rosterMarkup("A", state.teams)}
        </aside>
        <div class="board-cabinet display-cabinet hidden-cabinet" aria-label="Waiting">
          <span class="hidden-mark" aria-hidden="true">?</span>
        </div>
        <aside class="panel-side right panel-team" aria-label="Team B total score">
          <span class="panel-label">Team B</span>
          <span class="panel-number">${state.teamScores?.B ?? 0}</span>
          ${rosterMarkup("B", state.teams)}
        </aside>
      </div>
    </section>`;
}

function renderPlaying(state) {
  const totalQuestions = state.totalQuestions;
  const questionNum = state.current + 1;
  const revealed = state.revealed ?? [];
  const totalAnswers = state.totalAnswers ?? revealed.length;
  const buzzes = state.buzzes ?? 0;
  const maxBuzzers = state.maxBuzzers ?? 3;

  const cards = [];
  for (let i = 0; i < totalAnswers; i++) {
    const entry = revealed.find((a) => a.index === i);
    cards.push(cardMarkup(entry, i, flipKeys.has(`${state.questionId}:${i}`)));
  }

  const pips = Array.from({ length: maxBuzzers }, (_, i) => `<span class="pip ${i < buzzes ? "is-used" : ""}" aria-hidden="true">${i < buzzes ? "\u{1F514}" : ""}</span>`).join("");

  app.innerHTML = `
    <section class="screen shell-display screen-playing" aria-label="Display board">
      <div class="question-card display-question-card">
        <p class="question-kicker">Question ${questionNum} of ${totalQuestions}</p>
        <p class="question-text">${esc(state.question)}</p>
      </div>
      <div class="display-meta">
        <span class="meta-pill meta-team">Team ${esc(state.activeTeam ?? "A")} answering</span>
        <span class="meta-pill meta-buzzers" aria-label="Buzzers used this round">Buzzers <span class="pip-row">${pips}</span></span>
      </div>
      <div class="board-wrap">
        <aside class="panel-side left panel-team" aria-label="Team A total score">
          <span class="panel-label">Team A</span>
          <span class="panel-number">${state.teamScores?.A ?? 0}</span>
          ${rosterMarkup("A", state.teams)}
        </aside>
        <div class="board-cabinet display-cabinet" aria-label="Answers">
          <div class="display-answers" role="list" style="grid-template-columns: repeat(${totalAnswers}, 1fr);">${cards.join("")}</div>
        </div>
        <aside class="panel-side right panel-team" aria-label="Team B total score">
          <span class="panel-label">Team B</span>
          <span class="panel-number">${state.teamScores?.B ?? 0}</span>
          ${rosterMarkup("B", state.teams)}
        </aside>
      </div>
    </section>`;
}

function renderOver(state) {
  seenReveals = new Set();
  flipKeys = new Set();
  const ta = state.teamScores?.A ?? 0;
  const tb = state.teamScores?.B ?? 0;
  const winner = ta === tb ? null : ta > tb ? "A" : "B";
  app.innerHTML = `
    <section class="screen shell-display screen-over" aria-label="Game over">
      <p class="kicker">All ${state.totalQuestions} questions</p>
      <h2 class="end-title">The End</h2>
      <div class="final-scores" aria-label="Final team scores">
        <div class="final-team"><span class="panel-label">Team A</span><span class="final-number">${ta}</span></div>
        <div class="final-team"><span class="panel-label">Team B</span><span class="final-number">${tb}</span></div>
      </div>
      <p class="end-sub">${winner ? `Team ${winner} wins ${Math.max(ta, tb)} – ${Math.min(ta, tb)}` : `Tied at ${ta} apiece`} — thank you for playing!</p>
      ${boardMarkup(state, state.cells ?? [])}
      <p class="end-hint">The host will start a new game from the master screen.</p>
    </section>`;
}
