import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGeminiClient, createGeminiDraftClient } from './gemini.ts';

// Construction-only smoke checks. Construction is side-effect-free and never
// hits the network: the model and the api-key check are deferred to first use,
// so importing this module (and the store that wires it) needs no key at
// build/import time. The adapter's network behavior is verified manually at
// integration time via `npm run eval`.

test('createGeminiClient construction is side-effect-free without an api key', () => {
  const previous = process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY;
  try {
    assert.doesNotThrow(() => createGeminiClient());
  } finally {
    if (previous !== undefined) process.env.GEMINI_API_KEY = previous;
  }
});

test('createGeminiClient defers the api-key error to the first call', async () => {
  const previous = process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY;
  try {
    const client = createGeminiClient();
    await assert.rejects(() => client.generateAnswer('hi'), /GEMINI_API_KEY/);
  } finally {
    if (previous !== undefined) process.env.GEMINI_API_KEY = previous;
  }
});

test('createGeminiClient builds an LlmClient when given an api key', () => {
  const client = createGeminiClient({ apiKey: 'test-key-not-used' });
  assert.equal(typeof client.generateAnswer, 'function');
});

test('createGeminiDraftClient construction is side-effect-free without an api key', () => {
  const previous = process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY;
  try {
    assert.doesNotThrow(() => createGeminiDraftClient());
  } finally {
    if (previous !== undefined) process.env.GEMINI_API_KEY = previous;
  }
});

test('createGeminiDraftClient defers the api-key error to the first call', async () => {
  const previous = process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY;
  try {
    const client = createGeminiDraftClient();
    await assert.rejects(() => client.generateDraft('hi'), /GEMINI_API_KEY/);
  } finally {
    if (previous !== undefined) process.env.GEMINI_API_KEY = previous;
  }
});

test('createGeminiDraftClient builds a DraftLlm when given an api key', () => {
  const client = createGeminiDraftClient({ apiKey: 'test-key-not-used' });
  assert.equal(typeof client.generateDraft, 'function');
});
