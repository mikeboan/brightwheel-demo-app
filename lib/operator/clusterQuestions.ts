import { cosineSimilarity } from './cosineSimilarity.ts';

/** Default cosine-similarity threshold for treating two questions as paraphrases. */
export const DEFAULT_CLUSTER_THRESHOLD = 0.82;

/** A unique (exact-collapsed) question to be semantically clustered. */
export type ClusterInput = {
  key: string; // normalized question key
  question: string; // representative original phrasing for this key
  embedding: number[];
  count: number; // how many times this key was asked
  lastAskedAt: string;
};

export type ClusterMember = {
  key: string;
  question: string;
  count: number;
  lastAskedAt: string;
};

export type QuestionCluster = {
  id: string; // stable, derived from sorted member keys
  representative: string; // phrasing of the highest-count member
  members: ClusterMember[];
  count: number; // sum of member counts
  lastAskedAt: string; // max member lastAskedAt
};

type WorkingCluster = {
  items: ClusterInput[];
};

/**
 * Greedy single-pass agglomerative clustering of paraphrased questions.
 *
 * Each item is assigned to the first existing cluster whose representative (the
 * highest-count member, ties broken by first-seen) is at least `threshold`
 * cosine-similar; otherwise it starts a new cluster. Deterministic given input
 * order. Pure — the embeddings are provided by the caller.
 */
export function clusterQuestions(
  items: ClusterInput[],
  threshold: number = DEFAULT_CLUSTER_THRESHOLD,
): QuestionCluster[] {
  const clusters: WorkingCluster[] = [];

  for (const item of items) {
    const target = clusters.find(
      (c) => cosineSimilarity(representativeOf(c).embedding, item.embedding) >= threshold,
    );
    if (target) {
      target.items.push(item);
    } else {
      clusters.push({ items: [item] });
    }
  }

  return clusters.map(toCluster);
}

/**
 * Degraded fallback: one singleton cluster per item, with no embeddings used.
 * Same cluster shape and stable-id scheme as `clusterQuestions`, so callers can
 * treat both uniformly when semantic embedding is unavailable (e.g. rate-limited).
 * Pure.
 */
export function clusterExact(items: ClusterInput[]): QuestionCluster[] {
  return items.map((item) => toCluster({ items: [item] }));
}

function representativeOf(cluster: WorkingCluster): ClusterInput {
  return cluster.items.reduce((best, cur) => (cur.count > best.count ? cur : best));
}

function toCluster(cluster: WorkingCluster): QuestionCluster {
  const rep = representativeOf(cluster);
  const members: ClusterMember[] = cluster.items.map((i) => ({
    key: i.key,
    question: i.question,
    count: i.count,
    lastAskedAt: i.lastAskedAt,
  }));
  return {
    id: clusterId(members.map((m) => m.key)),
    representative: rep.question,
    members,
    count: members.reduce((sum, m) => sum + m.count, 0),
    lastAskedAt: members.reduce((max, m) => (m.lastAskedAt > max ? m.lastAskedAt : max), ''),
  };
}

/** Stable id from sorted member keys, so order of arrival never changes it. */
function clusterId(keys: string[]): string {
  const joined = [...keys].sort().join('|');
  let hash = 5381;
  for (let i = 0; i < joined.length; i++) {
    hash = (hash * 33) ^ joined.charCodeAt(i);
  }
  return `c${(hash >>> 0).toString(36)}`;
}
