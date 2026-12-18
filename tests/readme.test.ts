import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const readme = readFileSync(new URL("../README.md", import.meta.url), "utf8");
const blocks = [...readme.matchAll(/\x60{3}ts\n([\s\S]*?)\x60{3}/g)];
test("the three README examples run independently from a fresh checkout", () => {
  assert.equal(blocks.length, 3);
  const expected = [/redacted email.*true/, /-5\s+10/, /Students Library team\s+0 1/];
  for (const [index, [, code]] of blocks.entries()) {
    const run = spawnSync(process.execPath, ["--input-type=module-typescript"], {
      input: code, encoding: "utf8", cwd: new URL("../", import.meta.url),
    });
    assert.equal(run.status, 0, run.stderr);
    assert.match(run.stdout, expected[index]!);
  }
});
