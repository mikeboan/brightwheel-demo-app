import { store } from '@/lib/server/store.ts';

/** Lists every flagged answer (latest event per answer), newest first. */
export async function GET() {
  return Response.json({ feedback: store.listFeedback() });
}
