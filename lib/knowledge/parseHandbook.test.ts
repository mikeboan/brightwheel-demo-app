import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseHandbook } from './parseHandbook.ts';

const SEED_DATE = '2026-06-01T00:00:00.000Z';

const FIXTURE = `# FAMILY HANDBOOK
<!-- some preamble comment, not an entry -->

## Hours of Operation
<!-- id: hours -->

We are open 7am to 6pm.
Closed on holidays.

## Illness Policy
<!-- id: illness -->

Keep your child home with a fever over 100.4.
`;

test('parseHandbook extracts one entry per heading with id from the comment', () => {
  const entries = parseHandbook(FIXTURE, SEED_DATE);
  assert.equal(entries.length, 2);
  assert.deepEqual(
    entries.map((e) => e.id),
    ['hours', 'illness'],
  );
});

test('parseHandbook takes the title from the heading text', () => {
  const entries = parseHandbook(FIXTURE, SEED_DATE);
  assert.equal(entries[0].title, 'Hours of Operation');
  assert.equal(entries[1].title, 'Illness Policy');
});

test('parseHandbook captures the body up to the next heading', () => {
  const entries = parseHandbook(FIXTURE, SEED_DATE);
  assert.equal(entries[0].body, 'We are open 7am to 6pm.\nClosed on holidays.');
  assert.equal(entries[1].body, 'Keep your child home with a fever over 100.4.');
});

test('parseHandbook stamps every entry as a handbook source with the injected date', () => {
  const entries = parseHandbook(FIXTURE, SEED_DATE);
  for (const entry of entries) {
    assert.equal(entry.source, 'handbook');
    assert.equal(entry.updatedAt, SEED_DATE);
  }
});

test('parseHandbook skips headings that have no id comment', () => {
  const markdown = `## No Id Here\n\nbody text\n\n## Real\n<!-- id: real -->\n\nreal body`;
  const entries = parseHandbook(markdown, SEED_DATE);
  assert.deepEqual(
    entries.map((e) => e.id),
    ['real'],
  );
});
