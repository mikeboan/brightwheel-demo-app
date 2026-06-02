import type { KnowledgeRepository } from '../knowledge/types.ts';
import { buildPrompt } from './buildPrompt.ts';
import { interpret } from './interpret.ts';
import type { Answer, LlmClient } from './types.ts';

type Deps = {
  llm: LlmClient;
  repo: KnowledgeRepository;
};

/**
 * Orchestrate answering a parent question: read the current corpus from the
 * repository, build the prompt, ask the LLM, and interpret the untrusted reply
 * into the Answer ADT. Effects (llm, repo) are injected; the only impurity is
 * the awaited llm call. Curried so a configured answerer can be passed around.
 */
export function answerQuestion(deps: Deps) {
  return async (question: string): Promise<Answer> => {
    const corpus = deps.repo.all();
    const prompt = buildPrompt(corpus, question);
    const raw = await deps.llm.generateAnswer(prompt);
    return interpret(raw, corpus);
  };
}
