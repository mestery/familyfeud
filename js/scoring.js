// Pure scoring logic for the Family Feud game. No DOM, no clock, no network:
// every function uses only its inputs. Tests live in tests/scoring.test.mjs.
// Percentages are integers, 0-100. Totals are sums. Nothing is rounded.

export const TEAM_A = "A";
export const TEAM_B = "B";

// Clamp a percent to a whole number, 0-100. Garbage becomes 0, not NaN.
export function clampPct(n) {
  const v = Math.round(Number(n) || 0);
  if (!Number.isFinite(v)) return 0;
  return Math.min(100, Math.max(0, v));
}

// Normalize an answer: trimmed text, clamped percentages. The caller knows
// what a usable answer is; this only makes the numbers safe.
export function normalizeAnswer(a) {
  return {
    text: String(a?.text ?? "").trim(),
    pctA: clampPct(a?.pctA),
    pctB: clampPct(a?.pctB),
  };
}

// A usable answer is one with text and at least one non-zero percent.
export function usableAnswer(a) {
  const n = normalizeAnswer(a);
  return n.text.length > 0 && (n.pctA > 0 || n.pctB > 0);
}

// Sum the percentages for one team across the round's answers.
export function teamTotal(answers, teamKey) {
  const key = teamKey === TEAM_B ? "pctB" : "pctA";
  return answers
    .filter((a) => usableAnswer(a))
    .reduce((sum, a) => sum + clampPct(a[key]), 0);
}

// Round winner. A tie is a real outcome, not a rounding.
export function roundWinner(totalA, totalB) {
  if (totalA > totalB) return TEAM_A;
  if (totalB > totalA) return TEAM_B;
  return "tie";
}

// Sum a per-round array of { totalA, totalB } into the final totals.
export function finalTotals(roundResults) {
  const totalA = roundResults.reduce((s, r) => s + (r.totalA || 0), 0);
  const totalB = roundResults.reduce((s, r) => s + (r.totalB || 0), 0);
  return { totalA, totalB };
}

export function finalWinner(totalA, totalB) {
  return roundWinner(totalA, totalB);
}

// What a sync looks like at play-again: roster and settings survive,
// the round, answers, totals and scores reset.
export function playAgain(roster, settings) {
  return {
    roster: JSON.parse(JSON.stringify(roster || {})),
    settings: JSON.parse(JSON.stringify(settings || {})),
    roundIndex: 0,
    scoredRounds: [],
    answers: [],
    revealed: false,
    scoreRound: false,
  };
}

// The game is over when every round has a score.
export function gameIsOver(scoredRounds, rounds) {
  const scored = scoredRounds.length;
  return scored >= rounds.length;
}

export function currentRound(scoredRounds, rounds) {
  const idx = scoredRounds.length;
  return idx < rounds.length ? rounds[idx] : null;
}
