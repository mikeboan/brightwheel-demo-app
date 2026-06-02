/**
 * A single unit of knowledge the front desk can answer from.
 *
 * `source` distinguishes ingested handbook policy ('handbook') from
 * operator-authored overrides/additions ('operator'). `updatedAt` is an ISO
 * string injected by the caller — pure code never reads the clock itself.
 */
export type KnowledgeEntry = {
  id: string;
  title: string;
  body: string;
  source: 'handbook' | 'operator';
  updatedAt: string;
};

/**
 * Port for storing and retrieving knowledge entries. A plain record of
 * functions so adapters (in-memory, db-backed) stay swappable and the domain
 * depends only on the names here, not on any concrete store.
 */
export type KnowledgeRepository = {
  all(): KnowledgeEntry[];
  upsert(entry: KnowledgeEntry): void;
  remove(id: string): void;
};
