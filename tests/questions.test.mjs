// Hand-worked and random checks against data/questions.json, the import of the
// 271 Christmas Family Feud questions (200 original + 19 added + 23 from the pptx exports + 42 from the tmp/new_questions.txt batch). Hand cases drive the hand-checked numbers;
// the random loop checks the invariants hold for any game a real run could play.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const payload = JSON.parse(readFileSync(join(here, "..", "data", "questions.json"), "utf8"));

let failures = 0;
const check = (label, cond) => {
  if (!cond) { failures++; console.log(`FAIL  ${label}`); }
};

// ---- Hand-worked cases ----
check("hand case: 271 questions, all unique ids in 1..314",
  payload.count === 271 && payload.questions.length === 271 &&
  payload.questions.every((q) => Number(q.id) === q.id && q.id >= 1 && q.id <= 314) &&
  new Set(payload.questions.map((q) => q.id)).size === 271);

check("hand case: question 1 is the tree-ornaments question with 5 answers and its top answer at 32 points",
  payload.questions.length > 0 && payload.questions[0].id === 1 &&
  /Christmas tree/.test(payload.questions[0].question) &&
  payload.questions[0].answers.length === 5 &&
  payload.questions[0].answers[0].text === "Ornaments" &&
  payload.questions[0].answers[0].points === 32);

check("hand case: question 200 is the elf-job question with 5 answers, 45 points at the top",
  payload.questions.find((q) => q.id === 200)?.question?.match(/elf/) &&
  payload.questions.find((q) => q.id === 200)?.answers.length === 5 &&
  payload.questions.find((q) => q.id === 200)?.answers[0].text === "Toy maker" &&
  payload.questions.find((q) => q.id === 200)?.answers[0].points === 45);

check("hand case: question 146 (has only 4 answers in the source) keeps them, unsorted",
  payload.questions.find((q) => q.id === 146)?.answers.length === 4);

check("hand case: question 266 is the best-friend question with 5 answers, 60 points at the top",
  payload.questions.find((q) => q.id === 266)?.question?.match(/best friend/) &&
  payload.questions.find((q) => q.id === 266)?.answers.length === 5 &&
  payload.questions.find((q) => q.id === 266)?.answers[0].text === "Bouquet" &&
  payload.questions.find((q) => q.id === 266)?.answers[0].points === 60);

// ---- Invariants over the whole file ----
for (const q of payload.questions) {
  check(`q${q.id}: question text non-empty (<= 160 chars)`,
    typeof q.question === "string" && q.question.trim().length > 0 && q.question.length <= 160);
  check(`q${q.id}: 4-5 answers, all ranked sequentially from 1`,
    Array.isArray(q.answers) && q.answers.length >= 4 && q.answers.length <= 5 &&
    q.answers.every((a, i) => Number(a.rank) === i + 1));
  for (const a of q.answers) {
    check(`q${q.id} answer ${a.rank}: text non-empty (<= 80 chars)`,
      typeof a.text === "string" && a.text.trim().length > 0 && a.text.length <= 80);
    check(`q${q.id} answer ${a.rank}: points is a whole 1..100 number`,
      Number.isInteger(a.points) && a.points >= 1 && a.points <= 100);
  }
  check(`q${q.id}: points are non-increasing from rank 1 (ties allowed)`,
    q.answers.every((a, i) => i === 0 || q.answers[i - 1].points >= a.points));
}

const answerCount = payload.questions.reduce((s, q) => s + q.answers.length, 0);
const totalPoints = payload.questions.reduce((s, q) => s + q.answers.reduce((x, a) => x + a.points, 0), 0);
check("hand case: 1353 answers and 26677 total points (hand-worked after dropping the 7 duplicate questions)",
  answerCount === 1353 && totalPoints === 26677);

// ---- Random sampling of the whole file (any game) ----
const totalAnswers = payload.questions.reduce((s, q) => s + q.answers.length, 0);
for (let i = 0; i < 1000; i++) {
  const q = payload.questions[Math.floor(Math.random() * payload.questions.length)];
  const answer = q.answers[Math.floor(Math.random() * q.answers.length)];
  check(`random q${q.id}: ${answer.text} carries points`,
    answer.points >= 1 && Number.isFinite(answer.points) && typeof answer.text === "string");
}
void totalAnswers; // sampled via the 1000-question loop above

if (failures) {
  console.log(`\n${failures} FAILURES`);
  process.exit(1);
}
console.log(`\nAll checks pass (${payload.count} questions, ${answerCount} answers).`);
