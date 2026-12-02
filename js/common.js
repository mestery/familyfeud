// Shared helpers for the master and display screens.

export const esc = (s) =>
  String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

// Fetch the JSON state of the game from this page's own port.
export async function fetchState() {
  try {
    const res = await fetch("/api/state", { cache: "no-store" });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null; // the server is between restarts
  }
}

// POST an action to the master (only the master port accepts them).
// `arg` is a number (sent as `index`), an object (sent as extra fields) or undefined.
export async function postAction(action, arg) {
  const body = arg === undefined
    ? { action }
    : typeof arg === "number"
      ? { action, index: arg }
      : { action, ...arg };
  try {
    const res = await fetch("/api/action", {
      method: "POST",
      cache: "no-store",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

// Poll the state every `interval` ms; call `onState` on every fresh payload.
// `immediate` renders once on boot before the first interval tick.
export function poll(onState, interval = 450, immediate = true) {
  let alive = true;
  let lastVersion = -1;
  async function tick() {
    const state = await fetchState();
    if (!alive || !state) return;
    // Already-same state: the display still needs to re-check its flash timer.
    onState(state);
  }
  if (immediate) tick();
  const id = setInterval(tick, interval);
  return () => { alive = false; clearInterval(id); };
}

// The gold arch and its bulbs: lights along a parabola that rises from the
// corners above the content. The parabola is the same shape as the SVG arch
// in the shell: dome peak at the top center, sweeping down toward the sides.
export function renderArch(selector = ".bulb-ring") {
  const ring = document.querySelector(selector);
  if (!ring) return;
  ring.innerHTML = "";
  const bulbs = 17;
  for (let i = 0; i < bulbs; i++) {
    const t = i / (bulbs - 1);
    const x = 1.5 + 97 * t; // % across the stage
    const y = 9 + 35 * Math.pow((x - 50) / 50, 2); // % of stage height
    const bulb = document.createElement("span");
    bulb.className = "bulb";
    bulb.style.left = `${x}%`;
    bulb.style.top = `${y}%`;
    bulb.style.setProperty("--delay", `${(i % 6) * 0.22}s`);
    ring.appendChild(bulb);
  }
}

// ---- Shared board look: the 10-cell cabinet flanked by gold side panels ----
// Used by both screens so the look stays identical. The cells carry only a
// status and an index, never the question text — the display must not leak
// unrevealed questions.

export function cellMarkup(cell, i) {
  const state = cell.status;
  const done = state === "done";
  const current = state === "current";
  const num = String(i + 1).padStart(2, "0");
  return `
    <div class="cell ${done ? "is-done" : ""} ${current ? "is-current" : ""}">
      <span class="cell-num">${done ? "✓" : num}</span>
      <span class="cell-text">${done ? "done" : current ? "current" : "&nbsp;"}</span>
    </div>`;
}

export function boardMarkup(state, cells) {
  const ta = state.teamScores?.A ?? 0;
  const tb = state.teamScores?.B ?? 0;
  return `
    <div class="board-wrap">
      <aside class="panel-side left panel-team" aria-label="Team A total score">
        <span class="panel-label">Team A</span>
        <span class="panel-number">${ta}</span>
      </aside>
      <div class="board-cabinet" aria-label="Game board">
        <div class="board-grid" role="grid">
          ${cells.map((cell, i) => cellMarkup(cell, i)).join("")}
        </div>
      </div>
      <aside class="panel-side right panel-team" aria-label="Team B total score">
        <span class="panel-label">Team B</span>
        <span class="panel-number">${tb}</span>
      </aside>
    </div>`;
}
