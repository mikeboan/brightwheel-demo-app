import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from './createStore.ts';
import { createInMemoryRepository } from '../knowledge/inMemoryRepository.ts';
import { createInMemoryQuestionLog } from '../operator/questionLog.ts';
import { createInMemoryFeedbackLog } from '../operator/feedbackLog.ts';
import type { AnswerFeedback } from '../operator/feedbackLog.ts';
import type { KnowledgeEntry } from '../knowledge/types.ts';
import type { LlmClient, RawAnswer } from '../answer/types.ts';
import type { DraftLlm, RawDraft } from '../answer/draftEntry.ts';
import type { Embedder } from '../answer/embedder.ts';
import type { ClusterLabeler, ClusterLabel } from '../operator/labelCluster.ts';

const SEED_DATE = '2026-06-01T00:00:00.000Z';

const seedEntry: KnowledgeEntry = {
  id: 'hours',
  title: 'Hours of Operation',
  body: 'Open 7am to 6pm.',
  source: 'handbook',
  updatedAt: SEED_DATE,
};

const fakeAnswerLlm = (raw: RawAnswer): LlmClient => ({
  async generateAnswer() {
    return raw;
  },
});

const fakeDraftLlm = (raw: RawDraft): DraftLlm => ({
  async generateDraft() {
    return raw;
  },
});

const vectorFor = (text: string, themes: Record<string, number[]>): number[] => {
  const theme = Object.keys(themes).find((t) => text.toLowerCase().includes(t));
  return theme ? themes[theme] : [0, 0, 0, 1];
};

/**
 * Fake embedder: maps each question to a vector by a "theme" token it contains
 * (shared theme -> parallel vectors -> they cluster). `embed` delegates to
 * `embedMany`. Tracks how many batch requests were issued and the total texts.
 */
function fakeEmbedder(themes: Record<string, number[]>) {
  const batchCalls: string[][] = [];
  const embedder: Embedder = {
    async embed(text) {
      const [v] = await embedder.embedMany([text]);
      return v;
    },
    async embedMany(texts) {
      batchCalls.push(texts);
      return texts.map((t) => vectorFor(t, themes));
    },
  };
  return { embedder, batchCalls };
}

/** Fake embedder whose batch call always rejects (simulates a 429). */
function throwingEmbedder() {
  const batchCalls: string[][] = [];
  const embedder: Embedder = {
    async embed() {
      throw new Error('429 rate limited');
    },
    async embedMany(texts) {
      batchCalls.push(texts);
      throw new Error('429 rate limited');
    },
  };
  return { embedder, batchCalls };
}

/**
 * Fake labeler returning a fixed label per cluster and tracking each batch call.
 * `calls` holds one entry per `labelAll` invocation: the list of clusters
 * (each as its question list) passed in that single batch.
 */
function fakeLabeler() {
  const calls: string[][][] = [];
  const labeler: ClusterLabeler = {
    async labelAll(clusters): Promise<ClusterLabel[]> {
      calls.push(clusters.map((c) => c.questions));
      return clusters.map((c) => ({ label: `Theme: ${c.questions[0]}`, topic: 'A topic' }));
    },
  };
  return { labeler, calls };
}

/** Fake labeler whose batch call always rejects (simulates a 429). */
function throwingLabeler() {
  const calls: string[][][] = [];
  const labeler: ClusterLabeler = {
    async labelAll(clusters): Promise<ClusterLabel[]> {
      calls.push(clusters.map((c) => c.questions));
      throw new Error('429 rate limited');
    },
  };
  return { labeler, calls };
}

const ORTHO: Record<string, number[]> = {
  snow: [1, 0, 0],
  webcam: [0, 1, 0],
  spanish: [0, 0, 1],
};

