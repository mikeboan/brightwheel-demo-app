import { store } from '@/lib/server/store.ts';
import { collectSources } from '@/lib/answer/collectSources.ts';
import { classifyChatError } from '@/lib/answer/chatError.ts';

export async function POST(request: Request) {
  let question: unknown;
  try {
    ({ question } = await request.json());
  } catch {
    return Response.json({ error: 'Invalid request body.' }, { status: 400 });
  }

  if (typeof question !== 'string' || question.trim().length === 0) {
    return Response.json({ error: 'A question is required.' }, { status: 400 });
  }

  try {
    const answer = await store.ask(question);
    const sources = collectSources(answer, store.listEntries());
    return Response.json({ answer, sources });
  } catch (err) {
    console.error('chat failed', err);
    const chatError = classifyChatError(err);
    if (chatError.kind === 'rate_limited') {
      return Response.json(
        {
          error: "We're getting a lot of questions right now.",
          kind: 'rate_limited',
          retryAfterSeconds: chatError.retryAfterSeconds,
        },
        {
          status: 429,
          headers: chatError.retryAfterSeconds
            ? { 'Retry-After': String(chatError.retryAfterSeconds) }
            : undefined,
        },
      );
    }
    return Response.json(
      {
        error: 'The front desk assistant is unavailable right now.',
        kind: 'unavailable',
      },
      { status: 503 },
    );
  }
}
