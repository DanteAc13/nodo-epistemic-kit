import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  evaluateFormula,
  MAX_AST_NODES,
  verifyBreakEven,
} from "../src/formula-evaluator.ts";

describe("formula-evaluator", () => {
  it("evaluates arithmetic, comparisons, ternary, and allowlisted functions deterministically", () => {
    assert.equal(evaluateFormula("10 + 40 - 45"), 5);
    assert.equal(
      evaluateFormula("if(reviewMin + draftMin <= manualMin, 1, 0)", {
        manualMin: 45,
        draftMin: 10,
        reviewMin: 40,
      }),
      0,
    );
    assert.equal(
      evaluateFormula("clamp(round(18.4 / 1.4), 1, 20)"),
      13,
    );
    assert.equal(evaluateFormula("x > 5 ? max(x, 10) : min(x, 2)", { x: 8 }), 10);
  });

  it("blocks prototype access, eval/Function identifiers, unknown functions, and division by zero", () => {
    assert.throws(() => evaluateFormula("constructor(1)"), /Forbidden identifier/);
    assert.throws(() => evaluateFormula("__proto__"), /Forbidden identifier/);
    assert.throws(() => evaluateFormula("eval(1)"), /Forbidden identifier/);
    assert.throws(() => evaluateFormula("a.b", { a: 1 }), /Property access/);
    assert.throws(() => evaluateFormula("sqrt(4)"), /Function not allowed/);
    assert.throws(() => evaluateFormula("10 / 0"), /Division by zero/);
  });

  it("enforces MAX_AST_NODES, expression length, and recursion depth ceilings", () => {
    const huge = Array.from({ length: MAX_AST_NODES + 5 }, () => "1").join(" + ");
    assert.throws(() => evaluateFormula(huge), /MAX_AST_NODES|MAX_TOKENS/);

    const deepParens = "(".repeat(2500) + "1" + ")".repeat(2500);
    assert.throws(() => evaluateFormula(deepParens), /MAX_EXPRESSION_LENGTH|MAX_RECURSION_DEPTH/);

    const nested60 = "(".repeat(40) + "1" + ")".repeat(40);
    assert.throws(() => evaluateFormula(nested60), /MAX_RECURSION_DEPTH/);
  });

  it("verifies break-even economics cleanly including decimal prices and impossible margins", () => {
    const decimal = verifyBreakEven({
      fixedCost: 1,
      unitPrice: 0.3,
      unitVariableCost: 0.2,
    });
    assert.deepEqual(decimal, {
      feasible: true,
      contributionMargin: 0.1,
      breakEvenUnits: 10,
    });
    const viable = verifyBreakEven({
      fixedCost: 1200,
      unitPrice: 25,
      unitVariableCost: 10,
    });
    assert.deepEqual(viable, {
      feasible: true,
      contributionMargin: 15,
      breakEvenUnits: 80,
    });

    const impossible = verifyBreakEven({
      fixedCost: 1200,
      unitPrice: 10,
      unitVariableCost: 12,
    });
    assert.deepEqual(impossible, {
      feasible: false,
      contributionMargin: -2,
      breakEvenUnits: null,
    });

    const zeroMargin = verifyBreakEven({
      fixedCost: 500,
      unitPrice: 15,
      unitVariableCost: 15,
    });
    assert.deepEqual(zeroMargin, {
      feasible: false,
      contributionMargin: 0,
      breakEvenUnits: null,
    });
  });
});

it("rejects amounts that cannot be represented safely in micro-units", () => {
  for (const invalid of [1e-8, 1e14, Number.MAX_VALUE]) {
    assert.throws(() => verifyBreakEven({ fixedCost: invalid, unitPrice: 2, unitVariableCost: 1 }), /micro-units/);
  }
});

it("agrees with integer-cent arithmetic for viable, zero and negative margins", () => {
  for (const fixed of [0, 1, 10, 99, 1000, 50123]) {
    for (const price of [1, 29, 100, 250]) {
      for (const cost of [0, 1, 25, 98, 300]) {
        const actual = verifyBreakEven({ fixedCost: fixed / 100, unitPrice: price / 100, unitVariableCost: cost / 100 });
        const margin = price - cost;
        assert.equal(actual.breakEvenUnits, margin > 0 ? Math.ceil(fixed / margin) : null);
        assert.equal(actual.feasible, margin > 0);
      }
    }
  }
});

it("uses lazy conditional branches and rejects invalid inputs and intermediate results", () => {
  assert.equal(evaluateFormula("if(d == 0, 0, 1 / d)", { d: 0 }), 0);
  assert.equal(evaluateFormula("d != 0 ? 1 / d : 9", { d: 0 }), 9);
  assert.throws(() => evaluateFormula("bad", Object.create({ bad: 4 })), /Unknown variable/);
  assert.throws(() => evaluateFormula("x", { x: NaN }), /finite/);
  assert.throws(() => evaluateFormula("x * 2", { x: Number.MAX_VALUE }), /finite/);
  assert.throws(() => evaluateFormula("clamp(1, 2, 0)"), /low <= high/);
  assert.throws(() => evaluateFormula("1.2.3"), /decimal point/);
  assert.throws(() => verifyBreakEven({ fixedCost: 2, unitPrice: 1.0000001, unitVariableCost: 1 }), /micro-units/);
});
