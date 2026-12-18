/**
 * Strict private/shared graph boundary and rule-based local PII pre-flight scrubber.
 *
 * Design boundary (explicitly honest):
 * - Graph isolation (`filterSharedEntities`, `filterSharedRelations`) is deterministic:
 *   private notes and edges touching private IDs never enter shared projections.
 * - `scrubLocalPii` is a deterministic, rule-based pre-flight filter intended to assist
 *   human review before external AI calls or sharing. Regex scrubbing cannot detect
 *   arbitrary person names or contextual identifiers, so `requiresHumanReview` is
 *   always true whenever text is prepared for external release.
 */

export type EntityVisibility = "private" | "shared";

export interface BoundaryEntity {
  id: string;
  kind: string;
  visibility: EntityVisibility;
  proposedByAi?: boolean;
  localPreparationId?: string | null;
}

export interface BoundaryRelation {
  source: string;
  target: string;
  label?: string;
}

export const PRIVATE_REF_PREFIXES = [
  "private",
  "priv",
  "personal",
  "prep-",
  "note-",
] as const;

export function isPrivateRefKey(
  refKey: string,
  privateIds?: ReadonlySet<string>,
): boolean {
  const trimmed = refKey.trim();
  if (
    privateIds &&
    (privateIds.has(refKey) || (trimmed !== refKey && privateIds.has(trimmed)))
  ) {
    return true;
  }
  const lower = trimmed.toLowerCase();
  if (!lower) return false;
  return (
    PRIVATE_REF_PREFIXES.some((prefix) => lower.startsWith(prefix)) ||
    lower.includes("-priv-") ||
    lower.endsWith("-priv")
  );
}

export function isPrivateEntity(
  entity: Pick<BoundaryEntity, "kind" | "visibility" | "localPreparationId">,
): boolean {
  return (
    entity.visibility === "private" ||
    entity.kind === "private_note" ||
    Boolean(entity.localPreparationId)
  );
}

export function isSharedCommittedEntity(
  entity: Pick<
    BoundaryEntity,
    "kind" | "visibility" | "proposedByAi" | "localPreparationId"
  >,
): boolean {
  return (
    !isPrivateEntity(entity) &&
    entity.visibility === "shared" &&
    !entity.proposedByAi
  );
}

export function filterSharedEntities<T extends BoundaryEntity>(
  entities: readonly T[],
  options?: { includeProposedAi?: boolean },
): T[] {
  // A shared copy cannot resolve the meaning of an ID also used by a private
  // record or a pending draft. Omit all ambiguous IDs, regardless of order.
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const { id } of entities) {
    if (typeof id !== "string") continue;
    const key = id.trim();
    if (seen.has(key)) duplicates.add(key);
    seen.add(key);
  }
  return entities.filter((entity) => {
    const { id } = entity;
    if (!id || typeof id !== "string" || id !== id.trim() || duplicates.has(id)) return false;
    return options?.includeProposedAi === true
      ? !isPrivateEntity(entity) && entity.visibility === "shared"
      : isSharedCommittedEntity(entity);
  });
}

export function filterSharedRelations<TRel extends BoundaryRelation>(
  entities: readonly BoundaryEntity[],
  relations: readonly TRel[],
  options?: { includeProposedAi?: boolean },
): TRel[] {
  const allowed = filterSharedEntities(entities, options);
  const allowedIds = new Set(allowed.map((e) => e.id));
  const privateIds = new Set<string>();

  for (const entity of entities) {
    if (isPrivateEntity(entity)) {
      privateIds.add(entity.id);
    }
  }

  return relations.filter(
    (rel) =>
      allowedIds.has(rel.source) &&
      allowedIds.has(rel.target) &&
      !isPrivateRefKey(rel.source, privateIds) &&
      !isPrivateRefKey(rel.target, privateIds),
  );
}

export interface PiiDetection {
  kind: "email" | "phone" | "tax_or_national_id" | "currency_amount" | "legal_entity";
  match: string;
}

export interface ScrubResult {
  redactedText: string;
  detections: PiiDetection[];
  changed: boolean;
  /** Rule-based scrubbing assists—never replaces—explicit human review before sharing. */
  requiresHumanReview: true;
}

interface ScrubRule {
  kind: PiiDetection["kind"];
  pattern: RegExp;
  placeholder: string;
}

// Note:
// - `currency_amount` runs before `phone` so multi-digit currency figures (e.g. "USD 1234567.89"
//   or "Bs. 12.345.678,90") are redacted as amounts rather than partial phone numbers.
// - Company suffixes match longer forms (S.A.S., S.R.L., C.A.) before shorter ones (S.A.)
//   and use Unicode boundaries (`\p{L}`) so accented names like "Ágora S.A.S." match cleanly.
// - Email local/domain segments are length-bounded to prevent quadratic backtracking.
const SCRUB_RULES: readonly ScrubRule[] = [
  {
    kind: "email",
    pattern:
      /(?<![A-Za-z0-9._%+-])[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9-]{1,63}(?:\.[A-Za-z0-9-]{1,63})*\.[A-Za-z]{2,24}\b/gu,
    placeholder: "[redacted email]",
  },
  {
    kind: "tax_or_national_id",
    pattern: /(?<![\p{L}\p{N}])[VEJGvejg]-?\d{1,3}(?:\.?\d{3}){1,2}(?:-\d)?(?![\p{L}\p{N}])/gu,
    placeholder: "[redacted id]",
  },
  {
    kind: "currency_amount",
    pattern:
      /(?:(?:USD|US\$|EUR|Bs\.?)\s*\d+(?:[.,]\d+)*|\$\s*\d+(?:[.,]\d+)*(?:\s*[kKmM](?![\p{L}]))?)/gu,
    placeholder: "[redacted amount]",
  },
  {
    kind: "phone",
    pattern: /(?<![\p{L}\p{N}])(?:\+\d{1,3}[\s.-]?)?(?:\(?\d{2,4}\)?[\s.-]?){2,3}\d{3,4}(?![\p{L}\p{N}])/gu,
    placeholder: "[redacted phone]",
  },
  {
    kind: "legal_entity",
    pattern:
      /(?<![\p{L}\p{N}])(?:[\p{Lu}][\p{L}\p{N}&'-]+\s+){1,4}(?:S\.A\.S\.|S\.R\.L\.|C\.A\.|S\.A\.|LLC|Inc\.?|Ltd\.?)(?=\s|$|[,.;:)])/gu,
    placeholder: "[redacted organization]",
  },
];

export function scrubLocalPii(input: string): ScrubResult {
  let current = input;
  const detections: PiiDetection[] = [];

  for (const rule of SCRUB_RULES) {
    const regex = new RegExp(rule.pattern.source, rule.pattern.flags);
    current = current.replace(regex, (match) => {
      detections.push({ kind: rule.kind, match });
      return rule.placeholder;
    });
  }

  return {
    redactedText: current,
    detections,
    changed: current !== input,
    requiresHumanReview: true,
  };
}
