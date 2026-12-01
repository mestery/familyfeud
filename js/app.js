// Family Feud — host-run Family Feud game.
// State lives here; scoring lives in scoring.js; data lives in rounds.js;
// sounds live in audio.js. One screen at a time, full re-render on actions,
// small-targeted updates for live-typing.

import { ROUNDS } from "./rounds.js";
import {
  TEAM_A,
  TEAM_B,
  clampPct,
  normalizeAnswer,
  usableAnswer,
  teamTotal,
  roundWinner,
  finalTotals,
  finalWinner,
  gameIsOver,
  currentRound,
} from "./scoring.js";
import { revealSound, winnerSound } from "./audio.js";
import { startTheme, stopTheme } from "./music.js";
import { makeRunSeed } from "./seeds.js";
import { closestAnswer } from "./matching.js";

const STORAGE_KEY = "familyfeud.v1";

const DEFAULT_ROSTER = () => ({
  A: { name: "Team Gold", people: [] },
  B: { name: "Team Teal", people: [] },
});

const DEFAULT_SETTINGS = () => ({ reveal: true, winner: false, music: true });

function loadStored() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return null;
    const roster = parsed.roster && typeof parsed.roster === "object" ? parsed.roster : null;
    const settings = parsed.settings && typeof parsed.settings === "object" ? parsed.settings : null;
    const progress = parsed.progress && typeof parsed.progress === "object" ? parsed.progress : null;
    const settings2 = {
      reveal: settings?.reveal !== false,
      winner: settings?.winner === true,
      music: settings?.music !== false,
    };
    let prog = null;
    if (progress && Array.isArray(progress.scoredRounds)) {
      prog = {
        screen: ["setup", "round", "summary", "gameover"].includes(progress.screen) ? progress.screen : "round",
        scoredRounds: progress.scoredRounds
          .filter((r) => r && typeof r === "object" && Number.isFinite(r.totalA) && Number.isFinite(r.totalB))
          .map((r) => ({
            totalA: Math.max(0, Number(r.totalA)) || 0, totalB: Math.max(0, Number(r.totalB)) || 0,
            winner: r.winner === TEAM_A || r.winner === TEAM_B ? r.winner : "tie",
            category: String(r.category ?? "").slice(0, 60),
            answers: Array.isArray(r.answers) ? r.answers.filter((a) => a && typeof a === "object").map((a) => normalizeAnswer(a)) : [],
          })),
        answers: Array.isArray(progress.answers) ? progress.answers.filter((a) => a && typeof a === "object").map((a) => normalizeAnswer(a)) : [],
        seeds: Array.isArray(progress.seeds) ? progress.seeds.map((round) => (Array.isArray(round) ? round.filter((a) => a && typeof a === "object").map((a) => normalizeAnswer(a)) : [])) : [],
        revealed: progress.revealed === true,
      };
      // progress is only meaningful if it matches the round count
      if (prog.scoredRounds.length >= ROUNDS.length && prog.screen !== "gameover") prog = null;
    }
    const cleanRoster = sanitizeRoster(roster);
    if (prog && (cleanRoster.A.people.length === 0 || cleanRoster.B.people.length === 0)) prog = null;
    return {
      roster: cleanRoster,
      settings: settings2,
      progress: prog,
    };
  } catch {
    return null;
  }
}

function sanitizeRoster(r) {
  const def = DEFAULT_ROSTER();
  if (!r) return def;
  const clean = (t) => {
    if (!t || typeof t !== "object") return { name: "", people: [] };
    return {
      name: typeof t.name === "string" ? t.name.slice(0, 40) : "",
      people: Array.isArray(t.people) ? t.people.filter((p) => typeof p === "string" && p.trim()).map((p) => p.trim().slice(0, 60)).slice(0, 50) : [],
    };
  };
  return { A: clean(r.A), B: clean(r.B) };
}

const stored = loadStored();

const state = {
  screen: stored?.progress?.screen ?? "setup", // setup | round | summary | gameover
  roster: stored?.roster ?? DEFAULT_ROSTER(),
  settings: stored?.settings ?? DEFAULT_SETTINGS(),
  scoredRounds: stored?.progress?.scoredRounds ?? [],
  answers: stored?.progress?.answers ?? [],
  seeds: stored?.progress?.seeds ?? [],
  revealed: stored?.progress?.revealed ?? false,
};

