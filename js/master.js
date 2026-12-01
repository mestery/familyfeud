// The master screen: the board that shows the questions and every answer.
// The host clicks an answer to reveal it (it appears on the display with its
// points), and hits the buzzer to flash an X on the display for an incorrect
// one. Reads the game state from its own port every few hundred milliseconds.
import { esc, poll, postAction, renderArch } from "./common.js";

const app = document.getElementById("app");
const stage = document.querySelector(".stage");
let confirmNew = false;
let buzzFlashTimer = null;

renderArch();
window.addEventListener("resize", () => renderArch());

// Re-render on every state bump; keep local control feedback (armed confirm,
// the buzzer pop) between ticks so nothing wipes it mid-use.
function render(state) {
  document.title = `Family Feud — Master${state.phase === "playing" ? ` · Question ${state.current + 1}/${state.totalQuestions}` : ""}`;
  if (stage) stage.dataset.phase = state.phase;
  if (state.phase === "idle") renderIdle(state);
  else if (state.phase === "over") renderOver(state);
  else renderPlaying(state);
}

// ---- cells ----

function cellMarkup(cell, i) {
  const state = cell.status;
  const num = String(i + 1).padStart(2, "0");
  const done = state === "done";
  const current = state === "current";
  return `
    <div class="cell ${done ? "is-done" : ""} ${current ? "is-current" : ""}">
      <span class="cell-num">${done ? "✓" : num}</span>
      <span class="cell-text">${done ? "done" : current ? "current" : "&nbsp;"}</span>
    </div>`;
}

function sidePanels(state) {
  const questionsDone = state.phase === "over" ? state.totalQuestions : state.current;
  return {
    left: `
      <aside class="panel-side left" aria-label="Points scored">
        <span class="panel-label">Points</span>
        <span class="panel-number">${state.totalPoints}</span>
      </aside>`,
    right: `
      <aside class="panel-side right" aria-label="Questions played">
        <span class="panel-label">Questions</span>
        <span class="panel-number">${questionsDone}<em>/${state.totalQuestions || 10}</em></span>
      </aside>`,
  };
}

function boardMarkup(state, cells) {
  const panels = sidePanels(state);
  return `
    <div class="board-wrap">
      ${panels.left}
      <div class="board-cabinet" aria-label="Game board">
        <div class="board-grid" role="grid">
          ${cells.map((cell, i) => cellMarkup(cell, i)).join("")}
        </div>
      </div>
      ${panels.right}
    </div>`;
}

// ---- screens ----

function renderIdle(state) {
  app.innerHTML = `
    <section class="screen shell-master screen-idle" aria-label="Start the game">
      <p class="kicker">Ten questions, picked at random</p>
      <div class="start-hero">
        <h2 class="start-title">Ready?</h2>
        <p class="start-sub">You get 10 questions, picked at random when you start.<br />The host ranks every answer. The room sees only what gets got right.</p>
        <button class="btn btn-gold btn-start" data-action="start">Start the game</button>
      </div>
      <p class="idle-hint">The display board shows the question and the answers as you click them.</p>
    </section>`;
}

