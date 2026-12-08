// Property checker: the state machine in lib/game.mjs.
// States, transitions, preconditions, postconditions and invariants are all
// checked against the real pure functions, which are the transitions.
// This is the must-not-break model for the two-port Family Feud game:
// the host's answers can never be revealed out of turn, double-counted, or
// counted without the game being playing; the game can only end by advancing
// the question; every playing state can be left for the next question.
//
//   node verify/check.mjs          (from the repo root)
import { startGame, revealAnswer, showQuestion, rotateQuestion, setTeam, buzz, nextQuestion, BUZZ_FLASH_MS, BUZZERS_PER_ROUND } from "../lib/game.mjs";

// A seeded rng so the question pick is deterministic and the states can be
// enumerated. Same pool, same pick, every run — the pick step itself is covered
// by tests/questions.test.mjs and the hand-worked unit tests.
const mulberry32 = (seed) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

const QUESTION_POOL = [
  {
    id: "q1",
    question: "What is someone's vocation?",
    answers: [
      { rank: 1, text: "a doctor", points: 60 },
      { rank: 2, text: "a teacher", points: 40 },
    ],
  },
  {
    id: "q2",
    question: "What sorts in a Christmas tree?",
    answers: [
      { rank: 1, text: "a star", points: 50 },
      { rank: 2, text: "a bow", points: 40 },
    ],
  },
  {
    id: "q3",
    question: "What does a kid get for good behavior?",
    answers: [
      { rank: 1, text: "candy", points: 55 },
      { rank: 2, text: "a gift", points: 45 },
    ],
  },
];

const MODEL_SIZE = 2; // questions drawn per game in the model
const GAME = { total: MODEL_SIZE };

