import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  appendPeerRevision,
  checkPayloadBudget,
  DEFAULT_INITIAL_JS_BUDGET_BYTES,
  DEFAULT_OFFLINE_KIT_BUDGET_BYTES,
  validateEpistemicUnit,
  type EpistemicUnit,
} from "../src/epistemic-unit.ts";

describe("epistemic-unit", () => {
  const baseUnit: EpistemicUnit = {
    id: "unit-report-automation",
    title: "Weekly report automation check",
    authorLabel: "Team A",
    createdAtIso: "2026-12-16",
    v1Claims: [
      {
        id: "c1",
        status: "observation",
        statement: "Manual weekly report takes 45 minutes.",
        source: { title: "Team A time log (3 Fridays)" },
      },
      {
        id: "c2",
        status: "assumption",
        statement: "An AI draft in 10 minutes will save net time.",
      },
    ],
    revisions: [],
    printableText: "V1: 45 min manual vs 10 min draft (review time unmeasured).",
  };

  it("validates observations require a source title and printable fallback exists", () => {
    assert.equal(validateEpistemicUnit(baseUnit).valid, true);

    const unsourced: EpistemicUnit = {
      ...baseUnit,
      v1Claims: [
        {
          id: "c1",
          status: "observation",
          statement: "Claim without source.",
        },
      ],
    };
    const res = validateEpistemicUnit(unsourced);
    assert.equal(res.valid, false);
    assert.match(res.issues[0]?.message ?? "", /verifiable source/);
  });

  it("appends V2 peer revisions immutably without erasing V1 authorship or claims", () => {
    const v2 = appendPeerRevision(baseUnit, {
      authorLabel: "Team B",
      createdAtIso: "2026-12-16",
      summaryOfChange: "Added 40-minute verification time for two swapped columns.",
      fieldCondition: "Tested on comparable 2-column spreadsheet export.",
      updatedClaims: [
        {
          id: "c2-v2",
          status: "observation",
          statement: "Draft (10m) + verification (40m) = 50m, 5 minutes slower than manual.",
          source: { title: "Team B replication log" },
        },
      ],
    });

    assert.equal(baseUnit.revisions.length, 0);
    assert.equal(v2.revisions.length, 1);
    assert.equal(v2.revisions[0]?.version, 2);
    assert.equal(v2.v1Claims.length, 2);
    assert.equal(v2.authorLabel, "Team A");

    // Deep-clone check: mutating v2 nested source must not mutate baseUnit
    v2.v1Claims[0]!.source!.title = "Mutated";
    assert.equal(baseUnit.v1Claims[0]!.source!.title, "Team A time log (3 Fridays)");

    // V2 observations without source must be rejected
    assert.throws(
      () =>
        appendPeerRevision(baseUnit, {
          authorLabel: "Team C",
          createdAtIso: "2026-12-16",
          summaryOfChange: "Added unverified observation",
          fieldCondition: "Local test",
          updatedClaims: [
            {
              id: "bad-obs",
              status: "observation",
              statement: "Missing source title",
            },
          ],
        }),
      /verifiable source/,
    );
  });

  it("measures UTF-8 payload sizes cleanly against low-bandwidth budgets", () => {
    const jsReport = checkPayloadBudget(
      new Uint8Array(185_200),
      DEFAULT_INITIAL_JS_BUDGET_BYTES,
    );
    assert.equal(jsReport.withinBudget, true);
    assert.ok(jsReport.headroomBytes > 0);

    const oversized = checkPayloadBudget(
      new Uint8Array(DEFAULT_OFFLINE_KIT_BUDGET_BYTES + 1024),
      DEFAULT_OFFLINE_KIT_BUDGET_BYTES,
    );
    assert.equal(oversized.withinBudget, false);
    assert.equal(oversized.headroomBytes, -1024);
  });
});
