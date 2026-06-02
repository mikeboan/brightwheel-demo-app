import type { SemanticGap, KnowledgeEntry, FlaggedAnswer } from './types.ts';

/** The operator dashboard's view state, assembled from the three GET endpoints. */
export type OperatorData = {
  gaps: SemanticGap[];
  degraded: boolean;
  entries: KnowledgeEntry[];
  flagged: FlaggedAnswer[];
};

/** Return `value[key]` when it's an array, else `[]`. Trust-boundary defaulting. */
function arrayField<T>(value: unknown, key: string): T[] {
  if (typeof value !== 'object' || value === null) return [];
  const field = (value as Record<string, unknown>)[key];
  return Array.isArray(field) ? (field as T[]) : [];
}

/**
 * Normalize the raw JSON from `/gaps`, `/entries` and `/feedback` into the
 * dashboard's view state. Pure and defensive: missing, null, or wrong-typed
 * fields collapse to empty collections / `false` so a flaky response can never
 * crash the panel. The fetch itself lives in the component (the impure edge).
 */
export function toOperatorData(
  gapsRes: unknown,
  entriesRes: unknown,
  feedbackRes: unknown,
): OperatorData {
  const degraded =
    typeof gapsRes === 'object' && gapsRes !== null
      ? Boolean((gapsRes as Record<string, unknown>).degraded)
      : false;

  return {
    gaps: arrayField<SemanticGap>(gapsRes, 'gaps'),
    degraded,
    entries: arrayField<KnowledgeEntry>(entriesRes, 'entries'),
    flagged: arrayField<FlaggedAnswer>(feedbackRes, 'feedback'),
  };
}
