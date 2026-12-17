// Two-port Family Feud server.
//
// One process serves two ports over plain HTTP:
//   - the master port  (default 8765): the master screen — the 10-cell
//     progress board, the current question, every answer with its points,
//     the buzzer, and the game controls. This is what the host drives.
//   - the display port (default 8766): the display board — for the room.
//     It sees the current question and only the answers that have been
//     revealed, plus the buzzer flash. It is read-only.
//
// Both ports poll /api/state on their own port and both read the same in-memory
// game, so the two screens stay in step without networking beyond localhost.
//
//   MASTER_PORT=8765 DISPLAY_PORT=8766 node server.mjs
//
// No dependencies; only node:* modules.

import { createServer } from "node:http";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import {
  idleGame,
  startGame,
  newGame,
  revealAnswer,
  showQuestion,
  rotateQuestion,
  setTeam,
  buzz,
  nextQuestion,
  toggleTheme,
  BUZZERS_PER_ROUND,
  GAME_SIZE,
} from "./lib/game.mjs";

const here = dirname(fileURLToPath(import.meta.url));

// Fail fast on a bad port: Number("abc") is NaN and listen(NaN) silently
// binds a random ephemeral port, leaving the host unable to find the board.
const parsePort = (name, fallback) => {
  const raw = process.env[name] ?? String(fallback);
  const port = Number(raw);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`${name} must be an integer port between 1 and 65535, got "${raw}"`);
  }
  return port;
};
const MASTER_PORT = parsePort("MASTER_PORT", 8765);
const DISPLAY_PORT = parsePort("DISPLAY_PORT", 8766);

const questions = JSON.parse(readFileSync(join(here, "data", "questions.json"), "utf8"));
if (!Array.isArray(questions.questions) || questions.questions.length < GAME_SIZE) {
  throw new Error(`expected at least ${GAME_SIZE} questions in data/questions.json, got ${questions.questions?.length}`);
}

// The headshot roster: every image in headshots/ becomes a playable person.
// The directory is optional (and gitignored) — without it the game simply has
// no teams to show. The file set doubles as the static-file whitelist for
// /headshots/<name>, so nothing outside this directory can ever be served.
const HEADSHOT_EXT = /\.(jpe?g|png)$/i;
const headshotFiles = (() => {
  try {
    // withFileTypes + isFile: a directory named like an image must never
    // enter the roster, or serving it would 500 on every request.
    return readdirSync(join(here, "headshots"), { withFileTypes: true })
      .filter((e) => e.isFile() && HEADSHOT_EXT.test(e.name))
      .map((e) => e.name)
      .sort();
  } catch {
    return []; // no headshots directory: no roster, no headshot serving
  }
})();
const HEADSHOT_SET = new Set(headshotFiles);
const prettyName = (file) => file.replace(HEADSHOT_EXT, "").split("_").join(" ");
const roster = headshotFiles.map((file) => ({ file, name: prettyName(file) }));

// The one shared game. Only the master port can mutate it.
let game = idleGame();

const masterPayload = (now) => {
  const totalQuestions = game.questions.length;
  const total = totalQuestions;
  const question = game.current < totalQuestions ? game.questions[game.current] : null;
  const answers = question?.answers ?? [];
  const maxPoints = game.questions.reduce((s, q) => s + q.answers.reduce((x, a) => x + a.points, 0), 0);
  return {
    phase: game.phase,
    current: game.current,
    totalQuestions: total,
    question: question ? question.question : null,
    questionId: question ? question.id : null,
    answers: answers.map((a, i) => ({
      rank: a.rank,
      text: a.text,
      points: a.points,
      revealed: game.revealed.includes(i),
    })),
    revealedCount: game.revealed.length,
    roundPoints: game.roundPoints,
    teamScores: { ...game.teamScores },
    activeTeam: game.activeTeam,
    buzzes: game.buzzes,
    maxBuzzers: BUZZERS_PER_ROUND,
    questionShown: game.questionShown,
    maxPoints,
    buzzActive: game.buzzUntil > now,
    themeOn: game.themeOn,
    serverNow: now,
    version: game.version,
    cells: game.questions.map((q, i) => ({
      id: q.id,
      question: q.question,
      status: i < game.current ? "done" : i === game.current ? "current" : "upcoming",
    })),
    canRotate: (() => {
      if (game.phase !== "playing" || game.questionShown || game.revealed.length > 0) return false;
      const unavailable = new Set([...game.questions.map((q) => q.id), ...game.rotatedOut]);
      return questions.questions.some((q) => !unavailable.has(q.id));
    })(),
  };
};

