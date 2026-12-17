// Hand-worked and random checks against lib/game.mjs, the pure two-screen game
// state machine: two teams, per-round buzzer caps, hidden question reveal,
// and banked round scores.
import {
  GAME_SIZE,
  BUZZ_FLASH_MS,
  BUZZERS_PER_ROUND,
  TEAM_SIZE,
  idleGame,
  startGame,
  newGame,
  pickQuestions,
  pickTeams,
  revealAnswer,
  showQuestion,
  rotateQuestion,
  setTeam,
  buzz,
  nextQuestion,
  toggleTheme,
  buzzersLeft,
} from "../lib/game.mjs";

let failures = 0;
const check = (label, cond) => {
  if (!cond) { failures++; console.log(`FAIL  ${label}`); }
};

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
      g.revealed.length === 0 && g.teamScores.A === 0 && g.teamScores.B === 0 &&
      g.roundPoints === 0 && g.buzzes === 0 && g.questionShown === false &&
      g.buzzUntil === 0 && g.themeOn === false && g.activeTeam === "A";
  })());

check("hand case: startGame picks 10 unique questions, showing nothing yet",
  (() => {
    const before = JSON.stringify(pool);
    const g = startGame(pool, lcg(7));
    const ids = g.questions.map((q) => q.id);
    return g.phase === "playing" && g.questions.length === GAME_SIZE &&
      g.questionShown === false && g.teamScores.A === 0 && g.teamScores.B === 0 &&
      g.roundPoints === 0 && g.buzzes === 0 && g.activeTeam === "A" &&
      new Set(ids).size === ids.length &&
      ids.every((id) => pool.some((q) => q.id === id)) &&
      JSON.stringify(pool) === before;
  })());

check("hand case: revealAnswer accrues points to the round, once, never to a team yet",
  (() => {
    let g = startGame(pool, lcg(3));
    const q = g.questions[0];
    g = revealAnswer(g, 0);
    const afterFirst = g.roundPoints;
    g = revealAnswer(g, 2);
    return afterFirst === q.answers[0].points &&
      g.roundPoints === q.answers[0].points + q.answers[2].points &&
      g.teamScores.A === 0 && g.teamScores.B === 0 &&
      JSON.stringify(g.revealed) === JSON.stringify([0, 2]);
  })());

check("hand case: revealAnswer is idempotent",
  (() => {
    let g = startGame(pool, lcg(5));
    g = revealAnswer(g, 1);
    const versionAt = g.version;
    const again = revealAnswer(g, 1);
    return again === g && again.roundPoints === g.roundPoints &&
      again.version === versionAt;
  })());

check("hand case: rotateQuestion swaps the hidden question for an unused one",
  (() => {
    let g = startGame(pool, lcg(95));
    const before = g.questions[g.current];
    g = rotateQuestion(g, pool);
    return g.current === 0 && g.questionShown === false && g.revealed.length === 0 &&
      g.questions[0].id !== before.id &&
      new Set(g.questions.map((q) => q.id)).size === 10 &&
      pool.some((q) => q.id === g.questions[0].id);
  })());

check("hand case: rotateQuestion is refused once the question is shown or revealed",
  (() => {
    let g = startGame(pool, lcg(97));
    const hidden = rotateQuestion(g, pool);
    if (hidden === g) return false;
    const shown = showQuestion(hidden);
    if (rotateQuestion(shown, pool) !== shown) return false;
    const revealed = revealAnswer(hidden, 0);
    return rotateQuestion(revealed, pool) === revealed;
  })());

check("hand case: rotateQuestion refuses when no unused question remains",
  (() => {
    let g = startGame(pool, lcg(101));
    // every question in the pool is already in the game
    const fullPool = pool.slice(0, 10);
    // craft a game whose questions are all from fullPool
    const crafted = { ...g, questions: fullPool.map((q) => ({ id: q.id, question: q.question, answers: q.answers.map((a) => ({ ...a })) })) };
    return rotateQuestion(crafted, fullPool) === crafted;
  })());

