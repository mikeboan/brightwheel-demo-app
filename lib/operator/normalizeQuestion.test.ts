import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeQuestion } from './normalizeQuestion.ts';

test('lowercases the question', () => {
  assert.equal(normalizeQuestion('Are You Open'), 'are you open');
});

test('trims surrounding whitespace', () => {
  assert.equal(normalizeQuestion('   hello world   '), 'hello world');
});

test('collapses internal whitespace runs to a single space', () => {
  assert.equal(normalizeQuestion('hello    world\t\nthere'), 'hello world there');
});

test('strips trailing punctuation', () => {
  assert.equal(normalizeQuestion('are you open?'), 'are you open');
  assert.equal(normalizeQuestion('are you open!!!'), 'are you open');
});

test('strips surrounding punctuation', () => {
  assert.equal(normalizeQuestion('"are you open"'), 'are you open');
});

test('collapses two phrasings that differ only by case and punctuation', () => {
  const a = normalizeQuestion('Are you open on Veterans Day?');
  const b = normalizeQuestion('are you open on veterans day');
  assert.equal(a, b);
  assert.equal(a, 'are you open on veterans day');
});

test('keeps internal punctuation that is not surrounding', () => {
  assert.equal(normalizeQuestion("what's the drop-off time?"), "what's the drop-off time");
});

test('is idempotent', () => {
  const once = normalizeQuestion('Are you OPEN?!');
  assert.equal(normalizeQuestion(once), once);
});
