// Per-run seed answers. Each game run generates a fresh, different set of
// pre-seeded answers (the round's sample answers with random percentages) so
// the board is alive before the host types anything. Pure and injected-rng so
// tests can drive determinism.

const MIN_PCT = 20;
const MAX_PCT = 90; // inclusive

export function makeRunSeed(rounds, rng = Math.random) {
  return rounds.map((round) =>
    (Array.isArray(round.samples) ? round.samples : []).map((sample) => ({
      text: String(sample ?? "").trim().slice(0, 80),
      pctA: MIN_PCT + Math.floor(rng() * (MAX_PCT - MIN_PCT + 1)),
      pctB: MIN_PCT + Math.floor(rng() * (MAX_PCT - MIN_PCT + 1)),
    })).filter((a) => a.text.length > 0)
  );
}
