import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { extractText } from 'unpdf';
import {
  transformHandbook,
  sourceSlugFromUrl,
} from '../lib/ingest/transformHandbook.ts';

/**
 * Thin IO shell around the pure ingest pipeline (lib/ingest/transformHandbook):
 * parse/validate argv, fetch the PDF, extract its text, persist the raw text,
 * transform to markdown, and write data/handbook.md. All parsing logic lives in
 * the pure module; this file only performs effects.
 */

async function ensureDir(filePath: string): Promise<void> {
  await mkdir(dirname(filePath), { recursive: true });
}

function parseUrl(): string {
  const url = process.argv[2];
  if (!url) {
    console.error('Usage: npm run ingest:handbook -- <url>');
    process.exit(1);
  }
  try {
    new URL(url);
  } catch {
    console.error(`Invalid URL: ${url}`);
    process.exit(1);
  }
  return url;
}

async function extractPdfText(url: string): Promise<{ pages: number; text: string }> {
  const res = await fetch(url);
  if (!res.ok) {
    console.error(`Failed to fetch ${url}: ${res.status} ${res.statusText}`);
    process.exit(1);
  }
  const buf = new Uint8Array(await res.arrayBuffer());
  const { totalPages, text } = await extractText(buf);
  const joined = Array.isArray(text) ? text.join('\n\n') : String(text);
  return { pages: totalPages, text: joined };
}

async function main(): Promise<void> {
  const url = parseUrl();
  const { pages, text } = await extractPdfText(url);

  const root = process.cwd();
  const rawPath = join(root, 'data', 'raw', `${sourceSlugFromUrl(url)}.txt`);
  const mdPath = join(root, 'data', 'handbook.md');

  await ensureDir(rawPath);
  await writeFile(rawPath, text, 'utf8');

  const { markdown, sectionCount } = transformHandbook(
    text,
    url,
    new Date().toISOString(),
  );

  await ensureDir(mdPath);
  await writeFile(mdPath, markdown, 'utf8');

  console.log(`Source URL:    ${url}`);
  console.log(`Pages:         ${pages}`);
  console.log(`Sections:      ${sectionCount}`);
  console.log(`Raw text:      ${rawPath}`);
  console.log(`Markdown:      ${mdPath}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
