// Meta-test: the scoring check must actually fail when the project code is
// broken. A green run that cannot go red proves nothing. This test injects a
// real defect into a throwaway copy of the project and asserts that the
// check exits 1 with a message naming the defect. If the check ever stops
// catching a real defect, this test goes red too.
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const tmp = path.join(root, "node_modules", ".scoring-red-tmp");

let failures = 0;
const check = (label, cond) => {
  if (!cond) { failures++; console.log(`FAIL  ${label}`); }
};

try {
  rmSync(tmp, { recursive: true, force: true });
  mkdirSync(tmp, { recursive: true });
  cpSync(path.join(root, "js"), path.join(tmp, "js"), { recursive: true });
  mkdirSync(path.join(tmp, "tests"), { recursive: true });
  cpSync(path.join(root, "tests", "scoring.test.mjs"), path.join(tmp, "tests", "scoring.test.mjs"));

  const file = path.join(tmp, "js", "scoring.js");
  let src = readFileSync(file, "utf8");
  const OLD = "return Math.min(100, Math.max(0, v));";
  const NEW = "return Math.max(0, v); // injected defect";
  check("defect anchor exists", src.includes(OLD));
  if (src.includes(OLD)) {
    src = src.replace(OLD, NEW);
    writeFileSync(file, src);
  }

  let exitCode = 0;
  let output = "";
  try {
    output = execFileSync(process.execPath, ["tests/scoring.test.mjs"], { cwd: tmp, encoding: "utf8" });
  } catch (error) {
    exitCode = error.status ?? 1;
    output = `${error.stdout ?? ""}${error.stderr ?? ""}`;
  }
  check("check goes red (exit 1) with the defect injected", exitCode === 1);
  check("the red output names the defect", /FAIL\s+clampPct: clamps to 0-100/.test(output));
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

if (failures) {
  console.log(`\n${failures} FAILURES`);
  process.exit(1);
}
console.log("\nMeta-test passes: the scoring check goes red when the project is broken.");
