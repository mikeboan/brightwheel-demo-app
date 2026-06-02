import { store } from '@/lib/server/store.ts';
import { slugify } from '@/lib/knowledge/slug.ts';
import type { KnowledgeEntry } from '@/lib/knowledge/types.ts';

export async function POST(request: Request) {
  let body: { questions?: unknown; title?: unknown; body?: unknown };
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: 'Invalid request body.' }, { status: 400 });
  }

  const { questions, title } = body;
  const entryBody = body.body;
  const validQuestions =
    Array.isArray(questions) &&
    questions.length > 0 &&
    questions.every((q) => typeof q === 'string' && q.trim().length > 0);

  if (
    !validQuestions ||
    typeof title !== 'string' ||
    typeof entryBody !== 'string' ||
    title.trim().length === 0 ||
    entryBody.trim().length === 0
  ) {
    return Response.json(
      { error: 'questions (non-empty array), title and body are required.' },
      { status: 400 },
    );
  }

  // The operator is the source of truth: we build the entry server-side rather
  // than trusting a client-supplied id/source/timestamp.
  const entry: KnowledgeEntry = {
    id: slugify(title),
    title: title.trim(),
    body: entryBody.trim(),
    source: 'operator',
    updatedAt: new Date().toISOString(),
  };

  // Resolve the whole cluster: every member question's normalized key.
  store.approveEntry(questions as string[], entry);
  return Response.json({ ok: true, entry });
}
