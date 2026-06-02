import { store } from '@/lib/server/store.ts';

/** Marks a flagged answer reviewed (or reopens it). Toggles, never deletes. */
export async function POST(request: Request) {
  let body: { id?: unknown; resolved?: unknown };
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: 'Invalid request body.' }, { status: 400 });
  }

  const { id, resolved } = body;
  if (typeof id !== 'string' || id.trim().length === 0 || typeof resolved !== 'boolean') {
    return Response.json(
      { error: 'id (string) and resolved (boolean) are required.' },
      { status: 400 },
    );
  }

  store.resolveFeedback(id, resolved);
  return Response.json({ ok: true });
}
