# nodo-epistemic-kit

Open, zero-dependency TypeScript primitives extracted from [NODO](https://nodo-workspace.vercel.app) — an open knowledge and social innovation ecosystem closing schooling, urban-rural, economic, and gender gaps across Latin America and its diaspora.

## Why this exists

Most collaborative AI tools assume fast broadband and users comfortable sending rough drafts to a cloud server. In practice, teams working on unstable mobile data or sensitive local topics need three small guarantees before AI helps rather than hurts:

1. **Private-first reflection:** personal notes and unconfirmed AI drafts stay isolated from shared graphs, and rule-based PII scrubbing flags sensitive tokens for human review before anything leaves the device.
2. **Deterministic math outside the LLM:** quantitative claims (like time savings or break-even thresholds) are checked by a tiny sandboxed AST evaluator with zero `eval`, not by chatbot arithmetic.
3. **Traceable peer revision (`V1 -> V2`):** observations require a cited source, assumptions stay tagged as assumptions, and peer corrections from the field append as `V2` without erasing `V1` authorship.

## Honest scope (v0.1)

| Component | Status today | Explicit boundary / next step |
|---|---|---|
| `privacy-boundary.ts` | Working & tested | Graph isolation is deterministic. `scrubLocalPii` is rule-based pre-flight assistance (emails, phones, IDs, amounts, company suffixes) and **always requires human review** before external sharing; it does not claim universal named-entity detection. |
| `formula-evaluator.ts` | Working & tested | Sandboxed zero-`eval` AST evaluator (`MAX_AST_NODES = 64`) + `verifyBreakEven` guard against impossible margins (`unitPrice <= unitVariableCost`). |
| `epistemic-unit.ts` | Working & tested | `V1 -> V2` unit validator + UTF-8 payload budget checker. Autonomous `<1.5 MB` offline/printable CLI packaging is planned next. |

## Quick start

Requires Node.js `>= 22.6` (tested on Node 24, zero runtime dependencies):

```bash
npm test
```

## Examples

### 1. Isolate private notes & scrub local PII before sharing

```ts
import {
  filterSharedEntities,
  filterSharedRelations,
  scrubLocalPii,
} from "./src/privacy-boundary.ts";

const sharedNodes = filterSharedEntities(nodes); // excludes private_note & local drafts
const sharedEdges = filterSharedRelations(nodes, edges); // strips dangling private edges

const preflight = scrubLocalPii(
  "Contact team@example.org at Talleres Andinos S.A.S. regarding USD 1,500.",
);
// preflight.requiresHumanReview === true
```

### 2. Verify calculations outside the LLM

```ts
import { evaluateFormula, verifyBreakEven } from "./src/formula-evaluator.ts";

const netMinutesSaved = evaluateFormula("manualMin - (draftMin + reviewMin)", {
  manualMin: 45,
  draftMin: 10,
  reviewMin: 40,
}); // -5 (slower than manual)

const check = verifyBreakEven({
  fixedCost: 1200,
  unitPrice: 25,
  unitVariableCost: 10,
}); // { feasible: true, contributionMargin: 15, breakEvenUnits: 80 }
```

### 3. Append a `V2` peer revision without overwriting `V1`

```ts
import {
  appendPeerRevision,
  checkPayloadBudget,
  DEFAULT_OFFLINE_KIT_BUDGET_BYTES,
} from "./src/epistemic-unit.ts";

const updated = appendPeerRevision(unitV1, {
  authorLabel: "Peer Reviewer",
  createdAtIso: "2026-12-16",
  summaryOfChange: "Added 40m verification time observed in field replication.",
  fieldCondition: "2-column weekly export on mobile data.",
  updatedClaims: [/* ... */],
});

const budget = checkPayloadBudget(JSON.stringify(updated), DEFAULT_OFFLINE_KIT_BUDGET_BYTES);
```

## Live prototype

Explore NODO's interactive demo workspace and open audiovisual unit:
- [https://nodo-workspace.vercel.app](https://nodo-workspace.vercel.app)
- [https://nodo-workspace.vercel.app/explorar](https://nodo-workspace.vercel.app/explorar)

## License

[MIT](./LICENSE) — Copyright (c) 2026 Dan Acosta.