check("hand case: rotateQuestion keeps advancing through the pool, never swapping back",
  (() => {
    let g = startGame(pool, lcg(103));
    const seen = new Set([g.questions[0].id]);
    for (let i = 0; i < 8; i++) {
      const before = g;
      g = rotateQuestion(g, pool);
      if (g === before) return false; // rotation must keep succeeding
      const id = g.questions[0].id;
      if (seen.has(id)) return false; // a question already seen = the swap-back bug
      if (new Set(g.questions.map((q) => q.id)).size !== 10) return false; // no duplicate in the game
      seen.add(id);
    }
    // a rotated-out question stays retired across rounds, too
    g = nextQuestion(g);
    const before = g;
    g = rotateQuestion(g, pool);
    return g !== before && !seen.has(g.questions[g.current].id);
  })());

check("hand case: showQuestion flips once, then no-ops",
  (() => {
    let g = startGame(pool, lcg(9));
    const v = g.version;
    g = showQuestion(g);
    if (!g.questionShown || g.version !== v + 1) return false;
    const again = showQuestion(g);
    return again === g && again.questionShown === true;
  })());

check("hand case: setTeam switches the active team, rejects garbage",
  (() => {
    let g = startGame(pool, lcg(11));
    const flipped = setTeam(g, "B");
    const v = flipped.version;
    const again = setTeam(flipped, "B");
    const garbage = setTeam(flipped, "C");
    return flipped.activeTeam === "B" &&
      again === flipped && again.version === v &&
      garbage === flipped && garbage.activeTeam === "B";
  })());

check("hand case: buzz flashes and counts toward the cap",
  (() => {
    let g = startGame(pool, lcg(13));
    g = buzz(g, 1000000);
    return g.buzzUntil === 1000000 + BUZZ_FLASH_MS && g.buzzes === 1 &&
      g.roundPoints === 0 && g.activeTeam === "A";
  })());

check("hand case: third buzz in a round hands the round to the other team",
  (() => {
    let g = startGame(pool, lcg(15));
    g = buzz(g, 1);
    g = buzz(g, 2);
    g = buzz(g, 3);
    return g.buzzes === 3 && g.activeTeam === "B";
  })());

check("hand case: buzz is refused at the cap and spares the other team",
  (() => {
    let g = startGame(pool, lcg(17));
    g = buzz(g, 1); g = buzz(g, 2); g = buzz(g, 3);
    const kept = g;
    const after = buzz(g, 4);
    return after === kept && after.buzzes === 3 && after.activeTeam === "B" && buzzersLeft(after) === 0;
  })());

check("hand case: nextQuestion banks only the active team's round points",
  (() => {
    let g = startGame(pool, lcg(19));
    g = revealAnswer(g, 0);
    const kept = g.roundPoints;
    const next = nextQuestion(g);
    return next.current === 1 && next.revealed.length === 0 && next.roundPoints === 0 &&
      next.buzzes === 0 && next.questionShown === false &&
      next.teamScores.A === kept && next.teamScores.B === 0;
  })());

check("hand case: nextQuestion with no reveals banks nothing",
  (() => {
    let g = startGame(pool, lcg(23));
    const next = nextQuestion(g);
    return next.teamScores.A === 0 && next.teamScores.B === 0;
  })());

check("hand case: a switch mid-round banks to the winning team",
  (() => {
    let g = startGame(pool, lcg(29));
    g = revealAnswer(g, 0);
    g = setTeam(g, "B");
    const next = nextQuestion(g);
    return next.teamScores.A === 0 && next.teamScores.B === g.roundPoints;
  })());

check("hand case: after question 10 the game is over with final scores",
  (() => {
    let g = startGame(pool, lcg(31));
    g = revealAnswer(g, 0);
    for (let i = 0; i < 10; i++) g = nextQuestion(g);
    return g.phase === "over" && g.current === 10 && g.roundPoints === 0 &&
      g.teamScores.A === g.teamScores.A && g.teamScores.A > 0 && nextQuestion(g) === g;
  })());

