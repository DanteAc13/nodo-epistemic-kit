/**
 * Open V1-to-V2 epistemic unit schema, peer-revision helper, and low-bandwidth
 * payload budget validator.
 *
 * Core rule: observations, assumptions, and open questions are explicitly tagged,
 * and a peer revision (V2) always preserves V1 attribution and records what changed
 * after field testing.
 */

export type ClaimStatus = "observation" | "assumption" | "open_question";

export interface SourceAnchor {
  title: string;
  url?: string;
  timestampSeconds?: number;
  locator?: string;
}

export interface EpistemicClaim {
  id: string;
  status: ClaimStatus;
  statement: string;
  source?: SourceAnchor;
}

export interface PeerRevision {
  version: number;
  authorLabel: string;
  createdAtIso: string;
  summaryOfChange: string;
  fieldCondition: string;
  updatedClaims: EpistemicClaim[];
}

export interface EpistemicUnit {
  id: string;
  title: string;
  authorLabel: string;
  createdAtIso: string;
  v1Claims: EpistemicClaim[];
  revisions: PeerRevision[];
  printableText: string;
}

export interface ValidationIssue {
  field: string;
  message: string;
}

export interface ValidationResult {
  valid: boolean;
  issues: ValidationIssue[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasText(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

// Dates are useful for paper records. Timestamps must include a time zone.
// Date.parse alone silently normalizes some impossible days into the next month.
function isIsoDate(value: unknown): boolean {
  if (typeof value !== "string" ||
      !/^\d{4}-\d\d-\d\d(?:T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d))?$/.test(value)) {
    return false;
  }
  const day = value.slice(0, 10);
  const midnight = new Date(day);
  return Number.isFinite(Date.parse(value)) && Number.isFinite(midnight.getTime()) &&
    midnight.toISOString().startsWith(day);
}

function validateAttribution(
  record: Record<string, unknown>,
  prefix: string,
  issues: ValidationIssue[],
): void {
  if (!hasText(record.authorLabel)) {
    issues.push({ field: prefix + "authorLabel", message: "authorLabel is required" });
  }
  if (!isIsoDate(record.createdAtIso)) {
    issues.push({ field: prefix + "createdAtIso", message: "use an ISO date or timestamp with a time zone" });
  }
}

function validateClaims(
  claims: unknown,
  prefix: string,
  issues: ValidationIssue[],
): void {
  if (!Array.isArray(claims) || claims.length === 0) {
    issues.push({ field: prefix, message: "at least one claim is required" });
    return;
  }
  const seen = new Set<string>();
  for (const [index, claim] of claims.entries()) {
    const field = prefix + "." + index;
    if (!isRecord(claim)) {
      issues.push({ field, message: "expected a claim object" });
      continue;
    }
    if (!hasText(claim.id) || seen.has(claim.id.trim())) {
      issues.push({ field: field + ".id", message: "claim IDs must be nonempty and unique within a version" });
    } else {
      seen.add(claim.id.trim());
    }
    if (!hasText(claim.statement)) {
      issues.push({ field: field + ".statement", message: "claim statement cannot be empty" });
    }
    if (claim.status !== "observation" && claim.status !== "assumption" && claim.status !== "open_question") {
      issues.push({ field: field + ".status", message: "unknown claim status" });
    }
    const source = claim.source;
    if (source === undefined && claim.status !== "observation") continue;
    if (!isRecord(source) || !hasText(source.title)) {
      issues.push({ field: field + ".source", message: "cite a verifiable source title" });
      continue;
    }
    for (const key of ["url", "locator"]) {
      if (source[key] !== undefined && !hasText(source[key])) {
        issues.push({ field: field + ".source." + key, message: "expected nonempty text" });
      }
    }
    const seconds = source.timestampSeconds;
    if (seconds !== undefined && (typeof seconds !== "number" || !Number.isFinite(seconds) || seconds < 0)) {
      issues.push({ field: field + ".source.timestampSeconds", message: "expected nonnegative finite seconds" });
    }
  }
}

/** Check JSON data at the import boundary. Source titles provide a reference. Verification remains a human task. */
export function validateEpistemicUnit(unit: unknown): ValidationResult {
  const issues: ValidationIssue[] = [];
  if (!isRecord(unit)) {
    return { valid: false, issues: [{ field: "unit", message: "expected an object" }] };
  }
  for (const key of ["id", "title", "printableText"]) {
    if (!hasText(unit[key])) issues.push({ field: key, message: key + " is required" });
  }
  validateAttribution(unit, "", issues);
  validateClaims(unit.v1Claims, "v1Claims", issues);
  if (!Array.isArray(unit.revisions)) {
    issues.push({ field: "revisions", message: "expected an array" });
  } else {
    for (const [index, revision] of unit.revisions.entries()) {
      const field = "revisions." + index;
      if (!isRecord(revision)) {
        issues.push({ field, message: "expected a revision object" });
        continue;
      }
      if (revision.version !== index + 2) {
        issues.push({ field: field + ".version", message: "expected sequential version " + (index + 2) });
      }
      validateAttribution(revision, field + ".", issues);
      for (const key of ["summaryOfChange", "fieldCondition"]) {
        if (!hasText(revision[key])) issues.push({ field: field + "." + key, message: key + " is required" });
      }
      validateClaims(revision.updatedClaims, field + ".updatedClaims", issues);
    }
  }
  return { valid: issues.length === 0, issues };
}

/** Return a new record without sharing mutable references with either input. */
export function appendPeerRevision(
  unit: EpistemicUnit,
  revision: Omit<PeerRevision, "version">,
): EpistemicUnit {
  const nextUnit = structuredClone(unit);
  nextUnit.revisions.push({
    ...structuredClone(revision),
    version: nextUnit.revisions.length + 2,
  });
  const check = validateEpistemicUnit(nextUnit);
  if (!check.valid) {
    const details = check.issues.map((issue) => issue.field + ": " + issue.message);
    throw new Error("Invalid peer revision: " + details.join("; "));
  }
  return nextUnit;
}

export interface PayloadBudgetReport {
  bytes: number;
  kib: number;
  limitBytes: number;
  withinBudget: boolean;
  headroomBytes: number;
}

export const DEFAULT_OFFLINE_KIT_BUDGET_BYTES = 1_500_000; // 1.5 MB target
export const DEFAULT_INITIAL_JS_BUDGET_BYTES = 200 * 1024; // 200 KiB target

export function checkPayloadBudget(
  payload: string | Uint8Array,
  limitBytes: number = DEFAULT_OFFLINE_KIT_BUDGET_BYTES,
): PayloadBudgetReport {
  if (!Number.isFinite(limitBytes) || limitBytes <= 0) {
    throw new Error("limitBytes must be a positive finite number");
  }
  const bytes =
    typeof payload === "string"
      ? new TextEncoder().encode(payload).byteLength
      : payload.byteLength;
  return {
    bytes,
    kib: Number((bytes / 1024).toFixed(2)),
    limitBytes,
    withinBudget: bytes <= limitBytes,
    headroomBytes: limitBytes - bytes,
  };
}
