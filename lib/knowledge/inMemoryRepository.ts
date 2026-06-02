import type { KnowledgeEntry, KnowledgeRepository } from './types.ts';

/**
 * In-memory adapter for the KnowledgeRepository port. Holds entries in a Map
 * keyed by id so upsert is replace-by-id and order of first insertion is
 * preserved. State is encapsulated in the closure; `all()` hands back a fresh
 * array so callers cannot mutate the store.
 */
export function createInMemoryRepository(
  seed: KnowledgeEntry[],
): KnowledgeRepository {
  const entries = new Map<string, KnowledgeEntry>();
  for (const entry of seed) entries.set(entry.id, entry);

  return {
    all: () => [...entries.values()],
    upsert: (entry) => {
      entries.set(entry.id, entry);
    },
    remove: (id) => {
      entries.delete(id);
    },
  };
}