const roundCount = () => ROUNDS.length;

// ---- helpers ----

const esc = (s) =>
  String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

function persist() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({
      roster: state.roster,
      settings: state.settings,
      progress: state.screen === "setup" ? null : {
        screen: state.screen,
        scoredRounds: state.scoredRounds,
        answers: state.answers,
        seeds: state.seeds,
        revealed: state.revealed,
      },
    }));
  } catch {
    // Persistence is a convenience, not the point.
  }
}

function teamLabel(key) {
  const t = state.roster[key];
  return t.name.trim() || (key === TEAM_A ? "Team A" : "Team B");
}

// ---- audio (host-gesture triggered) ----

function playRevealSound() {
  if (state.settings.reveal) revealSound();
}

function playWinnerSound() {
  if (state.settings.winner) winnerSound();
}

// ---- render ----

const app = document.getElementById("app");
let screenJustChanged = false;
let justRevealed = false;
let justWon = false;
let justMerged = null; // index of the row the presenter just merged into
let setupError = null;

/* Background theme: plays while the game is in the round screen, silent on
   the setup / summary / game-over screens (the winner fanfare owns those).
   Only ever started from a user gesture; restart-safe. */
function syncMusic() {
  if (state.settings.music && state.screen === "round") startTheme();
  else stopTheme();
}

function bulbsMarkup(count) {
  return Array.from({ length: count }, () => `<span class="bulb"></span>`).join("");
}

function renderBulbs() {
  const n = 18;
  document.getElementById("bulbs-top").innerHTML = bulbsMarkup(n);
  document.getElementById("bulbs-bottom").innerHTML = bulbsMarkup(n);
}

function teamDot(key) {
  const cls = key === TEAM_A ? "A" : "B";
  return `<span class="team-dot ${cls}" aria-hidden="true"></span>`;
}

function setupScreen() {
  const { A, B } = state.roster;
  const startEnabled = A.people.length > 0 && B.people.length > 0;
  return `
    <section class="screen" aria-label="Setup">
      <p class="kicker">The roster</p>
      <div class="setup-grid">
        ${teamPanel(TEAM_A, A)}
        ${teamPanel(TEAM_B, B)}
      </div>
      <button class="btn ${startEnabled ? "" : "disabled"}" data-action="start-game" ${startEnabled ? "" : "disabled"}>
        ${startEnabled ? "Start the game" : "Add both teams to start"}
      </button>
    </section>`;
}

function teamPanel(key, t) {
  const isA = key === TEAM_A;
  const cls = isA ? "A" : "B";
  const people = t.people
    .map(
      (p, i) => `
        <span class="person-chip">
          <span class="person-name">${esc(p)}</span>
          <button class="person-remove" data-action="remove-person" data-key="${key}" data-index="${i}" aria-label="Remove ${esc(p)}">×</button>
        </span>`
    )
    .join("");
  const empty = t.people.length === 0 ? `<span class="team-empty">No one yet. Add a name below.</span>` : "";
  return `
    <div class="team-panel ${cls}">
      <h2><span class="team-dot"></span>${isA ? "First team" : "Second team"}</h2>
      <input class="team-name" data-role="team-name" data-key="${key}" value="${esc(t.name)}" maxlength="40" placeholder="Name your team" aria-label="${isA ? "First" : "Second"} team name" />
      <div class="people-list" aria-label="People on this team">${empty}${people}</div>
      <form class="person-add ${cls}" data-key="${key}">
        <input data-role="person-input" data-key="${key}" type="text" maxlength="60" placeholder="Add a name…" aria-label="New person name" autocomplete="off" />
        <button type="submit" aria-label="Add person">+</button>
      </form>
      <p class="person-error" role="alert"${setupError?.team === key ? "" : " hidden"}>${esc(setupError?.team === key ? setupError.message : "")}</p>
    </div>`;
}

