import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDraftPrompt,
  interpretDraft,
  draftEntry,
} from './draftEntry.ts';
import type { DraftLlm, RawDraft } from './draftEntry.ts';
import type { KnowledgeEntry } from '../knowledge/types.ts';

const SEED_DATE = '2026-06-01T00:00:00.000Z';

const corpus: KnowledgeEntry[] = [
  {
    id: 'hours',
    title: 'Hours of Operation',
    body: 'Open 7am to 6pm.',
    source: 'handbook',
    updatedAt: SEED_DATE,
  },
];

// --- buildDraftPrompt ---

test('buildDraftPrompt contains the question', () => {
  const prompt = buildDraftPrompt('Are you open on Veterans Day?', corpus);
  assert.match(prompt, /Are you open on Veterans Day\?/);
});

test('buildDraftPrompt includes existing corpus titles for tone grounding', () => {
  const prompt = buildDraftPrompt('q', corpus);
  assert.match(prompt, /Hours of Operation/);
});

test('buildDraftPrompt is pure', () => {
  assert.equal(buildDraftPrompt('q', corpus), buildDraftPrompt('q', corpus));
});

// --- interpretDraft ---

test('a valid title and body become a drafted operator entry', () => {
  const raw: RawDraft = {
    title: 'Veterans Day Closure',
    body: 'We are closed on Veterans Day.',
  };
  const result = interpretDraft(raw, SEED_DATE);
  assert.equal(result.status, 'drafted');
  if (result.status === 'drafted') {
    assert.equal(result.entry.title, 'Veterans Day Closure');
    assert.equal(result.entry.body, 'We are closed on Veterans Day.');
    assert.equal(result.entry.source, 'operator');
    assert.equal(result.entry.updatedAt, SEED_DATE);
    assert.equal(result.entry.id, 'veterans-day-closure'); // slug of title
  }
});

test('an empty body becomes needs_input', () => {
  const result = interpretDraft({ title: 'X', body: '   ' }, SEED_DATE);
  assert.equal(result.status, 'needs_input');
});

test('a missing title becomes needs_input', () => {
  const result = interpretDraft({ body: 'some body' }, SEED_DATE);
  assert.equal(result.status, 'needs_input');
});

test('a fully empty draft becomes needs_input', () => {
  const result = interpretDraft({}, SEED_DATE);
  assert.equal(result.status, 'needs_input');
});

// --- draftEntry orchestration ---

function fakeDraftLlm(raw: RawDraft): DraftLlm & { lastPrompt: string | null } {
  const recorder = {
    lastPrompt: null as string | null,
    async generateDraft(prompt: string): Promise<RawDraft> {
      recorder.lastPrompt = prompt;
      return raw;
    },
  };
  return recorder;
}

test('draftEntry returns a drafted entry from a valid raw draft', async () => {
  const llm = fakeDraftLlm({ title: 'Snow Days', body: 'We close for snow.' });
  const result = await draftEntry({ llm })('Do you close for snow?', corpus, SEED_DATE);
  assert.equal(result.status, 'drafted');
  if (result.status === 'drafted') assert.equal(result.entry.id, 'snow-days');
});

test('draftEntry returns needs_input from an empty raw draft', async () => {
  const llm = fakeDraftLlm({});
  const result = await draftEntry({ llm })('obscure question', corpus, SEED_DATE);
  assert.equal(result.status, 'needs_input');
});

test('draftEntry builds the prompt from the question', async () => {
  const llm = fakeDraftLlm({ title: 't', body: 'b' });
  await draftEntry({ llm })('a unique question phrase', corpus, SEED_DATE);
  assert.match(llm.lastPrompt ?? '', /a unique question phrase/);
});
