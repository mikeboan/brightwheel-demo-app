import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  isHeading,
  segment,
  normalizeBody,
  detectTriggers,
  findContiguousTriggerRun,
  splitDirectoryFromSection,
  dedupeAdjacent,
  reassignIds,
  buildMarkdown,
  humanize,
  sourceSlugFromUrl,
  transformHandbook,
  type RawSection,
  type Section,
} from './transformHandbook.ts';

// --- isHeading ---

test('isHeading accepts an all-caps line', () => {
  assert.equal(isHeading('NUTRITION, HEALTH AND SAFETY'), true);
});

test('isHeading rejects lines containing digits', () => {
  assert.equal(isHeading('OPEN 7 DAYS'), false);
});

test('isHeading rejects too-short and too-long lines', () => {
  assert.equal(isHeading('OK'), false); // < 3 chars
  assert.equal(isHeading('A'.repeat(121)), false); // > 120 chars
});

test('isHeading rejects normal prose (lowercase)', () => {
  assert.equal(isHeading('Welcome to the center'), false);
});

test('isHeading rejects lines with lowercase letters via the all-caps gate', () => {
  // Any lowercase letter fails the ALLCAPS character class, so the line is not
  // a heading (the 0.85 ratio is the defensive backstop behind this gate).
  assert.equal(isHeading('HEALTHx CARE'), false);
});

test('isHeading accepts an all-caps line with allowed punctuation (100% ratio)', () => {
  // Punctuation is permitted; letters present are all uppercase -> ratio 1.0.
  assert.equal(isHeading("PARENTS' HANDBOOK & POLICIES"), true);
});

test('isHeading requires at least 3 letters', () => {
  assert.equal(isHeading('A.B'), false); // 2 letters after stripping
});

// --- normalizeBody ---

test('normalizeBody trims trailing spaces before newlines and collapses blank runs', () => {
  const out = normalizeBody(['line one   ', '', '', '', 'line two', '  ']);
  assert.equal(out, 'line one\n\nline two');
});

// --- segment ---

test('segment captures leading text as the Preamble and splits on headings', () => {
  const text = ['intro line', '', 'HOURS', 'we are open', 'NUTRITION', 'we feed kids'].join('\n');
  const { title, sections } = segment(text);
  assert.equal(title, 'HOURS'); // first heading
  assert.deepEqual(
    sections.map((s) => s.title),
    ['Preamble', 'HOURS', 'NUTRITION'],
  );
  assert.equal(sections[0].body, 'intro line');
  assert.equal(sections[1].body, 'we are open');
});

test('segment produces id-less sections (ids are assigned later)', () => {
  const { sections } = segment('HOURS\nbody');
  for (const s of sections) assert.equal('id' in s, false);
});

test('segment omits an empty preamble', () => {
  const { sections } = segment('HOURS\nbody');
  assert.deepEqual(
    sections.map((s) => s.title),
    ['HOURS'],
  );
});

// --- dedupeAdjacent ---

test('dedupeAdjacent merges adjacent same-title sections', () => {
  const input: RawSection[] = [
    { title: 'HOURS', body: 'a' },
    { title: 'HOURS', body: 'b' },
    { title: 'NUTRITION', body: 'c' },
  ];
  const out = dedupeAdjacent(input);
  assert.deepEqual(
    out.map((s) => s.title),
    ['HOURS', 'NUTRITION'],
  );
  assert.equal(out[0].body, 'a\n\nb');
});

test('dedupeAdjacent leaves non-adjacent duplicates alone', () => {
  const input: RawSection[] = [
    { title: 'A', body: '1' },
    { title: 'B', body: '2' },
    { title: 'A', body: '3' },
  ];
  assert.equal(dedupeAdjacent(input).length, 3);
});

// --- reassignIds ---

test('reassignIds slugifies titles', () => {
  const out = reassignIds([{ title: 'Hours of Operation', body: '' }]);
  assert.equal(out[0].id, 'hours-of-operation');
});

test('reassignIds adds numeric suffixes on collisions', () => {
  const out = reassignIds([
    { title: 'Hours', body: '' },
    { title: 'Hours', body: '' },
    { title: 'Hours', body: '' },
  ]);
  assert.deepEqual(
    out.map((s) => s.id),
    ['hours', 'hours-2', 'hours-3'],
  );
});

test('reassignIds pins Preamble to "preamble"', () => {
  const out = reassignIds([{ title: 'Preamble', body: '' }]);
  assert.equal(out[0].id, 'preamble');
});

// --- directory split ---

const NAME_ADDR = [
  'Alamosa Preschool',
  '6900 Gonzales Rd SW Albuquerque NM 87121',
  'Barelas Center',
  '1440 Iron SW Albuquerque NM 87102',
  'Carlos Rey Program',
  '1310 Delgado SW Albuquerque NM 87105',
];

