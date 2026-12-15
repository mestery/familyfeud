// Pure game state machine for the two-screen Family Feud game.
// One shared in-memory game, served to two ports: the master port (the board:
// the questions, every answer and its points) and the display port (the board
// for the room: the current question and only the answers that have been
// revealed). No DOM, no clock, no network — every function takes its inputs.
// The server stamps the wall clock; the module itself never reads one.

export const GAME_SIZE = 10;
export const BUZZ_FLASH_MS = 1750;
export const BUZZERS_PER_ROUND = 3;
export const TEAM_SIZE = 3; // players per team, drawn at random from the roster
export const TEAMS = ["A", "B"];
export const otherTeam = (team) => (team === "A" ? "B" : "A");

// A brand new, idle game. The host starts it with `startGame`.
export function idleGame() {
  return {
    phase: "idle", // idle | playing | over
    questions: [],
    current: 0, // index of the current question (0..10)
    revealed: [], // answer indices revealed for the current question
    activeTeam: "A", // which team is answering this round
    teamScores: { A: 0, B: 0 }, // cumulative points across all rounds
    roundPoints: 0, // points earned this round, banked at round end
    buzzes: 0, // buzzers used this round (0..BUZZERS_PER_ROUND)
    questionShown: false, // the display shows the question once the host reveals it
    buzzUntil: 0, // epoch ms; the display flashes an X until this time
    themeOn: false, // the room's theme plays on the display while true
    rotatedOut: [], // question ids rotated out of the game; never picked again
    teams: { A: [], B: [] }, // the random roster: TEAM_SIZE players per team
    version: 0, // bumps on every change, for cache-busting and tests
  };
}

// Draw `size` unique players per team at random from the roster, so the two
// teams are a surprise every game. The roster is never mutated. A roster too
// small to fill both teams yields empty teams — the game still plays, the
// display simply shows no headshots.
export function pickTeams(roster, rng = Math.random, size = TEAM_SIZE) {
  if (!Array.isArray(roster) || roster.length < size * 2) return { A: [], B: [] };
  const idx = [...Array(roster.length).keys()];
  for (let i = idx.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [idx[i], idx[j]] = [idx[j], idx[i]];
  }
  return {
    A: idx.slice(0, size).map((i) => roster[i]),
    B: idx.slice(size, size * 2).map((i) => roster[i]),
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

// Start a fresh game: pick 10 unique questions, draw the random teams from the
// roster, and become playing.
export function startGame(allQuestions, rng = Math.random, count = GAME_SIZE, roster = []) {
  return {
    ...idleGame(),
    phase: "playing",
    questions: pickQuestions(allQuestions, count, rng),
    teams: pickTeams(roster, rng),
    version: 1,
  };
}

// Start a fresh game from any phase (the New button).
export function newGame(allQuestions, rng = Math.random, count = GAME_SIZE, roster = []) {
  return startGame(allQuestions, rng, count, roster);
}

const noChange = (game) => game; // no-op: same reference, unchanged version

// Reveal an answer as correct for the active team. Idempotent: revealing an
// already-revealed answer changes nothing. Points accrue to the round and are
// banked into the active team's score when the round ends.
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
    roundPoints: game.roundPoints + answer.points,
    version: game.version + 1,
  };
}

// Rotate the current question to a fresh one from the pool (before it is
// revealed to the room). Only valid while the question is still hidden and
// no answer is revealed: the runner can quickly reshuffle a bad pick before
// the room sees it. Rotation is deterministic — the next unused question in
// the pool order replaces the current one, and the displaced question is
// retired into `rotatedOut` so it can never be picked again: repeated
// rotations keep advancing through the pool instead of swapping back and
// forth between the same two questions.
export function rotateQuestion(game, pool) {
  if (game?.phase !== "playing") return noChange(game);
  if (game.questionShown) return noChange(game);
  if (game.revealed.length > 0) return noChange(game);
  if (!Array.isArray(pool) || pool.length === 0) return noChange(game);
  const current = game.questions[game.current];
  const rotatedOut = [...(game.rotatedOut ?? [])];
  const unavailable = new Set([...game.questions.map((q) => q.id), ...rotatedOut]);
  const spare = pool.find((q) => !unavailable.has(q.id));
  if (!spare) return noChange(game); // nothing unused left
  const questions = [...game.questions];
  questions[game.current] = cloneQuestion(spare);
  if (current) rotatedOut.push(current.id);
  return { ...game, questions, rotatedOut, version: game.version + 1 };
}

// Show the question on the display. Hidden until the host pushes this so the
// two teams can ring in (external ringers) and try to answer first.
export function showQuestion(game) {
  if (game?.phase !== "playing") return noChange(game);
  if (game.questionShown) return noChange(game);
  return { ...game, questionShown: true, version: game.version + 1 };
}

// Switch the active team mid-round (the host selects which team is trying).
export function setTeam(game, team) {
  if (game?.phase !== "playing") return noChange(game);
  if (team !== "A" && team !== "B") return noChange(game);
  if (game.activeTeam === team) return noChange(game);
  return { ...game, activeTeam: team, version: game.version + 1 };
}

// Buzz the host's buzzer: the display flashes an X for `durationMs` from `now`
// and counts one buzzer this round. Maximum `BUZZERS_PER_ROUND` per round: the
// third buzz hands the round to the other team (the buzzer is how a team misses
// — 3 misses, then the other team gets a chance to get the points).
export function buzz(game, now, durationMs = BUZZ_FLASH_MS) {
  if (game?.phase !== "playing") return noChange(game);
  if (game.buzzes >= BUZZERS_PER_ROUND) return noChange(game); // no buzzers left
  const buzzes = game.buzzes + 1;
  const exhausted = buzzes >= BUZZERS_PER_ROUND;
  return {
    ...game,
    buzzes,
    activeTeam: exhausted ? otherTeam(game.activeTeam) : game.activeTeam,
    buzzUntil: now + durationMs,
    version: game.version + 1,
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
// Banks the round's points into the active team's total first: only a team
// that won the round (earned points) gets them.
export function nextQuestion(game) {
  if (game?.phase !== "playing") return noChange(game);
  const teamScores = game.roundPoints > 0
    ? { ...game.teamScores, [game.activeTeam]: game.teamScores[game.activeTeam] + game.roundPoints }
    : game.teamScores;
  const next = game.current + 1;
  if (next >= game.questions.length) {
    return {
      ...game,
      phase: "over",
      current: next,
      revealed: [],
      roundPoints: 0,
      buzzes: 0,
      questionShown: false,
      buzzUntil: 0,
      teamScores,
      version: game.version + 1,
    };
  }
  return {
    ...game,
    current: next,
    revealed: [],
    roundPoints: 0,
    buzzes: 0,
    questionShown: false,
    buzzUntil: 0,
    teamScores,
    version: game.version + 1,
  };
}

// Remaining buzzers this round (0 when the round is capped).
export function buzzersLeft(game) {
  return Math.max(0, BUZZERS_PER_ROUND - (game?.buzzes ?? 0));
}