const displayPayload = (now) => {
  const totalQuestions = game.questions.length;
  const question = game.current < totalQuestions ? game.questions[game.current] : null;
  const answers = question?.answers ?? [];
  // The question stays hidden on the display until the host shows it — the two
  // teams ring in (external ringers) and try to answer first.
  const questionShown = game.questionShown === true;
  // The display must never see an unrevealed answer. This is the load-bearing
  // property of the two-port split: only revealed answers are sent here.
  // The revealed entries additionally carry their slot index (rank position)
  // so the display can show the same slot the answer occupies, face-up.
  const revealed = answers
    .map((a, i) => ({ ...a, index: i }))
    .filter((a) => game.revealed.includes(a.index));
  const maxPoints = game.questions.reduce((s, q) => s + q.answers.reduce((x, a) => x + a.points, 0), 0);
  return {
    phase: game.phase,
    current: game.current,
    totalQuestions,
    question: questionShown && question ? question.question : null,
    questionId: questionShown && question ? question.id : null,
    questionHidden: !questionShown,
    // Cell statuses only — no question text. Same 10-cell board as the master,
    // but the display must never leak the questions.
    cells: game.questions.map((_, i) => ({
      status: i < game.current ? "done" : i === game.current ? "current" : "upcoming",
    })),
    totalAnswers: answers.length,
    revealed: revealed.map((a) => ({ rank: a.rank, text: a.text, points: a.points, index: a.index })),
    revealedCount: revealed.length,
    roundPoints: game.roundPoints,
    teamScores: { ...game.teamScores },
    activeTeam: game.activeTeam,
    teams: game.teams, // the random roster, shown as headshots on the display
    buzzes: game.buzzes,
    maxBuzzers: BUZZERS_PER_ROUND,
    maxPoints,
    buzzActive: game.buzzUntil > now,
    buzzUntil: game.buzzUntil,
    themeOn: game.themeOn,
    serverNow: now,
    version: game.version,
  };
};

// ---- Static files: whitelist only, never any path outside the game. ----
const STATIC_MIME = new Map([
  [".html", "text/html; charset=utf-8"],
  [".css", "text/css; charset=utf-8"],
  [".js", "text/javascript; charset=utf-8"],
  [".svg", "image/svg+xml"],
  [".json", "application/json; charset=utf-8"],
  [".png", "image/png"],
  [".jpg", "image/jpeg"],
  [".jpeg", "image/jpeg"],
  [".ico", "image/x-icon"],
  [".mp3", "audio/mpeg"],
]);

const ALLOWED_STATIC = new Set([
  "/css/styles.css",
  "/js/common.js",
  "/js/master.js",
  "/js/display.js",
  "/js/sounds.js",
  "/assets/emblem.svg",
  "/assets/Family_Feud_Theme.mp3",
  "/assets/Family_Feud_Buzzer.mp3",
  "/assets/correct_dinger.mp3",
]);

function safeStaticPath(urlPath) {
  const p = normalize(urlPath === "/" ? "/" : urlPath.replace(/^\/+/, ""));
  if (p.startsWith("..")) return null;
  // Headshots live outside the static whitelist: only the exact file names
  // scanned from headshots/ at boot are servable, and only from that directory.
  const headshot = /^headshots\/([^/]+)$/.exec(p);
  if (headshot) {
    if (!HEADSHOT_SET.has(headshot[1])) return null;
    const full = join(here, "headshots", headshot[1]);
    return statSync(full, { throwIfNoEntry: false }) ? full : null;
  }
  if (!ALLOWED_STATIC.has("/" + p)) return null;
  const full = join(here, p);
  if (!statSync(full, { throwIfNoEntry: false })) return null;
  return full;
}

