import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildPrompt } from './buildPrompt.ts';
import type { KnowledgeEntry } from '../knowledge/types.ts';

const corpus: KnowledgeEntry[] = [
  {
    id: 'hours',
    title: 'Hours of Operation',
    body: 'Open 7am to 6pm.',
    source: 'handbook',
    updatedAt: '2026-06-01T00:00:00.000Z',
  },
  {
    id: 'illness',
    title: 'Illness Policy',
    body: 'Keep your child home with a fever.',
    source: 'handbook',
    updatedAt: '2026-06-01T00:00:00.000Z',
  },
];

test('buildPrompt includes every entry id', () => {
  const prompt = buildPrompt(corpus, 'What time do you open?');
  assert.match(prompt, /hours/);
  assert.match(prompt, /illness/);
});

test('buildPrompt includes every entry title and body', () => {
  const prompt = buildPrompt(corpus, 'What time do you open?');
  assert.match(prompt, /Hours of Operation/);
  assert.match(prompt, /Open 7am to 6pm\./);
  assert.match(prompt, /Illness Policy/);
  assert.match(prompt, /Keep your child home with a fever\./);
});

test('buildPrompt includes the question', () => {
  const prompt = buildPrompt(corpus, 'What time do you open?');
  assert.match(prompt, /What time do you open\?/);
});

test('buildPrompt instructs to answer only from the corpus and to cite ids', () => {
  const prompt = buildPrompt(corpus, 'q');
  assert.match(prompt, /only/i);
  assert.match(prompt, /cite/i);
});

test('buildPrompt instructs to flag sensitive health-related questions', () => {
  const prompt = buildPrompt(corpus, 'q');
  assert.match(prompt, /sensitive/i);
  assert.match(prompt, /health/i);
  assert.match(prompt, /medication/i);
});

test('buildPrompt instructs to clarify when the answer varies by location', () => {
  const prompt = buildPrompt(corpus, 'q');
  assert.match(prompt, /clarify/i);
  assert.match(prompt, /clarifyPrompt/);
  assert.match(prompt, /options/);
});

test('buildPrompt instructs to be helpful and not deflect when the answer is present', () => {
  const prompt = buildPrompt(corpus, 'q');
  // should discourage "call us" deflection for info actually in the corpus
  assert.match(prompt, /do not deflect|don't deflect/i);
});

test('buildPrompt is a pure function of its inputs', () => {
  const a = buildPrompt(corpus, 'same');
  const b = buildPrompt(corpus, 'same');
  assert.equal(a, b);
});
