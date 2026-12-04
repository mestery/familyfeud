// The master screen: the board that shows the questions and every answer.
// The host clicks an answer to reveal it (it appears on the display with its
// points, banked to the active team when the round ends), buzzes at most
// three times per round (each buzz shows one buzzer on the display; the third
// hands the round to the other team), and hits the buzzer to flash an X and
// sound on the display for an incorrect one. The host switches the active
// team with the Team A / Team B selector and pushes "Show question" when the
// two teams are ready. Reads the game state from its own port every few
// hundred milliseconds.
import { esc, poll, postAction, renderArch, boardMarkup } from "./common.js";
import { uiBlip } from "./sounds.js";

const app = document.getElementById("app");
const stage = document.querySelector(".stage");
let confirmNew = false;
let buzzFlashTimer = null;
// The buzzer pop is state, not a class on a DOM node: the re-render after
// postAction replaces the board, and a class added before it was wiped
// before anyone could see it. renderPlaying marks the button while this
// is in the future.
let buzzPopUntil = 0;
let lastState = null;
let lastRenderedVersion = -1;

renderArch();
window.addEventListener("resize", () => renderArch());

// The theme is manual: the host clicks the button and the theme plays/stops
// on the room's display screen.
function themeBtnMarkup(state) {
  const on = state.themeOn === true;
  return `<button class="btn btn-ghost btn-theme" data-action="toggleTheme" aria-pressed="${on}">${on ? "■ Stop the theme" : "♪ Play the theme"}</button>`;
}

// The rotate-question button: only valid while the question is still hidden
// and unrevealed — rotating after reveal would confuse the room.
function rotateBtnMarkup(state) {
  const can = state.canRotate === true;
  return `<button class="btn btn-ghost btn-rotate" data-action="rotateQuestion" aria-label="Rotate question" ${can ? "" : "disabled"}>↻ Rotate question</button>`;
}

// The two-team scoreboard and active-team selector.
function teamPanelMarkup(state) {
  const ta = state.teamScores?.A ?? 0;
  const tb = state.teamScores?.B ?? 0;
  const active = state.activeTeam ?? "A";
  const round = state.roundPoints ?? 0;
  return `
    <div class="team-strip" aria-label="Team scores">
      <div class="team-card ${active === "A" ? "is-active" : ""}">
        <span class="team-name">Team A</span>
        <span class="team-score">${ta}</span>
      </div>
      <div class="team-mid">
        <div class="team-tabs" role="group" aria-label="Which team is active in this round">
          <button class="team-tab ${active === "A" ? "is-selected" : ""}" data-action="setTeam" data-team="A" aria-pressed="${active === "A"}">Team A</button>
          <button class="team-tab ${active === "B" ? "is-selected" : ""}" data-action="setTeam" data-team="B" aria-pressed="${active === "B"}">Team B</button>
        </div>
        <p class="team-round">${round > 0 ? `This round: Team ${active} +${round} pts` : "No points this round yet"}</p>
      </div>
      <div class="team-card ${active === "B" ? "is-active" : ""}">
        <span class="team-name">Team B</span>
        <span class="team-score">${tb}</span>
      </div>
    </div>`;
}

function render(state) {
  document.title = `Family Feud — Master${state.phase === "playing" ? ` · Question ${state.current + 1}/${state.totalQuestions}` : ""}`;
  if (stage) stage.dataset.phase = state.phase;
  if (state.phase === "idle") renderIdle(state);
  else if (state.phase === "over") renderOver(state);
  else renderPlaying(state);
}

// ---- screens ----

