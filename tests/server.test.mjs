// Integration test for the two-port server: the master port serves the board
// (every answer with its points, team totals, active-team selector), and the
// display port serves the same game with only the current question (once the
// host reveals it) and the answers that have been revealed.
// The one thing that must not break: the display never shows an unrevealed answer.
import { spawn } from "node:child_process";
import { request as httpRequest } from "node:http";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { writeFileSync } from "node:fs";
import { readdirSync } from "node:fs";
import { rm } from "node:fs/promises";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");

let failures = 0;
const check = (label, cond) => {
  if (!cond) { failures++; console.log(`FAIL  ${label}`); }
};

const PORT_A = 18721;
const PORT_B = 18722;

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

  // Idle: master shows an empty idle board; display shows no question, zeroed teams.
  let m = await getMaster();
  let d = await getDisplay();
  check("idle: master phase is idle with zero questions", m.phase === "idle" && m.totalQuestions === 0);
  check("idle: master carries zeroed team scores", m.teamScores?.A === 0 && m.teamScores?.B === 0 && m.roundPoints === 0 && m.buzzes === 0);
  check("idle: display phase is idle and carries no answers", d.phase === "idle" && d.revealed.length === 0);

  // Start: 10 unique questions, one current, question hidden on both screens.
  await action({ action: "start" });
  m = await getMaster(); d = await getDisplay();
  check("start: master phase is playing, 10 questions, current 0", m.phase === "playing" && m.totalQuestions === 10 && m.current === 0);
  check("start: master shows all answers with points, active team A", m.answers.length >= 4 && m.answers.every((a) => Number(a.points) > 0) && m.activeTeam === "A");
  check("start: rotation is advertised before show", m.canRotate === true);
  check("start: display hides the question until shown", d.question === null && d.questionHidden === true);
  check("start: display carries zeroed team scores and no buzzes", d.teamScores?.A === 0 && d.teamScores?.B === 0 && d.buzzes === 0 && d.activeTeam === "A");
  const seenIds = new Set(m.cells.map((c) => c.id));
  check("start: 10 unique questions in the master payload", seenIds.size === 10);

  // Random teams: three headshots per team drawn from headshots/, disjoint and
  // real. The roster is whatever the directory holds — with fewer than six
  // images the game must still start with empty teams.
  let rosterFiles = [];
  try {
    rosterFiles = readdirSync(join(root, "headshots")).filter((f) => /\.(jpe?g|png)$/i.test(f));
  } catch { /* no headshots directory */ }
  if (rosterFiles.length >= 6) {
    const ta = d.teams?.A ?? [];
    const tb = d.teams?.B ?? [];
    check("start: display carries three players per team", ta.length === 3 && tb.length === 3);
    check("start: the two teams are disjoint and drawn from headshots/",
      ta.every((p) => rosterFiles.includes(p.file)) && tb.every((p) => rosterFiles.includes(p.file)) &&
      new Set([...ta, ...tb].map((p) => p.file)).size === 6 &&
      ta.every((p) => typeof p.name === "string" && p.name.length > 0));
  } else {
    check("start: without a roster the display carries empty teams",
      (d.teams?.A ?? []).length === 0 && (d.teams?.B ?? []).length === 0);
  }

  // Switch the active team: master and display follow.
  await action({ action: "setTeam", team: "B" });
  m = await getMaster(); d = await getDisplay();
  check("setTeam: master and display report Team B active", m.activeTeam === "B" && d.activeTeam === "B");
  await action({ action: "setTeam", team: "A" });
  m = await getMaster();
  check("setTeam: flipping back reports Team A active", m.activeTeam === "A");

  // Rotate the hidden question: master reports a swapped question, display stays hidden.
  const beforeQ = m.question;
  const rot = await action({ action: "rotateQuestion" });
  m = await getMaster(); d = await getDisplay();
  check("rotateQuestion: 200 and question swapped", rot.status === 200 && m.question !== beforeQ && m.cells.length === 10);
  check("rotateQuestion: display still hidden and unrevealed", d.questionHidden === true && d.question === null && d.revealed.length === 0);

  // Re-rotate once more (the spare pool advances)
  await action({ action: "rotateQuestion" });
  m = await getMaster();
  check("rotateQuestion: second rotation swaps again", m.current === 0 && m.question !== beforeQ && m.question !== d.question);

  // Show the question: display reveals it; master reflects it.
  await action({ action: "showQuestion" });
  m = await getMaster(); d = await getDisplay();
  check("showQuestion: master reports questionShown", m.questionShown === true);
  check("showQuestion: display reveals the question", d.question === m.question && d.questionHidden === false);

  // Rotation is refused once the question is shown.
  const refusedRot = await action({ action: "rotateQuestion" });
  check("rotateQuestion: refused with 400 after reveal", refusedRot.status === 400);

  // Reveal: answer appears on the display with its points; master accrues the round points;
  // the team totals stay zero until the round ends.
  const firstAnswer = m.answers[0];
  await action({ action: "reveal", index: 0 });
  let d1 = await getDisplay();
  let m1 = await getMaster();
  check("reveal: display shows exactly the one revealed answer",
    d1.revealed.length === 1 && d1.revealed[0].text === firstAnswer.text && d1.revealed[0].points === firstAnswer.points);
  check("reveal: display does not leak other answers",
    d1.revealed.every((a) => a.text === firstAnswer.text));
  check("reveal: master accrues round points; team totals untouched",
    m1.roundPoints === firstAnswer.points && m1.teamScores.A === 0 && m1.teamScores.B === 0);

  // Theme toggle: the master can flip the theme on and off; the display carries the flag.
  await action({ action: "toggleTheme" });
  m = await getMaster(); d = await getDisplay();
  check("toggleTheme: both payloads report the theme on", m.themeOn === true && d.themeOn === true);
  await action({ action: "toggleTheme" });
  m = await getMaster(); d = await getDisplay();
  check("toggleTheme: second toggle reports the theme off", m.themeOn === false && d.themeOn === false);

  // Idempotent reveal: nothing doubles.
  await action({ action: "reveal", index: 0 });
  m1 = await getMaster();
  check("reveal: re-reveal is a no-op", m1.roundPoints === firstAnswer.points && m1.revealedCount === 1);

  // Buzz: display reports the flash and the running buzz count.
  await action({ action: "buzz" });
  d1 = await getDisplay();
  check("buzz: display reports the flash and one buzz used", d1.buzzActive === true && d1.buzzes === 1);
  await new Promise((r) => setTimeout(r, 1900));
  d1 = await getDisplay();
  check("buzz: flash clears after ~2 seconds", d1.buzzActive === false && d1.buzzes === 1);

  // Third buzz hands the round to the other team; thereafter buzzing is refused.
  await action({ action: "buzz" });
  await action({ action: "buzz" });
  m = await getMaster(); d = await getDisplay();
  check("buzz: third buzz flips the active team to Team B", m.buzzes === 3 && m.activeTeam === "B" && d.activeTeam === "B");
  const refused = await action({ action: "buzz" });
  check("buzz: fourth buzz refused with 400", refused.status === 400);

  // Bank the round: the third buzz handed this round to Team B, so Team B banks the points.
  await action({ action: "next" });
  m = await getMaster(); d = await getDisplay();
  check("next: round points banked to the winning team", m.teamScores.A === 0 && m.teamScores.B === firstAnswer.points && m.roundPoints === 0);
  check("next: display shows the banked total and hides the next question", d.teamScores.B === firstAnswer.points && d.questionHidden === true && d.question === null);

  // Advance through the game: after 9 more nexts the game is over.
  for (let i = 0; i < 8; i++) await action({ action: "next" });
  m = await getMaster(); d = await getDisplay();
  check("advance: still playing, current 9", m.phase === "playing" && m.current === 9);
  await action({ action: "next" });
  m = await getMaster(); d = await getDisplay();
  check("advance: 10 nexts ends the game as over", m.phase === "over" && m.current === 10);
  check("over: display reports phase over with final totals", d.phase === "over" && d.teamScores.A === 0 && d.teamScores.B === firstAnswer.points);

  // New game: fresh 10 unique questions and zeroed teams.
  await action({ action: "new" });
  m = await getMaster();
  check("new: playing again with zeroed teams and 10 fresh questions",
    m.phase === "playing" && m.current === 0 && m.teamScores.A === 0 && m.teamScores.B === 0 && m.roundPoints === 0 && m.buzzes === 0 && m.questionShown === false && m.totalQuestions === 10 &&
    new Set(m.cells.map((c) => c.id)).size === 10);
  if (rosterFiles.length >= 6) {
    const dNew = await getDisplay();
    const taN = dNew.teams?.A ?? [];
    const tbN = dNew.teams?.B ?? [];
    check("new: teams are drawn again for the fresh game",
      taN.length === 3 && tbN.length === 3 &&
      new Set([...taN, ...tbN].map((p) => p.file)).size === 6);
  }

  // Static whitelist: the theme, buzzer and dinger serve on both ports with the right MIME;
  // arbitrary paths and outside files stay 404.
  for (const file of ["/assets/Family_Feud_Theme.mp3", "/assets/Family_Feud_Buzzer.mp3", "/assets/correct_dinger.mp3"]) {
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

  // Headshots: roster images serve as images on both ports; anything outside
  // the scanned headshots/ set stays 404, including traversal attempts.
  if (rosterFiles.length > 0) {
    const shot = rosterFiles[0];
    for (const port of [PORT_A, PORT_B]) {
      const res = await fetch(url(port, `/headshots/${encodeURIComponent(shot)}`));
      check(`static: /headshots/${shot} serves as an image on port ${port}`,
        res.status === 200 && /^image\/(jpeg|png)/.test(res.headers.get("content-type") ?? ""));
    }
    for (const port of [PORT_A, PORT_B]) {
      const missing = await fetch(url(port, "/headshots/NoSuch_Person.jpeg"));
      check(`static: an unknown headshot is 404 on port ${port}`, missing.status === 404);
      const traversal = await fetch(url(port, "/headshots/..%2Fserver.mjs"));
      check(`static: headshot path traversal is 404 on port ${port}`, traversal.status === 404);
    }
  }

  // Byte ranges: an iOS <audio> element streams the mp3 with a Range header, so
  // the server must honor it. A simple "bytes=start-end" gets a 206 with exactly
  // that slice; an open-ended range gets the tail; an unsatisfiable range gets a
  // 416; a plain GET still gets the whole file and advertises Accept-Ranges.
  const plain = await fetch(url(PORT_B, "/assets/correct_dinger.mp3"));
  const plainBytes = Buffer.from(await plain.arrayBuffer());
  check("static: plain GET serves the whole mp3 and advertises Accept-Ranges",
    plain.status === 200 && plain.headers.get("accept-ranges") === "bytes" && plainBytes.length > 0);
  const ranged = await fetch(url(PORT_B, "/assets/correct_dinger.mp3"), { headers: { Range: "bytes=10-19" } });
  const rangedBytes = Buffer.from(await ranged.arrayBuffer());
  check("static: a byte range returns 206 with exactly that slice and Content-Range",
    ranged.status === 206 && rangedBytes.length === 10 &&
    rangedBytes.equals(plainBytes.subarray(10, 20)) &&
    ranged.headers.get("content-range") === `bytes 10-19/${plainBytes.length}`);
  const tail = await fetch(url(PORT_B, "/assets/correct_dinger.mp3"), { headers: { Range: "bytes=20-" } });
  const tailBytes = Buffer.from(await tail.arrayBuffer());
  check("static: an open-ended range returns the tail of the file",
    tail.status === 206 && tailBytes.length === plainBytes.length - 20);
  const badRange = await fetch(url(PORT_B, "/assets/correct_dinger.mp3"), { headers: { Range: `bytes=${plainBytes.length + 100}-` } });
  check("static: an unsatisfiable range returns 416", badRange.status === 416);

  // Display port refuses actions, and rejects the well-formed one too.
  const displayRefused = await fetch(url(PORT_B, "/api/action"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "start" }),
  });
  check("display: actions refused with 403", displayRefused.status === 403);

  // The display page carries no unrevealed answers in its HTML.
  const displayHtml = await fetch(url(PORT_B, "/")).then((r) => r.text());
  check("display page: serves display.html, not the master page",
    /<title>[^<]+/.test(displayHtml) && !displayHtml.includes("Master screen"));

  // Invalid actions are rejected, not crashed.
  const bad = await action({ action: "bogus" });
  check("bad action: rejected with 400", bad.status === 400);
  const badTeam = await action({ action: "setTeam", team: "C" });
  check("bad team: rejected with 400", badTeam.status === 400);

  // Cross-origin guard: a browser POST from another origin is refused with 403
  // even with a well-formed JSON body; same-origin and Origin-less (curl-style)
  // requests still go through. Raw http.request, because fetch forbids setting
  // Origin by hand.
  const postRaw = (headers, body) => new Promise((resolve) => {
    const req = httpRequest(url(PORT_A, "/api/action"), {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
    }, (res) => {
      let text = "";
      res.on("data", (d) => { text += d; });
      res.on("end", () => resolve({ status: res.statusCode, body: text }));
    });
    req.on("error", () => resolve({ status: 0, body: "" }));
    req.end(body);
  });
  const mBefore = await getMaster();
  const evil = await postRaw({ Origin: "http://evil.example" }, JSON.stringify({ action: "new" }));
  check("origin: cross-origin action refused with 403", evil.status === 403);
  m = await getMaster();
  check("origin: refused cross-origin request changed nothing", m.phase === "playing" && m.version === mBefore.version);
  const sameOrigin = await postRaw({ Origin: `http://127.0.0.1:${PORT_A}` }, JSON.stringify({ action: "setTeam", team: "B" }));
  check("origin: same-origin action allowed with 200", sameOrigin.status === 200);
  await action({ action: "setTeam", team: "A" });
  const noOrigin = await postRaw({}, JSON.stringify({ action: "toggleTheme" }));
  check("origin: Origin-less request allowed with 200", noOrigin.status === 200);
  await action({ action: "toggleTheme" });

  // Oversized body: refused with 400, and the server keeps answering afterwards.
  const big = await fetch(url(PORT_A, "/api/action"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "reveal", index: 0, pad: "x".repeat(11 * 1024) }),
  });
  check("body: oversized body refused with 400", big.status === 400);
  m = await getMaster();
  check("body: oversized request changed nothing", m.phase === "playing");

  // Oversized body then an abrupt disconnect: the server must survive and
  // still serve state (the readBody callback races the destroyed socket).
  await new Promise((resolve) => {
    const req = httpRequest(url(PORT_A, "/api/action"), {
      method: "POST",
      headers: { "Content-Type": "application/json", "Content-Length": String(20 * 1024) },
    }, (res) => { res.resume(); res.on("end", resolve); });
    req.on("error", () => resolve());
    req.write("x".repeat(11 * 1024));
    req.destroy();
  });
  m = await getMaster();
  check("body: server survives an aborted oversized upload", m.phase === "playing" && m.current === 0);

  // Bad port env fails fast with a clear error instead of binding a random port.
  const badEnv = await new Promise((resolve) => {
    const bad = spawn("node", ["server.mjs"], {
      cwd: root,
      env: { ...process.env, MASTER_PORT: "not-a-port", DISPLAY_PORT: String(PORT_B) },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let log = "";
    bad.stderr.on("data", (d) => { log += d; });
    bad.on("exit", (code) => resolve({ code, log }));
  });
  check("ports: invalid MASTER_PORT fails fast", badEnv.code !== 0 && /MASTER_PORT/.test(badEnv.log));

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