// ---- Response helpers ----
function send(res, status, body, headers = {}) {
  res.writeHead(status, {
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    ...headers,
  });
  res.end(body);
}

function sendJson(res, status, obj, headers = {}) {
  send(res, status, JSON.stringify(obj), { "Content-Type": "application/json; charset=utf-8", ...headers });
}

function sendHtml(res, status, html, headers = {}) {
  send(res, status, html, { "Content-Type": "text/html; charset=utf-8", ...headers });
}

// ---- Action handling (master port only) ----
const ACTIONS = new Set(["start", "new", "reveal", "showQuestion", "rotateQuestion", "setTeam", "buzz", "next", "reset", "toggleTheme"]);

function handleAction(body, now) {
  const action = body?.action;
  if (typeof action !== "string" || !ACTIONS.has(action)) {
    return { status: 400, error: `unknown action "${action}"` };
  }
  switch (action) {
    case "start": {
      // Idempotent: starting an already-playing game changes nothing.
      if (game.phase === "idle") game = startGame(questions.questions, Math.random, undefined, roster);
      return { status: 200 };
    }
    case "new": {
      game = newGame(questions.questions, Math.random, undefined, roster);
      return { status: 200 };
    }
    case "reveal": {
      const idx = Number(body.index);
      if (!Number.isInteger(idx) || idx < 0) return { status: 400, error: "reveal needs an integer index" };
      game = revealAnswer(game, idx);
      return { status: 200 };
    }
    case "buzz": {
      if (game.phase === "playing" && game.buzzes >= BUZZERS_PER_ROUND) {
        return { status: 400, error: "no buzzers left this round" };
      }
      game = buzz(game, now);
      return { status: 200 };
    }
    case "showQuestion": {
      game = showQuestion(game);
      return { status: 200 };
    }
    case "rotateQuestion": {
      // Swap the current question for the next unused one from the pool — only
      // while it is still hidden and unrevealed, so the room never sees a swap.
      const before = game;
      game = rotateQuestion(game, questions.questions);
      if (game === before) return { status: 400, error: "cannot rotate: the question is already revealed, or no unused question remains" };
      return { status: 200 };
    }
    case "setTeam": {
      const team = body.team;
      if (team !== "A" && team !== "B") return { status: 400, error: "team must be \"A\" or \"B\"" };
      game = setTeam(game, team);
      return { status: 200 };
    }
    case "next": {
      game = nextQuestion(game);
      return { status: 200 };
    }
    case "toggleTheme": {
      game = toggleTheme(game);
      return { status: 200 };
    }
    case "reset": {
      game = idleGame();
      return { status: 200 };
    }
  }
}