test('detectTriggers finds the name -> "ST 12345" address pattern', () => {
  const triggers = detectTriggers(NAME_ADDR);
  assert.equal(triggers.length, 3);
  assert.deepEqual(
    triggers.map((t) => t.lineIdx),
    [0, 2, 4],
  );
  for (const t of triggers) assert.equal(t.titleLineCount, 1);
});

test('detectTriggers handles the "ends-with-and" two-line title variant', () => {
  const lines = [
    'Barelas/Zoo Preschool and',
    'Science Learning Center',
    '1440 Iron SW Albuquerque NM 87102',
  ];
  const triggers = detectTriggers(lines);
  assert.equal(triggers.length, 1);
  assert.equal(triggers[0].titleLineCount, 2);
});

test('findContiguousTriggerRun returns a run of >=3 triggers', () => {
  const run = findContiguousTriggerRun(NAME_ADDR);
  assert.ok(run);
  assert.equal(run!.length, 3);
});

test('findContiguousTriggerRun returns null for fewer than 3 triggers', () => {
  const twoOnly = NAME_ADDR.slice(0, 4); // only 2 name/address pairs
  assert.equal(findContiguousTriggerRun(twoOnly), null);
});

test('splitDirectoryFromSection splits a directory into per-center sections', () => {
  const section: RawSection = { title: 'Centers', body: ['Our locations:', ...NAME_ADDR].join('\n') };
  const out = splitDirectoryFromSection(section);
  // original section (pre-text) + 3 centers
  assert.equal(out.length, 4);
  assert.equal(out[0].title, 'Centers');
  assert.equal(out[0].body, 'Our locations:');
  assert.deepEqual(
    out.slice(1).map((s) => s.title),
    ['Alamosa Preschool', 'Barelas Center', 'Carlos Rey Program'],
  );
  assert.match(out[1].body, /87121/);
});

test('splitDirectoryFromSection leaves a section intact when <3 triggers', () => {
  const section: RawSection = {
    title: 'Two Only',
    body: NAME_ADDR.slice(0, 4).join('\n'),
  };
  const out = splitDirectoryFromSection(section);
  assert.equal(out.length, 1);
  assert.equal(out[0], section);
});

// --- buildMarkdown ---

test('buildMarkdown is deterministic given an injected now', () => {
  const sections: Section[] = [{ id: 'hours', title: 'Hours', body: 'Open 7-6.' }];
  const a = buildMarkdown('T', 'http://x/y.pdf', '2026-06-01T00:00:00.000Z', sections);
  const b = buildMarkdown('T', 'http://x/y.pdf', '2026-06-01T00:00:00.000Z', sections);
  assert.equal(a, b);
});

test('buildMarkdown emits the title, ingest comment, and ## / <!-- id --> structure', () => {
  const md = buildMarkdown(
    'FAMILY HANDBOOK',
    'http://x/y.pdf',
    '2026-06-01T00:00:00.000Z',
    [{ id: 'hours', title: 'Hours', body: 'Open 7-6.' }],
  );
  assert.match(md, /^# FAMILY HANDBOOK\n/);
  assert.match(md, /<!-- ingested from http:\/\/x\/y\.pdf on 2026-06-01T00:00:00\.000Z -->/);
  assert.match(md, /## Hours\n<!-- id: hours -->\n\nOpen 7-6\./);
});

test('buildMarkdown omits the body block for empty bodies', () => {
  const md = buildMarkdown('T', 'u', 'now', [{ id: 'x', title: 'X', body: '' }]);
  assert.equal(md, ['# T', '<!-- ingested from u on now -->', '', '## X', '<!-- id: x -->', ''].join('\n'));
});

// --- url helpers ---

test('humanize title-cases a slug', () => {
  assert.equal(humanize('hours-of-operation'), 'Hours Of Operation');
});

test('sourceSlugFromUrl slugifies the last path segment without extension', () => {
  assert.equal(
    sourceSlugFromUrl('https://www.cabq.gov/family/documents/2019-family-handbook-final.pdf'),
    '2019-family-handbook-final',
  );
});

// --- integration ---

test('transformHandbook produces well-formed markdown over a small fixture', () => {
  const raw = [
    'City of Example Handbook',
    '',
    'WELCOME',
    'We are glad you are here.',
    'OUR CENTERS',
    'Locations:',
    ...NAME_ADDR,
  ].join('\n');

  const { title, markdown, sectionCount } = transformHandbook(
    raw,
    'https://ex.org/docs/example-handbook.pdf',
    '2026-06-01T00:00:00.000Z',
  );

  assert.equal(title, 'WELCOME'); // first heading
  // Preamble + WELCOME + OUR CENTERS(pretext) + 3 centers
  assert.equal(sectionCount, 6);
  assert.match(markdown, /^# WELCOME\n/);
  assert.match(markdown, /## Preamble\n<!-- id: preamble -->/);
  assert.match(markdown, /## WELCOME\n<!-- id: welcome -->/);
  assert.match(markdown, /## Alamosa Preschool\n<!-- id: alamosa-preschool -->/);
  assert.match(markdown, /on 2026-06-01T00:00:00\.000Z -->/);
});
