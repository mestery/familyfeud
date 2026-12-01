// The display screen: the board for the room. It shows the current question
// and the answers as they get got correct — never an unrevealed answer. It is
// read-only: the host drives it from the master screen. Answers are shown as
// card backs ("?") and flip over the moment they are revealed.
import { esc, poll, renderArch, boardMarkup } from "./common.js";

const app = document.getElementById("app");
const xFlash = document.getElementById("x-flash");
const stage = document.querySelector(".stage");
let lastSignature = "";
let seenReveals = new Set();

renderArch();
window.addEventListener("resize", () => renderArch());

poll((state) => {
  if (!state) {
    app.innerHTML = `<section class="screen shell-display screen-waiting" aria-label="Display"><p class="error-note">The display is not answering. Restart the server, then wait a moment.</p></section>`;
    if (xFlash) xFlash.dataset.on = "false";
    return;
  }
  document.title = `Family Feud — Display${state.phase === "playing" ? ` · Question ${state.current + 1}/${state.totalQuestions}` : ""}`;
  if (stage) stage.dataset.phase = state.phase;

  // The X-flash overlay is toggled directly — never re-rendered from a poll —
  // so it never wipes the board or replays the flips.
  if (xFlash) xFlash.dataset.on = state.buzzActive ? "true" : "false";

  const revealed = state.revealed ?? [];
  const signature = `${state.phase}|${state.questionId}|${revealed.map((a) => `${a.index}:${a.text}`).join(",")}|${state.totalPoints}`;
  if (signature === lastSignature) return;
  lastSignature = signature;
  render(state);
}, 400);

function render(state) {
  if (state.phase === "idle") return renderIdle(state);
  if (state.phase === "over") return renderOver(state);
  return renderPlaying(state);
}

function renderIdle(state) {
  seenReveals = new Set();
  app.innerHTML = `
    <section class="screen shell-display screen-idle" aria-label="Display">
      <p class="kicker">Family Feud</p>
      <h2 class="start-title">Get ready</h2>
      <p class="start-sub">The host starts the game from the master screen.<br />The room will see the question and the answers as they are got right.</p>
    </section>`;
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
        <div class="face face-back"><span class="card-mark">?</span></div>
        <div class="face face-front" aria-hidden="true"><span class="card-text">&nbsp;</span></div>
      </div>
    </div>`;
}

function renderPlaying(state) {
  const totalQuestions = state.totalQuestions;
  const questionNum = state.current + 1;
  const revealed = state.revealed ?? [];
  const totalAnswers = state.totalAnswers ?? revealed.length;
  const currentKeys = revealed.map((a) => `${state.questionId}:${a.index}`);
  const newKeys = new Set(currentKeys.filter((k) => !seenReveals.has(k)));
  seenReveals = new Set(currentKeys);

  const cards = [];
  for (let i = 0; i < totalAnswers; i++) {
    const entry = revealed.find((a) => a.index === i);
    cards.push(cardMarkup(entry, i, newKeys.has(`${state.questionId}:${i}`)));
  }

  app.innerHTML = `
    <section class="screen shell-display screen-playing" aria-label="Display board">
      ${boardMarkup(state, state.cells ?? [])}
      <div class="question-card">
        <p class="question-kicker">Question ${questionNum} of ${totalQuestions}</p>
        <p class="question-text">${esc(state.question)}</p>
      </div>
      <div class="display-answers" role="list" style="grid-template-columns: repeat(${totalAnswers}, 1fr);">${cards.join("")}</div>
    </section>`;
}

function renderOver(state) {
  seenReveals = new Set();
  app.innerHTML = `
    <section class="screen shell-display screen-over" aria-label="Game over">
      <p class="kicker">All ${state.totalQuestions} questions</p>
      <h2 class="end-title">The End</h2>
      <p class="end-sub">${esc(state.totalPoints)} points revealed — thank you for playing!</p>
      ${boardMarkup(state, state.cells ?? [])}
      <p class="end-hint">The host will start a new game from the master screen.</p>
    </section>`;
}