function roundScreen() {
  const round = currentRound(state.scoredRounds, ROUNDS);
  if (!round) return `<section class="screen"><p>The game is over.</p></section>`;
  const idx = state.scoredRounds.length;
  const { totalA, totalB } = currentTotals();
  return `
    <section class="screen" aria-label="Round">
      <div class="round-badge"><span class="round-num">Round ${idx + 1} / ${roundCount()}</span><span aria-hidden="true">·</span><span>${esc(round.category)}</span></div>
      <div class="left-col">
      <div class="clue-spotlight ${justRevealed ? "bloom" : ""}">
        <div class="clue-card ${state.revealed ? "revealed" : ""}${justRevealed ? " flip" : ""}" id="clue-card">
          <div class="clue-card-inner">
            <div class="clue-face clue-front">
              <img class="show-emblem" src="assets/emblem.svg" alt="" width="44" height="44" />
              <p class="clue-seal" aria-hidden="true">?</p>
              <p class="clue-front-label">The clue is on the way</p>
              <button class="clue-reveal-btn" data-action="reveal-clue">
                Reveal the clue
              </button>
            </div>
            <div class="clue-face clue-back">
              <p class="clue-revealed-text">${esc(round.clue)}</p>
            </div>
          </div>
        </div>
      </div>

      ${state.revealed ? `
        <div class="scoreboard" id="scoreboard">
          ${teamTotalCard(TEAM_A, totalA)}
          ${teamTotalCard(TEAM_B, totalB)}
        </div>
      ` : ``}
      </div>

      ${state.revealed ? `
        <div class="board-wrap">
          <div class="board" id="board">
            <div class="board-head">
              <span class="board-head-title">The Board</span>
              <span class="board-head-category">${esc(round.category)}</span>
              <span class="board-live"><span class="live-dot"></span>LIVE</span>
            </div>
            <ol class="board-list" aria-label="Answers">
              ${boardRows().map((row, i) => boardRow(row, i + 1)).join("")}
            </ol>
          </div>
          <div class="composer-dock">
            <div class="composer" id="composer">
              <input class="composer-text" id="answer-text" data-role="answer-text" type="text" maxlength="80" placeholder="Enter an answer…" aria-label="Answer text" autocomplete="off" />
              <p class="composer-match" id="composer-match" hidden></p>
              <p class="composer-error" id="composer-error" role="alert" hidden></p>
              <div class="composer-grid">
                <div class="composer-field">
                  <label>${teamDot(TEAM_A)}${esc(teamLabel(TEAM_A))}</label>
                  <input type="number" min="0" max="100" step="1" data-role="pct-a" placeholder="0" aria-label="Team A percent" />
                </div>
                <div class="composer-field">
                  <label>${teamDot(TEAM_B)}${esc(teamLabel(TEAM_B))}</label>
                  <input type="number" min="0" max="100" step="1" data-role="pct-b" placeholder="0" aria-label="Team B percent" />
                </div>
                <button class="btn composer-add" data-action="add-answer">Add answer</button>
              </div>
            </div>
            <button class="btn teal" data-action="end-round">Score the round</button>
          </div>
        </div>
      ` : ``}
    </section>`;
}

function teamTotalCard(key, total) {
  const isA = key === TEAM_A;
  return `
    <div class="team-total ${isA ? "A" : "B"}" aria-live="polite" aria-atomic="true">
      <span class="team-total-label">${teamDot(key)}${esc(teamLabel(key))}</span>
      <span class="team-points" data-team-total="${key}">${total}</span>
      <span class="team-points-label">${state.roster[key].people.length} player${state.roster[key].people.length === 1 ? "" : "s"}</span>
    </div>`;
}

// Answers, sorted ranked by combined score (top answer first — the show look).
function boardRows() {
  return state.answers
    .map((a, index) => ({ answer: normalizeAnswer(a), index }))
    .sort((x, y) => {
      const d = (y.answer.pctA + y.answer.pctB) - (x.answer.pctA + x.answer.pctB);
      if (d) return d;
      if (y.answer.pctA !== x.answer.pctA) return y.answer.pctA - x.answer.pctA;
      return x.answer.text.localeCompare(y.answer.text);
    });
}

