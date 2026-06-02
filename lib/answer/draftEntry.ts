import type { KnowledgeEntry } from '../knowledge/types.ts';
import { slugify } from '../knowledge/slug.ts';

/** Untrusted draft JSON returned by the model for a proposed handbook entry. */
export type RawDraft = {
  title?: string;
  body?: string;
};

/**
 * Port for the drafting model. Kept separate from `LlmClient` so the answer
 * path and the drafting path can evolve and be faked independently.
 */
export type DraftLlm = {
  generateDraft(prompt: string): Promise<RawDraft>;
};

/**
 * Result of asking the model to draft a handbook entry for a gap question.
 * Either a ready-to-review entry or a request for operator input when the
 * model could not ground a useful draft.
 */
export type ProposedEntry =
  | { status: 'drafted'; entry: KnowledgeEntry }
  | { status: 'needs_input'; reason: string };

/**
 * Build the prompt asking the model to draft a concise, friendly handbook
 * entry that would answer a recurring gap question for a daycare/preschool,
 * matching the tone of the existing corpus. Pure string builder. If the model
 * genuinely cannot answer, it is told to return empty fields.
 */
export function buildDraftPrompt(
  question: string,
  corpus: KnowledgeEntry[],
): string {
  return [
    DRAFT_INSTRUCTIONS,
    '',
    'EXISTING HANDBOOK ENTRIES (match this tone and voice):',
    corpus.map((entry) => `- ${entry.title}`).join('\n'),
    '',
    'PARENT QUESTION THAT THE HANDBOOK DOES NOT YET ANSWER:',
    question,
  ].join('\n');
}

/**
 * Validate an untrusted RawDraft into a ProposedEntry. A non-empty title AND
 * body yields a `drafted` operator entry whose id is the slug of the title;
 * anything missing yields `needs_input`. Pure; `updatedAt` is injected.
 */
export function interpretDraft(
  raw: RawDraft,
  updatedAt: string,
): ProposedEntry {
  const title = (raw.title ?? '').trim();
  const body = (raw.body ?? '').trim();

  if (title === '' || body === '') {
    return {
      status: 'needs_input',
      reason: 'The model could not draft a grounded entry for this question.',
    };
  }

  return {
    status: 'drafted',
    entry: {
      id: slugify(title),
      title,
      body,
      source: 'operator',
      updatedAt,
    },
  };
}

/**
 * Orchestrate drafting: build the prompt, ask the drafting model, interpret the
 * untrusted reply into a ProposedEntry. The only impurity is the awaited llm
 * call; curried so a configured drafter can be passed around.
 */
export function draftEntry(deps: { llm: DraftLlm }) {
  return async (
    question: string,
    corpus: KnowledgeEntry[],
    updatedAt: string,
  ): Promise<ProposedEntry> => {
    const prompt = buildDraftPrompt(question, corpus);
    const raw = await deps.llm.generateDraft(prompt);
    return interpretDraft(raw, updatedAt);
  };
}

const DRAFT_INSTRUCTIONS = [
  'You write handbook entries for a daycare/preschool front desk.',
  'Write the way a caring director would answer a parent in person: warm,',
  'specific, and plain — no jargon. Draft a concise entry that answers the',
  'question below, consistent with the tone of the existing entries.',
  'Keep it factual and general; do not invent specific dates, names, or',
  'policies you cannot reasonably infer. If you genuinely cannot draft a',
  'useful entry, return empty strings for both title and body.',
  '',
  'Respond as JSON: { title, body }.',
].join('\n');
