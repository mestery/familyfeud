// Hand-worked cases against the pure scoring rules. The one thing that must
// not break: the team totals and the winner call, always recomputable by
// hand, never rounded, never NaN.
import {
  TEAM_A, TEAM_B, clampPct, normalizeAnswer, usableAnswer,
  teamTotal, roundWinner, finalTotals, finalWinner, gameIsOver, currentRound,
} from "../js/scoring.js";
import { ROUNDS } from "../js/rounds.js";

let failures = 0;
const check = (label, cond) => {
  if (!cond) { failures++; console.log(`FAIL  ${label}`); }
};

// Hand-worked cases.
check("hand case: answer 60/40 gives A 60 and B 40",
  teamTotal([{ text: "x", pctA: 60, pctB: 40 }], TEAM_A) === 60 &&
  teamTotal([{ text: "x", pctA: 60, pctB: 40 }], TEAM_B) === 40);

check("hand case: two answers, A=105, B=105 (105=60+45, 105=35+70)",
  teamTotal([
    { text: "Candy cane", pctA: 60, pctB: 35 },
    { text: "Gingerbread", pctA: 45, pctB: 70 },
  ], TEAM_A) === 105 &&
  teamTotal([
    { text: "Candy cane", pctA: 60, pctB: 35 },
    { text: "Gingerbread", pctA: 45, pctB: 70 },
  ], TEAM_B) === 105);

check("winner: bigger total wins",
  roundWinner(105, 105) === "tie" &&
  roundWinner(106, 105) === TEAM_A &&
  roundWinner(105, 106) === TEAM_B);

check("clampPct: garbage becomes 0, never NaN",
  clampPct("nope") === 0 && clampPct(undefined) === 0 && clampPct({}) === 0);

check("clampPct: clamps to 0-100",
  clampPct(-5) === 0 && clampPct(150) === 100 && clampPct(50.4) === 50);

check("normalizeAnswer: trims text and clamps percents",
  JSON.stringify(normalizeAnswer({ text: "  hi  ", pctA: 42.6, pctB: 200 })) ===
  JSON.stringify({ text: "hi", pctA: 43, pctB: 100 }));

check("usableAnswer: requires text and a percent",
  !usableAnswer({ text: "", pctA: 40, pctB: 40 }) &&
  !usableAnswer({ text: "x", pctA: 0, pctB: 0 }) &&
  usableAnswer({ text: "x", pctA: 1, pctB: 0 }));

check("finalTotals + finalWinner: ten 60/40 rounds -> 600/400",
  JSON.stringify(finalTotals(Array.from({ length: 10 }, () => ({ totalA: 60, totalB: 40 })))) ===
  JSON.stringify({ totalA: 600, totalB: 400 }) &&
  finalWinner(600, 400) === TEAM_A);

check("gameIsOver: 10 rounds scored is over",
  gameIsOver(Array.from({ length: 10 }, () => ({ totalA: 1, totalB: 1 })), ROUNDS) === true &&
  gameIsOver([{}], ROUNDS) === false);

check("currentRound: null past the last round",
  currentRound(Array.from({ length: 10 }, () => ({})), ROUNDS) === null &&
  currentRound([{}], ROUNDS).id === ROUNDS[1].id);

// Property rules.
const rnd = (n, lo, hi) => Math.floor(Math.random() * (hi - lo + 1)) + lo;
for (let i = 0; i < 2000; i++) {
  const a = { text: "x", pctA: rnd(0, 0, 100), pctB: rnd(0, 0, 100) };
  check(`random clamp: ${a.text} pctA=${a.pctA}`, clampPct(a.pctA) === a.pctA && a.pctA >= 0 && a.pctA <= 100);
  const t1 = teamTotal([a], TEAM_A);
  const t2 = teamTotal([a], TEAM_B);
  check(`random totals finite: ${a.pctA}/${a.pctB}`, Number.isFinite(t1) && Number.isFinite(t2) && t1 >= 0 && t2 >= 0);
  const total = teamTotal([a, a], TEAM_A);
  check(`monotone: adding an answer never lowers the total`, total >= t1);
  const tie = roundWinner(1, 1);
  check(`tie rule: ${tie}`, tie === "tie");
  const bigger = rnd(100, 0, 100);
  check(`winner rule: ${bigger}`, roundWinner(bigger + 1, bigger) === TEAM_A && roundWinner(bigger, bigger + 1) === TEAM_B);
}

// The game data: every round has a category, a clue and samples, and ids are unique.
const ids = new Set();
check("10 rounds present", ROUNDS.length === 10);
for (const r of ROUNDS) {
  check(`round ${r.id}: category + clue + samples`, r.category && r.clue && Array.isArray(r.samples) && r.samples.length >= 2);
  check(`round ${r.id}: id unique`, !ids.has(r.id) && (ids.add(r.id), true));
}

if (failures) {
  console.log(`\n${failures} FAILURES`);
  process.exit(1);
}
console.log("\nAll checks pass.");
