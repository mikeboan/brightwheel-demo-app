import { test } from 'node:test';
import assert from 'node:assert/strict';
import { collectSources } from './collectSources.ts';
import type { Answer } from './types.ts';
import type { KnowledgeEntry } from '../knowledge/types.ts';

const entry = (id: string, title: string, body: string): KnowledgeEntry => ({
  id,
  title,
  body,
  source: 'handbook',
  updatedAt: '2026-06-01T00:00:00.000Z',
});

const corpus: KnowledgeEntry[] = [
  entry('hours', 'Hours of Operation', 'Open 7am to 6pm.'),
  entry('illness', 'Illness Policy', 'Keep your child home with a fever.'),
];

test('attaches title and excerpt (full body) for a valid citation id', () => {
  const answer: Answer = {
    status: 'answered',
    answer: 'We open at 7am.',
    citations: ['hours'],
  };
  const sources = collectSources(answer, corpus);
  assert.deepEqual(sources, [
    { id: 'hours', title: 'Hours of Operation', excerpt: 'Open 7am to 6pm.' },
  ]);
});

test('resolves multiple citations in order', () => {
  const answer: Answer = {
    status: 'answered',
    answer: 'x',
    citations: ['illness', 'hours'],
  };
  const sources = collectSources(answer, corpus);
  assert.deepEqual(
    sources.map((s) => s.id),
    ['illness', 'hours'],
  );
  assert.equal(sources[0].excerpt, 'Keep your child home with a fever.');
});

test('dedupes repeated citation ids, keeping first occurrence', () => {
  const answer: Answer = {
    status: 'answered',
    answer: 'x',
    citations: ['hours', 'hours', 'illness', 'hours'],
  };
  const sources = collectSources(answer, corpus);
  assert.deepEqual(
    sources.map((s) => s.id),
    ['hours', 'illness'],
  );
});

test('falls back to the id for title and empty excerpt when id is not in the corpus', () => {
  const answer: Answer = {
    status: 'answered',
    answer: 'x',
    citations: ['ghost'],
  };
  const sources = collectSources(answer, corpus);
  assert.deepEqual(sources, [{ id: 'ghost', title: 'ghost', excerpt: '' }]);
});

test('escalate answers carry sources', () => {
  const answer: Answer = {
    status: 'escalate',
    category: 'medication',
    answer: 'A signed form is required.',
    citations: ['illness'],
  };
  const sources = collectSources(answer, corpus);
  assert.equal(sources.length, 1);
  assert.equal(sources[0].excerpt, 'Keep your child home with a fever.');
});

test('escalate without citations yields no sources', () => {
  const answer: Answer = { status: 'escalate', category: 'health' };
  assert.deepEqual(collectSources(answer, corpus), []);
});

test('unsure yields no sources', () => {
  const answer: Answer = { status: 'unsure', reason: 'not in handbook' };
  assert.deepEqual(collectSources(answer, corpus), []);
});

test('clarify yields no sources', () => {
  const answer: Answer = {
    status: 'clarify',
    clarifyPrompt: 'Which location?',
    options: [{ label: 'Alamosa', query: 'hours at alamosa' }],
  };
  assert.deepEqual(collectSources(answer, corpus), []);
});