function makeStore(opts: {
  answer?: RawAnswer;
  draft?: RawDraft;
  seed?: KnowledgeEntry[];
  themes?: Record<string, number[]>;
  resolved?: Set<string>;
  embedder?: Embedder;
  embedderHandle?: { batchCalls: string[][] };
  labeler?: ClusterLabeler;
  labelerHandle?: { calls: string[][][] };
  feedbackSeed?: AnswerFeedback[];
  feedbackResolved?: Set<string>;
}) {
  const emb = opts.embedder
    ? { embedder: opts.embedder, batchCalls: opts.embedderHandle?.batchCalls ?? [] }
    : fakeEmbedder(opts.themes ?? { ...ORTHO });
  const lab = opts.labeler
    ? { labeler: opts.labeler, calls: opts.labelerHandle?.calls ?? [] }
    : fakeLabeler();
  const store = createStore({
    repo: createInMemoryRepository(opts.seed ?? [seedEntry]),
    log: createInMemoryQuestionLog(),
    resolved: opts.resolved ?? new Set<string>(),
    answerLlm: fakeAnswerLlm(opts.answer ?? { status: 'unsure' }),
    draftLlm: fakeDraftLlm(opts.draft ?? {}),
    embedder: emb.embedder,
    labeler: lab.labeler,
    feedbackLog: createInMemoryFeedbackLog(opts.feedbackSeed ?? []),
    feedbackResolved: opts.feedbackResolved ?? new Set<string>(),
    now: () => SEED_DATE,
  });
  return { store, embedderBatchCalls: emb.batchCalls, labelerCalls: lab.calls };
}

const UNSURE: RawAnswer = { status: 'unsure', reason: 'no' };

test('ask() returns the interpreted answer', async () => {
  const { store } = makeStore({
    answer: { status: 'answered', answer: 'Open 7-6.', citations: ['hours'] },
  });
  const answer = await store.ask('When are you open?');
  assert.equal(answer.status, 'answered');
});

test('listGaps() surfaces an unsure question as a clustered gap', async () => {
  const { store } = makeStore({ answer: UNSURE });
  await store.ask('Do you have snow days?');
  const { gaps, degraded } = await store.listGaps();
  assert.equal(gaps.length, 1);
  assert.equal(degraded, false);
  assert.match(gaps[0].representative, /snow/i);
});

test('ask() escalations are not gaps', async () => {
  const { store } = makeStore({
    answer: { status: 'answered', sensitive: true, category: 'medication' },
  });
  const answer = await store.ask('Can you give meds?');
  assert.equal(answer.status, 'escalate');
  const { gaps } = await store.listGaps();
  assert.deepEqual(gaps, []);
});

test('listGaps() merges semantic paraphrases into one cluster', async () => {
  const { store } = makeStore({ answer: UNSURE, themes: { snow: [1, 0, 0] } });
  await store.ask('Do you have snow days?');
  await store.ask('What happens when it snows?');
  await store.ask('Are you closed for snow?');
  const { gaps } = await store.listGaps();
  assert.equal(gaps.length, 1);
  assert.equal(gaps[0].phrasings, 3);
  assert.equal(gaps[0].count, 3);
});

test('listGaps() keeps unrelated themes in separate clusters', async () => {
  const { store } = makeStore({ answer: UNSURE });
  await store.ask('Do you have snow days?');
  await store.ask('Is there a webcam?');
  await store.ask('Do you teach spanish?');
  const { gaps } = await store.listGaps();
  assert.equal(gaps.length, 3);
});

test('listGaps() sorts unresolved clusters by count descending', async () => {
  const { store } = makeStore({ answer: UNSURE });
  await store.ask('Is there a webcam?'); // 1
  await store.ask('Do you have snow days?'); // snow x2
  await store.ask('Are you closed for snow?');
  const { gaps } = await store.listGaps();
  assert.match(gaps[0].representative, /snow/i);
  assert.equal(gaps[0].count, 2);
});

test('listGaps() embeds all cache-misses in a SINGLE batch call', async () => {
  const { store, embedderBatchCalls } = makeStore({ answer: UNSURE });
  await store.ask('Do you have snow days?');
  await store.ask('Is there a webcam?');
  await store.ask('Do you teach spanish?');
  await store.listGaps();
  assert.equal(embedderBatchCalls.length, 1); // one batch, not three
  assert.equal(embedderBatchCalls[0].length, 3); // all three texts in it
});

test('listGaps() caches embeddings: second refresh issues no batch call', async () => {
  const { store, embedderBatchCalls } = makeStore({ answer: UNSURE });
  await store.ask('Do you have snow days?');
  await store.listGaps();
  await store.listGaps();
  assert.equal(embedderBatchCalls.length, 1);
});

test('listGaps() caches labels: only new cluster ids are labeled', async () => {
  const { store, labelerCalls } = makeStore({ answer: UNSURE });
  await store.ask('Do you have snow days?');
  await store.listGaps();
  await store.listGaps();
  assert.equal(labelerCalls.length, 1);
});