check("hand case: newGame restarts with fresh questions and zeroed teams",
  (() => {
    let g = startGame(pool, lcg(37));
    g = revealAnswer(g, 0);
    g = toggleTheme(g);
    const fresh = newGame(pool, lcg(41));
    return fresh.phase === "playing" && fresh.current === 0 && fresh.revealed.length === 0 &&
      fresh.teamScores.A === 0 && fresh.teamScores.B === 0 && fresh.roundPoints === 0 &&
      fresh.buzzes === 0 && fresh.questionShown === false && fresh.buzzUntil === 0 &&
      fresh.themeOn === false && fresh.activeTeam === "A" &&
      new Set(fresh.questions.map((q) => q.id)).size === 10;
  })());

check("hand case: toggleTheme flips themeOn and bumps the version, in any phase",
  (() => {
    let g = startGame(pool, lcg(43));
    g = toggleTheme(g);
    if (g.themeOn !== true) return false;
    const v = g.version;
    g = toggleTheme(g);
    if (g.themeOn !== false || g.version !== v + 1) return false;
    const idle = toggleTheme(idleGame());
    return idle.themeOn === true && idle.phase === "idle";
  })());

check("hand case: reveal in the over phase is a no-op",
  (() => {
    let g = startGame(pool, lcg(47));
    for (let i = 0; i < 10; i++) g = nextQuestion(g);
    const kept = g.teamScores;
    const after = revealAnswer(g, 0);
    return after === g && after.teamScores.A === kept.A && after.teamScores.B === kept.B && after.phase === "over";
  })());

check("hand case: pickQuestions returns fresh objects, never the pool's",
  (() => {
    const fresh = pickQuestions(pool, 10, lcg(51));
    return fresh.every((q, i) => fresh[i].answers[0] !== pool.find((p) => p.id === q.id).answers[0]) &&
      JSON.parse(JSON.stringify(fresh))[0].answers[0].text === fresh[0].answers[0].text;
  })());

// The live server picks with the default Math.random; guard that the shuffle
// really varies run to run and spreads across the pool instead of repeating
// the same order (the "always the same questions" failure mode).
check("hand case: 200 Math.random picks are all distinct orders and spread over the pool",
  (() => {
    const orders = new Set();
    const seen = new Set();
    for (let i = 0; i < 200; i++) {
      const pick = pickQuestions(pool, 10);
      orders.add(pick.map((q) => q.id).join(","));
      for (const q of pick) seen.add(q.id);
    }
    return orders.size === 200 && seen.size > 150;
  })());

// A roster of people for the random teams: 18 distinct names, like headshots/.
const people = Array.from({ length: 18 }, (_, i) => ({ file: `Person_${i + 1}.jpeg`, name: `Person ${i + 1}` }));

check("hand case: pickTeams draws TEAM_SIZE unique players per team, disjoint, roster untouched",
  (() => {
    const before = JSON.stringify(people);
    const teams = pickTeams(people, lcg(53));
    const all = [...teams.A, ...teams.B];
    return teams.A.length === TEAM_SIZE && teams.B.length === TEAM_SIZE &&
      new Set(all.map((p) => p.file)).size === all.length &&
      all.every((p) => people.includes(p)) &&
      JSON.stringify(people) === before;
  })());

check("hand case: pickTeams is deterministic for a given seed",
  (() => {
    const a = pickTeams(people, lcg(59));
    const b = pickTeams(people, lcg(59));
    return JSON.stringify(a) === JSON.stringify(b);
  })());

check("hand case: a roster too small to fill both teams yields empty teams",
  (() => {
    const small = pickTeams(people.slice(0, 5), lcg(61));
    const none = pickTeams([], lcg(61));
    return small.A.length === 0 && small.B.length === 0 &&
      none.A.length === 0 && none.B.length === 0;
  })());

