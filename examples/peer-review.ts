/**
 * A fictional library team asks whether AI saves time on its weekly report.
 * Run with `npm run demo -- 20` or `node examples/peer-review.ts 40 --json`.
 */
import {
  appendPeerRevision,
  checkPayloadBudget,
  evaluateFormula,
  filterSharedEntities,
  filterSharedRelations,
  type BoundaryEntity,
  type EpistemicUnit,
} from "../src/index.ts";

const args = process.argv.slice(2);
const asJson = args.at(-1) === "--json";
if (asJson) args.pop();
const [minutes = "40"] = args;
const review = Number(minutes);
if (args.length > 1 || !/^\d+$/.test(minutes) || !Number.isSafeInteger(review) ||
    review > Number.MAX_SAFE_INTEGER - 10) {
  console.error("Usage: node examples/peer-review.ts [whole review minutes] [--json]");
  process.exit(1);
}

const nodes: BoundaryEntity[] = [
  { id: "raw", kind: "private_note", visibility: "private" },
  { id: "proposal", kind: "claim", visibility: "shared", proposedByAi: true },
  { id: "log", kind: "source", visibility: "shared" },
  { id: "report", kind: "claim", visibility: "shared" },
];
const edges = [
  { source: "raw", target: "report" },
  { source: "proposal", target: "report" },
  { source: "log", target: "report" },
];

const inputs = { manual: 45, draft: 10, review };
const formula = "manual - (draft + review)";
const estimate = evaluateFormula("manual - draft", inputs);
const saved = evaluateFormula(formula, inputs);

function minuteUnit(count: number): string {
  return Math.abs(count) === 1 ? "minute" : "minutes";
}

const outcome = saved === 0 ? "no change" :
  saved > 0 ? `${saved} ${minuteUnit(saved)} saved` : `${-saved} extra ${minuteUnit(saved)}`;
const v1: EpistemicUnit = {
  id: "report",
  title: "Does AI save time on the weekly library report?",
  authorLabel: "Student team",
  createdAtIso: "2026-12-10",
  v1Claims: [
    { id: "baseline", status: "observation",
      statement: "Manual report: 45 minutes. AI draft: 10 minutes.",
      source: { title: "Fictional time log", locator: "Week 1" } },
    { id: "saving", status: "assumption",
      statement: "We could save " + estimate + " minutes if no review is needed." },
  ],
  revisions: [],
  printableText: "V1 estimate: " + estimate + " minutes saved before review.",
};

const revision = appendPeerRevision(v1, {
  authorLabel: "Library team",
  createdAtIso: "2026-12-17",
  summaryOfChange: "Include the time it takes to check the draft against the source.",
  fieldCondition: "The draft counted computer outages as available seats.",
  updatedClaims: [
    { id: "saving", status: "observation",
      statement: `Checking took ${review} ${minuteUnit(review)}. Net result: ${outcome}.`,
      source: { title: "Fictional time log", locator: "Week 2" } },
    { id: "next", status: "open_question",
      statement: "Would a different library spend as long checking the same report?" },
  ],
});
const unit = {
  ...revision,
  printableText: revision.printableText + "\nV2 after review: " + outcome + ".",
};
const example = {
  synthetic: true,
  shared: {
    nodes: filterSharedEntities(nodes),
    edges: filterSharedRelations(nodes, edges),
  },
  calculation: { formula, inputs, netMinutesSaved: saved },
  unit,
};
const json = JSON.stringify(example, null, 2);
if (asJson) {
  console.log(json);
} else {
  console.log("Synthetic example · " + unit.title);
  console.log("V1 · " + unit.authorLabel + " · " + unit.v1Claims[1]!.statement);
  console.log("V2 · " + unit.revisions[0]!.authorLabel + " · " + unit.revisions[0]!.fieldCondition);
  console.log("45 - (10 + " + review + ") = " + saved + " min. Result: " + outcome + ".");
  console.log("Shared: " + example.shared.nodes.map(n => n.id).join(", ") +
    ". Private notes and unapproved AI drafts omitted.");
  console.log("Record: " + checkPayloadBudget(json + "\n").bytes + " UTF-8 bytes. Both teams credited.");
}
