import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toOperatorData } from './operatorData.ts';

const gap = { id: 'g1', label: 'L', topic: 'T', representative: 'r', count: 1, phrasings: 1, members: ['r'], lastAskedAt: '2026-06-01T00:00:00.000Z', resolved: false };
const entry = { id: 'e1', title: 'E', body: 'b', source: 'handbook', updatedAt: '2026-06-01T00:00:00.000Z' };
const flag = { id: 'f1', question: 'q', answer: { status: 'unsure', reason: 'x' }, sources: [], flaggedAt: '2026-06-01T00:00:00.000Z', resolved: false };

test('passes through well-formed responses', () => {
  const data = toOperatorData({ gaps: [gap], degraded: true }, { entries: [entry] }, { feedback: [flag] });
  assert.deepEqual(data.gaps, [gap]);
  assert.equal(data.degraded, true);
  assert.deepEqual(data.entries, [entry]);
  assert.deepEqual(data.flagged, [flag]);
});

test('defaults every collection to [] when fields are missing', () => {
  const data = toOperatorData({}, {}, {});
  assert.deepEqual(data, { gaps: [], degraded: false, entries: [], flagged: [] });
});

test('survives null/garbage payloads without throwing', () => {
  const data = toOperatorData(null, undefined, 'oops');
  assert.deepEqual(data, { gaps: [], degraded: false, entries: [], flagged: [] });
});

test('coerces degraded to a real boolean', () => {
  assert.equal(toOperatorData({ degraded: 1 }, {}, {}).degraded, true);
  assert.equal(toOperatorData({ degraded: 0 }, {}, {}).degraded, false);
  assert.equal(toOperatorData({}, {}, {}).degraded, false);
});

test('ignores non-array collection fields', () => {
  const data = toOperatorData({ gaps: 'nope' }, { entries: 42 }, { feedback: {} });
  assert.deepEqual(data, { gaps: [], degraded: false, entries: [], flagged: [] });
});
