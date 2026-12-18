/**
 * Sandboxed, zero-eval bounded AST formula evaluator for community claims.
 *
 * Why this exists:
 * Language models frequently miscalculate time savings, unit economics, and break-even
 * thresholds. Quantitative claims in a peer-reviewed workflow should be evaluated by a
 * small deterministic interpreter with strict node/identifier bounds instead of `eval`
 * or LLM mental math.
 */

export const MAX_AST_NODES = 64;
export const MAX_EXPRESSION_LENGTH = 512;
export const MAX_TOKENS = 160;
export const MAX_RECURSION_DEPTH = 32;

const FORBIDDEN_IDENTIFIERS = new Set([
  "__proto__",
  "constructor",
  "prototype",
  "eval",
  "Function",
  "window",
  "globalThis",
  "process",
  "this",
  "toString",
  "valueOf",
  "hasOwnProperty",
]);

const ALLOWED_FUNCTIONS = new Set([
  "min",
  "max",
  "clamp",
  "round",
  "ceil",
  "floor",
  "abs",
  "if",
]);

type Token =
  | { kind: "num"; value: number }
  | { kind: "id"; value: string }
  | { kind: "op"; value: string }
  | { kind: "punct"; value: "(" | ")" | "," | "?" | ":" }
  | { kind: "eof" };

type AstNode =
  | { kind: "num"; value: number }
  | { kind: "var"; name: string }
  | { kind: "unary"; op: "+" | "-"; arg: AstNode }
  | { kind: "binary"; op: string; left: AstNode; right: AstNode }
  | { kind: "ternary"; cond: AstNode; thenExpr: AstNode; elseExpr: AstNode }
  | { kind: "call"; name: string; args: readonly AstNode[] };

function tokenize(expression: string): Token[] {
  if (expression.length > MAX_EXPRESSION_LENGTH) {
    throw new Error(
      `Formula exceeds MAX_EXPRESSION_LENGTH (${MAX_EXPRESSION_LENGTH})`,
    );
  }
  const tokens: Token[] = [];
  let i = 0;
  const len = expression.length;

  while (i < len) {
    if (tokens.length >= MAX_TOKENS) {
      throw new Error(`Formula exceeds MAX_TOKENS (${MAX_TOKENS})`);
    }
    const ch = expression[i] ?? "";

    if (ch === " " || ch === "\t" || ch === "\n" || ch === "\r") {
      i += 1;
      continue;
    }

    if (ch === "." || ch === "[" || ch === "]") {
      throw new Error(`Property access is not permitted: "${ch}"`);
    }

    if (ch >= "0" && ch <= "9") {
      const start = i;
      let sawDot = false;
      while (i < len) {
        const c = expression[i] ?? "";
        if (c >= "0" && c <= "9") {
          i += 1;
        } else if (c === "." && !sawDot) {
          const next = expression[i + 1] ?? "";
          if (next < "0" || next > "9") {
            throw new Error("Invalid decimal literal");
          }
          sawDot = true;
          i += 1;
        } else if (c === ".") {
          throw new Error("Duplicate decimal point");
        } else {
          break;
        }
      }
      const raw = expression.slice(start, i);
      const value = Number(raw);
      if (!Number.isFinite(value)) {
        throw new Error(`Non-finite numeric literal: "${raw}"`);
      }
      tokens.push({ kind: "num", value });
      continue;
    }

    if ((ch >= "a" && ch <= "z") || (ch >= "A" && ch <= "Z") || ch === "_") {
      const start = i;
      i += 1;
      while (i < len) {
        const c = expression[i] ?? "";
        if (
          (c >= "a" && c <= "z") ||
          (c >= "A" && c <= "Z") ||
          (c >= "0" && c <= "9") ||
          c === "_"
        ) {
          i += 1;
        } else {
          break;
        }
      }
      const ident = expression.slice(start, i);
      if (FORBIDDEN_IDENTIFIERS.has(ident)) {
        throw new Error(`Forbidden identifier: "${ident}"`);
      }
      tokens.push({ kind: "id", value: ident });
      continue;
    }

    const two = expression.slice(i, i + 2);
    if (two === ">=" || two === "<=" || two === "==" || two === "!=") {
      tokens.push({ kind: "op", value: two });
      i += 2;
      continue;
    }

    if (
      ch === "+" ||
      ch === "-" ||
      ch === "*" ||
      ch === "/" ||
      ch === ">" ||
      ch === "<"
    ) {
      tokens.push({ kind: "op", value: ch });
      i += 1;
      continue;
    }

    if (ch === "(" || ch === ")" || ch === "," || ch === "?" || ch === ":") {
      tokens.push({ kind: "punct", value: ch });
      i += 1;
      continue;
    }

    throw new Error(`Unexpected character: "${ch}"`);
  }

  tokens.push({ kind: "eof" });
  return tokens;
}

