import { test } from 'node:test';
import assert from 'node:assert/strict';
import { interpret } from './interpret.ts';
import type { RawAnswer } from './types.ts';
import type { KnowledgeEntry } from '../knowledge/types.ts';

const corpus: KnowledgeEntry[] = [
  {
    id: 'hours',
    title: 'Hours',
    body: 'Open 7-6.',
    source: 'handbook',
    updatedAt: '2026-06-01T00:00:00.000Z',
  },
  {
    id: 'illness',
    title: 'Illness',
    body: 'Fever rules.',
    source: 'handbook',
    updatedAt: '2026-06-01T00:00:00.000Z',
  },
];

test('grounded answer with a real citation -> Answered', () => {
  const raw: RawAnswer = {
    status: 'answered',
    answer: 'We are open 7am to 6pm.',
    citations: ['hours'],
  };
  const result = interpret(raw, corpus);
  assert.equal(result.status, 'answered');
  if (result.status === 'answered') {
    assert.equal(result.answer, 'We are open 7am to 6pm.');
    assert.deepEqual(result.citations, ['hours']);
  }
});

test('answered with a hallucinated citation -> Unsure', () => {
  const raw: RawAnswer = {
    status: 'answered',
    answer: 'made up',
    citations: ['does-not-exist'],
  };
  const result = interpret(raw, corpus);
  assert.equal(result.status, 'unsure');
  if (result.status === 'unsure') assert.match(result.reason, /grounding|citation/i);
});

test('answered with empty citations -> Unsure', () => {
  const raw: RawAnswer = { status: 'answered', answer: 'no source', citations: [] };
  const result = interpret(raw, corpus);
  assert.equal(result.status, 'unsure');
});

test('answered with missing citations field -> Unsure', () => {
  const raw: RawAnswer = { status: 'answered', answer: 'no source' };
  const result = interpret(raw, corpus);
  assert.equal(result.status, 'unsure');
});

test('answered with a mix of real and fake citations keeps only the real ones', () => {
  const raw: RawAnswer = {
    status: 'answered',
    answer: 'partly grounded',
    citations: ['hours', 'ghost', 'illness'],
  };
  const result = interpret(raw, corpus);
  assert.equal(result.status, 'answered');
  if (result.status === 'answered') assert.deepEqual(result.citations, ['hours', 'illness']);
});

test('sensitive:true -> Escalate with the given category', () => {
  const raw: RawAnswer = { status: 'unsure', sensitive: true, category: 'medication' };
  const result = interpret(raw, corpus);
  assert.equal(result.status, 'escalate');
  if (result.status === 'escalate') assert.equal(result.category, 'medication');
});

test('sensitive:true with no category defaults to "other"', () => {
  const raw: RawAnswer = { status: 'answered', sensitive: true };
  const result = interpret(raw, corpus);
  assert.equal(result.status, 'escalate');
  if (result.status === 'escalate') assert.equal(result.category, 'other');
});

test('sensitive:true with an unrecognized category defaults to "other"', () => {
  const raw: RawAnswer = { status: 'answered', sensitive: true, category: 'banana' };
  const result = interpret(raw, corpus);
  assert.equal(result.status, 'escalate');
  if (result.status === 'escalate') assert.equal(result.category, 'other');
});

test('sensitive escalation carries through a valid answer and citations', () => {
  const raw: RawAnswer = {
    status: 'answered',
    answer: 'You can give meds with a signed form.',
    citations: ['illness', 'ghost'],
    sensitive: true,
    category: 'medication',
  };
  const result = interpret(raw, corpus);
  assert.equal(result.status, 'escalate');
  if (result.status === 'escalate') {
    assert.equal(result.answer, 'You can give meds with a signed form.');
    assert.deepEqual(result.citations, ['illness']); // filtered to valid ids
  }
});

test('sensitive escalation with no answer omits answer/citations', () => {
  const raw: RawAnswer = { status: 'unsure', sensitive: true, category: 'health' };
  const result = interpret(raw, corpus);
  assert.equal(result.status, 'escalate');
  if (result.status === 'escalate') {
    assert.equal(result.answer, undefined);
    assert.equal(result.citations, undefined);
  }
});

