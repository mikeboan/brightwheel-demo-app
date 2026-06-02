import { store } from '@/lib/server/store.ts';

export async function GET() {
  // Rate-limit/degradation is handled inside listGaps (it degrades, never
  // throws), so this stays 200. A 500 here means a truly unexpected failure.
  try {
    const { gaps, degraded } = await store.listGaps();
    return Response.json({ gaps, degraded });
  } catch (err) {
    console.error('gaps failed', err);
    return Response.json(
      { error: 'Could not load gaps right now.', gaps: [], degraded: true },
      { status: 500 },
    );
  }
}
