// The display screen: the board for the room. It shows the current question
// and the answers as they get got correct — never an unrevealed answer. It is
// read-only: the host drives it from the master screen.
import { esc, poll, renderArch } from "./common.js";

const app = document.getElementById("app");
const stage = document.querySelector(".stage");
let lastSignature = "";
let seenReveals = new Set();

renderArch();
window.addEventListener("resize", () => renderArch());

function signature(state) {
  // Re-render when the game changes or the flash flips either way.
  return `${state.version}|${state.buzzActive ? "x" : "·"}`;
}

poll((state) => {
  if (!state) {
    app.innerHTML = `<section class="screen shell-display screen-waiting" aria-label="Display"><p class="error-note">The display is not answering. Restart the server, then wait a moment.</p></section>`;
    return;
  }
  document.title = `Family Feud — Display${state.phase === "playing" ? ` · Question ${state.current + 1}/${state.totalQuestions}` : ""}`;
  if (stage) stage.dataset.phase = state.phase;
  const sig = signature(state);
  if (sig === lastSignature) return;
  lastSignature = sig;
  render(state);
}, 400);

function render(state) {
  if (state.phase === "idle") return renderIdle(state);
  if (state.phase === "over") return renderOver(state);
  return renderPlaying(state);
}

function buzzOverlay(state) {
  return `
    <div class="x-flash" aria-hidden="true" ${state.buzzActive ? "data-on=\"true\"" : ""}>
      <span class="x-card"></span>
    </div>`;
}

function renderIdle(state) {
  app.innerHTML = `
    <section class="screen shell-display screen-idle" aria-label="Display">
      <p class="kicker">Family Feud</p>
      <h2 class="start-title">Get ready</h2>
      <p class="start-sub">The host starts the game from the master screen.<br />The room will see the question and the answers as they are got right.</p>
      ${buzzOverlay(state)}
    </section>`;
  seenReveals = new Set();
}

function renderPlaying(state) {
  const totalQuestions = state.totalQuestions;
  const questionNum = state.current + 1;
  const revealed = state.revealed ?? [];
  const newReveals = revealed.filter((a) => !seenReveals.has(`${a.rank}:${a.text}`));
  revealed.forEach((a) => seenReveals.add(`${a.rank}:${a.text}`));

  const rows = revealed.map((a) => {
    const isNew = newReveals.includes(a);
    return `
      <div class="answer-row-display ${isNew ? "deal" : ""}">
        <span class="answer-rank">${a.rank}</span>
        <span class="answer-text">${esc(a.text)}</span>
        <span class="answer-points">${a.points}<em>pts</em></span>
      </div>`;
  }).join("");

  app.innerHTML = `
    <section class="screen shell-display screen-playing" aria-label="Display">
      <p class="question-kicker">Question ${questionNum} of ${totalQuestions}</p>
      <h2 class="question-text">${esc(state.question)}</h2>
      <div class="display-answers" aria-live="polite">${revealed.length ? rows : `<p class="display-empty">Waiting for the first answer…</p>`}</div>
      <div class="display-stats">
        <span class="display-stat"><span class="display-stat-label">Points</span><span class="display-stat-number">${state.totalPoints}</span></span>
        <span class="display-stat"><span class="display-stat-label">Answers</span><span class="display-stat-number">${revealed.length}</span></span>
      </div>
      ${buzzOverlay(state)}
    </section>`;
}

function renderOver(state) {
  app.innerHTML = `
    <section class="screen shell-display screen-over" aria-label="Game over">
      <p class="kicker">All ${state.totalQuestions} questions</p>
      <h2 class="end-title">The End</h2>
      <p class="end-sub">${esc(state.totalPoints)} points revealed — thank you for playing!</p>
      <p class="end-hint">The host will start a new game from the master screen.</p>
      ${buzzOverlay(state)}
    </section>`;
  seenReveals = new Set();
}
