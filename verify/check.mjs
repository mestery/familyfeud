// Property checker for the Family Feud scoring module (js/scoring.js).
// One round of the game: a list of answers plus an optional recorded summary.
// The six properties are the state shape, the add/score/play-again transitions,
// the preconditions, the postconditions, the invariants and the liveness.
// The real pure functions from js/scoring.js are the implementation under test;
// the oracles in this file are written independently of them, so a defect in the
// project code is caught by comparison, not by agreeing with itself.
//
//   node verify/check.mjs [--json]
//
import { TEAM_A, TEAM_B, normalizeAnswer, usableAnswer, teamTotal, roundWinner } from "../js/scoring.js";

const num = (value, fallback) => (value === undefined ? fallback : Number(value));
const MAX_STATES = num(process.env.MAX_STATES, 200000);
const MAX_DEPTH = num(process.env.MAX_DEPTH, Infinity);

// ---- independent oracles (not the code under test) ----
// Everything here is a from-spec re-derivation of the expected result, so the
// guard, post and invariant lines disagree with a defect instead of agreeing with it.
const localClamp = (value) => {
  const v = Math.round(Number(value) || 0);
  if (!Number.isFinite(v)) return 0;
  return Math.min(100, Math.max(0, v));
};
const pctsOf = (a) => ({ pctA: localClamp(a?.pctA), pctB: localClamp(a?.pctB) });
const localUsable = (a) => String(a?.text ?? "").trim().length > 0 && (pctsOf(a).pctA > 0 || pctsOf(a).pctB > 0);
const localNormalized = (a) => ({ text: String(a?.text ?? "").trim(), ...pctsOf(a) });
const localSum = (answers, key) => answers.filter((a) => localUsable(a)).reduce((sum, a) => sum + localClamp(a[key]), 0);
const localWinner = (totalA, totalB) => (totalA > totalB ? TEAM_A : totalB > totalA ? TEAM_B : "tie");
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// Candidates tried for the add step: usable, unusable, out-of-range, garbage pcts,
// whitespace text. These are the values the model is proved for.
const ADDS = [
  { text: "candy cane", pctA: 60, pctB: 30 },
  { text: "snowball", pctA: 100, pctB: 100 },
  { text: "  stocking  ", pctA: 120, pctB: -30 },
  { text: "gift", pctA: "60", pctB: "40" },
  { text: "", pctA: 50, pctB: 50 },
  { text: "holly", pctA: 0, pctB: 80 },
  { text: "present", pctA: 0, pctB: 0 },
];

// Model bound: at most this many answers per round. The product allows more;
// the scoring primitives are scale-invariant, so this bounds what is checked.
const MAX_ANSWERS = 2;

const init = () => ({ answers: [], scored: null });

