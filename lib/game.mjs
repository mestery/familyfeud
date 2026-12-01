// Pure game state machine for the two-screen Family Feud game.
// One shared in-memory game, served to two ports: the master port (the board:
// the questions, every answer and its points) and the display port (the board
// for the room: the current question and only the answers that have been
// revealed). No DOM, no clock, no network — every function takes its inputs.
// The server stamps the wall clock; the module itself never reads one.

export const GAME_SIZE = 10;
export const BUZZ_FLASH_MS = 1750;

// A brand new, idle game. The host starts it with `startGame`.
export function idleGame() {
  return {
    phase: "idle", // idle | playing | over
    questions: [],
    current: 0, // index of the current question (0..10)
    revealed: [], // answer indices revealed for the current question
    totalPoints: 0, // sum of points of every distinct revealed answer
    buzzUntil: 0, // epoch ms; the display flashes an X until this time
    themeOn: false, // the room's theme plays on the display while true
    version: 0, // bumps on every change, for cache-busting and tests
  };
}

const cloneQuestion = (q) => ({
  id: q.id,
  question: q.question,
  answers: q.answers.map((a) => ({ rank: a.rank, text: a.text, points: a.points })),
});

// Pick `count` unique questions at random from the pool, in random order.
// The pool is never mutated — the pick is a fresh copy.
export function pickQuestions(allQuestions, count, rng = Math.random) {
  if (!Array.isArray(allQuestions) || allQuestions.length < count) {
    throw new Error(`pickQuestions: need at least ${count} questions, got ${allQuestions?.length ?? 0}`);
  }
  const idx = [...Array(allQuestions.length).keys()];
  for (let i = idx.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [idx[i], idx[j]] = [idx[j], idx[i]];
  }
  return idx.slice(0, count).map((i) => cloneQuestion(allQuestions[i]));
}

// Start a fresh game: pick 10 unique questions and become playing.
export function startGame(allQuestions, rng = Math.random, count = GAME_SIZE) {
  return {
    phase: "playing",
    questions: pickQuestions(allQuestions, count, rng),
    current: 0,
    revealed: [],
    totalPoints: 0,
    buzzUntil: 0,
    themeOn: false,
    version: 1,
  };
}

// Start a fresh game from any phase (the New button).
export function newGame(allQuestions, rng = Math.random, count = GAME_SIZE) {
  return startGame(allQuestions, rng, count);
}

const noChange = (game) => game; // no-op: same reference, unchanged version

// Reveal an answer as correct. Idempotent: revealing an already-revealed answer
// changes nothing and adds nothing to the score.
export function revealAnswer(game, index) {
  if (game?.phase !== "playing") return noChange(game);
  const question = game.questions[game.current];
  if (!question) return noChange(game);
  const answer = question.answers[index];
  if (!answer) return noChange(game);
  if (game.revealed.includes(index)) return noChange(game);
  return {
    ...game,
    revealed: [...game.revealed, index],
    totalPoints: game.totalPoints + answer.points,
    version: game.version + 1,
  };
}

// Buzz the host's buzzer: the display flashes an X for `durationMs` from `now`.
// Refreshing the flash on a re-buzz is the intended behavior; it never changes
// the answers or the score.
export function buzz(game, now, durationMs = BUZZ_FLASH_MS) {
  if (game?.phase !== "playing") return noChange(game);
  return {
    ...game,
    buzzUntil: now + durationMs,
    version: game?.version + 1,
  };
}

// Toggle the room's theme — the host wants the playlist music playing or
// silent at will, so this works in any phase and simply flips the flag.
export function toggleTheme(game) {
  if (!game) return game;
  return {
    ...game,
    themeOn: !game.themeOn,
    version: game.version + 1,
  };
}

// Advance to the next question, or finish the game when the last was done.
export function nextQuestion(game) {
  if (game?.phase !== "playing") return noChange(game);
  const next = game.current + 1;
  if (next >= game.questions.length) {
    return {
      ...game,
      phase: "over",
      current: next,
      revealed: [],
      buzzUntil: 0,
      version: game.version + 1,
    };
  }
  return {
    ...game,
    current: next,
    revealed: [],
    buzzUntil: 0,
    version: game.version + 1,
  };
}
