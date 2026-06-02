import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createInMemoryRepository } from './inMemoryRepository.ts';
import type { KnowledgeEntry } from './types.ts';

const entry = (id: string, body = 'body'): KnowledgeEntry => ({
  id,
  title: id,
  body,
  source: 'operator',
  updatedAt: '2026-06-01T00:00:00.000Z',
});

test('all() returns the seed entries', () => {
  const repo = createInMemoryRepository([entry('a'), entry('b')]);
  assert.deepEqual(
    repo.all().map((e) => e.id),
    ['a', 'b'],
  );
});

test('upsert() adds a new entry', () => {
  const repo = createInMemoryRepository([entry('a')]);
  repo.upsert(entry('b'));
  assert.deepEqual(
    repo.all().map((e) => e.id),
    ['a', 'b'],
  );
});

test('upsert() replaces an existing entry by id in place', () => {
  const repo = createInMemoryRepository([entry('a', 'old'), entry('b')]);
  repo.upsert(entry('a', 'new'));
  const a = repo.all().find((e) => e.id === 'a');
  assert.equal(a?.body, 'new');
  assert.equal(repo.all().length, 2);
  assert.equal(repo.all()[0].id, 'a'); // order preserved
});

test('remove() drops the entry with the given id', () => {
  const repo = createInMemoryRepository([entry('a'), entry('b')]);
  repo.remove('a');
  assert.deepEqual(
    repo.all().map((e) => e.id),
    ['b'],
  );
});

test('remove() of an unknown id is a no-op', () => {
  const repo = createInMemoryRepository([entry('a')]);
  repo.remove('zzz');
  assert.deepEqual(
    repo.all().map((e) => e.id),
    ['a'],
  );
});

test('all() returns a snapshot that cannot mutate internal state', () => {
  const repo = createInMemoryRepository([entry('a')]);
  repo.all().push(entry('hacker'));
  assert.deepEqual(
    repo.all().map((e) => e.id),
    ['a'],
  );
});

test('the seed array is not mutated by upsert', () => {
  const seed = [entry('a')];
  const repo = createInMemoryRepository(seed);
  repo.upsert(entry('b'));
  assert.equal(seed.length, 1);
});
