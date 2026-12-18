// Run after compilation, using only the public package entry points.
import assert from "node:assert/strict";
import * as kit from "nodo-epistemic-kit";
import { evaluateFormula } from "nodo-epistemic-kit/formula-evaluator";
import { filterSharedEntities } from "nodo-epistemic-kit/privacy-boundary";
import { validateEpistemicUnit } from "nodo-epistemic-kit/epistemic-unit";

assert.equal(kit.evaluateFormula, evaluateFormula);
assert.equal(kit.filterSharedEntities, filterSharedEntities);
assert.equal(kit.validateEpistemicUnit, validateEpistemicUnit);
assert.equal(evaluateFormula("45 - (10 + review)", { review: 40 }), -5);
assert.deepEqual(filterSharedEntities([]), []);
assert.equal(validateEpistemicUnit(null).valid, false);
console.log("Compiled package entry points OK");