class BoundedParser {
  private readonly tokens: readonly Token[];
  private pos = 0;
  private nodeCount = 0;
  private depth = 0;

  constructor(tokens: readonly Token[]) {
    this.tokens = tokens;
  }

  private withDepth<T>(fn: () => T): T {
    this.depth += 1;
    if (this.depth > MAX_RECURSION_DEPTH) {
      throw new Error(
        `Formula exceeds MAX_RECURSION_DEPTH (${MAX_RECURSION_DEPTH})`,
      );
    }
    try {
      return fn();
    } finally {
      this.depth -= 1;
    }
  }

  private peek(): Token {
    return this.tokens[this.pos] ?? { kind: "eof" };
  }

  private consume(): Token {
    const tok = this.peek();
    this.pos += 1;
    return tok;
  }

  private bumpNodes(): void {
    this.nodeCount += 1;
    if (this.nodeCount > MAX_AST_NODES) {
      throw new Error(`Formula exceeds MAX_AST_NODES (${MAX_AST_NODES})`);
    }
  }

  parse(): AstNode {
    const ast = this.parseTernary();
    if (this.peek().kind !== "eof") {
      throw new Error("Unexpected trailing tokens in formula");
    }
    return ast;
  }

  private parseTernary(): AstNode {
    return this.withDepth(() => {
      const cond = this.parseComparison();
      const next = this.peek();
      if (next.kind === "punct" && next.value === "?") {
        this.consume();
        const thenExpr = this.parseTernary();
        const colon = this.consume();
        if (colon.kind !== "punct" || colon.value !== ":") {
          throw new Error('Expected ":" in ternary expression');
        }
        const elseExpr = this.parseTernary();
        this.bumpNodes();
        return { kind: "ternary", cond, thenExpr, elseExpr };
      }
      return cond;
    });
  }

  private parseComparison(): AstNode {
    let left = this.parseAdditive();
    while (true) {
      const tok = this.peek();
      if (
        tok.kind === "op" &&
        (tok.value === ">" ||
          tok.value === "<" ||
          tok.value === ">=" ||
          tok.value === "<=" ||
          tok.value === "==" ||
          tok.value === "!=")
      ) {
        this.consume();
        const right = this.parseAdditive();
        this.bumpNodes();
        left = { kind: "binary", op: tok.value, left, right };
      } else {
        break;
      }
    }
    return left;
  }

  private parseAdditive(): AstNode {
    let left = this.parseMultiplicative();
    while (true) {
      const tok = this.peek();
      if (tok.kind === "op" && (tok.value === "+" || tok.value === "-")) {
        this.consume();
        const right = this.parseMultiplicative();
        this.bumpNodes();
        left = { kind: "binary", op: tok.value, left, right };
      } else {
        break;
      }
    }
    return left;
  }

  private parseMultiplicative(): AstNode {
    let left = this.parseUnary();
    while (true) {
      const tok = this.peek();
      if (tok.kind === "op" && (tok.value === "*" || tok.value === "/")) {
        this.consume();
        const right = this.parseUnary();
        this.bumpNodes();
        left = { kind: "binary", op: tok.value, left, right };
      } else {
        break;
      }
    }
    return left;
  }

