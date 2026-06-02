import type { KnowledgeEntry } from '../knowledge/types.ts';
import type {
  Answer,
  ClarifyOption,
  RawAnswer,
  SensitiveCategory,
} from './types.ts';

const SENSITIVE_CATEGORIES: readonly SensitiveCategory[] = [
  'health',
  'injury',
  'medication',
  'allergy',
  'other',
];

/**
 * Structural groundedness + escalation logic — the trust mechanism.
 *
 * Pure validation of the untrusted `RawAnswer` into the `Answer` ADT, in
 * precedence order:
 *   1. Sensitive flag wins: escalate (carrying a valid draft answer if present)
 *      — sensitive beats clarify, for safety.
 *   2. status 'clarify': surface a Clarify only if it has a non-empty prompt and
 *      at least one option with both a label and a query; otherwise downgrade to
 *      unsure rather than show a broken disambiguation.
 *   3. status 'answered': a claimed answer with no valid citation is a
 *      hallucination -> unsure; otherwise answered with citations filtered to
 *      ids that actually exist in the corpus.
 *   4. Anything else -> unsure.
 */
export function interpret(raw: RawAnswer, corpus: KnowledgeEntry[]): Answer {
  const validIds = new Set(corpus.map((entry) => entry.id));
  const citations = validCitations(raw.citations, validIds);

  if (raw.sensitive === true) {
    return escalate(raw, citations);
  }

  if (raw.status === 'clarify') {
    return clarifyOrUnsure(raw);
  }

  if (raw.status === 'answered') {
    return answeredOrUnsure(raw, citations);
  }

  return unsure(raw.reason ?? `Could not produce a grounded answer (status: ${raw.status ?? 'none'}).`);
}

function escalate(raw: RawAnswer, citations: string[]): Answer {
  const hasDraft = isNonEmpty(raw.answer) && citations.length > 0;
  return {
    status: 'escalate',
    category: toCategory(raw.category),
    ...(isNonEmpty(raw.answer) ? { answer: raw.answer } : {}),
    ...(hasDraft ? { citations } : {}),
  };
}

function clarifyOrUnsure(raw: RawAnswer): Answer {
  const options = validOptions(raw.options);
  if (!isNonEmpty(raw.clarifyPrompt) || options.length === 0) {
    return unsure('Clarification was requested but no usable options were provided.');
  }
  return { status: 'clarify', clarifyPrompt: raw.clarifyPrompt.trim(), options };
}

function answeredOrUnsure(raw: RawAnswer, citations: string[]): Answer {
  if (citations.length === 0) {
    return unsure('Answer was not grounded: no valid citation in the knowledge base.');
  }
  if (!isNonEmpty(raw.answer)) {
    return unsure('Answer was marked answered but contained no answer text.');
  }
  return { status: 'answered', answer: raw.answer, citations };
}

function unsure(reason: string): Answer {
  return { status: 'unsure', reason };
}

function validCitations(
  citations: string[] | undefined,
  validIds: Set<string>,
): string[] {
  return (citations ?? []).filter((id) => validIds.has(id));
}

function validOptions(
  options: RawAnswer['options'],
): ClarifyOption[] {
  return (options ?? [])
    .filter((o) => isNonEmpty(o.label) && isNonEmpty(o.query))
    .map((o) => ({ label: o.label!.trim(), query: o.query!.trim() }));
}

function toCategory(category: string | undefined): SensitiveCategory {
  return SENSITIVE_CATEGORIES.includes(category as SensitiveCategory)
    ? (category as SensitiveCategory)
    : 'other';
}

function isNonEmpty(value: string | undefined): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}