test('sensitive takes precedence even over a hallucinated answer', () => {
  const raw: RawAnswer = {
    status: 'answered',
    answer: 'x',
    citations: ['ghost'],
    sensitive: true,
    category: 'injury',
  };
  const result = interpret(raw, corpus);
  assert.equal(result.status, 'escalate');
  if (result.status === 'escalate') {
    assert.equal(result.category, 'injury');
    assert.equal(result.citations, undefined); // no valid citations remain
  }
});

test('explicit unsure status -> Unsure', () => {
  const raw: RawAnswer = { status: 'unsure', reason: 'not in handbook' };
  const result = interpret(raw, corpus);
  assert.equal(result.status, 'unsure');
  if (result.status === 'unsure') assert.equal(result.reason, 'not in handbook');
});

test('unknown/garbage status with no sensitivity -> Unsure', () => {
  const raw: RawAnswer = { status: 'maybe' };
  const result = interpret(raw, corpus);
  assert.equal(result.status, 'unsure');
});

test('answered with no answer text but valid citation -> Unsure', () => {
  const raw: RawAnswer = { status: 'answered', citations: ['hours'] };
  const result = interpret(raw, corpus);
  assert.equal(result.status, 'unsure');
});

// --- clarify ---

test('valid clarify with prompt and options -> Clarify', () => {
  const raw: RawAnswer = {
    status: 'clarify',
    clarifyPrompt: 'Which location?',
    options: [
      { label: 'Alamosa', query: 'What are the hours at Alamosa Preschool?' },
      { label: 'Emerson', query: 'What are the hours at Emerson Preschool?' },
    ],
  };
  const result = interpret(raw, corpus);
  assert.equal(result.status, 'clarify');
  if (result.status === 'clarify') {
    assert.equal(result.clarifyPrompt, 'Which location?');
    assert.equal(result.options.length, 2);
    assert.equal(result.options[0].label, 'Alamosa');
    assert.equal(result.options[0].query, 'What are the hours at Alamosa Preschool?');
  }
});

test('clarify with no valid options -> Unsure', () => {
  const raw: RawAnswer = {
    status: 'clarify',
    clarifyPrompt: 'Which location?',
    options: [],
  };
  const result = interpret(raw, corpus);
  assert.equal(result.status, 'unsure');
});

test('clarify with missing options field -> Unsure', () => {
  const raw: RawAnswer = { status: 'clarify', clarifyPrompt: 'Which location?' };
  const result = interpret(raw, corpus);
  assert.equal(result.status, 'unsure');
});

test('clarify with a blank clarifyPrompt -> Unsure', () => {
  const raw: RawAnswer = {
    status: 'clarify',
    clarifyPrompt: '   ',
    options: [{ label: 'Alamosa', query: 'hours at alamosa' }],
  };
  const result = interpret(raw, corpus);
  assert.equal(result.status, 'unsure');
});

test('clarify filters out options missing a query or label', () => {
  const raw: RawAnswer = {
    status: 'clarify',
    clarifyPrompt: 'Which location?',
    options: [
      { label: 'Alamosa', query: 'hours at alamosa' },
      { label: 'No query' }, // missing query -> dropped
      { query: 'no label' }, // missing label -> dropped
      { label: '  ', query: 'blank label' }, // blank label -> dropped
    ],
  };
  const result = interpret(raw, corpus);
  assert.equal(result.status, 'clarify');
  if (result.status === 'clarify') {
    assert.equal(result.options.length, 1);
    assert.equal(result.options[0].label, 'Alamosa');
  }
});

test('clarify trims option label and query', () => {
  const raw: RawAnswer = {
    status: 'clarify',
    clarifyPrompt: 'Which location?',
    options: [{ label: '  Alamosa  ', query: '  hours at alamosa  ' }],
  };
  const result = interpret(raw, corpus);
  assert.equal(result.status, 'clarify');
  if (result.status === 'clarify') {
    assert.equal(result.options[0].label, 'Alamosa');
    assert.equal(result.options[0].query, 'hours at alamosa');
  }
});

test('sensitive wins over clarify -> Escalate', () => {
  const raw: RawAnswer = {
    status: 'clarify',
    sensitive: true,
    category: 'health',
    clarifyPrompt: 'Which location?',
    options: [{ label: 'Alamosa', query: 'hours at alamosa' }],
  };
  const result = interpret(raw, corpus);
  assert.equal(result.status, 'escalate');
  if (result.status === 'escalate') assert.equal(result.category, 'health');
});