function boardRow({ answer, index }, rank) {
  const usable = usableAnswer(answer);
  const lead = rank === 1;
  return `
    <li class="board-row${usable ? "" : " ineligible"}${lead ? " is-lead" : ""}${justMerged === index ? " just-edited" : ""}" data-index="${index}">
      <span class="board-rank">${rank}</span>
      <span class="board-text">${esc(answer.text)}</span>
      <div class="board-team A" data-team="A">
        <span class="board-bar-track"><span class="board-bar-fill bar-a" style="width:${answer.pctA}%"></span></span>
        <span class="board-pct"><input type="number" min="0" max="100" step="1" data-role="answer-pct" data-key="${TEAM_A}" data-index="${index}" value="${answer.pctA}" aria-label="${esc(teamLabel(TEAM_A))} percent" /><em>%</em></span>
      </div>
      <div class="board-team B" data-team="B">
        <span class="board-bar-track"><span class="board-bar-fill bar-b" style="width:${answer.pctB}%"></span></span>
        <span class="board-pct"><input type="number" min="0" max="100" step="1" data-role="answer-pct" data-key="${TEAM_B}" data-index="${index}" value="${answer.pctB}" aria-label="${esc(teamLabel(TEAM_B))} percent" /><em>%</em></span>
      </div>
      <button class="board-remove" data-action="remove-answer" data-index="${index}" aria-label="Remove answer ${esc(answer.text)}">×</button>
    </li>`;
}

// Fresh copy of a round's seeded answers (so edits don't rewrite the seed).
function seedAnswersFor(roundIdx) {
  const arr = state.seeds?.[roundIdx];
  if (!Array.isArray(arr)) return [];
  return arr.map((a) => ({ ...normalizeAnswer(a) }));
}

function currentTotals() {
  return {
    totalA: teamTotal(state.answers, TEAM_A),
    totalB: teamTotal(state.answers, TEAM_B),
  };
}

function confettiPieces() {
  // Deterministic scatter: position, delay and color hashed from the index.
  const colors = ["var(--accent)", "var(--team-b)", "#54D98C", "#FF8A80", "#FFE9A8"];
  let html = '<div class="confetti" aria-hidden="true">';
  for (let i = 0; i < 24; i++) {
    const x = 8 + ((i * 37) % 84);
    const delay = (i % 7) * 130;
    const color = colors[i % colors.length];
    const rot = (i * 53) % 360;
    html += `<span class="cf-piece" style="--cf-x:${x}%;--cf-delay:${delay}ms;--cf-rot:${rot}deg;background:${color}"></span>`;
  }
  return html + '</div>';
}

function summaryScreen() {
  const last = state.scoredRounds[state.scoredRounds.length - 1];
  if (!last) return `<section class="screen"><p>No round to score yet.</p></section>`;
  const winnerLabel = last.winner === "tie" ? "Tie" : esc(teamLabel(last.winner));
  const bannerTitle = last.winner === "tie" ? "It's a tie" : `${winnerLabel} wins`;
  return `
    <section class="screen" aria-label="Round summary">
      <div class="banner ${last.winner === "tie" ? "tie" : ""}">
        ${last.winner !== "tie" && justWon ? confettiPieces() : ""}
        <span class="banner-kicker">Round ${state.scoredRounds.length} · ${esc(last.category)}</span>
        <span class="banner-title">${bannerTitle}</span>
        <span class="banner-sub">${esc(teamLabel(TEAM_A))} ${last.totalA} · ${esc(teamLabel(TEAM_B))} ${last.totalB}</span>
      </div>
      <div class="results-grid">
        ${resultCard(TEAM_A, last.totalA, last.winner === TEAM_A ? "Round winner" : "")}
        ${resultCard(TEAM_B, last.totalB, last.winner === TEAM_B ? "Round winner" : "")}
      </div>
      ${last.answers.length ? `
        <div class="detail-list" aria-label="Answers">
          ${last.answers.map((a) => `
            <div class="detail-row">
              <span class="d-text">${esc(a.text)}</span>
              <span class="d-pct A">${a.pctA}%</span>
              <span class="d-pct B">${a.pctB}%</span>
            </div>`).join("")}
        </div>` : ""}
      <button class="btn" data-action="next-round">${state.scoredRounds.length === roundCount() ? "See the final result" : "Next round"}</button>
    </section>`;
}