check("hand case: startGame draws the teams from the roster; idle and rosterless games have none",
  (() => {
    const g = startGame(pool, lcg(67), GAME_SIZE, people);
    const idle = idleGame();
    const noRoster = startGame(pool, lcg(67));
    return g.teams.A.length === TEAM_SIZE && g.teams.B.length === TEAM_SIZE &&
      new Set([...g.teams.A, ...g.teams.B].map((p) => p.file)).size === 2 * TEAM_SIZE &&
      idle.teams.A.length === 0 && idle.teams.B.length === 0 &&
      noRoster.teams.A.length === 0 && noRoster.teams.B.length === 0;
  })());

check("hand case: a roster of exactly two teams' worth fills both teams completely",
  (() => {
    const six = people.slice(0, TEAM_SIZE * 2);
    const teams = pickTeams(six, lcg(73));
    return teams.A.length === TEAM_SIZE && teams.B.length === TEAM_SIZE &&
      new Set([...teams.A, ...teams.B].map((p) => p.file)).size === six.length;
  })());

check("hand case: newGame re-draws the teams from the roster",
  (() => {
    const fresh = newGame(pool, lcg(71), GAME_SIZE, people);
    const all = [...fresh.teams.A, ...fresh.teams.B];
    return fresh.teams.A.length === TEAM_SIZE && fresh.teams.B.length === TEAM_SIZE &&
      new Set(all.map((p) => p.file)).size === 2 * TEAM_SIZE &&
      all.every((p) => people.includes(p));
  })());

// ---- Random property loop ----
for (let iter = 0; iter < 300; iter++) {
  const rng = lcg(iter * 13 + 7);
  let g = startGame(pool, rng);
  let expectedRound = 0; // honest sum of points earned this round, unbanked
  let bankedTotal = 0; // honest sum banked across all rounds
  let versionBase = g.version;
  for (let step = 0; step < 60 && g.phase === "playing"; step++) {
    const r = rng();
    if (r < 0.4) {
      const q = g.questions[g.current];
      const idx = Math.floor(rng() * q.answers.length);
      const before = g.version;
      g = revealAnswer(g, idx);
      if (g.version > before) expectedRound += q.answers[idx].points;
    } else if (r < 0.5) {
      g = buzz(g, 1_000_000);
    } else if (r < 0.75) {
      const before = g.teamScores;
      g = nextQuestion(g);
      const banked = (g.teamScores.A - before.A) + (g.teamScores.B - before.B);
      check(`iter ${iter} step ${step}: banked equals roundPoints`, banked === expectedRound);
      bankedTotal += banked;
      expectedRound = 0;
    } else if (r < 0.8) {
      g = setTeam(g, rng() < 0.5 ? "A" : "B");
    } else if (r < 0.85) {
      g = showQuestion(g);
    } else {
      g = newGame(pool, rng);
      expectedRound = 0;
      bankedTotal = 0;
      versionBase = g.version;
    }
    check(`iter ${iter} step ${step}: roundPoints equals honest un-banked sum`,
      g.roundPoints === expectedRound);
    check(`iter ${iter} step ${step}: teamTotals equals honest banked sum`,
      g.teamScores.A + g.teamScores.B === bankedTotal);
    check(`iter ${iter} step ${step}: revealed indices distinct within the current question`,
      g.revealed.every((i, k) => g.revealed.indexOf(i) === k));
    check(`iter ${iter} step ${step}: current within range`,
      g.current >= 0 && g.current <= 10);
    check(`iter ${iter} step ${step}: buzzes within cap`,
      g.buzzes >= 0 && g.buzzes <= BUZZERS_PER_ROUND);
  }
  check(`iter ${iter}: version increased monotonically`, g.version >= versionBase);
}

if (failures) {
  console.log(`\n${failures} FAILURES`);
  process.exit(1);
}
console.log("\nAll checks pass.");