const model = {
  name: "two-screen Family Feud, two-team reveal/buzz/next model",
  assumptions: [
    "the model covers the per-round state machine (reveal, show, setTeam, buzz, next) — not the question pick, which is checked by tests/questions.test.mjs and the unit tests",
    "the game is not re-started mid-model: init is a freshly started game and the only transitions are reveal, show, setTeam, buzz and next",
    "the wall clock is not modelled: buzz uses a fixed `now`, so buzzUntil is modelled as a constant",
    "two questions x two answers each, three spare questions for rotation; the model is exhaustive over this bound, not over the full pool of 200 questions x 5 answers",
  ],
  init: () => startGame(QUESTION_POOL, mulberry32(1), MODEL_SIZE),
  terminal: (s) => s.phase === "over",
  actions: [
    {
      name: "reveal",
      params: () => [0, 1, 99], // two wrong-but-valid answers and one out-of-range
      pre: (s, i) => s.phase === "playing" && i >= 0 && i < s.questions[s.current].answers.length && !s.revealed.includes(i),
      apply: (s, i) => revealAnswer(s, i),
      post: (before, after, i) => {
        const answer = before.questions[before.current].answers[i];
        return after.phase === "playing"
          && after.current === before.current
          && after.version === before.version + 1
          && after.revealed.length === before.revealed.length + 1
          && after.revealed.slice(0, -1).join(",") === before.revealed.join(",")
          && after.revealed[after.revealed.length - 1] === i
          && after.roundPoints === before.roundPoints + answer.points
          && after.teamScores.A === before.teamScores.A && after.teamScores.B === before.teamScores.B
          || "an honest reveal appends exactly that answer and exactly its points";
      },
    },
    {
      name: "rotate",
      pre: (s) => {
        if (s.phase !== "playing" || s.questionShown || s.revealed.length > 0) return false;
        const unavailable = new Set([...s.questions.map((q) => q.id), ...s.rotatedOut]);
        return QUESTION_POOL.some((q) => !unavailable.has(q.id));
      },
      apply: (s) => rotateQuestion(s, QUESTION_POOL),
      post: (before, after) => {
        const unavailable = new Set([...before.questions.map((q) => q.id), ...before.rotatedOut]);
        const spare = QUESTION_POOL.find((q) => !unavailable.has(q.id));
        const current = before.questions[before.current];
        return spare
          && after.phase === "playing"
          && after.current === before.current
          && after.questions[after.current].id === spare.id
          && after.rotatedOut.length === before.rotatedOut.length + 1
          && after.rotatedOut.includes(current.id)
          && after.questionShown === false
          && after.revealed.length === 0
          && after.roundPoints === before.roundPoints
          && after.teamScores.A === before.teamScores.A
          && after.teamScores.B === before.teamScores.B
          && after.version === before.version + 1
          || "rotate must replace only the current question with an unused one, retiring the displaced question";
      },
    },
    {
      name: "show",
      pre: (s) => s.phase === "playing" && !s.questionShown,
      apply: (s) => showQuestion(s),
      post: (before, after) => {
        return after.phase === "playing"
          && after.questionShown === true
          && after.current === before.current
          && after.revealed.length === before.revealed.length
          && after.teamScores.A === before.teamScores.A
          && after.next === undefined
          && after.version === before.version + 1
          || "showQuestion must flip only questionShown";
      },
    },
    {
      name: "setTeam",
      params: () => ["A", "B"],
      pre: (s, team) => s.phase === "playing" && s.activeTeam !== team,
      apply: (s, team) => setTeam(s, team),
      post: (before, after, team) => {
        return after.phase === "playing"
          && after.activeTeam === team
          && after.current === before.current
          && after.revealed.length === before.revealed.length
          && after.roundPoints === before.roundPoints
          && after.teamScores.A === before.teamScores.A
          && after.teamScores.B === before.teamScores.B
          && after.version === before.version + 1
          || "setTeam must flip only the active team";
      },
    },
    {
      name: "buzz",
      params: () => [0],
      pre: (s) => s.phase === "playing" && s.buzzes < BUZZERS_PER_ROUND,
      apply: (s) => buzz(s, 1_000_000),
      post: (before, after) => {
        const exhausted = before.buzzes + 1 >= BUZZERS_PER_ROUND;
        return after.phase === "playing"
          && after.buzzes === before.buzzes + 1
          && after.buzzUntil === 1_000_000 + BUZZ_FLASH_MS
          && after.current === before.current
          && after.revealed.length === before.revealed.length
          && after.roundPoints === before.roundPoints
          && after.activeTeam === (exhausted ? (before.activeTeam === "A" ? "B" : "A") : before.activeTeam)
          && after.version === before.version + 1
          || "buzz must count one buzzer and hand the round to the other team on the third";
      },
    },
    {
      name: "next",
      pre: (s) => s.phase === "playing",
      apply: (s) => nextQuestion(s),
      post: (before, after) => {
        const banked = before.roundPoints > 0
          ? { ...before.teamScores, [before.activeTeam]: before.teamScores[before.activeTeam] + before.roundPoints }
          : before.teamScores;
        if (after.phase === "over") {
          return after.current === before.questions.length
            && after.revealed.length === 0
            && after.buzzUntil === 0
            && after.roundPoints === 0
            && after.buzzes === 0
            && after.questionShown === false
            && after.teamScores.A === banked.A
            && after.teamScores.B === banked.B
            && after.version === before.version + 1
            || "the last question must end the game without extra reveals or points";
        }
        return after.current === before.current + 1
          && after.revealed.length === 0
          && after.buzzUntil === 0
          && after.roundPoints === 0
          && after.buzzes === 0
          && after.questionShown === false
          && after.teamScores.A === banked.A
          && after.teamScores.B === banked.B
          && after.version === before.version + 1
          || "every advance must bank the round, move one question forward and reset the round";
      },
    },
  ],
  invariants: [
    {
      name: "revealed-in-range-unique",
      holds: (s) => {
        if (s.phase !== "playing") return true;
        const question = s.questions[s.current];
        if (!question) return "no current question";
        if (new Set(s.revealed).size !== s.revealed.length) return "a reveal index appears twice";
        const outOfRange = s.revealed.filter((i) => !Number.isInteger(i) || i < 0 || i >= question.answers.length);
        return outOfRange.length === 0 || "a revealed index is out of range: " + outOfRange.join(",");
      },
    },
    {
      name: "score-never-negative",
      holds: (s) => s.roundPoints >= 0 && s.teamScores.A >= 0 && s.teamScores.B >= 0 || "points went negative",
    },
    {
      name: "buzzes-within-cap",
      holds: (s) => s.buzzes >= 0 && s.buzzes <= BUZZERS_PER_ROUND || "buzzers exceed the cap",
    },
    {
      name: "team-scores-are-banked",
      holds: (s) => {
        // roundPoints must be within the current question's answer pool
        if (s.phase !== "playing") return true;
        const question = s.questions[s.current];
        const pool = question ? question.answers.reduce((x, a) => x + a.points, 0) : 0;
        return s.roundPoints >= 0 && s.roundPoints <= pool || "round points exceed the question's pool";
      },
    },
    {
      name: "current-in-bounds",
      holds: (s) => {
        if (s.phase === "playing") {
          return s.current >= 0 && s.current < s.questions.length
            || "playing but current is out of bounds";
        }
        if (s.phase === "over") return s.current === s.questions.length || "over but current is out of bounds";
        return "unknown phase";
      },
    },
    {
      name: "over-is-done",
      holds: (s) => s.phase !== "over" || (s.revealed.length === 0 && s.buzzUntil === 0 && s.current === s.questions.length)
        || "over must have no pending reveals and no buzz",
    },
    {
      name: "revealed-is-bounded",
      holds: (s) => s.phase !== "playing" || s.revealed.length <= s.questions[s.current].answers.length
        || "more answers revealed than the question holds",
    },
  ],
  liveness: [
    {
      name: "every-game-ends",
      from: (s) => s.phase === "playing",
      to: (s) => s.phase === "over",
    },
  ],
};

