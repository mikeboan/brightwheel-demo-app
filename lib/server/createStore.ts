import type { KnowledgeEntry, KnowledgeRepository } from '../knowledge/types.ts';
import type { AskedQuestion, QuestionLog } from '../operator/questionLog.ts';
import type { AnswerFeedback, FeedbackLog } from '../operator/feedbackLog.ts';
import type { Answer, LlmClient } from '../answer/types.ts';
import type { DraftLlm, ProposedEntry } from '../answer/draftEntry.ts';
import type { Embedder } from '../answer/embedder.ts';
import type { ClusterLabel, ClusterLabeler } from '../operator/labelCluster.ts';
import { answerQuestion } from '../answer/answerQuestion.ts';
import { draftEntry } from '../answer/draftEntry.ts';
import { normalizeQuestion } from '../operator/normalizeQuestion.ts';
import {
  clusterQuestions,
  clusterExact,
  type ClusterInput,
  type QuestionCluster,
} from '../operator/clusterQuestions.ts';

/**
 * Everything the store needs to do its job, injected so the whole application
 * service can be exercised with fakes (no network, no key, no fs). The real
 * singleton wires these from concrete adapters in `store.ts`.
 */
export type StoreDeps = {
  repo: KnowledgeRepository;
  log: QuestionLog;
  resolved: Set<string>;
  feedbackLog: FeedbackLog;
  feedbackResolved: Set<string>;
  answerLlm: LlmClient;
  draftLlm: DraftLlm;
  embedder: Embedder;
  labeler: ClusterLabeler;
  now: () => string;
};

/**
 * A semantically-clustered gap: paraphrased unanswered questions grouped into
 * one theme, labeled by the LLM. The unit the operator acts on.
 */
export type SemanticGap = {
  id: string;
  label: string;
  topic: string;
  representative: string;
  count: number; // total times asked across all phrasings
  phrasings: number; // distinct member phrasings
  members: string[]; // original representative phrasings of each member
  lastAskedAt: string;
  resolved: boolean;
};

/**
 * The result of listing gaps. `degraded` is true when embedding or labeling was
 * unavailable (e.g. rate-limited) so some smart grouping/labels are missing;
 * the gaps still render. Recovers naturally on a later refresh — no retries.
 */
export type GapList = {
  gaps: SemanticGap[];
  degraded: boolean;
};

/** A flagged answer as the operator sees it: the event plus its resolved flag. */
export type FeedbackView = AnswerFeedback & { resolved: boolean };

/** A thumbs-down submission from a parent, before the clock stamps it. */
export type FeedbackInput = Omit<AnswerFeedback, 'flaggedAt'>;

/**
 * The operator-loop application service. It wires the pure modules and holds the
 * resolved-set / log / repo state plus the embed + label caches; every business
 * rule lives in the pure functions it calls.
 */
export type Store = {
  ask(question: string): Promise<Answer>;
  listGaps(): Promise<GapList>;
  draftForGap(question: string): Promise<ProposedEntry>;
  approveEntry(memberQuestions: string[], entry: KnowledgeEntry): void;
  listEntries(): KnowledgeEntry[];
  recordFeedback(input: FeedbackInput): void;
  listFeedback(): FeedbackView[];
  resolveFeedback(id: string, resolved: boolean): void;
};

/** A unique question key after exact (normalized) collapse of the log. */
type UniqueKey = {
  key: string;
  question: string; // most-recent original phrasing
  count: number;
  lastAskedAt: string;
};

