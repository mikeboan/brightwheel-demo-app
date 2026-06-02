import { store } from '@/lib/server/store.ts';

export async function GET() {
  return Response.json({ entries: store.listEntries() });
}