// ---- The per-port handlers ----
function handleRequest(req, res, { isMaster }) {
  const now = Date.now();
  const url = new URL(req.url, "http://localhost");
  const path = url.pathname;

  try {
    // API first.
    if (path === "/api/state" && req.method === "GET") {
      if (isMaster) sendJson(res, 200, masterPayload(now));
      else sendJson(res, 200, displayPayload(now));
      return;
    }
    if (path === "/api/action") {
      if (req.method !== "POST") { sendJson(res, 405, { error: "method not allowed" }); return; }
      if (!isMaster) { sendJson(res, 403, { error: "the display port is read-only" }); return; }
      // Same-origin only: browsers always send Origin on cross-origin POSTs
      // (even mode:"no-cors" with text/plain), so this refuses the one remote
      // way to drive the game — a malicious page in the host's browser.
      // Non-browser clients send no Origin and are unaffected.
      const origin = req.headers.origin;
      const host = req.headers.host;
      if (origin !== undefined && (!host || origin !== `http://${host}`)) {
        sendJson(res, 403, { error: "cross-origin actions are refused" });
        return;
      }
      readBody(req, (err, body) => {
        // The callback can land after the client hung up — never write to a
        // finished or destroyed response, and never let a throw escape.
        if (res.writableEnded || res.destroyed) return;
        try {
          if (err) { sendJson(res, 400, { error: "could not read request body" }); return; }
          let parsed;
          try { parsed = body ? JSON.parse(body) : {}; } catch { sendJson(res, 400, { error: "body is not JSON" }); return; }
          const result = handleAction(parsed, now);
          if (result.error) { sendJson(res, result.status, { error: result.error }); return; }
          sendJson(res, 200, masterPayload(now));
        } catch {
          if (!res.writableEnded) sendJson(res, 500, { error: "internal error" });
        }
      });
      return;
    }

    // Pages and whitelisted static files.
    if (path === "/" && req.method === "GET") {
      const file = isMaster ? "index.html" : "display.html";
      const full = join(here, file);
      const html = readFileSync(full, "utf8");
      sendHtml(res, 200, html);
      return;
    }
    if (req.method === "GET") {
      const full = safeStaticPath(path);
      if (full) {
        const ext = full.slice(full.lastIndexOf(".")).toLowerCase();
        const mime = STATIC_MIME.get(ext) ?? "application/octet-stream";
        const data = readFileSync(full);
        const total = data.length;
        const headers = {
          "Content-Type": mime,
          "Cache-Control": "no-cache",
          "Accept-Ranges": "bytes",
        };
        // Byte-range support: an iOS <audio> element probes with a Range header
        // to stream and start the theme without waiting for the whole file.
        // Only the simple "bytes=start-[end]" form is handled; anything else
        // (suffix ranges, multiple ranges) falls through to the full 200.
        const m = typeof req.headers.range === "string" ? /^bytes=(\d+)-(\d*)$/.exec(req.headers.range) : null;
        if (m) {
          const start = parseInt(m[1], 10);
          let end = m[2] ? parseInt(m[2], 10) : total - 1;
          if (Number.isNaN(start) || Number.isNaN(end) || start >= total || start > end) {
            send(res, 416, "", { "Content-Range": `bytes */${total}` });
            return;
          }
          if (end >= total) end = total - 1;
          headers["Content-Range"] = `bytes ${start}-${end}/${total}`;
          headers["Content-Length"] = String(end - start + 1);
          send(res, 206, data.subarray(start, end + 1), headers);
          return;
        }
        headers["Content-Length"] = String(total);
        send(res, 200, data, headers);
        return;
      }
    }
    sendJson(res, 404, { error: "not found" });
  } catch (err) {
    sendJson(res, 500, { error: String(err?.message ?? err) });
  }
}

function readBody(req, cb) {
  let body = "";
  let settled = false;
  // Exactly one callback, ever: the size guard, "end", and "error" all race,
  // and a second invocation used to write to an already-finished response.
  const done = (err, data) => {
    if (settled) return;
    settled = true;
    req.off("data", onData);
    cb(err, data);
  };
  const onData = (chunk) => {
    body += chunk;
    if (body.length > 10 * 1024) {
      done(new Error("body too large"));
      req.destroy();
    }
  };
  req.on("data", onData);
  req.on("end", () => done(null, body));
  req.on("error", () => done(new Error("request failed")));
}

const masterServer = createServer((req, res) => handleRequest(req, res, { isMaster: true }));
const displayServer = createServer((req, res) => handleRequest(req, res, { isMaster: false }));

masterServer.listen(MASTER_PORT, () => {
  console.log(`Master   http://localhost:${MASTER_PORT}/  — the game board (questions + answers)`);
});
displayServer.listen(DISPLAY_PORT, () => {
  console.log(`Display  http://localhost:${DISPLAY_PORT}/  — the display board for the room`);
});

// The game lives only in memory — a crash loses the whole round. Log and
// survive instead: an escaped throw must not take the board down mid-game.
process.on("uncaughtException", (err) => {
  console.error("uncaught exception:", err?.stack ?? err);
});
process.on("unhandledRejection", (err) => {
  console.error("unhandled rejection:", err?.stack ?? err);
});

const shutdown = () => {
  masterServer.close();
  displayServer.close();
  process.exit(0);
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
