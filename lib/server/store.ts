import 'server-only';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseHandbook } from '../knowledge/parseHandbook.ts';
import { createInMemoryRepository } from '../knowledge/inMemoryRepository.ts';
import { createInMemoryQuestionLog } from '../operator/questionLog.ts';
import type { AskedQuestion } from '../operator/questionLog.ts';
import { createInMemoryFeedbackLog } from '../operator/feedbackLog.ts';
import type { AnswerFeedback } from '../operator/feedbackLog.ts';
import {
  createGeminiClient,
  createGeminiDraftClient,
  createGeminiLabelClient,
} from '../answer/gemini.ts';
import { createGeminiEmbedder } from '../answer/embedder.ts';
import { createStore } from './createStore.ts';

/**
 * The single, stateful application service for the server. Wires the in-memory
 * adapters, the resolved-gap set, the embed/label caches (inside createStore),
 * and the real Gemini clients, seeding the knowledge repository from
 * `data/handbook.md` at module load. All business rules live in the pure
 * modules; this module only wires and holds state.
 *
 * Created once per server process (module singleton). The Gemini clients are
 * lazily constructed, so importing this module needs no GEMINI_API_KEY — only
 * an actual ask/draft/gaps call does. Unit tests target `createStore` with
 * fakes instead of importing this.
 */

const BOOT_TIMESTAMP = new Date().toISOString();

function loadHandbookEntries() {
  const path = join(process.cwd(), 'data', 'handbook.md');
  const markdown = readFileSync(path, 'utf8');
  return parseHandbook(markdown, BOOT_TIMESTAMP);
}

/** Deterministic askedAt offset from boot, so seed ordering is stable. */
function offsetFromBoot(minutes: number): string {
  return new Date(Date.parse(BOOT_TIMESTAMP) - minutes * 60_000).toISOString();
}

/**
 * Demo seed for the operator gap queue, so the semantic clustering is visible on
 * first load without anyone having to chat first. Three themes, ~3 paraphrases
 * each, ALL genuinely absent from data/handbook.md (verified by grep).
 * Each is recorded as status:'unsure' — a legitimate unanswered question.
 */
const DEMO_SEED: AskedQuestion[] = [
  // Theme 1 — Spanish / bilingual program
  { question: 'Do you offer Spanish immersion?', status: 'unsure', askedAt: offsetFromBoot(50) },
  { question: 'Is there a bilingual classroom option?', status: 'unsure', askedAt: offsetFromBoot(42) },
  { question: 'Can my child learn Spanish at your center?', status: 'unsure', askedAt: offsetFromBoot(20) },

  // Theme 2 — Summer camp / summer programming
  { question: 'Do you run a summer camp?', status: 'unsure', askedAt: offsetFromBoot(48) },
  { question: 'What programs do you have over the summer?', status: 'unsure', askedAt: offsetFromBoot(33) },
  { question: 'Is there childcare during summer break?', status: 'unsure', askedAt: offsetFromBoot(12) },

  // Theme 3 — Sibling discount
  { question: 'Do you give a sibling discount?', status: 'unsure', askedAt: offsetFromBoot(38) },
  { question: 'Is there a discount for enrolling two kids?', status: 'unsure', askedAt: offsetFromBoot(8) },
];

/**
 * Demo seed for the operator "Flagged answers" tab, so a thumbs-down review is
 * visible on first load. The flagged answer is deliberately *ungrounded*: the
 * assistant asserted a per-minute late fee, but the cited handbook passage
 * mentions no fee at all (only a parent conference after three late pick-ups).
 * That mismatch is exactly what a parent's thumbs-down is meant to catch — and
 * the operator can see it by reading the source excerpt against the answer.
 */
const DEMO_FEEDBACK_SEED: AnswerFeedback[] = [
  {
    id: 'demo-feedback-late-fee',
    question: 'Is there a late pickup fee?',
    answer: {
      status: 'answered',
      answer: 'Yes — a $1-per-minute late fee applies for every minute after closing.',
      citations: ['late-arrival-and-late-pick-up'],
    },
    sources: [
      {
        id: 'late-arrival-and-late-pick-up',
        title: 'Late Arrival and Late Pick-Up',
        excerpt:
          'Center staff will document when your child arrives late or is picked up late. After your child has three (3) late arrivals or pick-ups listed, a parent conference will be scheduled with you to explain the responsibilities of all parties.',
      },
    ],
    comment:
      "This isn't right — I checked with the director and there's no per-minute fee. After three late pickups you just get a parent conference. Please fix this before another parent sees it.",
    flaggedAt: offsetFromBoot(18),
  },
];

export const store = createStore({
  repo: createInMemoryRepository(loadHandbookEntries()),
  log: createInMemoryQuestionLog(DEMO_SEED),
  resolved: new Set<string>(),
  feedbackLog: createInMemoryFeedbackLog(DEMO_FEEDBACK_SEED),
  feedbackResolved: new Set<string>(),
  answerLlm: createGeminiClient(),
  draftLlm: createGeminiDraftClient(),
  embedder: createGeminiEmbedder(),
  labeler: createGeminiLabelClient(),
  now: () => new Date().toISOString(),
});
