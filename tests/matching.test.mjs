// Hand-worked + invariant checks against the fuzzy answer matcher.
// This is the one thing that must not break for the board: typing a near-duplicate
// answer must land on the existing row, never spawn a second row.
import {
  normalizeAnswerText,
  bestMatchScore,
  closestAnswer,
} from "../js/matching.js";

let failures = 0;
const check = (label, cond) => {
  if (!cond) { failures++; console.log(`FAIL  ${label}`); }
};

// normalize: diacritics, case, punctuation, stopwords.
check("normalize: case + diacritics + punctuation", normalizeAnswerText("  Santa Claus! ") === "santa claus");
check("normalize: stopwords dropped", normalizeAnswerText("The tree is red the") === "tree is red");
check("normalize: empty / null / undefined", normalizeAnswerText("") === "" && normalizeAnswerText(null) === "" && normalizeAnswerText(undefined) === "");

// exact / containment / near-match claims.
check("exact normalized match scores 1.0", bestMatchScore("Santa Claus", "santa claus") === 1);
check("typo near-match lands on the existing row", closestAnswer("santa clause", [{ text: "Santa Claus" }])?.index === 0);
check("containment lands on parent", closestAnswer("christmas song", [{ text: "Christmas songs" }])?.index === 0);
check("distinct close candidates pick the best row", closestAnswer("Santa clause", [{ text: "Santa Claus" }, { text: "Giving gifts" }])?.index === 0);
check("substring of a longer answer matches", bestMatchScore("tree", "The Tree on the porch") >= 0.9);

// must NOT match distinct answers.
check("movies vs songs does not match", closestAnswer("Christmas movies", [{ text: "Christmas songs" }]) === null);
check("unrelated single tokens do not match", closestAnswer("santa", [{ text: "naughty or nice" }]) === null);
check("no match for empty typed text", closestAnswer("", [{ text: "Santa Claus" }]) === null);

// seed determinism via injected rng.
const seq = (...values) => { let i = 0; return () => values[i++ % values.length]; };

import { makeRunSeed } from "../js/seeds.js";

check("seeds: every round seeded with its samples, pcts in range", (() => {
  const rounds = [{ samples: ["A sample", "B sample"] }];
  const seeds = makeRunSeed(rounds, seq(0.0, 0.99));
  return seeds.length === 1 && seeds[0].length === 2 &&
    seeds[0].every((a) => a.text.length > 0 && a.pctA >= 20 && a.pctA <= 90 && a.pctB >= 20 && a.pctB <= 90);
})());

check("seeds: different runs differ (two runs, same samples)", (() => {
  const rounds = [{ samples: ["A", "B", "C"] }];
  const a = makeRunSeed(rounds, seq(0.1, 0.5, 0.9));
  const b = makeRunSeed(rounds, seq(0.9, 0.2, 0.4));
  return JSON.stringify(a) !== JSON.stringify(b);
})());

check("seeds: empty samples → empty seed", makeRunSeed([{ samples: [] }]).length === 1 && makeRunSeed([{ samples: [] }])[0].length === 0);
check("seeds: no samples array → empty seed (never crashes)", makeRunSeed([{}]).length === 1 && makeRunSeed([{}])[0].length === 0);

if (failures) {
  console.log(`\n${failures} FAILURES`);
  process.exit(1);
}
console.log("\nMatching + seed checks pass.");
