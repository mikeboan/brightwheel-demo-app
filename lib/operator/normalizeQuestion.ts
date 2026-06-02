/**
 * Produce a deterministic grouping key for a question so that phrasings which
 * differ only by case, whitespace, or edge punctuation collapse together.
 *
 * Steps: lowercase, collapse all whitespace runs to single spaces, trim, then
 * strip punctuation from the start and end (internal punctuation like
 * apostrophes and hyphens is preserved). Pure and idempotent.
 */
export function normalizeQuestion(question: string): string {
  return question
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[^\p{L}\p{N}]+/u, '')
    .replace(/[^\p{L}\p{N}]+$/u, '');
}