function resultCard(key, total, sub) {
  const isA = key === TEAM_A;
  return `
    <div class="result-card">
      <span class="result-label">${esc(teamLabel(key))}</span>
      <span class="result-points">${total}</span>
      <span class="result-meta">${sub || (isA ? "first team" : "second team")}</span>
    </div>`;
}

function gameoverScreen() {
  const finals = finalTotals(state.scoredRounds);
  const winner = finalWinner(finals.totalA, finals.totalB);
  const winnerLabel = winner === "tie" ? "Tie" : esc(teamLabel(winner));
  const title = winner === "tie" ? "It's a tie" : `${winnerLabel} wins the game`;
  const A = state.roster.A;
  const B = state.roster.B;
  return `
    <section class="screen" aria-label="Game over">
      <div class="banner ${winner === "tie" ? "tie" : ""}">
        ${winner !== "tie" && justWon ? confettiPieces() : ""}
        <span class="banner-kicker">Final score</span>
        <span class="banner-title">${title}</span>
        <span class="banner-sub">${esc(teamLabel(TEAM_A))} ${finals.totalA} · ${esc(teamLabel(TEAM_B))} ${finals.totalB}</span>
      </div>
      <div class="results-grid">
        ${resultCard(TEAM_A, finals.totalA, `${A.people.length} player${A.people.length === 1 ? "" : "s"}`)}
        ${resultCard(TEAM_B, finals.totalB, `${B.people.length} player${B.people.length === 1 ? "" : "s"}`)}
      </div>
      <button class="btn play-again" data-action="play-again">Play again</button>
      <div class="panel roster-recap-panel">
        <p class="kicker">The roster</p>
        ${rosterRecap(TEAM_A)}
        ${rosterRecap(TEAM_B)}
      </div>
    </section>`;
}

function rosterRecap(key) {
  const t = state.roster[key];
  return `
    <div class="roster-team">
      <p class="roster-team-label">${teamDot(key)}${esc(teamLabel(key))}</p>
      <div class="roster-recap">
        ${t.people.map((p) => `<span class="person-chip"><span class="person-name">${esc(p)}</span></span>`).join("")}
      </div>
    </div>`;
}

// ---- actions ----

function setScreen(s) {
  state.screen = s;
  screenJustChanged = true;
  render();
  syncMusic();
}

let dockPadding = null;

/* The dock is fixed out of flow, so the screen needs bottom padding equal
   to the dock's height — otherwise the last answer hides under the dock.
   Skipped in the viewport-bounded landscape grid, which clips itself. */
function syncDockPadding() {
  const dock = app.querySelector(".composer-dock");
  const screen = app.querySelector('.screen[aria-label="Round"]');
  if (!dock || !screen) return;
  if (window.matchMedia("(max-height: 560px) and (orientation: landscape)").matches) return;
  const dockH = dock.offsetHeight;
  // measure the content without padding first
  screen.style.paddingBottom = "0px";
  const last = screen.querySelector(".board-wrap");
  const lastBottom = last ? last.getBoundingClientRect().bottom : screen.getBoundingClientRect().bottom;
  const dockTop = window.innerHeight - dockH;
  // Only pad when the content would be hidden under the dock; otherwise
  // the dead space would just show an empty band above the dock.
  const pad = lastBottom > dockTop - 12 ? dockH + 12 : 0;
  if (pad === dockPadding) return;
  dockPadding = pad;
  screen.style.paddingBottom = pad > 0 ? `${pad}px` : "0px";
}

function render() {
  const markup = state.screen === "setup" ? setupScreen()
    : state.screen === "round" ? roundScreen()
    : state.screen === "summary" ? summaryScreen()
    : gameoverScreen();
  app.innerHTML = markup;
  const screen = app.querySelector(".screen");
  if (screen && screenJustChanged) screen.classList.add("screen-anim");
  screenJustChanged = false;
  justRevealed = false;
  justWon = false;
  justMerged = null;
  dockPadding = null;
  syncDockPadding();
  if (state.screen === "summary" || state.screen === "gameover") {
    // The winner banner itself is the signal; the fanfare plays once when
    // the screen opened. It is never replayed on re-render.
  }
}

