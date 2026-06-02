import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  clusterQuestions,
  DEFAULT_CLUSTER_THRESHOLD,
  type ClusterInput,
} from './clusterQuestions.ts';

const item = (
  key: string,
  question: string,
  embedding: number[],
  count = 1,
  lastAskedAt = '2026-06-01T00:00:00.000Z',
): ClusterInput => ({ key, question, embedding, count, lastAskedAt });

test('paraphrases (near-parallel vectors) merge into one cluster', () => {
  const items = [
    item('a', 'are you open veterans day', [1, 0, 0]),
    item('b', 'open on veterans day?', [0.99, 0.01, 0]),
  ];
  const clusters = clusterQuestions(items);
  assert.equal(clusters.length, 1);
  assert.equal(clusters[0].members.length, 2);
});

test('unrelated questions (orthogonal vectors) stay separate', () => {
  const items = [
    item('a', 'veterans day hours', [1, 0, 0]),
    item('b', 'do you have a webcam', [0, 1, 0]),
  ];
  const clusters = clusterQuestions(items);
  assert.equal(clusters.length, 2);
});

test('threshold boundary: just-below similarity does not merge', () => {
  // two unit vectors with cosine exactly 0.5 (60 degrees), below 0.82 default
  const items = [
    item('a', 'q1', [1, 0]),
    item('b', 'q2', [0.5, Math.sqrt(3) / 2]),
  ];
  const clusters = clusterQuestions(items);
  assert.equal(clusters.length, 2);
});

test('custom threshold can force or prevent merging', () => {
  const items = [
    item('a', 'q1', [1, 0]),
    item('b', 'q2', [0.5, Math.sqrt(3) / 2]), // cosine 0.5
  ];
  assert.equal(clusterQuestions(items, 0.4).length, 1); // 0.5 >= 0.4 -> merge
  assert.equal(clusterQuestions(items, 0.6).length, 2); // 0.5 < 0.6 -> split
});

test('representative is the highest-count member', () => {
  const items = [
    item('a', 'low count phrasing', [1, 0, 0], 1),
    item('b', 'POPULAR phrasing', [0.99, 0.01, 0], 5),
  ];
  const clusters = clusterQuestions(items);
  assert.equal(clusters.length, 1);
  assert.equal(clusters[0].representative, 'POPULAR phrasing');
});

test('count is the sum and lastAskedAt is the max across members', () => {
  const items = [
    item('a', 'q1', [1, 0, 0], 2, '2026-06-01T00:00:00.000Z'),
    item('b', 'q2', [0.99, 0, 0], 3, '2026-06-05T00:00:00.000Z'),
  ];
  const clusters = clusterQuestions(items);
  assert.equal(clusters[0].count, 5);
  assert.equal(clusters[0].lastAskedAt, '2026-06-05T00:00:00.000Z');
});

test('cluster id is stable regardless of member order', () => {
  const a = item('alpha', 'q1', [1, 0, 0]);
  const b = item('beta', 'q2', [0.99, 0.01, 0]);
  const id1 = clusterQuestions([a, b])[0].id;
  const id2 = clusterQuestions([b, a])[0].id;
  assert.equal(id1, id2);
});

test('different clusters have different ids', () => {
  const clusters = clusterQuestions([
    item('a', 'q1', [1, 0, 0]),
    item('b', 'q2', [0, 1, 0]),
  ]);
  assert.notEqual(clusters[0].id, clusters[1].id);
});

test('empty input yields no clusters', () => {
  assert.deepEqual(clusterQuestions([]), []);
});

test('default threshold is a sensible high value', () => {
  assert.ok(DEFAULT_CLUSTER_THRESHOLD > 0.5 && DEFAULT_CLUSTER_THRESHOLD < 1);
});
