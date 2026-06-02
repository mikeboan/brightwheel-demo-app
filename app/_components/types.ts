/** Shared client-side view types mirroring the server route-handler responses. */

export type Source = { id: string; title: string; excerpt: string };

export type ClarifyOption = { label: string; query: string };

export type Answer =
  | { status: 'answered'; answer: string; citations: string[] }
  | { status: 'unsure'; reason: string }
  | {
      status: 'escalate';
      category: 'health' | 'injury' | 'medication' | 'allergy' | 'other';
      answer?: string;
      citations?: string[];
    }
  | { status: 'clarify'; clarifyPrompt: string; options: ClarifyOption[] };

export type ChatResult = { answer: Answer; sources: Source[] };

/** A semantically-clustered gap: paraphrased unanswered questions, one theme. */
export type SemanticGap = {
  id: string;
  label: string;
  topic: string;
  representative: string;
  count: number; // total times asked across phrasings
  phrasings: number; // distinct member phrasings
  members: string[]; // original member questions
  lastAskedAt: string;
  resolved: boolean;
};

export type KnowledgeEntry = {
  id: string;
  title: string;
  body: string;
  source: 'handbook' | 'operator';
  updatedAt: string;
};

export type ProposedEntry =
  | { status: 'drafted'; entry: KnowledgeEntry }
  | { status: 'needs_input'; reason: string };

/** A parent's thumbs-down on an answer, as the operator panel sees it. */
export type FlaggedAnswer = {
  id: string;
  question: string;
  answer: Answer;
  sources: Source[];
  comment?: string;
  flaggedAt: string;
  resolved: boolean;
};
