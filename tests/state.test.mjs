// Hand-worked and random checks against lib/game.mjs, the pure two-screen game
// state machine. Hand cases drive the hand-worked numbers; the random loop holds
// the honest invariants for the sequence of actions a real run could play.
import {
  GAME_SIZE,
  idleGame,
  startGame,
  newGame,
  pickQuestions,
  revealAnswer,
  buzz,
  nextQuestion,
  toggleTheme,
} from "../lib/game.mjs";

let failures = 0;
const check = (label, cond) => {
  if (!cond) { failures++; console.log(`FAIL  ${label}`); }
};

// A deterministic rng so the "random" picks are reproducible.
const lcg = (seed) => {
  let n = seed >>> 0;
  return () => {
    n = (n * 1664525 + 1013904223) >>> 0;
    return n / 0x100000000;
  };
};

const pool = Array.from({ length: 200 }, (_, i) => ({
  id: i + 1,
  question: `Question ${i + 1}`,
  answers: [
    { rank: 1, text: `Answer ${i + 1}.1`, points: 10 + (i % 50) },
    { rank: 2, text: `Answer ${i + 1}.2`, points: 8 + (i % 40) },
    { rank: 3, text: `Answer ${i + 1}.3`, points: 6 + (i % 30) },
    { rank: 4, text: `Answer ${i + 1}.4`, points: 2 + (i % 20) },
    { rank: 5, text: `Answer ${i + 1}.5`, points: 1 + (i % 10) },
  ],
}));

// ---- Hand-worked cases ----

check("hand case: idle game starts clean",
  (() => {
    const g = idleGame();
    return g.phase === "idle" && g.questions.length === 0 && g.current === 0 &&
      g.revealed.length === 0 && g.totalPoints === 0 && g.buzzUntil === 0 &&
      g.themeOn === false;
  })());

check("hand case: startGame picks exactly 10 unique questions, all from the pool, and never mutates the pool",
  (() => {
    const before = JSON.stringify(pool);
    const g = startGame(pool, lcg(7));
    const ids = g.questions.map((q) => q.id);
    return g.phase === "playing" && g.questions.length === GAME_SIZE &&
      g.themeOn === false &&
      new Set(ids).size === ids.length &&
      ids.every((id) => pool.some((q) => q.id === id)) &&
      JSON.stringify(pool) === before;
  })());

check("hand case: revealAnswer adds exactly its points, once, tracks revealed indices",
  (() => {
    let g = startGame(pool, lcg(3));
    const q = g.questions[0];
    g = revealAnswer(g, 0);
    const afterFirst = g.totalPoints;
    g = revealAnswer(g, 2);
    return afterFirst === q.answers[0].points &&
      g.totalPoints === q.answers[0].points + q.answers[2].points &&
      JSON.stringify(g.revealed) === JSON.stringify([0, 2]);
  })());

check("hand case: revealAnswer is idempotent (no double count, no version bump)",
  (() => {
    let g = startGame(pool, lcg(5));
    g = revealAnswer(g, 1);
    const versionAt = g.version;
    const again = revealAnswer(g, 1);
    return again === g && again.totalPoints === g.totalPoints &&
      again.version === versionAt;
  })());

check("hand case: buzz sets buzzUntil and never changes answers or score",
  (() => {
    let g = startGame(pool, lcg(11));
    g = revealAnswer(g, 0);
    const buzzed = buzz(g, 1000000);
    return buzzed.buzzUntil === 1000000 + 1750 && buzzed.totalPoints === g.totalPoints &&
      JSON.stringify(buzzed.revealed) === JSON.stringify(g.revealed);
  })());

check("hand case: nextQuestion clears revealed and advances, keeping the total",
  (() => {
    let g = startGame(pool, lcg(13));
    g = revealAnswer(g, 0);
    const kept = g.totalPoints;
    const next = nextQuestion(g);
    return next.current === 1 && next.revealed.length === 0 && next.totalPoints === kept &&
      next.phase === "playing";
  })());

check("hand case: after question 10 the game is over, and next is a no-op",
  (() => {
    let g = startGame(pool, lcg(17));
    for (let i = 0; i < 10; i++) g = nextQuestion(g);
    return g.phase === "over" && g.current === 10 && nextQuestion(g) === g &&
      g.buzzUntil === 0;
  })());

