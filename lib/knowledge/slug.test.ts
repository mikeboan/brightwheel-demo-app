import { test } from 'node:test';
import assert from 'node:assert/strict';
import { slugify } from './slug.ts';

test('lowercases and hyphenates words', () => {
  assert.equal(slugify('Hours of Operation'), 'hours-of-operation');
});

test('strips diacritics', () => {
  assert.equal(slugify('Niño Café'), 'nino-cafe');
});

test('trims leading and trailing separators', () => {
  assert.equal(slugify('  !!Late Pick-Up!!  '), 'late-pick-up');
});

test('collapses runs of non-alphanumerics to a single hyphen', () => {
  assert.equal(slugify('a   ---   b'), 'a-b');
});

test('falls back to "section" when nothing usable remains', () => {
  assert.equal(slugify('!!!'), 'section');
  assert.equal(slugify(''), 'section');
});