function action(name, el) {
  switch (name) {
    case "start-game": {
      const A = state.roster.A;
      const B = state.roster.B;
      if (A.people.length === 0 || B.people.length === 0) return;
      state.seeds = makeRunSeed(ROUNDS);
      state.scoredRounds = [];
      state.revealed = false;
      state.answers = seedAnswersFor(0);
      setScreen("round");
      persist();
      break;
    }
    case "remove-person": {
      const key = el.dataset.key;
      const i = Number(el.dataset.index);
      state.roster[key]?.people.splice(i, 1);
      persist();
      render();
      break;
    }
    case "reveal-clue": {
      if (state.revealed) return;
      state.revealed = true;
      justRevealed = true;
      playRevealSound();
      persist();
      render();
      syncMusic();
      break;
    }
    case "add-answer": {
      addAnswerFromComposer();
      break;
    }
    case "remove-answer": {
      state.answers.splice(Number(el.dataset.index), 1);
      persist();
      render();
      break;
    }
    case "end-round": {
      if (!state.revealed) return;
      // eslint-disable-line no-unused-vars
      const { totalA, totalB } = currentTotals();
      const winner = roundWinner(totalA, totalB);
      const round = currentRound(state.scoredRounds, ROUNDS);
      if (!round) return;
      state.scoredRounds.push({
        totalA, totalB, winner, category: round.category,
        answers: state.answers.filter(usableAnswer).map((a) => normalizeAnswer(a)),
      });
      state.answers = [];
      state.revealed = false;
      justWon = winner !== "tie";
      setScreen("summary");
      persist();
      if (winner !== "tie") playWinnerSound();
      break;
    }
    case "next-round": {
      if (gameIsOver(state.scoredRounds, ROUNDS)) {
        justWon = finalWinner(finalTotals(state.scoredRounds).totalA, finalTotals(state.scoredRounds).totalB) !== "tie";
        setScreen("gameover");
        persist();
        if (finalWinner(finalTotals(state.scoredRounds).totalA, finalTotals(state.scoredRounds).totalB) !== "tie") playWinnerSound();
      } else {
        state.answers = seedAnswersFor(state.scoredRounds.length);
        state.revealed = false;
        setScreen("round");
        persist();
      }
      break;
    }
    case "play-again": {
      state.scoredRounds = [];
      state.answers = [];
      state.seeds = [];
      state.revealed = false;
      setScreen("setup");
      persist();
      break;
    }
    case "reset-game": {
      state.scoredRounds = [];
      state.answers = [];
      state.seeds = [];
      state.revealed = false;
      state.screen = "setup";
      stopTheme();
      document.getElementById("settings-panel").hidden = true;
      document.getElementById("settings-toggle")?.setAttribute("aria-expanded", "false");
      render();
      persist();
      document.getElementById("settings-toggle")?.focus();
      break;
    }
    case "settings-toggle": {
      const panel = document.getElementById("settings-panel");
      const btn = document.getElementById("settings-toggle");
      const open = panel.hidden;
      panel.hidden = !open;
      btn.setAttribute("aria-expanded", String(open));
      break;
    }
    case "close-settings": {
      const panel = document.getElementById("settings-panel");
      panel.hidden = true;
      document.getElementById("settings-toggle")?.setAttribute("aria-expanded", "false");
      document.getElementById("settings-toggle")?.focus();
      break;
    }
  }
}

function setComposerError(message, field) {
  const err = document.getElementById("composer-error");
  document.querySelectorAll(".composer .error").forEach((f) => f.classList.remove("error"));
  if (err) { err.textContent = message; err.hidden = false; }
  if (field) field.classList.add("error");
  field?.focus();
  syncDockPadding();
}

function clearComposerError() {
  const err = document.getElementById("composer-error");
  document.querySelectorAll(".composer .error").forEach((f) => f.classList.remove("error"));
  if (err) { err.textContent = ""; err.hidden = true; }
  syncDockPadding();
}

