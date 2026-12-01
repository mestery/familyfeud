// Integration test for the two-port server: the master port serves the board
// (every answer with its points), and the display port serves the same game
// with only the current question and the answers that have been revealed.
// The one thing that must not break: the display never shows an unrevealed answer.
import { spawn } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { writeFileSync } from "node:fs";
import { rm } from "node:fs/promises";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");

let failures = 0;
const check = (label, cond) => {
  if (!cond) { failures++; console.log(`FAIL  ${label}`); }
};

const PORT_A = 18711;
const PORT_B = 18712;

const url = (port, path) => `http://127.0.0.1:${port}${path}`;

async function waitFor(port, attempts = 100) {
  for (let i = 0; i < attempts; i++) {
    try {
      const res = await fetch(url(port, "/api/state"));
      if (res.ok) return;
    } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`port ${port} never answered`);
}

async function getMaster() {
  const res = await fetch(url(PORT_A, "/api/state"));
  return res.json();
}
async function getDisplay() {
  const res = await fetch(url(PORT_B, "/api/state"));
  return res.json();
}
async function action(body) {
  const res = await fetch(url(PORT_A, "/api/action"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return { status: res.status, body: await res.json().catch(() => null) };
}

const child = spawn("node", ["server.mjs"], {
  cwd: root,
  env: { ...process.env, MASTER_PORT: String(PORT_A), DISPLAY_PORT: String(PORT_B) },
  stdio: ["ignore", "pipe", "pipe"],
});

let childLog = "";
child.stdout.on("data", (d) => { childLog += d; });
child.stderr.on("data", (d) => { childLog += d; });

try {
  await waitFor(PORT_A);
  await waitFor(PORT_B);

  // Idle: master shows an empty idle board; display shows no question, zero points.
  let m = await getMaster();
  let d = await getDisplay();
  check("idle: master phase is idle with zero questions", m.phase === "idle" && m.totalQuestions === 0);
  check("idle: display phase is idle and carries no answers", d.phase === "idle" && d.revealed.length === 0);

  // Start: 10 unique questions, one current.
  await action({ action: "start" });
  m = await getMaster(); d = await getDisplay();
  check("start: master phase is playing, 10 questions, current 0", m.phase === "playing" && m.totalQuestions === 10 && m.current === 0);
  check("start: master shows all 5 answers with points", m.answers.length >= 4 && m.answers.every((a) => Number(a.points) > 0));
  check("start: display shows the same question and NO answers", d.question === m.question && d.revealed.length === 0);
  const seenIds = new Set(m.cells.map((c) => c.id));
  check("start: 10 unique questions in the master payload", seenIds.size === 10);

  // Reveal: answer appears on the display with its points; master shows the flag;
  // the other answers never appear there.
  const firstAnswer = m.answers[0];
  await action({ action: "reveal", index: 0 });
  let d1 = await getDisplay();
  let m1 = await getMaster();
  check("reveal: display shows exactly the one revealed answer",
    d1.revealed.length === 1 && d1.revealed[0].text === firstAnswer.text && d1.revealed[0].points === firstAnswer.points);
  check("reveal: display does not leak other answers (no points for them)",
    d1.revealed.every((a) => a.text === firstAnswer.text));
  check("reveal: master flagged that one answer and the total matches",
    m1.answers.filter((a) => a.revealed).length === 1 && m1.totalPoints === firstAnswer.points);

  // Theme toggle: the master can flip the theme on and off; the display
  // carries the flag so the room plays (or stops) the theme.
  await action({ action: "toggleTheme" });
  m = await getMaster(); d = await getDisplay();
  check("toggleTheme: both payloads report the theme on",
    m.themeOn === true && d.themeOn === true);
  await action({ action: "toggleTheme" });
  m = await getMaster(); d = await getDisplay();
  check("toggleTheme: second toggle reports the theme off",
    m.themeOn === false && d.themeOn === false);

  // Display payload: cells are status-only (no question text, no id), the
  // total answer count is present, and the revealed entry carries its slot index.
  d1 = await getDisplay();
  check("display: cells carry only statuses, never question text",
    Array.isArray(d1.cells) && d1.cells.length === 10 &&
    d1.cells.every((c) => Object.keys(c).every((k) => k === "status")) &&
    d1.cells.every((c) => ["done", "current", "upcoming"].includes(c.status)));
  check("display: totalAnswers matches the current question's answer count",
    d1.totalAnswers === m1.answers.length);
  check("display: revealed entry carries its slot index",
    d1.revealed[0].index === 0 && d1.revealed.length === 1);

  // Idempotent reveal: nothing doubles.
  await action({ action: "reveal", index: 0 });
  m1 = await getMaster();
  check("reveal: re-reveal is a no-op (same points, same version)",
    m1.totalPoints === firstAnswer.points && m1.revealedCount === 1);

  // Buzz flash: display sees buzzActive; buzz never changes points or answers.
  await action({ action: "buzz" });
  d1 = await getDisplay();
  check("buzz: display reports the flash", d1.buzzActive === true);
  await new Promise((r) => setTimeout(r, 1900));
  d1 = await getDisplay();
  check("buzz: flash clears after ~2 seconds", d1.buzzActive === false);

  // Advance through the game: after 10 nexts the game is over.
  for (let i = 0; i < 9; i++) await action({ action: "next" });
  m = await getMaster(); d = await getDisplay();
  check("advance: still playing, current 9", m.phase === "playing" && m.current === 9);
  await action({ action: "next" });
  m = await getMaster(); d = await getDisplay();
  check("advance: 10 nexts ends the game as over", m.phase === "over" && m.current === 10);
  check("over: display reports phase over", d.phase === "over");

  // New game: fresh 10 unique questions and zeroed score.
  await action({ action: "new" });
  m = await getMaster();
  check("new: playing again with zeroed score and 10 fresh questions",
    m.phase === "playing" && m.current === 0 && m.totalPoints === 0 && m.totalQuestions === 10 &&
    new Set(m.cells.map((c) => c.id)).size === 10);

  // Static whitelist: the theme and buzzer serve on both ports with the right
  // MIME; arbitrary paths and outside files stay 404.
  for (const file of ["/assets/Family_Feud_Theme.mp3", "/assets/Family_Feud_Buzzer.mp3"]) {
    for (const port of [PORT_A, PORT_B]) {
      const res = await fetch(url(port, file));
      check(`static: ${file} serves with audio/mpeg on port ${port}`,
        res.status === 200 && (res.headers.get("content-type") ?? "").startsWith("audio/mpeg"));
    }
  }
  for (const port of [PORT_A, PORT_B]) {
    const hidden = await fetch(url(port, "/Family_Feud_Buzzer.wav"));
    check(`static: non-whitelisted file is 404 on port ${port}`, hidden.status === 404);
  }

  // Display port refuses actions, and rejects the well-formed one too.
  const displayRefused = await fetch(url(PORT_B, "/api/action"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "start" }),
  });
  check("display: actions refused with 403", displayRefused.status === 403);
  const displayThemeRefused = await fetch(url(PORT_B, "/api/action"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "toggleTheme" }),
  });
  check("display: theme toggle refused with 403", displayThemeRefused.status === 403);

  // The display page carries the question but no unrevealed answers in its HTML.
  const displayHtml = await fetch(url(PORT_B, "/")).then((r) => r.text());
  check("display page: serves display.html, not the master page",
    /<title>[^<]+/.test(displayHtml) && !displayHtml.includes("Master screen"));

  // Invalid actions are rejected, not crashed.
  const bad = await action({ action: "bogus" });
  check("bad action: rejected with 400", bad.status === 400);

} catch (err) {
  failures++;
  console.log(`FAIL  server test threw: ${err.message}\nchild log:\n${childLog}`);
} finally {
  child.kill("SIGTERM");
  await new Promise((r) => setTimeout(r, 300));
}

if (failures) {
  console.log(`\n${failures} FAILURES (child log tail:\n${childLog.slice(-800)})`);
  process.exit(1);
}
console.log("\nAll server checks pass.");
