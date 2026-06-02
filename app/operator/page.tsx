import { OperatorDashboard } from '../_components/OperatorDashboard.tsx';

// In-memory store mutates per request; never prerender this route.
export const dynamic = 'force-dynamic';

export default function OperatorPage() {
  return <OperatorDashboard />;
}