function focusComposer() {
  const input = document.getElementById("answer-text");
  if (input) {
    const rect = input.getBoundingClientRect();
    if (rect.top >= 0 && rect.bottom <= window.innerHeight) {
      input.focus({ preventScroll: true });
    } else {
      input.focus();
    }
  }
}

function setMatchRowClasses() {
  const input = document.getElementById("answer-text");
  const text = (input?.value ?? "").trim();
  document.querySelectorAll(".board-row.match").forEach((row) => row.classList.remove("match"));
  const hint = document.getElementById("composer-match");
  if (!text) {
    if (hint) { hint.hidden = true; hint.textContent = ""; }
    return null;
  }
  const match = closestAnswer(text, state.answers);
  if (match && hint) {
    const name = state.answers[match.index]?.text ?? "";
    hint.hidden = false;
    hint.textContent = `Close to “${name}” — Add updates that row.`;
    const row = document.querySelector(`.board-row[data-index="${match.index}"]`);
    row?.classList.add("match");
    return match;
  }
  if (hint) { hint.hidden = true; hint.textContent = ""; }
  return null;
}

function addAnswerFromComposer() {
  const textEl = document.getElementById("answer-text");
  const aInput = document.querySelector('[data-role="pct-a"]');
  const bInput = document.querySelector('[data-role="pct-b"]');
  const text = (textEl?.value ?? "").trim();
  if (!text) {
    setComposerError("Type an answer first.", textEl);
    return;
  }
  const rawA = (aInput?.value ?? "").trim();
  const rawB = (bInput?.value ?? "").trim();
  const pctA = rawA === "" ? null : clampPct(rawA);
  const pctB = rawB === "" ? null : clampPct(rawB);
  const match = setMatchRowClasses();
  if (match) {
    // The typed answer is close to an existing row: update that row instead
    // of stacking a near-duplicate. Empty fields leave that side untouched.
    if (pctA === null && pctB === null) {
      setComposerError("Set at least one team's percentage.", rawA ? aInput : bInput);
      return;
    }
    const row = state.answers[match.index];
    if (pctA !== null) row.pctA = pctA;
    if (pctB !== null) row.pctB = pctB;
    justMerged = match.index;
    clearComposerError();
    const hint = document.getElementById("composer-match");
    if (hint) { hint.hidden = true; hint.textContent = ""; }
    persist();
    render();
    focusComposer();
    return;
  }
  if (pctA === null && pctB === null) {
    setComposerError("Set at least one team's percentage.", rawA ? aInput : bInput);
    return;
  }
  clearComposerError();
  state.answers.push({ text, pctA: pctA ?? 0, pctB: pctB ?? 0 });
  const hint = document.getElementById("composer-match");
  if (hint) { hint.hidden = true; hint.textContent = ""; }
  persist();
  render();
  focusComposer();
}

function refreshScoreboard() {
  const { totalA, totalB } = currentTotals();
  for (const [key, val] of [[TEAM_A, totalA], [TEAM_B, totalB]]) {
    const el = document.querySelector(`[data-team-total="${key}"]`);
    if (el && el.textContent !== String(val)) {
      el.textContent = String(val);
      el.classList.remove("pop");
      void el.offsetWidth; // restart the animation
      el.classList.add("pop");
    }
  }
}

// ---- events ----

document.getElementById("settings-toggle").addEventListener("click", () => action("settings-toggle"));
document.getElementById("settings-close").addEventListener("click", () => action("close-settings"));
document.getElementById("settings-toggle").addEventListener("keydown", (e) => {
  if (e.key === "Escape") action("close-settings");
});
document.getElementById("reset-game").addEventListener("click", () => action("reset-game"));
document.getElementById("setting-reveal").addEventListener("change", (e) => {
  state.settings.reveal = e.target.checked;
  persist();
});
document.getElementById("setting-winner").addEventListener("change", (e) => {
  state.settings.winner = e.target.checked;
  persist();
});
document.getElementById("setting-music").addEventListener("change", (e) => {
  state.settings.music = e.target.checked;
  persist();
  syncMusic();
});

