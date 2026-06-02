import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildLabelPrompt,
  interpretLabel,
  interpretLabels,
  type LabelRequest,
  type RawLabel,
  type RawLabels,
} from './labelCluster.ts';

const req = (questions: string[], representative = questions[0]): LabelRequest => ({
  questions,
  representative,
});

// --- buildLabelPrompt (batched: many clusters in one prompt) ---

test('buildLabelPrompt includes every question of every cluster', () => {
  const prompt = buildLabelPrompt([
    req(['are you open on veterans day', 'open veterans day?']),
    req(['do you teach spanish']),
  ]);
  assert.match(prompt, /are you open on veterans day/);
  assert.match(prompt, /open veterans day\?/);
  assert.match(prompt, /do you teach spanish/);
});

test('buildLabelPrompt asks for a label and topic per group as a JSON array', () => {
  const prompt = buildLabelPrompt([req(['q'])]);
  assert.match(prompt, /label/i);
  assert.match(prompt, /topic/i);
  assert.match(prompt, /json/i);
  // a batched response: one entry per group, addressed as a list
  assert.match(prompt, /labels/i);
});

test('buildLabelPrompt separates the groups so they are not conflated', () => {
  const prompt = buildLabelPrompt([req(['a']), req(['b'])]);
  // two distinct group markers
  const groups = prompt.match(/group/gi) ?? [];
  assert.ok(groups.length >= 2, 'expected at least two group markers');
});

test('buildLabelPrompt is pure', () => {
  const clusters = [req(['a', 'b']), req(['c'])];
  assert.equal(buildLabelPrompt(clusters), buildLabelPrompt(clusters));
});

// --- interpretLabel (single, unchanged) ---

test('valid label and topic pass through trimmed', () => {
  const raw: RawLabel = { label: '  Veterans Day hours  ', topic: '  Holiday hours  ' };
  const result = interpretLabel(raw, 'are you open veterans day');
  assert.deepEqual(result, { label: 'Veterans Day hours', topic: 'Holiday hours' });
});

test('missing label falls back to the representative question', () => {
  const result = interpretLabel({ topic: 'Holiday hours' }, 'are you open veterans day');
  assert.equal(result.label, 'are you open veterans day');
  assert.equal(result.topic, 'Holiday hours');
});

test('missing topic falls back to the label', () => {
  const result = interpretLabel({ label: 'Veterans Day hours' }, 'rep');
  assert.equal(result.label, 'Veterans Day hours');
  assert.equal(result.topic, 'Veterans Day hours');
});

test('both missing falls back to the representative for both', () => {
  const result = interpretLabel({}, 'the representative question');
  assert.equal(result.label, 'the representative question');
  assert.equal(result.topic, 'the representative question');
});

test('blank (whitespace) fields are treated as missing', () => {
  const result = interpretLabel({ label: '   ', topic: '' }, 'rep q');
  assert.equal(result.label, 'rep q');
  assert.equal(result.topic, 'rep q');
});

// --- interpretLabels (batch: align by index, per-cluster fallback) ---

test('interpretLabels aligns labels to clusters by input order', () => {
  const clusters = [req(['snow'], 'snow rep'), req(['spanish'], 'spanish rep')];
  const raw: RawLabels = {
    labels: [
      { label: 'Snow days', topic: 'Closures' },
      { label: 'Spanish program', topic: 'Languages' },
    ],
  };
  assert.deepEqual(interpretLabels(raw, clusters), [
    { label: 'Snow days', topic: 'Closures' },
    { label: 'Spanish program', topic: 'Languages' },
  ]);
});

test('interpretLabels falls back to each cluster representative when an entry is missing', () => {
  const clusters = [req(['snow'], 'snow rep'), req(['spanish'], 'spanish rep')];
  // model returned only one entry for a two-cluster request
  const raw: RawLabels = { labels: [{ label: 'Snow days', topic: 'Closures' }] };
  const result = interpretLabels(raw, clusters);
  assert.deepEqual(result[0], { label: 'Snow days', topic: 'Closures' });
  assert.deepEqual(result[1], { label: 'spanish rep', topic: 'spanish rep' });
});

test('interpretLabels falls back per cluster when labels is absent entirely', () => {
  const clusters = [req(['a'], 'rep a'), req(['b'], 'rep b')];
  assert.deepEqual(interpretLabels({}, clusters), [
    { label: 'rep a', topic: 'rep a' },
    { label: 'rep b', topic: 'rep b' },
  ]);
});

test('interpretLabels returns an empty array for no clusters', () => {
  assert.deepEqual(interpretLabels({ labels: [] }, []), []);
});