function renderIdle(state) {
  app.innerHTML = `
    <section class="screen shell-master screen-idle" aria-label="Start the game">
      <p class="kicker">Two teams · ten questions</p>
      <div class="start-hero">
        <h2 class="start-title">Ready?</h2>
        <p class="start-sub">Two teams, ten questions, picked at random when you start.<br />Pick the active team, ring in the teams, then reveal the answers as they are got right.<br />Three buzzers per round — the third hands the round to the other team.</p>
        <button class="btn btn-gold btn-start" data-action="start">Start the game</button>
        <div class="theme-control">${themeBtnMarkup(state)}</div>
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
  const buzzes = state.buzzes ?? 0;
  const maxBuzzers = state.maxBuzzers ?? 3;
  const buzzersLeft = Math.max(0, maxBuzzers - buzzes);
  const shown = state.questionShown === true;
  const popping = Date.now() < buzzPopUntil;

  const answerRows = answers.map((a, i) => `
    <button class="answer-row ${a.revealed ? "is-revealed" : ""}" data-action="reveal" data-index="${i}" ${a.revealed ? "disabled" : ""} aria-label="Reveal answer ${i + 1}: ${esc(a.text)}, ${a.points} points">
      <span class="answer-rank">${a.rank}</span>
      <span class="answer-text">${esc(a.text)}</span>
      <span class="answer-points">${a.points}<em>pts</em></span>
      <span class="answer-state">${a.revealed ? "✓ got it" : "click to reveal"}</span>
    </button>`).join("");

  app.innerHTML = `
    <section class="screen shell-master screen-playing" aria-label="Game board">
      <header class="master-board-head">${boardMarkup(state, state.cells ?? [])}</header>
      ${teamPanelMarkup(state)}
      <div class="question-card">
        <p class="question-kicker">Question ${current + 1} of ${total}${allRevealed ? " · all answers revealed" : ""}</p>
        <p class="question-text">${esc(state.question)}</p>
      </div>
      <div class="answers" aria-label="Answers">${answerRows}</div>
      <div class="controls">
        <button class="buzzer ${buzzersLeft === 0 ? "is-capped" : ""} ${popping ? "buzzing" : ""}" data-action="buzz" aria-label="Buzzer: flash an X on the display" ${buzzersLeft === 0 ? "disabled" : ""}>
          <span class="buzzer-ring" aria-hidden="true"></span>
          <span class="buzzer-face">BUZZ</span>
          <span class="buzzer-cap">${buzzersLeft > 0 ? `${buzzersLeft} buzzer${buzzersLeft === 1 ? "" : "s"} left` : "no buzzers left"}</span>
        </button>
        <div class="controls-right">
          ${shown
            ? `<button class="btn btn-gold is-hidden" disabled aria-pressed="true">✓ Question shown</button>`
            : `<button class="btn btn-gold" data-action="showQuestion" aria-pressed="false">Show question</button>`}
          ${rotateBtnMarkup(state)}
          <button class="btn btn-gold" data-action="next">Next question</button>
          ${themeBtnMarkup(state)}
          <button class="btn btn-ghost ${confirmNew ? "is-armed" : ""}" data-action="new">${confirmNew ? "Click again to start a new game" : "New game"}</button>
        </div>
      </div>
      <p class="hint-note">Show question only once both teams are ready — until then the room sees a hidden board. Rotate the question before showing it if the pick is wrong.</p>
    </section>`;
}

function renderOver(state) {
  const questions = state.totalQuestions ?? 10;
  const ta = state.teamScores?.A ?? 0;
  const tb = state.teamScores?.B ?? 0;
  const winner = ta === tb ? null : ta > tb ? "A" : "B";
  app.innerHTML = `
    <section class="screen shell-master screen-over" aria-label="Game over">
      <p class="kicker">All ${questions} questions</p>
      <h2 class="end-title">The End</h2>
      <div class="final-scores" aria-label="Final team scores">
        <div class="final-team"><span class="panel-label">Team A</span><span class="final-number">${ta}</span></div>
        <div class="final-team"><span class="panel-label">Team B</span><span class="final-number">${tb}</span></div>
      </div>
      <p class="end-sub">${winner ? `Team ${winner} wins ${Math.max(ta, tb)} – ${Math.min(ta, tb)}` : `Tied at ${ta} apiece`} — the room saw the final scores.</p>
      ${boardMarkup(state, state.cells ?? [])}
      <div class="controls">
        <div class="controls-right">
          <button class="btn btn-gold" data-action="new">Play again</button>
          ${themeBtnMarkup(state)}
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
    // The buzzer sounds on the room's display (the host's click only flashes
    // the X there); this screen shows the pop and posts the action. The pop
    // is kept in buzzPopUntil so the re-render below does not wipe it; the
    // timer clears the state and the class on whatever node is live then.
    busy = true;
    buzzPopUntil = Date.now() + 900;
    clearTimeout(buzzFlashTimer);
    buzzFlashTimer = setTimeout(() => {
      buzzPopUntil = 0;
      const btn = app.querySelector(".buzzer");
      if (btn) btn.classList.remove("buzzing");
      buzzFlashTimer = null;
    }, 950);
    const next = await postAction("buzz");
    busy = false;
    if (next) render(next);
    return;
  }

  if (action === "reveal") {
    // the sound plays on the display when the card flips (gesture lives there)
    const index = Number(el.dataset.index);
    busy = true;
    el.classList.add("just-revealed");
    const next = await postAction("reveal", index);
    busy = false;
    if (next) render(next);
    return;
  }

  if (action === "showQuestion") {
    uiBlip();
    busy = true;
    const next = await postAction("showQuestion");
    busy = false;
    if (next) render(next);
    return;
  }

  if (action === "rotateQuestion") {
    uiBlip();
    busy = true;
    const next = await postAction("rotateQuestion");
    busy = false;
    if (next) render(next);
    else if (lastState) render({ ...lastState, version: lastState.version }); // refused: stay put
    return;
  }

  if (action === "setTeam") {
    uiBlip();
    busy = true;
    const next = await postAction("setTeam", { team: el.dataset.team });
    busy = false;
    if (next) render(next);
    return;
  }

  if (action === "next") {
    uiBlip();
    busy = true;
    const next = await postAction("next");
    busy = false;
    confirmNew = false;
    if (next) render(next);
    return;
  }

  if (action === "new") {
    if (!confirmNew) {
      uiBlip();
      confirmNew = true;
      app.querySelectorAll('[data-action="new"]').forEach((b) => {
        b.classList.add("is-armed");
        b.textContent = "Click again to start a new game";
      });
      setTimeout(() => { confirmNew = false; if (lastState) render(lastState); }, 2600);
      return;
    }
    confirmNew = false;
    uiBlip();
    busy = true;
    const next = await postAction("new");
    busy = false;
    if (next) render(next);
    return;
  }

  if (action === "toggleTheme") {
    uiBlip();
    busy = true;
    const next = await postAction("toggleTheme");
    busy = false;
    if (next) render(next);
    return;
  }

  if (action === "start") {
    uiBlip();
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
