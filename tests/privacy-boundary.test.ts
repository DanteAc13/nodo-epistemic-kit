import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  filterSharedEntities,
  filterSharedRelations,
  isPrivateRefKey,
  scrubLocalPii,
  type BoundaryEntity,
  type BoundaryRelation,
} from "../src/privacy-boundary.ts";

describe("privacy-boundary", () => {
  const entities: BoundaryEntity[] = [
    { id: "obs-1", kind: "observation", visibility: "shared" },
    { id: "hyp-1", kind: "hypothesis", visibility: "shared" },
    {
      id: "ai-draft-1",
      kind: "hypothesis",
      visibility: "shared",
      proposedByAi: true,
    },
    { id: "note-42", kind: "private_note", visibility: "private" },
    {
      id: "prep-draft",
      kind: "claim",
      visibility: "shared",
      localPreparationId: "local-1",
    },
  ];

  const relations: BoundaryRelation[] = [
    { source: "obs-1", target: "hyp-1", label: "supports" },
    { source: "obs-1", target: "ai-draft-1", label: "proposes" },
    { source: "note-42", target: "hyp-1", label: "inspired" },
    { source: "obs-1", target: "prep-draft", label: "references" },
    { source: "obs-1", target: "private-shadow", label: "dangling" },
  ];

  it("isolates private notes, local preparations, and unconfirmed AI drafts by default", () => {
    const shared = filterSharedEntities(entities);
    assert.deepEqual(
      shared.map((e) => e.id),
      ["obs-1", "hyp-1"],
    );

    const withAi = filterSharedEntities(entities, { includeProposedAi: true });
    assert.deepEqual(
      withAi.map((e) => e.id),
      ["obs-1", "hyp-1", "ai-draft-1"],
    );
  });

  it("strips any edge touching private entities or private reference prefixes", () => {
    const sharedEdges = filterSharedRelations(entities, relations);
    assert.deepEqual(sharedEdges, [
      { source: "obs-1", target: "hyp-1", label: "supports" },
    ]);
    assert.equal(isPrivateRefKey("prep-001"), true);
    assert.equal(isPrivateRefKey("item-priv"), true);
    assert.equal(isPrivateRefKey("obs-1"), false);
  });

  it("scrubs emails, phone numbers, IDs, amounts, and legal suffixes (S.A.S. before S.A.) while requiring human review", () => {
    const input =
      "Contact tester@example.org or +58 412-555-0199 (RIF J-12345678-9) at Talleres Andinos S.A.S. about USD 1,500.";
    const res = scrubLocalPii(input);

    assert.equal(res.changed, true);
    assert.equal(res.requiresHumanReview, true);
    assert.doesNotMatch(res.redactedText, /tester@example\.org/);
    assert.doesNotMatch(res.redactedText, /412-555-0199/);
    assert.doesNotMatch(res.redactedText, /J-12345678-9/);
    assert.doesNotMatch(res.redactedText, /USD 1,500/);
    assert.doesNotMatch(res.redactedText, /S\.A\.S\.|\bS\./);
    assert.equal(res.detections.length, 5);
  });

  it("documents its honest boundary: unformatted person names still require human review", () => {
    const input = "Ana Perez suggested testing the printed checklist on Saturday.";
    const res = scrubLocalPii(input);
    assert.equal(res.requiresHumanReview, true);
    assert.equal(res.changed, false);
  });

  it("handles Unicode company names, multi-digit amounts, non-greedy $k/m, and 16KB input", () => {
    const accented = scrubLocalPii("Ágora S.A.S. cobró Bs. 12.345.678,90 y $1200 monthly.");
    assert.doesNotMatch(accented.redactedText, /Ágora|S\.A\.S\.|12\.345\.678/);
    assert.match(accented.redactedText, /\[redacted amount\] monthly\./);
    assert.equal(accented.detections.filter((d) => d.kind === "phone").length, 0);

    const longInput = "a-".repeat(8000);
    assert.equal(scrubLocalPii(longInput).redactedText, longInput);
    assert.equal(scrubLocalPii(longInput + " USD 42.").redactedText, longInput + " [redacted amount].");
  });
});

it("omits ambiguous IDs and their edges, even when an AI proposal is included", () => {
  const shared: BoundaryEntity = { id: "x", visibility: "shared", kind: "claim" };
  const keep = { ...shared, id: "keep" };
  const mixed = [shared, { ...shared, visibility: "private" as const }, keep,
    { ...shared, id: " " }, { ...shared, id: "proposal", proposedByAi: true },
    { ...shared, id: "proposal" }];
  const edges = [{ source: "x", target: "keep" }, { source: "keep", target: "proposal" }];
  for (const includeProposedAi of [true, false]) {
    assert.deepEqual(filterSharedEntities(mixed, { includeProposedAi }), [keep]);
    assert.deepEqual(filterSharedRelations(mixed, edges, { includeProposedAi }), []);
  }
});

it("keeps sentence punctuation when masking money and leaves the original matches local", () => {
  const result = scrubLocalPii("USD 1,500.50, Bs. 24,50. $25.");
  assert.equal(result.redactedText, "[redacted amount], [redacted amount]. [redacted amount].");
  assert.deepEqual(result.detections.map((d) => d.match), ["USD 1,500.50", "Bs. 24,50", "$25"]);
  assert.equal(result.requiresHumanReview, true);
});

it("keeps the same projection if private and shared IDs collide after trimming", () => {
  const hidden: BoundaryEntity = { id: " report ", kind: "note", visibility: "private" };
  const shared: BoundaryEntity = { id: "report", kind: "claim", visibility: "shared" };
  const other = { ...shared, id: "log" };
  for (const items of [[hidden, shared, other], [other, shared, hidden]]) {
    assert.deepEqual(filterSharedEntities(items), [other]);
    assert.deepEqual(filterSharedRelations(items, [{ source: "log", target: "report" }]), []);
  }
});
