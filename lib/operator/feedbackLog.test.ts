import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createInMemoryFeedbackLog } from './feedbackLog.ts';
import type { AnswerFeedback } from './feedbackLog.ts';

const flagged = (id: string, comment?: string): AnswerFeedback => ({
  id,
  question: 'What time is pickup?',
  answer: { status: 'answered', answer: 'Pickup is at 6pm.', citations: ['hours'] },
  sources: [{ id: 'hours', title: 'Hours', excerpt: 'Open 7-6.' }],
  ...(comment ? { comment } : {}),
  flaggedAt: '2026-06-01T00:00:00.000Z',
});

test('all() starts empty with no seed', () => {
  const log = createInMemoryFeedbackLog();
  assert.deepEqual(log.all(), []);
});

test('all() returns the seed entries', () => {
  const log = createInMemoryFeedbackLog([flagged('a'), flagged('b')]);
  assert.deepEqual(
    log.all().map((f) => f.id),
    ['a', 'b'],
  );
});

test('record() appends in order', () => {
  const log = createInMemoryFeedbackLog();
  log.record(flagged('first'));
  log.record(flagged('second'));
  assert.deepEqual(
    log.all().map((f) => f.id),
    ['first', 'second'],
  );
});

test('record() is append-only — re-flagging the same id keeps both events', () => {
  const log = createInMemoryFeedbackLog();
  log.record(flagged('x'));
  log.record(flagged('x', 'now with a comment'));
  assert.equal(log.all().length, 2);
});

test('all() returns a snapshot that cannot mutate internal state', () => {
  const log = createInMemoryFeedbackLog([flagged('a')]);
  log.all().push(flagged('hacker'));
  assert.equal(log.all().length, 1);
});

test('the seed array is not mutated by record', () => {
  const seed = [flagged('a')];
  const log = createInMemoryFeedbackLog(seed);
  log.record(flagged('b'));
  assert.equal(seed.length, 1);
});
