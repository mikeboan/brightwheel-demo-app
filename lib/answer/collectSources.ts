import type { KnowledgeEntry } from '../knowledge/types.ts';
import type { Answer } from './types.ts';

/**
 * A cited knowledge source surfaced to the parent UI. `excerpt` is the full
 * body of the cited entry, so the chat can show the exact passage that grounded
 * the answer (citation transparency).
 */
export type Source = { id: string; title: string; excerpt: string };

/**
 * Resolve an answer's citation ids to human-readable sources. Only answered and
 * escalate answers carry citations; clarify and unsure have none. Ids missing
 * from the corpus fall back to the id as title with an empty excerpt, and
 * duplicate ids are collapsed (first occurrence wins). Pure.
 */
export function collectSources(
  answer: Answer,
  entries: KnowledgeEntry[],
): Source[] {
  const citations =
    answer.status === 'answered' || answer.status === 'escalate'
      ? (answer.citations ?? [])
      : [];
  const byId = new Map(entries.map((e) => [e.id, e]));
  return citations
    .filter((id, i, all) => all.indexOf(id) === i)
    .map((id) => {
      const entry = byId.get(id);
      return {
        id,
        title: entry?.title ?? id,
        excerpt: entry?.body ?? '',
      };
    });
}