app.addEventListener("input", (e) => {
  const t = e.target;
  const role = t.dataset.role;
  if (role === "answer-text") {
    clearComposerError();
    setMatchRowClasses();
  } else if (role === "pct-a" || role === "pct-b") {
    clearComposerError();
  }
  if (role === "team-name" || role === "person-input") {
    setupError = null;
    document.querySelectorAll(".person-error").forEach((el) => { el.hidden = true; el.textContent = ""; });
  }
  if (role === "team-name") {
    state.roster[t.dataset.key].name = t.value.slice(0, 40);
    persist();
  } else if (role === "answer-pct") {
    const i = Number(t.dataset.index);
    const key = t.dataset.key;
    const pct = clampPct(t.value);
    if (key === TEAM_A) state.answers[i].pctA = pct;
    else state.answers[i].pctB = pct;
    persist();
    // refresh totals in place without losing focus
    refreshScoreboard();
    // update the bar in place
    const row = t.closest(".board-row");
    const usable = usableAnswer(state.answers[i]);
    row?.classList.toggle("ineligible", !usable);
    const teamWrap = t.closest(".board-team");
    const fill = teamWrap?.querySelector(".board-bar-fill");
    if (fill) fill.style.width = `${pct}%`;
  }
});

app.addEventListener("submit", (e) => {
  const form = e.target;
  if (form.classList.contains("person-add")) {
    e.preventDefault();
    const key = form.dataset.key;
    const input = form.querySelector("[data-role='person-input']");
    const name = (input?.value ?? "").trim().slice(0, 60);
    if (!name) { input?.focus(); return; }
    const roster = state.roster[key];
    const dupe = roster.people.some((p) => p.toLowerCase() === name.toLowerCase());
    if (dupe) {
      setupError = { team: key, message: `"${name}" is already on this team.` };
      render();
      const field = document.querySelector(`form.person-add[data-key="${key}"] [data-role='person-input']`);
      field?.focus();
      return;
    }
    if (roster.people.length >= 50) {
      setupError = { team: key, message: "This team is full (50 people)." };
      render();
      const field = document.querySelector(`form.person-add[data-key="${key}"] [data-role='person-input']`);
      field?.focus();
      return;
    }
    roster.people.push(name);
    setupError = null;
    persist();
    render();
    return;
  }
});

app.addEventListener("click", (e) => {
  const el = e.target.closest("[data-action]");
  if (!el || !app.contains(el)) return;
  action(el.dataset.action, el);
});

// Enter key in the answer text box adds the answer (composer is just a form-less
// field; the button is a button, so we handle keydown).
app.addEventListener("keydown", (e) => {
  if (e.key !== "Enter") return;
  const t = e.target;
  const role = t.dataset?.role;
  if (role === "answer-text") { e.preventDefault(); addAnswerFromComposer(); }
});

// Escape closes an open settings panel from anywhere.
document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape") return;
  const panel = document.getElementById("settings-panel");
  if (panel && !panel.hidden) action("close-settings");
});

// Click anywhere outside the settings panel closes it.
document.addEventListener("click", (e) => {
  const wrap = document.querySelector(".settings-wrap");
  const panel = document.getElementById("settings-panel");
  if (!panel || panel.hidden) return;
  if (!wrap.contains(e.target)) action("close-settings");
});

window.addEventListener("resize", () => {
  dockPadding = null;
  syncDockPadding();
});

// ---- boot ----

function boot() {
  renderBulbs();
  screenJustChanged = true;
  document.getElementById("setting-reveal").checked = state.settings.reveal;
  document.getElementById("setting-winner").checked = state.settings.winner;
  document.getElementById("setting-music").checked = state.settings.music;
  render();
}

// Music pauses when the tab is hidden; resumes when it comes back if the
// game is still in the round screen.
document.addEventListener("visibilitychange", () => {
  if (document.hidden) stopTheme();
  else syncMusic();
});

// Resumed sessions (a game restored mid-round) start the theme on the first
// user gesture — the browser only lets us start audio from one.
document.addEventListener("pointerdown", () => syncMusic(), { once: true });
document.addEventListener("keydown", () => syncMusic(), { once: true });

boot();