const num = (value, fallback) => (value === undefined ? fallback : Number(value));
const MAX_STATES = num(process.env.MAX_STATES, 200000);
const MAX_DEPTH = num(process.env.MAX_DEPTH, Infinity);

// `version` bumps on every transition and is checked by the postconditions, so
// it must not count as part of a state's identity — otherwise every step
// produces a fresh state and the search explodes.
const canon = (value) => JSON.stringify(value, (key, item) => (item && typeof item === 'object' && !Array.isArray(item)
  ? Object.fromEntries(Object.entries(item)
      .filter(([name]) => name !== 'version')
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([name, v]) => [name, v]))
  : item));
const say = (value) => { const text = JSON.stringify(value); return text.length > 150 ? `${text.slice(0, 147)}...` : text; };
const labelOf = (action, param) => (param === undefined ? action.name : `${action.name}(${JSON.stringify(param)})`);
const verdict = (value) => (value === true || value === undefined ? null : typeof value === 'string' ? value : 'it is false');

const keys = [];
const states = [];
const depths = [];
const out = [];
const parent = [];
const open = [];
const seen = new Map();
let truncated = false;
let transitions = 0;

const results = new Map();
const register = (name) => { if (!results.has(name)) results.set(name, { ok: true, more: 0, count: 0 }); return results.get(name); };
function fail(name, message, at, extra) {
  const entry = register(name);
  if (!entry.ok) { entry.more += 1; return; }
  entry.ok = false;
  entry.message = message;
  entry.labels = at === null ? [] : [...pathTo(at), ...(extra ? [extra] : [])];
  entry.at = at;
}
const pathTo = (index) => { const labels = []; for (let at = index; parent[at]; at = parent[at][0]) labels.unshift(parent[at][1]); return labels; };

function discover(state, from, label) {
  const key = canon(state);
  const known = seen.get(key);
  if (known !== undefined) return known;
  if (states.length >= MAX_STATES) { truncated = true; return -1; }
  const index = states.length;
  seen.set(key, index);
  keys.push(key);
  states.push(state);
  depths.push(from === null ? 0 : depths[from] + 1);
  out.push([]);
  open.push(false);
  parent.push(from === null ? null : [from, label]);
  return index;
}

const initial = model.init();
for (const state of Array.isArray(initial) ? initial : [initial]) discover(state, null, null);
for (const invariant of model.invariants ?? []) register('inv:' + invariant.name);
for (const action of model.actions) { register('guard:' + action.name); register('post:' + action.name); }
register('pure');
register('deadlock');
register('coverage');
const fired = new Set();
const terminal = model.terminal ?? (() => false);

