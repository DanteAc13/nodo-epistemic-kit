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

function validateClaims(
  claims: readonly EpistemicClaim[],
  prefix: string,
  issues: ValidationIssue[],
): void {
  for (const claim of claims) {
    if (!claim.statement.trim()) {
      issues.push({
        field: `${prefix}.${claim.id}`,
        message: "claim statement cannot be empty",
      });
    }
    if (claim.status === "observation" && !claim.source?.title?.trim()) {
      issues.push({
        field: `${prefix}.${claim.id}.source`,
        message: "observations must cite a verifiable source title",
      });
    }
  }
}

export function validateEpistemicUnit(unit: EpistemicUnit): ValidationResult {
  const issues: ValidationIssue[] = [];

  if (!unit.id.trim()) issues.push({ field: "id", message: "id is required" });
  if (!unit.title.trim()) {
    issues.push({ field: "title", message: "title is required" });
  }
  if (!unit.authorLabel.trim()) {
    issues.push({ field: "authorLabel", message: "authorLabel is required" });
  }
  if (!unit.printableText.trim()) {
    issues.push({
      field: "printableText",
      message: "printableText fallback is required for offline/print use",
    });
  }
  if (unit.v1Claims.length === 0) {
    issues.push({
      field: "v1Claims",
      message: "at least one V1 claim is required",
    });
  }

  validateClaims(unit.v1Claims, "v1Claims", issues);

  let expectedVersion = 2;
  for (const rev of unit.revisions) {
    if (rev.version !== expectedVersion) {
      issues.push({
        field: `revisions.${rev.version}`,
        message: `expected sequential version ${expectedVersion}, got ${rev.version}`,
      });
    }
    if (!rev.summaryOfChange.trim() || !rev.fieldCondition.trim()) {
      issues.push({
        field: `revisions.${rev.version}`,
        message: "peer revisions must record summaryOfChange and fieldCondition",
      });
    }
    validateClaims(
      rev.updatedClaims,
      `revisions.${rev.version}.updatedClaims`,
      issues,
    );
    expectedVersion += 1;
  }

  return { valid: issues.length === 0, issues };
}

/**
 * Appends a peer revision (V2, V3, ...) with deep cloning so V1 authorship,
 * claims, and nested source anchors can never be mutated retroactively.
 */
export function appendPeerRevision(
  unit: EpistemicUnit,
  revision: Omit<PeerRevision, "version">,
): EpistemicUnit {
  const cloned = structuredClone(unit);
  const nextVersion = cloned.revisions.length + 2;
  const nextUnit: EpistemicUnit = {
    ...cloned,
    revisions: [
      ...cloned.revisions,
      {
        ...structuredClone(revision),
        version: nextVersion,
      },
    ],
  };

  const check = validateEpistemicUnit(nextUnit);
  if (!check.valid) {
    throw new Error(
      `Invalid peer revision: ${check.issues.map((i) => `${i.field}: ${i.message}`).join("; ")}`,
    );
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
