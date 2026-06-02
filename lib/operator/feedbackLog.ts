import type { Answer } from '../answer/types.ts';
import type { Source } from '../answer/collectSources.ts';

/**
 * A parent's thumbs-down on a specific assistant answer. Unlike an `unsure`
 * AskedQuestion (the raw material of the gap queue), this is a verdict on an
 * answer the assistant *did* give — so it carries the full answer snapshot the
 * operator needs to judge what went wrong: the question, the answer ADT, the
 * grounding sources, and an optional freeform comment. `id` is the client's
 * message id, so re-flagging the same answer reuses it.
 */
export type AnswerFeedback = {
  id: string;
  question: string;
  answer: Answer;
  sources: Source[];
  comment?: string;
  flaggedAt: string;
};

/**
 * Port for the append-only log of thumbs-down feedback. `record` appends, `all`
 * returns the history in insertion order. Append-only by design: a parent
 * editing their vote never mutates or deletes a prior event, so the operator
 * sees what was flagged when. View-time collapse (latest per id) lives in the
 * store, not here.
 */
export type FeedbackLog = {
  record(feedback: AnswerFeedback): void;
  all(): AnswerFeedback[];
};

/**
 * In-memory adapter for the FeedbackLog port. State lives in the closure; the
 * seed is copied so the caller's array is never mutated, and `all()` hands back
 * a fresh array so callers cannot mutate the log.
 */
export function createInMemoryFeedbackLog(
  seed: AnswerFeedback[] = [],
): FeedbackLog {
  const history: AnswerFeedback[] = [...seed];

  return {
    record: (feedback) => {
      history.push(feedback);
    },
    all: () => [...history],
  };
}