  private parseUnary(): AstNode {
    return this.withDepth(() => {
      const tok = this.peek();
      if (tok.kind === "op" && (tok.value === "+" || tok.value === "-")) {
        this.consume();
        const arg = this.parseUnary();
        this.bumpNodes();
        return { kind: "unary", op: tok.value, arg };
      }
      return this.parsePrimary();
    });
  }

  private parsePrimary(): AstNode {
    const tok = this.peek();

    if (tok.kind === "num") {
      this.consume();
      this.bumpNodes();
      return { kind: "num", value: tok.value };
    }

    if (tok.kind === "id") {
      this.consume();
      const after = this.peek();
      if (after.kind === "punct" && after.value === "(") {
        if (!ALLOWED_FUNCTIONS.has(tok.value)) {
          throw new Error(`Function not allowed: "${tok.value}"`);
        }
        this.consume();
        const args: AstNode[] = [];
        const closeCheck = this.peek();
        if (!(closeCheck.kind === "punct" && closeCheck.value === ")")) {
          while (true) {
            args.push(this.parseTernary());
            const sep = this.peek();
            if (sep.kind === "punct" && sep.value === ",") {
              this.consume();
            } else {
              break;
            }
          }
        }
        const close = this.consume();
        if (close.kind !== "punct" || close.value !== ")") {
          throw new Error(`Expected ")" after arguments to ${tok.value}`);
        }
        this.bumpNodes();
        return { kind: "call", name: tok.value, args };
      }
      this.bumpNodes();
      return { kind: "var", name: tok.value };
    }

    if (tok.kind === "punct" && tok.value === "(") {
      this.consume();
      const inner = this.parseTernary();
      const close = this.consume();
      if (close.kind !== "punct" || close.value !== ")") {
        throw new Error('Expected ")"');
      }
      return inner;
    }

    throw new Error("Unexpected token in formula");
  }
}

function evalNode(
  node: AstNode,
  variables: Readonly<Record<string, number>>,
): number {
  switch (node.kind) {
    case "num":
      return node.value;

    case "var": {
      if (!Object.prototype.hasOwnProperty.call(variables, node.name)) {
        throw new Error(`Unknown variable: "${node.name}"`);
      }
      const val = variables[node.name];
      if (typeof val !== "number" || !Number.isFinite(val)) {
        throw new Error(`Variable "${node.name}" must be a finite number`);
      }
      return val;
    }

    case "unary": {
      const arg = evalNode(node.arg, variables);
      return node.op === "-" ? -arg : arg;
    }

    case "binary": {
      const left = evalNode(node.left, variables);
      const right = evalNode(node.right, variables);
      let result: number;
      switch (node.op) {
        case "+":
          result = left + right;
          break;
        case "-":
          result = left - right;
          break;
        case "*":
          result = left * right;
          break;
        case "/":
          if (right === 0) {
            throw new Error("Division by zero");
          }
          result = left / right;
          break;
        case ">":
          result = left > right ? 1 : 0;
          break;
        case "<":
          result = left < right ? 1 : 0;
          break;
        case ">=":
          result = left >= right ? 1 : 0;
          break;
        case "<=":
          result = left <= right ? 1 : 0;
          break;
        case "==":
          result = left === right ? 1 : 0;
          break;
        case "!=":
          result = left !== right ? 1 : 0;
          break;
        default:
          throw new Error(`Unsupported operator: ${node.op}`);
      }
      if (!Number.isFinite(result)) {
        throw new Error("Formula evaluation produced a non-finite number");
      }
      return result;
    }

    case "ternary": {
      const cond = evalNode(node.cond, variables);
      return cond !== 0
        ? evalNode(node.thenExpr, variables)
        : evalNode(node.elseExpr, variables);
    }

    case "call": {
      if (node.name === "if") {
        if (node.args.length !== 3) {
          throw new Error("if(cond, thenExpr, elseExpr) requires 3 arguments");
        }
        const cond = evalNode(node.args[0]!, variables);
        return cond !== 0
          ? evalNode(node.args[1]!, variables)
          : evalNode(node.args[2]!, variables);
      }

      const vals = node.args.map((a) => evalNode(a, variables));
      switch (node.name) {
        case "min":
          if (vals.length < 1) throw new Error("min() requires at least 1 argument");
          return Math.min(...vals);
        case "max":
          if (vals.length < 1) throw new Error("max() requires at least 1 argument");
          return Math.max(...vals);
        case "clamp":
          if (vals.length !== 3) {
            throw new Error("clamp(x, low, high) requires 3 arguments");
          }
          if (vals[1]! > vals[2]!) {
            throw new Error("clamp(x, low, high) requires low <= high");
          }
          return Math.min(Math.max(vals[0]!, vals[1]!), vals[2]!);
        case "round":
          if (vals.length !== 1) throw new Error("round(x) requires 1 argument");
          return Math.round(vals[0]!);
        case "ceil":
          if (vals.length !== 1) throw new Error("ceil(x) requires 1 argument");
          return Math.ceil(vals[0]!);
        case "floor":
          if (vals.length !== 1) throw new Error("floor(x) requires 1 argument");
          return Math.floor(vals[0]!);
        case "abs":
          if (vals.length !== 1) throw new Error("abs(x) requires 1 argument");
          return Math.abs(vals[0]!);
        default:
          throw new Error(`Unsupported function: ${node.name}`);
      }
    }
  }
}

