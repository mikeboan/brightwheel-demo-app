/**
 * Categories of parent questions that must never be auto-answered and instead
 * route to a human operator. Kept as a small string-literal union so producers
 * and consumers agree by name, not by magic string.
 */
export type SensitiveCategory =
  | 'health'
  | 'injury'
  | 'medication'
  | 'allergy'
  | 'other';

/** The model gave a grounded answer with at least one valid citation. */
export type Answered = {
  status: 'answered';
  answer: string;
  citations: string[]; // KnowledgeEntry ids, all guaranteed to exist in corpus
};

/** Not enough grounded information to answer trustworthily. */
export type Unsure = {
  status: 'unsure';
  reason: string;
};

/** A sensitive topic that a human must handle; may carry a draft answer. */
export type Escalate = {
  status: 'escalate';
  category: SensitiveCategory;
  answer?: string;
  citations?: string[];
};

/** One disambiguation choice the parent can tap to re-ask unambiguously. */
export type ClarifyOption = {
  label: string; // short chip text (e.g. a location name)
  query: string; // full rephrased question for that specific option
};

/**
 * The answer genuinely depends on which location/center/program the parent
 * means, and they have not said. Ask them to pick before answering.
 */
export type Clarify = {
  status: 'clarify';
  clarifyPrompt: string;
  options: ClarifyOption[];
};

/**
 * The result of answering a parent question. A discriminated union on `status`
 * so every consumer must handle all outcomes — the trust boundary is in the
 * type, not in convention.
 */
export type Answer = Answered | Unsure | Escalate | Clarify;

/**
 * Untrusted JSON shape returned by the LLM. Every field is optional because
 * this is input from outside the trust boundary; `interpret` validates it into
 * the `Answer` ADT.
 */
export type RawAnswer = {
  status?: string;
  answer?: string;
  reason?: string;
  citations?: string[];
  sensitive?: boolean;
  category?: string;
  clarifyPrompt?: string;
  options?: { label?: string; query?: string }[];
};

/**
 * Port for the language model. The only impure dependency in the answer
 * pipeline; faked in unit tests, implemented by the Gemini adapter at the edge.
 */
export type LlmClient = {
  generateAnswer(prompt: string): Promise<RawAnswer>;
};
