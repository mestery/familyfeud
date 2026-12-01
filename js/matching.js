// Fuzzy answer matching for the presenter composer.
// Pure, deterministic, no DOM, no clock, no network.
//
// The composer is where a presenter types an answer and the board is where
// the scoreboard lives. When the typed text is close to an existing answer
// row, the typed text must MATCH that row rather than spawn a near-duplicate
// ("Santa clause" should land on the "Santa Claus" row, not a second row).

const STOPWORDS = new Set(["the", "a", "an"]);

// Normalize text for comparison: strip diacritics, lowercase, kill
// punctuation, drop stopwords, collapse whitespace.
export function normalizeAnswerText(s) {
  return String(s ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 0 && !STOPWORDS.has(w))
    .join(" ")
    .trim();
}

// Levenshtein edit distance, full rows (answers are short).
function levenshtein(a, b) {
  const m = a.length, n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  let prev = new Array(n + 1);
  for (let j = 0; j <= n; j++) prev[j] = j;
  for (let i = 1; i <= m; i++) {
    const curr = new Array(n + 1);
    curr[0] = i;
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    prev = curr;
  }
  return prev[n];
}

// Similarity of a single token pair, 0-1.
function tokenSimilarity(a, b) {
  if (a === b) return 1;
  const d = levenshtein(a, b);
  return Math.max(0, 1 - d / Math.max(a.length, b.length));
}

// 0-1 similarity between a typed answer and an existing answer row.
// 1.0 = identical after normalization; 0.9 = one fully contains the other;
// otherwise the average per-token similarity (each token against the closest
// other-side token).
export function bestMatchScore(typed, existing) {
  const t = normalizeAnswerText(typed);
  const e = normalizeAnswerText(existing);
  if (!t || !e) return 0;
  if (t === e) return 1;
  if (t.includes(e) || e.includes(t)) return 0.9;
  const tTokens = t.split(" ");
  const eTokens = e.split(" ");
  let sum = 0, n = 0;
  for (const x of tTokens) {
    let best = 0;
    for (const y of eTokens) best = Math.max(best, tokenSimilarity(x, y));
    sum += best; n++;
  }
  for (const y of eTokens) {
    let best = 0;
    for (const x of tTokens) best = Math.max(best, tokenSimilarity(x, y));
    sum += best; n++;
  }
  return sum / n;
}

// The closest answer row to the typed text, above the threshold.
// Returns { index, score } or null when nothing matches.
export function closestAnswer(typed, answers, threshold = 0.7) {
  let best = null;
  answers.forEach((a, i) => {
    const score = bestMatchScore(typed, a?.text);
    if (score >= threshold && (!best || score > best.score)) {
      best = { index: i, score };
    }
  });
  return best;
}