test('listGaps() applies the LLM label and topic to the gap', async () => {
  const { store } = makeStore({ answer: UNSURE });
  await store.ask('Do you have snow days?');
  const { gaps } = await store.listGaps();
  assert.match(gaps[0].label, /^Theme:/);
  assert.equal(gaps[0].topic, 'A topic');
});

// --- graceful degradation ---

test('embedding failure degrades to exact grouping without throwing', async () => {
  const emb = throwingEmbedder();
  const { store } = makeStore({ answer: UNSURE, embedder: emb.embedder, embedderHandle: emb });
  await store.ask('Do you have snow days?');
  await store.ask('What happens when it snows?'); // would merge semantically
  const { gaps, degraded } = await store.listGaps();
  assert.equal(degraded, true);
  // exact grouping: two distinct normalized questions -> two singleton gaps
  assert.equal(gaps.length, 2);
  for (const g of gaps) assert.equal(g.phrasings, 1);
});

test('degraded exact grouping labels each group by its representative question', async () => {
  const emb = throwingEmbedder();
  const { store, labelerCalls } = makeStore({
    answer: UNSURE,
    embedder: emb.embedder,
    embedderHandle: emb,
  });
  await store.ask('Do you have snow days?');
  const { gaps } = await store.listGaps();
  assert.equal(gaps[0].label, 'Do you have snow days?');
  // labeler is NOT consulted in the embedding-degraded path
  assert.equal(labelerCalls.length, 0);
});

test('embedding failure does not poison the cache: recovers on next refresh', async () => {
  // first embedder throws; swapping is not possible mid-store, so assert that a
  // failed embed leaves the cache empty -> a later (still-failing) call retries.
  const emb = throwingEmbedder();
  const { store } = makeStore({ answer: UNSURE, embedder: emb.embedder, embedderHandle: emb });
  await store.ask('Do you have snow days?');
  await store.listGaps();
  await store.listGaps();
  // each refresh re-attempts the batch (nothing cached from a failure)
  assert.equal(emb.batchCalls.length, 2);
});

test('a labeler batch labels every cluster in a SINGLE call', async () => {
  const { store, labelerCalls } = makeStore({ answer: UNSURE });
  await store.ask('Do you have snow days?');
  await store.ask('Is there a webcam?');
  await store.ask('Do you teach spanish?');
  await store.listGaps();
  assert.equal(labelerCalls.length, 1); // one batch, not one-per-cluster
  assert.equal(labelerCalls[0].length, 3); // all three clusters in the batch
});

test('a labeler failure degrades all labels to their representative without throwing', async () => {
  const lab = throwingLabeler();
  const { store } = makeStore({ answer: UNSURE, labeler: lab.labeler, labelerHandle: lab });
  await store.ask('Do you have snow days?');
  await store.ask('Is there a webcam?');
  const { gaps, degraded } = await store.listGaps();
  assert.equal(degraded, true);
  // every gap falls back to its own representative phrasing
  for (const g of gaps) assert.equal(g.label, g.representative);
});

test('a failed label batch is NOT cached, so a later refresh retries', async () => {
  const lab = throwingLabeler();
  const { store, labelerCalls } = makeStore({
    answer: UNSURE,
    labeler: lab.labeler,
    labelerHandle: lab,
  });
  await store.ask('Do you have snow days?');
  await store.listGaps();
  await store.listGaps();
  // nothing cached from a failure -> each refresh re-attempts the batch
  assert.equal(labelerCalls.length, 2);
});

test('draftForGap() returns a proposed entry', async () => {
  const { store } = makeStore({ draft: { title: 'Snow Days', body: 'We close for snow.' } });
  const proposed = await store.draftForGap('Do you close for snow?');
  assert.equal(proposed.status, 'drafted');
  if (proposed.status === 'drafted') assert.equal(proposed.entry.id, 'snow-days');
});

test('approveEntry() upserts the entry into the repository', async () => {
  const { store } = makeStore({});
  const entry: KnowledgeEntry = {
    id: 'snow-days',
    title: 'Snow Days',
    body: 'We close for snow.',
    source: 'operator',
    updatedAt: SEED_DATE,
  };
  store.approveEntry(['Do you close for snow?'], entry);
  assert.ok(store.listEntries().some((e) => e.id === 'snow-days'));
});