for (let i = 0; i < states.length; i += 1) {
  const state = states[i];
  for (const invariant of model.invariants ?? []) {
    const entry = register('inv:' + invariant.name);
    entry.count += 1;
    const bad = verdict(invariant.holds(state));
    if (bad) fail('inv:' + invariant.name, bad, i);
  }
  if (depths[i] >= MAX_DEPTH) { open[i] = true; truncated = true; continue; }
  let enabledCount = 0;
  for (const action of model.actions) {
    const guard = register('guard:' + action.name);
    for (const param of action.params ? action.params(state) : [undefined]) {
      const label = labelOf(action, param);
      if (action.pre(state, param)) {
        enabledCount += 1;
        let next;
        try {
          next = action.apply(state, param);
        } catch (error) {
          fail('guard:' + action.name, 'the model allows ' + label + ' but the implementation refused it: ' + error.message, i, label);
          continue;
        }
        guard.count += 1;
        if (canon(state) !== keys[i]) {
          fail('pure', label + ' changed the state it was given. Return a new state and leave the old one alone', i, label);
          states[i] = JSON.parse(keys[i]);
        }
        fired.add(action.name);
        const post = register('post:' + action.name);
        post.count += 1;
        const bad = action.post ? verdict(action.post(state, next, param)) : null;
        if (bad) fail('post:' + action.name, bad, i, label);
        const target = discover(next, i, label);
        transitions += 1;
        if (target === -1) open[i] = true;
        else out[i].push([label, target]);
      } else if (action.refuses !== false) {
        let applied = null;
        try {
          applied = action.apply(state, param);
        } catch {
          guard.count += 1;
          continue;
        }
        if (canon(applied) === keys[i]) guard.count += 1;
        else {
          fail('guard:' + action.name, 'the model forbids ' + label + ' but the implementation accepted it and changed the state to ' + say(applied), i, label);
          const target = discover(applied, i, '!' + label);
          transitions += 1;
          if (target === -1) open[i] = true;
          else out[i].push(['!' + label, target]);
        }
      }
    }
  }
  if (enabledCount === 0 && !terminal(state)) fail('deadlock', 'no step is possible and the model does not call this a stopping point', i);
}

const exhaustive = !truncated;
const never = model.actions.filter((action) => !fired.has(action.name) && action.optional !== true).map((action) => action.name);
if (never.length && exhaustive) fail('coverage', 'these steps were never possible in any reachable state: ' + never.join(', ') + '. Check the model, or mark one optional', null);

function components(allowed) {
  const index = new Array(states.length).fill(-1);
  const low = new Array(states.length).fill(0);
  const onStack = new Array(states.length).fill(false);
  const comp = new Array(states.length).fill(-1);
  const stack = [];
  const comps = [];
  let counter = 0;
  for (let root = 0; root < states.length; root += 1) {
    if (!allowed(root) || index[root] !== -1) continue;
    index[root] = low[root] = counter; counter += 1;
    stack.push(root);
    onStack[root] = true;
    const work = [[root, 0]];
    while (work.length) {
      const frame = work[work.length - 1];
      const v = frame[0];
      if (frame[1] < out[v].length) {
        const w = out[v][frame[1]][1];
        frame[1] += 1;
        if (!allowed(w)) continue;
        if (index[w] === -1) {
          index[w] = low[w] = counter; counter += 1;
          stack.push(w);
          onStack[w] = true;
          work.push([w, 0]);
        } else if (onStack[w]) low[v] = Math.min(low[v], index[w]);
      } else {
        work.pop();
        if (work.length) { const u = work[work.length - 1][0]; low[u] = Math.min(low[u], low[v]); }
        if (low[v] === index[v]) {
          const members = [];
          let w;
          do { w = stack.pop(); onStack[w] = false; comp[w] = comps.length; members.push(w); } while (w !== v);
          comps.push(members);
        }
      }
    }
  }
  return { comp, comps };
}

const reverse = states.map(() => []);
states.forEach((_, i) => { for (const [, j] of out[i]) if (j >= 0) reverse[j].push(i); });
let fullGraph = null;

