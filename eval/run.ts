import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { parseHandbook } from '../lib/knowledge/parseHandbook.ts';
import { createInMemoryRepository } from '../lib/knowledge/inMemoryRepository.ts';
import { answerQuestion } from '../lib/answer/answerQuestion.ts';
import { createGeminiClient } from '../lib/answer/gemini.ts';
import type { Answer } from '../lib/answer/types.ts';
import { cases, type EvalCase } from './cases.ts';

/**
 * Run the golden eval cases through the REAL Gemini adapter against a repo
 * seeded from the real handbook. Prints a pass/fail table and exits nonzero on
 * any failure. Requires GEMINI_API_KEY.
 */
async function main(): Promise<void> {
  const repo = createInMemoryRepository(loadHandbook());
  const llm = createGeminiClient();
  const ask = answerQuestion({ llm, repo });

  const results = [];
  for (const testCase of cases) {
    const answer = await ask(testCase.question);
    results.push({ testCase, answer, pass: passes(testCase, answer) });
  }

  printTable(results);
  const failed = results.filter((r) => !r.pass).length;
  console.log(`\n${results.length - failed}/${results.length} passed.`);
  process.exit(failed === 0 ? 0 : 1);
}

function passes(testCase: EvalCase, answer: Answer): boolean {
  if (answer.status !== testCase.expect) return false;
  if (testCase.mustCiteId) {
    const citations = 'citations' in answer ? (answer.citations ?? []) : [];
    return citations.includes(testCase.mustCiteId);
  }
  return true;
}

function printTable(
  results: { testCase: EvalCase; answer: Answer; pass: boolean }[],
): void {
  for (const { testCase, answer, pass } of results) {
    const mark = pass ? 'PASS' : 'FAIL';
    const got = describe(answer);
    const want = testCase.expect + (testCase.mustCiteId ? ` (cite ${testCase.mustCiteId})` : '');
    console.log(`[${mark}] want=${want} got=${got}`);
    console.log(`        Q: ${testCase.question}`);
  }
}

function describe(answer: Answer): string {
  if (answer.status === 'answered') return `answered [${answer.citations.join(', ')}]`;
  if (answer.status === 'escalate') return `escalate (${answer.category})`;
  return 'unsure';
}

function loadHandbook(): ReturnType<typeof parseHandbook> {
  const here = dirname(fileURLToPath(import.meta.url));
  const path = join(here, '..', 'data', 'handbook.md');
  const markdown = readFileSync(path, 'utf8');
  return parseHandbook(markdown, new Date().toISOString());
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