function renderPlaying(state) {
  const current = state.current;
  const total = state.totalQuestions;
  const answers = state.answers ?? [];
  const revealedCount = state.revealedCount ?? 0;
  const allRevealed = revealedCount === answers.length;

  const answerRows = answers.map((a, i) => `
    <button class="answer-row ${a.revealed ? "is-revealed" : ""}" data-action="reveal" data-index="${i}" ${a.revealed ? "disabled" : ""} aria-label="Reveal answer ${i + 1}: ${esc(a.text)}, ${a.points} points">
      <span class="answer-rank">${a.rank}</span>
      <span class="answer-text">${esc(a.text)}</span>
      <span class="answer-points">${a.points}<em>pts</em></span>
      <span class="answer-state">${a.revealed ? "✓ got it" : "click to reveal"}</span>
    </button>`).join("");

  app.innerHTML = `
    <section class="screen shell-master screen-playing" aria-label="Game board">
      ${boardMarkup(state, state.cells ?? [])}
      <div class="question-card">
        <p class="question-kicker">Question ${current + 1} of ${total}${allRevealed ? " · all answers revealed" : ""}</p>
        <p class="question-text">${esc(state.question)}</p>
      </div>
      <div class="answers" aria-label="Answers">${answerRows}</div>
      <div class="controls">
        <button class="buzzer" data-action="buzz" aria-label="Buzzer: flash an X on the display">
          <span class="buzzer-ring" aria-hidden="true"></span>
          <span class="buzzer-face">BUZZ</span>
          <span class="buzzer-cap">the buzzer</span>
        </button>
        <div class="controls-right">
          <button class="btn btn-gold" data-action="next">Next question</button>
          <button class="btn btn-ghost ${confirmNew ? "is-armed" : ""}" data-action="new">${confirmNew ? "Click again to start a new game" : "New game"}</button>
        </div>
      </div>
    </section>`;
}

function renderOver(state) {
  const questions = state.totalQuestions ?? 10;
  app.innerHTML = `
    <section class="screen shell-master screen-over" aria-label="Game over">
      <p class="kicker">All ${questions} questions</p>
      <h2 class="end-title">The End</h2>
      <p class="end-sub">${esc(state.totalPoints)} points revealed — the room saw them all.</p>
      ${boardMarkup(state, state.cells ?? [])}
      <div class="controls">
        <div class="controls-right">
          <button class="btn btn-gold" data-action="new">Play again</button>
        </div>
      </div>
    </section>`;
}

// ---- actions ----

let busy = false;

app.addEventListener("click", async (e) => {
  const el = e.target.closest("[data-action]");
  if (!el || !app.contains(el) || busy) return;
  const action = el.dataset.action;

  if (action === "buzz") {
    busy = true;
    el.classList.add("buzzing");
    clearTimeout(buzzFlashTimer);
    buzzFlashTimer = setTimeout(() => {
      el.classList.remove("buzzing");
      buzzFlashTimer = null;
    }, 900);
    const next = await postAction("buzz");
    busy = false;
    if (next) render(next);
    return;
  }

  if (action === "reveal") {
    const index = Number(el.dataset.index);
    busy = true;
    el.classList.add("just-revealed");
    const next = await postAction("reveal", index);
    busy = false;
    if (next) render(next);
    return;
  }

  if (action === "next") {
    busy = true;
    const next = await postAction("next");
    busy = false;
    confirmNew = false;
    if (next) render(next);
    return;
  }

  if (action === "new") {
    if (!confirmNew) {
      confirmNew = true;
      app.querySelectorAll('[data-action="new"]').forEach((b) => {
        b.classList.add("is-armed");
        b.textContent = "Click again to start a new game";
      });
      setTimeout(() => { confirmNew = false; if (lastState) render(lastState); }, 2600);
      return;
    }
    confirmNew = false;
    busy = true;
    const next = await postAction("new");
    busy = false;
    if (next) render(next);
    return;
  }

  if (action === "start") {
    busy = true;
    const next = await postAction("start");
    busy = false;
    if (next) render(next);
    return;
  }
});

// Keep the last state so the armed-confirm can re-render back to normal.
// Only re-render when the game version actually bumped, so local control
// feedback (the buzzer pop, the armed confirm) survives between ticks.
let lastState = null;
let lastRenderedVersion = -1;

poll((state) => {
  if (!state) {
    app.innerHTML = `<section class="screen shell-master" aria-label="Master"><p class="error-note">The server is not answering. Restart it, then wait a moment.</p></section>`;
    return;
  }
  lastState = state;
  if (state.version === lastRenderedVersion) return;
  lastRenderedVersion = state.version;
  render(state);
}, 450);