const model = {
  name: "one round of the scoring module (at most 2 answers)",
  assumptions: [
    "round-scoped: one round of the game at a time. The final result sums round totals (finalTotals/finalWinner) with the same integer arithmetic, not modelled here",
    "the model keeps at most 2 answers per round; the product allows more, and the scoring primitives are scale-invariant",
    "one host drives one round at a time; no concurrent mutators, no clock, no network",
    "percentages are whole numbers from 0 to 100; answers are added one at a time",
  ],
  init,
  // No state is final: a scored round still has the play-again step.
  terminal: () => false,
  actions: [
    {
      name: "add",
      params: () => ADDS,
      pre: (s, cand) => s.scored === null && s.answers.length < MAX_ANSWERS && localUsable(cand),
      apply: (s, cand) => {
        if (s.scored !== null) throw new Error('the round is already scored');
        if (s.answers.length >= MAX_ANSWERS) throw new Error('the model keeps at most ' + MAX_ANSWERS + ' answers per round');
        const n = normalizeAnswer(cand);
        if (!usableAnswer(n)) throw new Error('the candidate is not usable (text plus at least one non-zero percentage)');
        return { answers: [...s.answers, n], scored: null };
      },
      post: (before, after, cand) => {
        if (after.answers.length !== before.answers.length + 1) return "the round must grow by exactly one answer";
        if (JSON.stringify(after.answers.slice(0, -1)) !== JSON.stringify(before.answers)) return "the earlier answers must be unchanged";
        if (!same(after.answers[after.answers.length - 1], localNormalized(cand))) return "the new answer must equal the independent normalization of the candidate";
        return true;
      },
    },
    {
      name: "score",
      params: () => [undefined],
      pre: (s) => s.scored === null,
      apply: (s) => {
        if (s.scored !== null) throw new Error('the round is already scored');
        const totalA = teamTotal(s.answers, TEAM_A);
        const totalB = teamTotal(s.answers, TEAM_B);
        return { answers: s.answers, scored: { totalA, totalB, winner: roundWinner(totalA, totalB) } };
      },
      post: (before, after) => {
        if (JSON.stringify(after.answers) !== JSON.stringify(before.answers)) return "scoring must not change the answers";
        const expectedA = localSum(after.answers, "pctA");
        const expectedB = localSum(after.answers, "pctB");
        if (after.scored.totalA !== expectedA || after.scored.totalB !== expectedB) return "the recorded totals must equal the independent sum of the round's percentages";
        if (after.scored.winner !== localWinner(after.scored.totalA, after.scored.totalB)) return "the recorded winner must equal the winner of the recorded totals";
        return true;
      },
    },
    {
      name: "play-again",
      params: () => [undefined],
      pre: (s) => s.scored !== null,
      apply: (s) => {
        if (s.scored === null) throw new Error('play again is only allowed after scoring');
        return { answers: [], scored: null };
      },
      post: (before, after) => (after.answers.length === 0 && after.scored === null ? true : "play again must reset the round to unscored and empty"),
    },
  ],
  invariants: [
    {
      name: "answers-are-normalized",
      holds: (s) => s.answers.every((a) => a.text === String(a.text ?? "").trim() && Number.isInteger(a.pctA) && Number.isInteger(a.pctB) && a.pctA >= 0 && a.pctA <= 100 && a.pctB >= 0 && a.pctB <= 100) || "an answer is not normalized (text must be trimmed, percentages whole 0-100)",
    },
    {
      name: "answers-are-usable",
      holds: (s) => s.answers.every((a) => localUsable(a)) || "an answer is not usable (text plus at least one non-zero percentage)",
    },
    {
      name: "recorded-totals-match",
      holds: (s) => !s.scored || (s.scored.totalA === localSum(s.answers, "pctA") && s.scored.totalB === localSum(s.answers, "pctB")) || "the recorded totals disagree with the round's answers",
    },
    {
      name: "recorded-winner-matches",
      holds: (s) => !s.scored || s.scored.winner === localWinner(s.scored.totalA, s.scored.totalB) || "the recorded winner disagrees with the recorded totals",
    },
  ],
  liveness: [
    { name: "every-unscored-round-is-scoreable", from: (s) => s.scored === null, to: (s) => s.scored !== null },
    { name: "every-scored-round-can-restart", from: (s) => s.scored !== null, to: (s) => s.scored === null },
  ],
};

// ---- ENGINE. No need to edit below this line. ----
const canon = (value) => JSON.stringify(value, (key, item) => (item && typeof item === 'object' && !Array.isArray(item)
  ? Object.fromEntries(Object.keys(item).sort().map((name) => [name, item[name]]))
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

const results = new Map(); // check name -> { ok, detail, trace, count }
const register = (name) => { if (!results.has(name)) results.set(name, { ok: true, more: 0, count: 0 }); return results.get(name); };
// The steps to a failure are built only for the first one, because a long run of failures must not cost a path each.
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
          // What the code really does is reachable too, so the invariants judge it. A step the code accepts and the spec forbids is marked with a !.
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

// Liveness. Strong fairness: a run that avoids to forever must end in a closed set of states that all avoid to.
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
  if (!exhaustive) { entry.ok = false; entry.message = 'not decided. The exploration stopped at a bound, so a state that looks stuck may only be unexplored. Raise MAX_STATES and MAX_DEPTH, or shrink the model'; entry.labels = []; entry.at = null; return; }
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
  // Every state that can reach a seed without passing through to.
  const doomed = new Set(seeds);
  const queue = [...seeds];
  while (queue.length) {
    const v = queue.shift();
    for (const u of reverse[v]) if (!goal[u] && !doomed.has(u)) { doomed.add(u); queue.push(u); }
  }
  const bad = starts.findIndex((isStart, i) => isStart && doomed.has(i));
  if (bad === -1) return;
  // The way from the bad state into the trap, staying away from to.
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
