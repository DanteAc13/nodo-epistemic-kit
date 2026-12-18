import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { evaluateFormula, validateEpistemicUnit } from "../src/index.ts";

function demo(...args: string[]) {
  return spawnSync(process.execPath, ["examples/peer-review.ts", ...args], {
    cwd: new URL("../", import.meta.url), encoding: "utf8",
  });
}

test("a second group can rerun the calculation from the exported example", () => {
  for (const [minutes, expected] of [[20, 15], [35, 0], [40, -5]] as const) {
    const { status, stderr, stdout } = demo(String(minutes), "--json");
    assert.equal(status, 0, stderr);
    const { synthetic, unit, shared, calculation } = JSON.parse(stdout);
    assert.equal(synthetic, true);
    assert.equal(validateEpistemicUnit(unit).valid, true);
    assert.equal(unit.authorLabel, "Student team");
    assert.equal(unit.revisions[0].authorLabel, "Library team");
    assert.equal(calculation.netMinutesSaved, expected);
    assert.equal(evaluateFormula(calculation.formula, calculation.inputs), expected);
    assert.deepEqual(shared.nodes.map((n: {id: string}) => n.id), ["log", "report"]);
    assert.deepEqual(shared.edges, [{ source: "log", target: "report" }]);
    assert.doesNotMatch(stdout, /"raw"|"proposal"/);
  }
});

test("the demo labels the example and rejects invalid input without exporting a record", () => {
  const output = demo();
  assert.equal(output.status, 0);
  assert.match(output.stdout, /Synthetic example/);
  assert.match(output.stdout, /5 extra minutes/);
  for (const bad of ["-2", "NaN", "30min", "", "9007199254740991"]) {
    const invalid = demo(bad, "--json");
    assert.equal(invalid.status, 1);
    assert.equal(invalid.stdout, "");
  }
});

test("--json alone exports the default 40-minute record and rejects misplaced flags", () => {
  const implicit = demo("--json");
  const explicit = demo("40", "--json");
  assert.equal(implicit.status, 0, implicit.stderr);
  assert.equal(explicit.status, 0, explicit.stderr);
  assert.equal(implicit.stdout, explicit.stdout);
  assert.equal(JSON.parse(implicit.stdout).calculation.inputs.review, 40);

  for (const args of [["--json", "20"], ["--json", "--json"], ["20", "30", "--json"], ["--other"]]) {
    const invalid = demo(...args);
    assert.equal(invalid.status, 1);
    assert.equal(invalid.stdout, "");
    assert.match(invalid.stderr, /Usage:/);
  }
});

test("review and net minutes agree in the claim, print summary and terminal", () => {
  for (const [minutes, expected] of [
    [1, "34 minutes saved"],
    [34, "1 minute saved"],
    [35, "no change"],
    [36, "1 extra minute"],
  ] as const) {
    const exported = demo(String(minutes), "--json");
    assert.equal(exported.status, 0, exported.stderr);
    const { unit } = JSON.parse(exported.stdout);
    const duration = minutes === 1 ? "1 minute" : minutes + " minutes";
    assert.equal(unit.revisions[0].updatedClaims[0].statement,
      "Checking took " + duration + ". Net result: " + expected + ".");
    assert.ok(unit.printableText.endsWith("V2 after review: " + expected + "."));
    const terminal = demo(String(minutes));
    assert.equal(terminal.status, 0, terminal.stderr);
    assert.ok(terminal.stdout.includes("Result: " + expected + "."));
  }
});
