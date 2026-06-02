import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cosineSimilarity } from './cosineSimilarity.ts';

const close = (a: number, b: number, eps = 1e-9) => Math.abs(a - b) <= eps;

test('identical vectors have similarity 1', () => {
  assert.ok(close(cosineSimilarity([1, 2, 3], [1, 2, 3]), 1));
});

test('parallel vectors (scaled) have similarity 1', () => {
  assert.ok(close(cosineSimilarity([1, 0, 0], [5, 0, 0]), 1));
});

test('orthogonal vectors have similarity 0', () => {
  assert.ok(close(cosineSimilarity([1, 0], [0, 1]), 0));
});

test('opposite vectors have similarity -1', () => {
  assert.ok(close(cosineSimilarity([1, 2], [-1, -2]), -1));
});

test('throws on length mismatch', () => {
  assert.throws(() => cosineSimilarity([1, 2], [1, 2, 3]), /length/i);
});

test('zero vector yields 0 (no division by zero)', () => {
  assert.equal(cosineSimilarity([0, 0], [1, 1]), 0);
});
