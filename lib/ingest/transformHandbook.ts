import { slugify } from '../knowledge/slug.ts';

/**
 * Pure ingest pipeline: turns the raw extracted PDF text into the handbook
 * markdown. All effects (fetch, pdf extraction, file writes, logging) live in
 * `scripts/ingest-handbook.ts`; everything here is a pure function of its
 * inputs, including the injected `now` timestamp.
 */

/** A section before ids are assigned — `reassignIds` is the single id authority. */
export type RawSection = { title: string; body: string };

/** A section with its final, collision-resolved id. */
export type Section = { id: string; title: string; body: string };

const HEADING_ALLCAPS = /^[A-Z][A-Z \-&'/(),.:]{2,}$/;
const ADDRESS_LINE_RE = /\b[A-Z]{2}\s+\d{5}\b/;
const ENDS_WITH_AND_RE = /\band\s*$/i;
const PREAMBLE_TITLE = 'Preamble';

/**
 * Run the whole pure pipeline. Returns the detected title, the assembled
 * markdown, and the final section count. Deterministic given `now`.
 */
export function transformHandbook(
  rawText: string,
  sourceUrl: string,
  now: string,
): { title: string; markdown: string; sectionCount: number } {
  const { title: detectedTitle, sections: rawSections } = segment(rawText);
  const split = splitDirectories(rawSections);
  const deduped = dedupeAdjacent(split);
  const sections = reassignIds(deduped);
  const title = detectedTitle ?? humanize(sourceSlugFromUrl(sourceUrl));
  const markdown = buildMarkdown(title, sourceUrl, now, sections);
  return { title, markdown, sectionCount: sections.length };
}

// --- text classification ---

/**
 * A heading is a short, digit-free, mostly-uppercase line. The 0.85 ratio lets
 * the odd lowercase letter (e.g. an OCR slip) through while rejecting normal
 * prose.
 */
export function isHeading(line: string): boolean {
  const t = line.trim();
  if (t.length < 3 || t.length > 120) return false;
  if (/\d/.test(t)) return false;
  if (!HEADING_ALLCAPS.test(t)) return false;

  const letters = t.replace(/[^A-Za-z]/g, '');
  if (letters.length < 3) return false;
  const upper = letters.replace(/[^A-Z]/g, '');
  return upper.length / letters.length >= 0.85;
}

function isCenterNameLine(line: string): boolean {
  const t = line.trim();
  if (t.length < 3 || t.length > 120) return false;
  if (/\d/.test(t)) return false;
  if (isHeading(t)) return false;
  return /[A-Z]/.test(t) && /[a-z]/.test(t);
}

// --- segmentation ---

/**
 * Split raw text into sections on heading lines, capturing the leading text as
 * the Preamble. Produces id-less sections; the first heading is the document
 * title.
 */
export function segment(text: string): {
  title: string | null;
  sections: RawSection[];
} {
  const sections: RawSection[] = [];
  let currentTitle: string | null = null;
  let currentLines: string[] = [];
  let firstHeading: string | null = null;

  const flush = () => {
    const body = normalizeBody(currentLines);
    if (!body && currentTitle === null) return; // no empty preamble
    sections.push({ title: currentTitle ?? PREAMBLE_TITLE, body });
  };

  for (const line of text.split(/\r?\n/)) {
    if (isHeading(line)) {
      flush();
      currentTitle = line.trim();
      currentLines = [];
      if (firstHeading === null) firstHeading = currentTitle;
    } else {
      currentLines.push(line);
    }
  }
  flush();

  return { title: firstHeading, sections };
}

export function normalizeBody(lines: string[]): string {
  return lines
    .join('\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

// --- directory split ---
//
// Some sections are really a flat directory of centers, each shaped as a
// "<Center Name>" line followed by a "<street>, ST 12345" address line (with a
// two-line "... and / <Center Name continued> / <address>" variant). When at
// least three such entries appear contiguously, split them into one section per
// center.

type Trigger = { lineIdx: number; titleLineCount: number };

export function detectTriggers(bodyLines: string[]): Trigger[] {
  const triggers: Trigger[] = [];
  let i = 0;
  while (i < bodyLines.length) {
    if (!isCenterNameLine(bodyLines[i])) {
      i++;
      continue;
    }
    const next1 = bodyLines[i + 1] ?? '';
    const next2 = bodyLines[i + 2] ?? '';

    if (ADDRESS_LINE_RE.test(next1)) {
      triggers.push({ lineIdx: i, titleLineCount: 1 });
      i++;
      continue;
    }

    if (
      ENDS_WITH_AND_RE.test(bodyLines[i].trim()) &&
      isCenterNameLine(next1) &&
      ADDRESS_LINE_RE.test(next2)
    ) {
      triggers.push({ lineIdx: i, titleLineCount: 2 });
      i += 2;
      continue;
    }

    i++;
  }
  return triggers;
}

const MAX_TRIGGER_GAP = 15;

export function findContiguousTriggerRun(bodyLines: string[]): Trigger[] | null {
  const triggers = detectTriggers(bodyLines);
  if (triggers.length < 3) return null;

  let best: Trigger[] = [];
  let current: Trigger[] = [];
  const closeRun = () => {
    if (current.length > best.length) best = current;
  };

  for (const t of triggers) {
    const prev = current[current.length - 1];
    if (current.length === 0 || t.lineIdx - prev.lineIdx <= MAX_TRIGGER_GAP) {
      current.push(t);
    } else {
      closeRun();
      current = [t];
    }
  }
  closeRun();

  return best.length >= 3 ? best : null;
}

export function splitDirectoryFromSection(section: RawSection): RawSection[] {
  const bodyLines = section.body.split('\n');
  const run = findContiguousTriggerRun(bodyLines);
  if (!run) return [section];

  const firstIdx = run[0].lineIdx;
  const out: RawSection[] = [
    { title: section.title, body: bodyLines.slice(0, firstIdx).join('\n').trim() },
  ];

  for (let i = 0; i < run.length; i++) {
    const start = run[i].lineIdx;
    const titleEnd = start + run[i].titleLineCount;
    const end = i + 1 < run.length ? run[i + 1].lineIdx : bodyLines.length;
    const title = bodyLines
      .slice(start, titleEnd)
      .map((l) => l.trim())
      .filter(Boolean)
      .join(' ')
      .trim();
    const body = bodyLines.slice(titleEnd, end).join('\n').trim();
    out.push({ title, body });
  }

  return out;
}

export function splitDirectories(sections: RawSection[]): RawSection[] {
  return sections.flatMap(splitDirectoryFromSection);
}

// --- post-processing ---

export function dedupeAdjacent(sections: RawSection[]): RawSection[] {
  const out: RawSection[] = [];
  for (const s of sections) {
    const prev = out[out.length - 1];
    if (prev && prev.title === s.title) {
      prev.body = [prev.body, s.body].filter(Boolean).join('\n\n');
    } else {
      out.push({ ...s });
    }
  }
  return out;
}

/**
 * The single id authority: slugify each title (Preamble is pinned to
 * 'preamble') and disambiguate collisions with a numeric suffix (`-2`, `-3`).
 */
export function reassignIds(sections: RawSection[]): Section[] {
  const used = new Map<string, number>();
  return sections.map((s) => {
    const baseSlug = s.title === PREAMBLE_TITLE ? 'preamble' : slugify(s.title);
    const count = used.get(baseSlug) ?? 0;
    const id = count === 0 ? baseSlug : `${baseSlug}-${count + 1}`;
    used.set(baseSlug, count + 1);
    return { id, title: s.title, body: s.body };
  });
}

// --- rendering ---

export function buildMarkdown(
  title: string,
  url: string,
  now: string,
  sections: Section[],
): string {
  const parts: string[] = [
    `# ${title}`,
    `<!-- ingested from ${url} on ${now} -->`,
    '',
  ];
  for (const s of sections) {
    parts.push(`## ${s.title}`);
    parts.push(`<!-- id: ${s.id} -->`);
    parts.push('');
    if (s.body) {
      parts.push(s.body);
      parts.push('');
    }
  }
  return parts.join('\n');
}

// --- url helpers ---

export function humanize(slug: string): string {
  return slug
    .split('-')
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

export function sourceSlugFromUrl(url: string): string {
  const u = new URL(url);
  const last = u.pathname.split('/').filter(Boolean).pop() ?? 'handbook';
  const noExt = last.replace(/\.[a-z0-9]+$/i, '');
  return slugify(noExt) || 'handbook';
}