test('approveEntry() resolves the whole cluster (all member questions)', async () => {
  const { store } = makeStore({ answer: UNSURE, themes: { snow: [1, 0, 0] } });
  await store.ask('Do you have snow days?');
  await store.ask('What happens when it snows?');
  const before = await store.listGaps();
  assert.equal(before.gaps[0].resolved, false);

  const entry: KnowledgeEntry = {
    id: 'snow-days',
    title: 'Snow Days',
    body: 'b',
    source: 'operator',
    updatedAt: SEED_DATE,
  };
  store.approveEntry(before.gaps[0].members, entry);

  const after = await store.listGaps();
  assert.equal(after.gaps[0].resolved, true);
});

test('a cluster with only some members resolved is NOT resolved', async () => {
  const { store } = makeStore({ answer: UNSURE, themes: { snow: [1, 0, 0] } });
  await store.ask('Do you have snow days?');
  await store.ask('What happens when it snows?');
  const { gaps } = await store.listGaps();
  const entry: KnowledgeEntry = {
    id: 'snow-days',
    title: 'Snow Days',
    body: 'b',
    source: 'operator',
    updatedAt: SEED_DATE,
  };
  store.approveEntry([gaps[0].members[0]], entry);
  const after = await store.listGaps();
  assert.equal(after.gaps[0].resolved, false);
});

test('resolved clusters sort after unresolved ones', async () => {
  const { store } = makeStore({ answer: UNSURE });
  await store.ask('Is there a webcam?');
  await store.ask('Do you have snow days?');
  const { gaps } = await store.listGaps();
  const webcam = gaps.find((g) => /webcam/i.test(g.representative))!;
  store.approveEntry(webcam.members, {
    id: 'webcam',
    title: 'Webcam',
    body: 'b',
    source: 'operator',
    updatedAt: SEED_DATE,
  });
  const after = await store.listGaps();
  assert.equal(after.gaps[after.gaps.length - 1].resolved, true);
  assert.equal(after.gaps[0].resolved, false);
});

test('listEntries() returns the current repository contents', () => {
  const { store } = makeStore({});
  assert.deepEqual(
    store.listEntries().map((e) => e.id),
    ['hours'],
  );
});

// --- thumbs-down feedback ---

test('recordFeedback() stamps flaggedAt from the clock and surfaces it', () => {
  const { store } = makeStore({});
  store.recordFeedback({
    id: 'm1',
    question: 'What time is pickup?',
    answer: { status: 'answered', answer: 'Pickup is 6pm.', citations: ['hours'] },
    sources: [],
  });
  const list = store.listFeedback();
  assert.equal(list.length, 1);
  assert.equal(list[0].id, 'm1');
  assert.equal(list[0].flaggedAt, SEED_DATE);
  assert.equal(list[0].resolved, false);
});

test('listFeedback() collapses re-flags of the same id to the latest event', () => {
  const { store } = makeStore({});
  const base = {
    id: 'm1',
    question: 'q',
    answer: { status: 'unsure' as const, reason: 'x' },
    sources: [],
  };
  store.recordFeedback(base);
  store.recordFeedback({ ...base, comment: 'this was wrong' });
  const list = store.listFeedback();
  assert.equal(list.length, 1);
  assert.equal(list[0].comment, 'this was wrong');
});

test('listFeedback() is sorted newest-first', () => {
  const { store } = makeStore({
    feedbackSeed: [
      {
        id: 'old',
        question: 'q1',
        answer: { status: 'unsure', reason: 'x' },
        sources: [],
        flaggedAt: '2026-06-01T00:00:00.000Z',
      },
      {
        id: 'new',
        question: 'q2',
        answer: { status: 'unsure', reason: 'y' },
        sources: [],
        flaggedAt: '2026-06-02T00:00:00.000Z',
      },
    ],
  });
  assert.deepEqual(
    store.listFeedback().map((f) => f.id),
    ['new', 'old'],
  );
});

test('resolveFeedback() toggles the resolved flag without deleting the record', () => {
  const { store } = makeStore({});
  store.recordFeedback({ id: 'm1', question: 'q', answer: { status: 'unsure', reason: 'x' }, sources: [] });

  store.resolveFeedback('m1', true);
  assert.equal(store.listFeedback()[0].resolved, true);

  store.resolveFeedback('m1', false);
  assert.equal(store.listFeedback().length, 1);
  assert.equal(store.listFeedback()[0].resolved, false);
});
