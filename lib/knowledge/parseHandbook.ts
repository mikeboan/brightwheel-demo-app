import type { KnowledgeEntry } from './types.ts';

const HEADING = /^##\s+(.+?)\s*$/;
const ID_COMMENT = /^<!--\s*id:\s*(\S+)\s*-->$/;

type Section = { title: string; lines: string[] };

/**
 * Parse the family handbook markdown into knowledge entries.
 *
 * Structure expected per entry: a `## <Title>` heading, immediately followed
 * by an `<!-- id: <slug> -->` HTML comment, then free body text until the next
 * heading. Headings without an id comment are skipped (e.g. the top-level
 * document title). `updatedAt` is injected so this stays a pure function.
 */
export function parseHandbook(
  markdown: string,
  updatedAt: string,
): KnowledgeEntry[] {
  return splitIntoSections(markdown)
    .map((section) => toEntry(section, updatedAt))
    .filter((entry): entry is KnowledgeEntry => entry !== null);
}

function splitIntoSections(markdown: string): Section[] {
  const sections: Section[] = [];
  let current: Section | null = null;

  for (const line of markdown.split('\n')) {
    const heading = line.match(HEADING);
    if (heading) {
      current = { title: heading[1], lines: [] };
      sections.push(current);
    } else if (current) {
      current.lines.push(line);
    }
  }

  return sections;
}

function toEntry(section: Section, updatedAt: string): KnowledgeEntry | null {
  const id = extractId(section.lines);
  if (id === null) return null;

  return {
    id,
    title: section.title,
    body: extractBody(section.lines),
    source: 'handbook',
    updatedAt,
  };
}

function extractId(lines: string[]): string | null {
  for (const line of lines) {
    const match = line.trim().match(ID_COMMENT);
    if (match) return match[1];
    if (line.trim() !== '') return null; // id comment must lead the body
  }
  return null;
}

function extractBody(lines: string[]): string {
  const body = lines
    .filter((line) => !ID_COMMENT.test(line.trim()))
    .join('\n')
    .trim();
  return body;
}
