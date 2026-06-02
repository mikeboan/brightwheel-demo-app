import { store } from '@/lib/server/store.ts';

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
    const proposed = await store.draftForGap(question);
    return Response.json({ proposed });
  } catch (err) {
    console.error('draft failed', err);
    return Response.json(
      { error: 'Could not draft an answer right now.' },
      { status: 500 },
    );
  }
}