export function evaluateFormula(
  expression: string,
  variables: Readonly<Record<string, number>> = {},
): number {
  const tokens = tokenize(expression);
  const ast = new BoundedParser(tokens).parse();
  return evalNode(ast, variables);
}

export interface BreakEvenCheckInput {
  fixedCost: number;
  unitPrice: number;
  unitVariableCost: number;
}

export interface BreakEvenCheckResult {
  feasible: boolean;
  contributionMargin: number;
  breakEvenUnits: number | null;
}

/**
 * Deterministic break-even verification using the bounded AST evaluator.
 * Rejects impossible economics where unitPrice <= unitVariableCost instead of
 * returning negative or infinite unit counts.
 */
export function verifyBreakEven(
  input: BreakEvenCheckInput,
): BreakEvenCheckResult {
  const { fixedCost, unitPrice, unitVariableCost } = input;
  if (
    !Number.isFinite(fixedCost) ||
    !Number.isFinite(unitPrice) ||
    !Number.isFinite(unitVariableCost) ||
    fixedCost < 0 ||
    unitPrice < 0 ||
    unitVariableCost < 0
  ) {
    throw new Error("Break-even inputs must be finite non-negative numbers");
  }

  // Operate in scaled integer micro-units (1e6) so decimal prices like 0.30 - 0.20 = 0.10
  // never produce floating-point ceiling off-by-one errors (e.g., ceil(1 / 0.09999999999999998) = 11).
  const SCALE = 1_000_000;
  function toMicroUnits(value: number): number {
    const scaled = Math.round(value * SCALE);
    if (!Number.isSafeInteger(scaled) || scaled / SCALE !== value) {
      throw new RangeError("Amounts must be representable in safe integer micro-units");
    }
    return scaled;
  }
  const fixedScaled = toMicroUnits(fixedCost);
  const priceScaled = toMicroUnits(unitPrice);
  const varScaled = toMicroUnits(unitVariableCost);

  const marginScaled = evaluateFormula("priceScaled - varScaled", {
    priceScaled,
    varScaled,
  });
  const contributionMargin = Number((marginScaled / SCALE).toFixed(6));

  if (marginScaled <= 0) {
    return {
      feasible: false,
      contributionMargin,
      breakEvenUnits: null,
    };
  }

  const breakEvenUnits = evaluateFormula("ceil(fixedScaled / marginScaled)", {
    fixedScaled,
    marginScaled,
  });

  return {
    feasible: true,
    contributionMargin,
    breakEvenUnits,
  };
}
