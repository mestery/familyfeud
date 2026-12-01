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
export async function postAction(action, index) {
  const body = index === undefined ? { action } : { action, index };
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