export function createStore(deps: StoreDeps): Store {
  const ask = answerQuestion({ llm: deps.answerLlm, repo: deps.repo });
  const draft = draftEntry({ llm: deps.draftLlm });

  // Caches keyed so that repeated refreshes cost zero API calls for things
  // already seen: embeddings by normalized question key, labels by cluster id.
  const embedCache = new Map<string, number[]>();
  const labelCache = new Map<string, { label: string; topic: string }>();

  /**
   * Cluster the unique keys. Embeds cache-misses in a SINGLE batch call. On any
   * embedding failure (e.g. 429), degrades to exact (non-semantic) grouping
   * without throwing or retrying. Returns the clusters and whether it degraded.
   */
  async function clusterKeys(
    keys: UniqueKey[],
  ): Promise<{ clusters: QuestionCluster[]; degraded: boolean }> {
    const misses = keys.filter((k) => !embedCache.has(k.key));

    try {
      if (misses.length > 0) {
        const vectors = await deps.embedder.embedMany(misses.map((m) => m.question));
        misses.forEach((m, i) => embedCache.set(m.key, vectors[i]));
      }
    } catch (e) {
      console.log("Clustering error", e)
      // Embedding unavailable — group exactly (by normalized key) instead.
      return { clusters: clusterExact(keys.map(toExactInput)), degraded: true };
    }

    const inputs: ClusterInput[] = keys.map((k) => ({
      key: k.key,
      question: k.question,
      embedding: embedCache.get(k.key) ?? [],
      count: k.count,
      lastAskedAt: k.lastAskedAt,
    }));
    return { clusters: clusterQuestions(inputs), degraded: false };
  }

  /**
   * Label every cluster, batching all cache-misses into a SINGLE labeler call
   * (so a dashboard load costs one request regardless of theme count). On a
   * batch failure (e.g. 429) the misses fall back to their representative and
   * are NOT cached, so a later refresh retries them. Returns a label per cluster
   * id and whether it degraded. Never throws.
   */
  async function labelClusters(
    clusters: QuestionCluster[],
  ): Promise<{ labels: Map<string, ClusterLabel>; failed: boolean }> {
    const misses = clusters.filter((c) => !labelCache.has(c.id));

    let failed = false;
    if (misses.length > 0) {
      try {
        const results = await deps.labeler.labelAll(
          misses.map((c) => ({
            questions: c.members.map((m) => m.question),
            representative: c.representative,
          })),
        );
        misses.forEach((c, i) => labelCache.set(c.id, results[i]));
      } catch (e) {
        console.log('Labeling error', e);
        failed = true;
      }
    }

    const labels = new Map<string, ClusterLabel>();
    for (const c of clusters) {
      // Cache hit (or just-cached on success); else representative fallback.
      labels.set(c.id, labelCache.get(c.id) ?? { label: c.representative, topic: c.representative });
    }
    return { labels, failed };
  }

  return {
    async ask(question) {
      const answer = await ask(question);
      deps.log.record({
        question,
        status: answer.status,
        ...(answer.status === 'escalate' ? { category: answer.category } : {}),
        askedAt: deps.now(),
      });
      return answer;
    },

    async listGaps() {
      const keys = collapseUnsure(deps.log.all());
      const { clusters, degraded: embedDegraded } = await clusterKeys(keys);

      // When embedding degraded there is no real cluster theme to name, so skip
      // the labeler entirely and use each cluster's representative question.
      const { labels, failed: labelDegraded } = embedDegraded
        ? { labels: representativeLabels(clusters), failed: false }
        : await labelClusters(clusters);

      const gaps: SemanticGap[] = clusters.map((cluster) => {
        const { label, topic } = labels.get(cluster.id)!;
        return {
          id: cluster.id,
          label,
          topic,
          representative: cluster.representative,
          count: cluster.count,
          phrasings: cluster.members.length,
          members: cluster.members.map((m) => m.question),
          lastAskedAt: cluster.lastAskedAt,
          resolved: cluster.members.every((m) => deps.resolved.has(m.key)),
        };
      });

      return { gaps: gaps.sort(byPriority), degraded: embedDegraded || labelDegraded };
    },

    draftForGap(question) {
      return draft(question, deps.repo.all(), deps.now());
    },

    approveEntry(memberQuestions, entry) {
      for (const q of memberQuestions) deps.resolved.add(normalizeQuestion(q));
      deps.repo.upsert(entry);
    },

    listEntries() {
      return deps.repo.all();
    },

    recordFeedback(input) {
      deps.feedbackLog.record({ ...input, flaggedAt: deps.now() });
    },

    listFeedback() {
      // Append-only log -> view: collapse to the latest event per answer id, so
      // a re-flag (e.g. adding a comment) supersedes the bare first flag without
      // the log ever mutating. Newest-first.
      const latest = new Map<string, AnswerFeedback>();
      for (const fb of deps.feedbackLog.all()) latest.set(fb.id, fb);
      return [...latest.values()]
        .map((fb) => ({ ...fb, resolved: deps.feedbackResolved.has(fb.id) }))
        .sort((a, b) => b.flaggedAt.localeCompare(a.flaggedAt));
    },

    resolveFeedback(id, resolved) {
      if (resolved) deps.feedbackResolved.add(id);
      else deps.feedbackResolved.delete(id);
    },
  };
}

/** Exact-collapse the unsure log entries into unique normalized keys. */
function collapseUnsure(log: AskedQuestion[]): UniqueKey[] {
  const byKey = new Map<string, UniqueKey>();
  for (const entry of log) {
    if (entry.status !== 'unsure') continue;
    const key = normalizeQuestion(entry.question);
    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, { key, question: entry.question, count: 1, lastAskedAt: entry.askedAt });
      continue;
    }
    existing.count += 1;
    if (entry.askedAt >= existing.lastAskedAt) {
      existing.lastAskedAt = entry.askedAt;
      existing.question = entry.question;
    }
  }
  return [...byKey.values()];
}

/** Label each cluster by its own representative (the embedding-degraded path). */
function representativeLabels(clusters: QuestionCluster[]): Map<string, ClusterLabel> {
  return new Map(
    clusters.map((c) => [c.id, { label: c.representative, topic: c.representative }]),
  );
}

/** A unique key as a ClusterInput for the degraded (no-embedding) path. */
function toExactInput(k: UniqueKey): ClusterInput {
  return {
    key: k.key,
    question: k.question,
    embedding: [],
    count: k.count,
    lastAskedAt: k.lastAskedAt,
  };
}

function byPriority(a: SemanticGap, b: SemanticGap): number {
  if (a.resolved !== b.resolved) return a.resolved ? 1 : -1;
  if (a.count !== b.count) return b.count - a.count;
  return b.lastAskedAt.localeCompare(a.lastAskedAt);
}
