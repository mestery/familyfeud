// Import the 200 Christmas Family Feud questions from the owner's markdown
// into data/questions.json. Run once by hand after the source changes:
//
//   node scripts/import-questions.mjs
//
// The markdown format (see christmas_family_feud_200_questions.md):
//   ## <n>. <question text>          — header line
//   <i>.  **<answer>** --- <pts> points — ranked answer line (5 per question,
//                                    one occasionally 4).
//
// The question text is kept as: the question body verbatim. The answers keep
// their rank order (the markdown's order is the authoritative rank) and the
// points as written. No sorting by points at import time — ties are real data.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");
const sourcePath = join(root, "christmas_family_feud_200_questions.md");
const outPath = join(root, "data", "questions.json");

const md = readFileSync(sourcePath, "utf8");
const lines = md.split("\n");

const questions = [];
let current = null;

for (const rawLine of lines) {
  const line = rawLine.trim();
  const header = line.match(/^##\s+(\d+)\.\s+(.+?)\s*$/);
  if (header) {
    if (current) questions.push(current);
    current = { id: Number(header[1]), question: header[2], answers: [] };
    continue;
  }
  if (!current) continue;
  const answer = line.match(/^(\d+)\.\s+\*\*(.+?)\*\*\s+---\s+(\d+)\s*points?\s*$/);
  if (answer) {
    current.answers.push({
      rank: current.answers.length + 1,
      text: answer[2].trim(),
      points: Number(answer[3]),
    });
  }
}
if (current) questions.push(current);

// Validate before writing anything.
const errors = [];
if (questions.length !== 200) {
  errors.push(`expected 200 questions, parsed ${questions.length}`);
}
const ids = new Set();
for (const q of questions) {
  if (ids.has(q.id)) errors.push(`duplicate question id ${q.id}`);
  ids.add(q.id);
  if (!q.question) errors.push(`q${q.id}: missing question text`);
  if (q.answers.length < 4) errors.push(`q${q.id}: only ${q.answers.length} answers`);
  if (q.answers.length > 5) errors.push(`q${q.id}: ${q.answers.length} answers (max 5)`);
  q.answers.forEach((a, i) => {
    if (!a.text) errors.push(`q${q.id} answer ${i + 1}: missing text`);
    if (!Number.isFinite(a.points) || a.points <= 0) errors.push(`q${q.id} answer ${i + 1}: bad points (${a.points})`);
    if (a.rank !== i + 1) errors.push(`q${q.id} answer ${i + 1}: rank ${a.rank} not sequential`);
  });
}
// Exact-duplicate questions would be waste in a 10-draw; keep them visible.
const seen = new Map();
for (const q of questions) {
  const key = q.question.toLowerCase();
  if (seen.has(key)) errors.push(`q${q.id} duplicates q${seen.get(key)}: "${q.question}"`);
  seen.set(key, q.id);
}

if (errors.length) {
  console.error("Import aborted — the source could not be cleanly parsed:");
  for (const e of errors.slice(0, 40)) console.error(`  - ${e}`);
  if (errors.length > 40) console.error(`  ... and ${errors.length - 40} more`);
  process.exit(1);
}

const payload = {
  version: 1,
  source: "christmas_family_feud_200_questions.md",
  count: questions.length,
  questions,
};

mkdirSync(dirname(outPath), { recursive: true });
writeFileSync(outPath, JSON.stringify(payload, null, 2) + "\n");

const answerCount = questions.reduce((s, q) => s + q.answers.length, 0);
const totalPoints = questions.reduce((s, q) => s + q.answers.reduce((x, a) => x + a.points, 0), 0);
console.log(`Imported ${questions.length} questions, ${answerCount} answers, ${totalPoints} total points`);
console.log(`Wrote ${outPath}`);
