import { test } from 'node:test';
import assert from 'node:assert/strict';
import { answerQuestion } from './answerQuestion.ts';
import type { LlmClient, RawAnswer } from './types.ts';
import { createInMemoryRepository } from '../knowledge/inMemoryRepository.ts';
import type { KnowledgeEntry } from '../knowledge/types.ts';

const seed: KnowledgeEntry[] = [
  {
    id: 'hours',
    title: 'Hours',
    body: 'Open 7-6.',
    source: 'handbook',
    updatedAt: '2026-06-01T00:00:00.000Z',
  },
];

/** A canned LLM that records the prompt it saw and returns a fixed RawAnswer. */
function fakeLlm(raw: RawAnswer): LlmClient & { lastPrompt: string | null } {
  const recorder = {
    lastPrompt: null as string | null,
    async generateAnswer(prompt: string): Promise<RawAnswer> {
      recorder.lastPrompt = prompt;
      return raw;
    },
  };
  return recorder;
}

const repo = () => createInMemoryRepository(seed);

test('a grounded raw answer becomes Answered', async () => {
  const llm = fakeLlm({ status: 'answered', answer: 'Open 7 to 6.', citations: ['hours'] });
  const result = await answerQuestion({ llm, repo: repo() })('When are you open?');
  assert.equal(result.status, 'answered');
  if (result.status === 'answered') assert.deepEqual(result.citations, ['hours']);
});

test('a hallucinated citation becomes Unsure', async () => {
  const llm = fakeLlm({ status: 'answered', answer: 'x', citations: ['nope'] });
  const result = await answerQuestion({ llm, repo: repo() })('q');
  assert.equal(result.status, 'unsure');
});

test('a sensitive raw answer becomes Escalate', async () => {
  const llm = fakeLlm({ status: 'unsure', sensitive: true, category: 'health' });
  const result = await answerQuestion({ llm, repo: repo() })('My child has a fever');
  assert.equal(result.status, 'escalate');
  if (result.status === 'escalate') assert.equal(result.category, 'health');
});

test('an unsure raw answer becomes Unsure', async () => {
  const llm = fakeLlm({ status: 'unsure', reason: 'not covered' });
  const result = await answerQuestion({ llm, repo: repo() })('q');
  assert.equal(result.status, 'unsure');
});

test('the prompt is built from the repository corpus and the question', async () => {
  const llm = fakeLlm({ status: 'unsure' });
  await answerQuestion({ llm, repo: repo() })('When are you open?');
  assert.match(llm.lastPrompt ?? '', /hours/);
  assert.match(llm.lastPrompt ?? '', /When are you open\?/);
});