check("hand case: newGame restarts with fresh questions and zeroed score",
  (() => {
    let g = startGame(pool, lcg(23));
    g = revealAnswer(g, 0);
    g = buzz(g, 999);
    const fresh = newGame(pool, lcg(29));
    return fresh.phase === "playing" && fresh.current === 0 && fresh.revealed.length === 0 &&
      fresh.totalPoints === 0 && fresh.buzzUntil === 0 && fresh.themeOn === false &&
      new Set(fresh.questions.map((q) => q.id)).size === 10;
  })());

check("hand case: toggleTheme flips themeOn and bumps the version, in any phase",
  (() => {
    let g = startGame(pool, lcg(37));
    g = toggleTheme(g);
    if (g.themeOn !== true) return false;
    const v = g.version;
    g = toggleTheme(g);
    if (g.themeOn !== false || g.version !== v + 1) return false;
    const idle = toggleTheme(idleGame());
    return idle.themeOn === true && idle.phase === "idle";
  })());

check("hand case: toggleTheme carries through the game (next, reveals) but resets on new game",
  (() => {
    let g = startGame(pool, lcg(43));
    g = toggleTheme(g);
    const v = g.version;
    g = revealAnswer(g, 0);
    if (g.themeOn !== true || g.version <= v) return false;
    g = nextQuestion(g);
    if (g.themeOn !== true) return false;
    const fresh = newGame(pool, lcg(47));
    return fresh.themeOn === false;
  })());

check("hand case: reveal in the over phase is a no-op",
  (() => {
    let g = startGame(pool, lcg(31));
    for (let i = 0; i < 10; i++) g = nextQuestion(g);
    const kept = g.totalPoints;
    const after = revealAnswer(g, 0);
    return after === g && after.totalPoints === kept && after.phase === "over";
  })());

check("hand case: pickQuestions returns fresh objects, never the pool's",
  (() => {
    const fresh = pickQuestions(pool, 10, lcg(41));
    return fresh.every((q, i) => fresh[i].answers[0] !== pool.find((p) => p.id === q.id).answers[0]) &&
      JSON.parse(JSON.stringify(fresh)).questions === undefined && // serializable
      JSON.parse(JSON.stringify(fresh))[0].answers[0].text === fresh[0].answers[0].text;
  })());

// ---- Random property loop ----
// A full deterministic run of any actions the host can take; the honest invariant
// (totalPoints equals the sum of points of every distinct reveal, tracked alongside
// the machine) is checked at every step and at the end.
for (let iter = 0; iter < 300; iter++) {
  const rng = lcg(iter * 13 + 7);
  let g = startGame(pool, rng);
  let expected = 0;
  let versionBase = g.version;
  for (let step = 0; step < 60 && g.phase === "playing"; step++) {
    const r = rng();
    if (r < 0.4) {
      const q = g.questions[g.current];
      const idx = Math.floor(rng() * q.answers.length);
      const before = g.version;
      g = revealAnswer(g, idx);
      if (g.version > before) { // reveal actually landed
        expected += q.answers[idx].points;
      }
    } else if (r < 0.55) {
      g = buzz(g, 1_000_000);
    } else if (r < 0.75) {
      g = nextQuestion(g);
    } else if (r < 0.8) {
      g = newGame(pool, rng);
      expected = 0;
      versionBase = g.version;
    }
    // Honesty check at every step:
    check(`iter ${iter} step ${step}: totalPoints equals honest sum (${g.totalPoints} vs ${expected})`,
      g.totalPoints === expected);
    check(`iter ${iter} step ${step}: revealed indices distinct within the current question`,
      g.revealed.every((i, k) => g.revealed.indexOf(i) === k));
    check(`iter ${iter} step ${step}: current within range`,
      g.current >= 0 && g.current <= 10);
  }
  check(`iter ${iter}: version increased monotonically`, g.version >= versionBase);
  check(`iter ${iter}: totalPoints still honest`, g.totalPoints === expected);
}

if (failures) {
  console.log(`\n${failures} FAILURES`);
  process.exit(1);
}
console.log("\nAll checks pass.");
