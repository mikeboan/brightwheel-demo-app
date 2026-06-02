import { store } from '@/lib/server/store.ts';
import type { Answer } from '@/lib/answer/types.ts';
import type { Source } from '@/lib/answer/collectSources.ts';

/**
 * Records a parent's thumbs-down on a specific answer. The client posts the full
 * answer snapshot (id, question, answer, sources) so the server is the source of
 * truth for the operator panel without having to retain every answer it ever
 * gave. The comment is optional — the click is the signal, the text is a bonus.
 */
export async function POST(request: Request) {
  let body: {
    id?: unknown;
    question?: unknown;
    answer?: unknown;
    sources?: unknown;
    comment?: unknown;
  };
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: 'Invalid request body.' }, { status: 400 });
  }

  const { id, question, answer, sources, comment } = body;
  if (
    typeof id !== 'string' ||
    id.trim().length === 0 ||
    typeof question !== 'string' ||
    typeof answer !== 'object' ||
    answer === null
  ) {
    return Response.json(
      { error: 'id, question and answer are required.' },
      { status: 400 },
    );
  }

  store.recordFeedback({
    id,
    question,
    answer: answer as Answer,
    sources: Array.isArray(sources) ? (sources as Source[]) : [],
    ...(typeof comment === 'string' && comment.trim().length > 0
      ? { comment: comment.trim() }
      : {}),
  });
  return Response.json({ ok: true });
}
