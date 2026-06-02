import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createInMemoryQuestionLog } from './questionLog.ts';
import type { AskedQuestion } from './questionLog.ts';

const asked = (
  question: string,
  status: AskedQuestion['status'] = 'unsure',
): AskedQuestion => ({
  question,
  status,
  askedAt: '2026-06-01T00:00:00.000Z',
});

test('all() starts empty with no seed', () => {
  const log = createInMemoryQuestionLog();
  assert.deepEqual(log.all(), []);
});

test('all() returns the seed entries', () => {
  const log = createInMemoryQuestionLog([asked('a'), asked('b')]);
  assert.deepEqual(
    log.all().map((q) => q.question),
    ['a', 'b'],
  );
});

test('record() appends in order', () => {
  const log = createInMemoryQuestionLog();
  log.record(asked('first'));
  log.record(asked('second'));
  assert.deepEqual(
    log.all().map((q) => q.question),
    ['first', 'second'],
  );
});

test('all() returns a snapshot that cannot mutate internal state', () => {
  const log = createInMemoryQuestionLog([asked('a')]);
  log.all().push(asked('hacker'));
  assert.equal(log.all().length, 1);
});

test('the seed array is not mutated by record', () => {
  const seed = [asked('a')];
  const log = createInMemoryQuestionLog(seed);
  log.record(asked('b'));
  assert.equal(seed.length, 1);
});
