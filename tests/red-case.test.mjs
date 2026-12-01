// Meta-test: the scoring check must actually fail when the project code is
// broken. A green run that cannot go red proves nothing. This test injects
// real defects into a throwaway copy of the project and asserts that the
// check exits 1 with a message naming the defect. Two seeded defects, one
// per must-not-break part of the scoring contract:
//   defect 1 — the percentage clamp (a clamp that lets negatives through)
//   defect 2 — the total itself (a sum that drops the first answer)
// If the check ever stops catching a real defect, this test goes red too.
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const tmp = path.join(root, "node_modules", ".scoring-red-tmp");

let failures = 0;
const check = (label, cond) => {
  if (!cond) { failures++; console.log(`FAIL  ${label}`); }
};

const runDefect = (label, OLD, NEW, expectRed) => {
  rmSync(tmp, { recursive: true, force: true });
  mkdirSync(tmp, { recursive: true });
  try {
    cpSync(path.join(root, "js"), path.join(tmp, "js"), { recursive: true });
    mkdirSync(path.join(tmp, "tests"), { recursive: true });
    cpSync(path.join(root, "tests", "scoring.test.mjs"), path.join(tmp, "tests", "scoring.test.mjs"));

    const file = path.join(tmp, "js", "scoring.js");
    let src = readFileSync(file, "utf8");
    check(`${label}: defect anchor exists`, src.includes(OLD));
    if (!src.includes(OLD)) return;
    src = src.replace(OLD, NEW);
    writeFileSync(file, src);

    let exitCode = 0;
    let output = "";
    try {
      output = execFileSync(process.execPath, ["tests/scoring.test.mjs"], { cwd: tmp, encoding: "utf8" });
    } catch (error) {
      exitCode = error.status ?? 1;
      output = `${error.stdout ?? ""}${error.stderr ?? ""}`;
    }
    check(`${label}: check goes red (exit 1) with the defect injected`, exitCode === 1);
    check(`${label}: the red output names the defect`, expectRed.test(output));
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
};

runDefect(
  "defect 1 (clamp)",
  "return Math.min(100, Math.max(0, v));",
  "return Math.min(100, v); // injected defect: the lower bound is gone",
  /FAIL\s+clampPct: clamps to 0-100/,
);

runDefect(
  "defect 2 (wrong sum)",
  ".reduce((sum, a) => sum + clampPct(a[key]), 0);",
  ".reduce((sum, a, i) => sum + (i === 0 ? 0 : clampPct(a[key])), 0); // injected defect: the first answer is dropped",
  /FAIL\s+hand case: answer 60\/40 gives A 60/,
);

if (failures) {
  console.log(`\n${failures} FAILURES`);
  process.exit(1);
}
console.log("\nMeta-test passes: the scoring check goes red when the project is broken.");