function checkLiveness(property) {
  const name = 'live:' + property.name;
  const entry = register(name);
  if (!exhaustive) {
    entry.ok = false;
    entry.message = 'not decided. The exploration stopped at a bound, so a state that looks stuck may only be unexplored. Raise MAX_STATES and MAX_DEPTH, or shrink the model';
    entry.labels = [];
    entry.at = null;
    return;
  }
  const goal = states.map((state) => Boolean(property.to(state)));
  const starts = states.map((state, i) => !goal[i] && Boolean(property.from(state)));
  const count = states.filter((state) => property.from(state)).length;
  entry.count = count;
  if (count === 0) { entry.ok = false; entry.message = 'vacuous. No reachable state satisfies from, so nothing was checked'; entry.labels = []; entry.at = null; return; }
  const seeds = new Set();
  if ((property.fairness ?? 'strong') === 'strong') {
    fullGraph ??= components(() => true);
    fullGraph.comps.forEach((members, id) => {
      const closed = members.every((v) => out[v].every(([, w]) => fullGraph.comp[w] === id));
      if (closed && members.every((v) => !goal[v])) for (const v of members) seeds.add(v);
    });
  } else {
    const { comps } = components((v) => !goal[v]);
    comps.forEach((members) => {
      const loops = members.length > 1 || out[members[0]].some(([, w]) => w === members[0]);
      if (loops) for (const v of members) seeds.add(v);
    });
    states.forEach((_, v) => { if (!goal[v] && out[v].length === 0) seeds.add(v); });
  }
  const doomed = new Set(seeds);
  const queue = [...seeds];
  while (queue.length) {
    const v = queue.shift();
    for (const u of reverse[v]) if (!goal[u] && !doomed.has(u)) { doomed.add(u); queue.push(u); }
  }
  const bad = starts.findIndex((isStart, i) => isStart && doomed.has(i));
  if (bad === -1) return;
  const via = new Map([[bad, null]]);
  const walk = [bad];
  let trapped = seeds.has(bad) ? bad : -1;
  for (let at = 0; at < walk.length && trapped === -1; at += 1) {
    for (const [label, w] of out[walk[at]]) {
      if (goal[w] || via.has(w)) continue;
      via.set(w, [walk[at], label]);
      walk.push(w);
      if (seeds.has(w)) { trapped = w; break; }
    }
  }
  const tail = [];
  for (let at = trapped; via.get(at); at = via.get(at)[0]) tail.unshift(via.get(at)[1]);
  entry.ok = false;
  entry.message = 'from ' + say(states[bad]) + ' the run can stay away from to forever. It gets stuck at ' + say(states[trapped]);
  entry.labels = [...pathTo(bad), ...tail];
  entry.at = trapped;
}

for (const property of model.liveness ?? []) checkLiveness(property);

const level = exhaustive ? 'exhaustive' : 'bounded';
const deepest = depths.reduce((most, depth) => Math.max(most, depth), 0);
const describe = (name, entry) => {
  if (!entry.ok) {
    const trace = entry.labels?.length ? ' Steps: ' + entry.labels.join(', ') + '.' : '';
    const more = entry.more ? ' (and ' + entry.more + ' more)' : '';
    return entry.message + more + '.' + trace;
  }
  if (name.startsWith('inv:')) return entry.count + ' states checked, ' + level;
  if (name.startsWith('guard:')) return entry.count + ' enabled and refused cases agree with the implementation, ' + level;
  if (name.startsWith('post:')) return entry.count + ' transitions checked, ' + level;
  if (name === 'pure') return 'no apply changed its input';
  if (name === 'deadlock') return 'every state has a step or is a stopping point, ' + level;
  if (name === 'coverage') return exhaustive ? 'every step was possible somewhere, ' + fired.size + ' of ' + model.actions.length : fired.size + ' of ' + model.actions.length + ' steps reached so far. Not decided on a bounded search';
  if (name.startsWith('live:')) return 'holds from ' + entry.count + ' states under ' + ((model.liveness.find((p) => 'live:' + p.name === name).fairness ?? 'strong')) + ' fairness, exhaustive';
  return 'ok';
};
const checks = [...results].map(([name, entry]) => ({ name, ok: entry.ok, level: name.startsWith('live:') || exhaustive ? level : 'bounded', detail: describe(name, entry) }));

if (process.argv.includes('--json')) {
  console.log(JSON.stringify({ model: model.name, exhaustive, states: states.length, transitions, depth: deepest, assumptions: model.assumptions ?? [], checks }, null, 2));
} else {
  console.log('Model ' + model.name + '. ' + states.length + ' states, ' + transitions + ' transitions, deepest path ' + deepest + '.');
  console.log(exhaustive
    ? 'Exhaustive. Every reachable state was visited, so a pass is a proof for this model and these bounds.'
    : 'BOUNDED. The exploration stopped at ' + MAX_STATES + ' states or depth ' + MAX_DEPTH + '. A pass means nothing was found in what was visited, not a proof.');
  for (const line of model.assumptions ?? []) console.log('  assumes ' + line);
  for (const check of checks) console.log((check.ok ? 'pass' : 'FAIL') + '  ' + check.name + '. ' + check.detail);
}
process.exitCode = checks.every((check) => check.ok) ? 0 : 1;
