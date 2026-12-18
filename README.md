# NODO Epistemic Kit

[![CI](https://github.com/DanteAc13/nodo-epistemic-kit/actions/workflows/ci.yml/badge.svg)](https://github.com/DanteAc13/nodo-epistemic-kit/actions/workflows/ci.yml)
[MIT license](./LICENSE) · [Runnable example](./examples/peer-review.ts) · [NODO workspace](https://nodo-workspace.vercel.app/#projects/workshop)

**Can another group check a claim, correct it and keep credit for both contributions?**

A student team thinks an AI draft will save a library **35 minutes** a week. The library team notices that the draft counts computers that were offline as free seats. Checking the figures takes 40 minutes. The same workflow now costs **5 extra minutes**. Which result would you trust at your library?

This is a fictional exercise. You can change the review time, rerun the calculation and inspect the record that another group would receive. No model, network service or account is needed once you have the code.

## Try it

Use Node.js 22.18+ on the 22.x line, or Node.js 24 or later. The demo and tests run directly from a checkout with **no install step**.

```sh
git clone https://github.com/DanteAc13/nodo-epistemic-kit.git
cd nodo-epistemic-kit
npm run demo
npm run demo -- 20
npm test
```

| Manual report | AI draft | Human review | Net time saved |
| ---: | ---: | ---: | ---: |
| 45 min | 10 min | 40 min | −5 min |
| 45 min | 10 min | 35 min | 0 min |
| 45 min | 10 min | 20 min | +15 min |

To inspect the exchange between teams, run `node examples/peer-review.ts 40 --json`. The JSON contains the formula and its inputs, the shared graph, both authors, the original assumption, the correction and an open question. The private note and unapproved AI suggestion stay out. The example uses synthetic data throughout.

**En español** · Un grupo estima el tiempo que ahorraría con IA. Otro detecta un error, mide el trabajo de revisión y corrige la conclusión. Prueba con `npm run demo -- 35`. Ambas contribuciones quedan visibles y el ahorro llega a cero.

## Where this fits in NODO

[NODO](https://nodo-workspace.vercel.app/) is an open knowledge and collective intelligence project. Its aim is to connect learners, educators and communities in Venezuela and across the diaspora through work that others can use and improve. This repository contains three standalone TypeScript modules that other projects can adopt independently.

| Module | What it does | What remains a human or application decision |
| --- | --- | --- |
| [Sharing](./src/privacy-boundary.ts) | Selects shared records and edges. Flags common sensitive patterns locally. | Who may share a record, which fields may leave the device and whether the text is safe. |
| [Calculations](./src/formula-evaluator.ts) | Evaluates bounded arithmetic and checks break-even units without executing JavaScript expressions. | Whether the inputs, units and assumptions fit the situation. |
| [Peer review](./src/epistemic-unit.ts) | Checks the structure of claims and appends a revision to a deep copy. Measures UTF-8 bytes. | Whether the evidence is true, the contributor is who they claim to be and the result transfers to a different setting. |

The [web prototype](https://nodo-workspace.vercel.app/#projects/workshop) is a separate demonstration of a calculation. This kit has no backend, AI client or identity service. The tests establish software behavior. Independent use by real communities still needs evaluation.

## Three small examples

Each block runs independently as an ES module from the repository root. The [documentation test](./tests/readme.test.ts) runs them on every test pass.

### 1. Choose what can be shared

```ts
import { filterSharedEntities, filterSharedRelations, scrubLocalPii, type BoundaryEntity } from "./src/index.ts";

const nodes: BoundaryEntity[] = [
  { id: "raw", kind: "private_note", visibility: "private" },
  { id: "log", kind: "source", visibility: "shared" },
  { id: "report", kind: "claim", visibility: "shared" },
];
const edges = [
  { source: "raw", target: "report" },
  { source: "log", target: "report" },
];
const review = scrubLocalPii("Contact library@example.org.");
console.log(filterSharedEntities(nodes).map(n => n.id)); // log, report
console.log(filterSharedRelations(nodes, edges)); // log → report
console.log(review.redactedText, review.requiresHumanReview); // Contact [redacted email]. true
```

The graph filters omit blank, padded or duplicate IDs and local preparations. AI proposals are excluded by default. Relations also need two eligible endpoints and exclude private reference prefixes. The returned objects retain their original fields. Select the fields you need before serializing anything.

**Keep the full scrub result local.** Its `detections` array includes original matches. Pattern matching can miss names and context, or mask harmless text. Always review the proposed text and obtain permission before sharing.

### 2. Recompute the claim

```ts
import { evaluateFormula, verifyBreakEven } from "./src/index.ts";

const saved = evaluateFormula("manual - (draft + review)", {
  manual: 45, draft: 10, review: 40,
});
console.log(saved); // -5
console.log(verifyBreakEven({ fixedCost: 1, unitPrice: 0.3, unitVariableCost: 0.2 }).breakEvenUnits); // 10
```

The parser accepts decimal numbers, variables, arithmetic, comparisons, conditional expressions and a short function list (`min`, `max`, `clamp`, `round`, `ceil`, `floor`, `abs`, `if`). Limits are 512 characters, 160 tokens, 64 syntax tree nodes and a parser depth of 32. General calculations use JavaScript numbers. Break-even inputs must be nonnegative and representable as safe integer millionths. A nonpositive margin returns `feasible: false` and a null unit count.

### 3. Credit the correction

```ts
import { appendPeerRevision, checkPayloadBudget, type EpistemicUnit } from "./src/index.ts";

const first: EpistemicUnit = {
  id: "report", title: "Weekly report", authorLabel: "Students",
  createdAtIso: "2026-12-10", revisions: [],
  v1Claims: [{ id: "saving", status: "assumption", statement: "We save 35 minutes." }],
  printableText: "V1 estimate before review",
};
const second = appendPeerRevision(first, {
  authorLabel: "Library team", createdAtIso: "2026-12-17",
  summaryOfChange: "Include verification time.",
  fieldCondition: "The draft misclassified computer outages.",
  updatedClaims: [{
    id: "saving", status: "observation", statement: "The task took 5 extra minutes.",
    source: { title: "Fictional library time log", locator: "Week 2" },
  }],
});
console.log(second.authorLabel, second.revisions[0]?.authorLabel); // Students Library team
console.log(first.revisions.length, second.revisions.length); // 0 1
console.log(checkPayloadBudget(JSON.stringify(second)).bytes);
```

Call `validateEpistemicUnit` on parsed JSON before using it. Each version needs an author label, an ISO date or zoned timestamp, and claims with unique IDs within that version. Claims can be observations with a source title, assumptions or open questions. A revision records what changed and under what conditions. The caller maintains the printable summary. The default 1,500,000-byte budget checks only the supplied payload.

## Reuse and development

The kit has zero runtime dependencies. To type-check the source, examples and tests, build JavaScript and declarations, and exercise all four package entry points, install the pinned development tools.

```sh
npm ci --ignore-scripts
npm run check
npm pack
```

Install the resulting local archive from another project with `npm install /path/to/nodo-epistemic-kit-0.2.0.tgz`. Import from `nodo-epistemic-kit` or its `/privacy-boundary`, `/formula-evaluator` and `/epistemic-unit` subpaths. The archive contains compiled ES modules and TypeScript declarations. No registry publication is required.

Contributions are welcome. Include a small reproducible case with fictional data, the expected result and a regression test. Please keep personal records and raw detection logs out of issues and pull requests.

[MIT](./LICENSE) · Copyright © 2026 Dan Acosta.
