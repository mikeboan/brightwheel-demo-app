import type { SensitiveCategory } from '../answer/types.ts';

/**
 * A single parent question as it was asked, with the outcome the answer
 * pipeline produced. The raw material the gap queue is computed from.
 */
export type AskedQuestion = {
  question: string;
  status: 'answered' | 'unsure' | 'escalate' | 'clarify';
  category?: SensitiveCategory;
  askedAt: string;
};

/**
 * Port for the append-only log of asked questions. `record` appends, `all`
 * returns the history in insertion order.
 */
export type QuestionLog = {
  record(asked: AskedQuestion): void;
  all(): AskedQuestion[];
};

/**
 * In-memory adapter for the QuestionLog port. State lives in the closure; the
 * seed is copied so the caller's array is never mutated, and `all()` hands back
 * a fresh array so callers cannot mutate the log.
 */
export function createInMemoryQuestionLog(
  seed: AskedQuestion[] = [],
): QuestionLog {
  const history: AskedQuestion[] = [...seed];

  return {
    record: (asked) => {
      history.push(asked);
    },
    all: () => [...history],
  };
}
