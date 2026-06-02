'use client';

import { useCallback, useState, type ReactNode } from 'react';
import useSWR from 'swr';
import Link from 'next/link';
import { CENTER, DEMO_NOTICE } from './center.ts';
import { toOperatorData, type OperatorData } from './operatorData.ts';
import type { SemanticGap, FlaggedAnswer, Answer, ProposedEntry } from './types.ts';

type Tab = 'gaps' | 'flagged';
type GapSort = 'quantity' | 'recency';

/** Pure comparators for the gaps list. Resolved-first ordering is handled upstream. */
const GAP_SORTS: Record<GapSort, (a: SemanticGap, b: SemanticGap) => number> = {
  quantity: (a, b) => b.count - a.count || b.lastAskedAt.localeCompare(a.lastAskedAt),
  recency: (a, b) => b.lastAskedAt.localeCompare(a.lastAskedAt) || b.count - a.count,
};

/** Impure edge: fetch all three operator endpoints, then normalize (pure). */
async function fetchOperatorData(): Promise<OperatorData> {
  const [g, e, f] = await Promise.all([
    fetch('/api/operator/gaps').then((r) => r.json()),
    fetch('/api/operator/entries').then((r) => r.json()),
    fetch('/api/operator/feedback').then((r) => r.json()),
  ]);
  return toOperatorData(g, e, f);
}

const EMPTY: OperatorData = { gaps: [], degraded: false, entries: [], flagged: [] };

export function OperatorDashboard() {
  // No auto-revalidation: clustering/labeling each cold load costs Gemini calls,
  // so we refetch only on explicit mutate() (after approve/resolve), never on
  // window focus or reconnect. dedupingInterval coalesces rapid mutate bursts.
  const { data = EMPTY, isLoading, mutate } = useSWR('operator', fetchOperatorData, {
    revalidateOnFocus: false,
    revalidateOnReconnect: false,
    dedupingInterval: 60_000,
  });
  const { gaps, degraded, entries, flagged } = data;
  const loading = isLoading;
  const [tab, setTab] = useState<Tab>('gaps');
  const [gapSort, setGapSort] = useState<GapSort>('quantity');

  // Re-fetch after an approve/resolve; typed to the children's `() => Promise<void>`.
  const refresh = useCallback(async () => {
    await mutate();
  }, [mutate]);

  const open = gaps.filter((g) => !g.resolved).sort(GAP_SORTS[gapSort]);
  const resolved = gaps.filter((g) => g.resolved);
  const operatorEntries = entries.filter((e) => e.source === 'operator');
  const openFlagged = flagged.filter((f) => !f.resolved);

  return (
    <div className="mx-auto min-h-dvh w-full max-w-2xl bg-gray-50 px-4 pb-16 pt-5 sm:px-6">
      <header className="flex items-center justify-between">
        <div className="w-full">
          <p className="flex items-center gap-1.5 text-sm font-medium uppercase tracking-caps text-gray-700 w-full mb-8">
            {CENTER.name}
            {/*<span className="rounded bg-amber/20 px-1.5 py-0.5 text-sm font-bold tracking-caps text-amber-dark">*/}
            {/*  Demo*/}
            {/*</span>*/}
          </p>
          <h1 className="text-xl font-semibold text-gray-900">Front Desk Control Center</h1>
        </div>
        <Link href="/" className="text-sm font-medium text-gray-500 hover:text-gray-700 whitespace-nowrap">
          ← Parent view
        </Link>
      </header>

      <p className="mt-2 rounded-lg bg-amber/10 px-3 py-2 text-sm text-grey">
        {DEMO_NOTICE}
      </p>

      <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Open gaps" value={open.length} accent="danger" />
        <Stat label="Flagged answers" value={openFlagged.length} accent="warning" />
        <Stat label="Resolved" value={resolved.length} accent="success" />
        <Stat label="Operator entries" value={operatorEntries.length} accent="staff" />
      </div>

      <div className="mt-6 flex gap-1 rounded-lg bg-gray-100 p-1">
        <TabButton active={tab === 'gaps'} onClick={() => setTab('gaps')}>
          Gaps{open.length > 0 ? ` · ${open.length}` : ''}
        </TabButton>
        <TabButton active={tab === 'flagged'} onClick={() => setTab('flagged')}>
          Flagged answers{openFlagged.length > 0 ? ` · ${openFlagged.length}` : ''}
        </TabButton>
      </div>

      {tab === 'flagged' && (
        <section className="mt-6">
          <h2 className="text-md font-semibold text-gray-900">Answers parents flagged</h2>
          <p className="mt-0.5 text-sm text-gray-700">
            A thumbs-down means the assistant answered, but a parent says it was wrong or unhelpful.
            Check the answer against its sources, then mark it reviewed.
          </p>
          <div className="mt-3 space-y-3">
            {loading && (
            <p className="flex items-center gap-2 text-md text-gray-500">
              <Spinner /> Loading flagged answers…
            </p>
          )}
            {!loading && flagged.length === 0 && (
              <p className="rounded-xl border border-dashed border-gray-200 bg-white px-4 py-6 text-center text-md text-gray-500">
                No flagged answers — parents are happy with what the assistant is saying.
              </p>
            )}
            {flagged.map((f) => (
              <FlaggedCard key={f.id} flagged={f} onResolved={refresh} />
            ))}
          </div>
        </section>
      )}

      {tab === 'gaps' && (
      <>
      <section className="mt-6">
        <h2 className="text-md font-semibold text-gray-900">
          Questions we couldn&apos;t answer
        </h2>
        <p className="mt-0.5 text-sm text-gray-700">
          Paraphrased questions are grouped into themes by meaning. Draft one answer and it covers
          the whole cluster instantly.
        </p>

        {degraded && (
          <p className="mt-3 rounded-lg bg-amber/10 px-3 py-2 text-sm text-grey">
            Smart grouping is rate-limited right now — showing questions ungrouped. It&apos;ll
            recover automatically. (Demo note: the prototype runs on Gemini&apos;s free tier,
            which caps requests per minute — not an app error.)
          </p>
        )}

        {open.length > 1 && (
          <div className="mt-3 flex items-center justify-end gap-2">
            <span className="text-sm text-gray-500">Sort by</span>
            <div className="flex gap-1 rounded-lg bg-gray-100 p-0.5">
              <SortButton active={gapSort === 'quantity'} onClick={() => setGapSort('quantity')}>
                Most asked
              </SortButton>
              <SortButton active={gapSort === 'recency'} onClick={() => setGapSort('recency')}>
                Most recent
              </SortButton>
            </div>
          </div>
        )}

        <div className="mt-3 space-y-3">
          {loading && (
            <p className="flex items-center gap-2 text-md text-gray-500">
              <Spinner /> Clustering questions by meaning…
            </p>
          )}
          {!loading && open.length === 0 && (
            <p className="rounded-xl border border-dashed border-gray-200 bg-white px-4 py-6 text-center text-md text-gray-500">
              All caught up — every question parents asked found an answer.
            </p>
          )}
          {open.map((gap) => (
            <GapCard key={gap.id} gap={gap} onApproved={refresh} />
          ))}
        </div>

        {resolved.length > 0 && (
          <div className="mt-4 space-y-1.5">
            {resolved.map((gap) => (
              <div
                key={gap.id}
                className="flex items-center gap-2 rounded-lg bg-white px-3 py-2 text-md text-gray-500 ring-1 ring-gray-100"
              >
                <CheckIcon /> <span className="line-through">{gap.label}</span>
                <span className="ml-auto text-sm">published</span>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="mt-10">
        <h2 className="text-md font-semibold text-gray-900">Source of truth</h2>
        <p className="mt-0.5 text-sm text-gray-700">
          What grounds every answer. {operatorEntries.length} added by staff.
        </p>
        {loading && (
          <p className="mt-3 flex items-center gap-2 text-md text-gray-500">
            <Spinner /> Loading source of truth…
          </p>
        )}
        {!loading && (
          <div className="mt-3 divide-y divide-gray-100 overflow-hidden rounded-xl bg-white ring-1 ring-gray-100">
            {entries.map((e) => (
              <div key={e.id} className="px-4 py-3">
                <div className="flex items-center gap-2">
                  <p className="text-md font-medium text-gray-800">{e.title}</p>
                  {e.source === 'operator' && (
                    <span className="rounded-full bg-pink/10 px-2 py-0.5 text-sm font-semibold uppercase tracking-caps text-pink-dark">
                      staff added
                    </span>
                  )}
                </div>
                <p className="mt-0.5 line-clamp-2 text-sm text-gray-700">{e.body}</p>
              </div>
            ))}
          </div>
        )}
      </section>
      </>
      )}
    </div>
  );
}

function GapCard({ gap, onApproved }: { gap: SemanticGap; onApproved: () => Promise<void> }) {
  const [phase, setPhase] = useState<'idle' | 'drafting' | 'review' | 'publishing'>('idle');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [note, setNote] = useState<string | null>(null);
  const [showVariations, setShowVariations] = useState(false);

  async function draft() {
    setPhase('drafting');
    setNote(null);
    try {
      const res = await fetch('/api/operator/draft', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        // Draft from the most-asked phrasing in the cluster.
        body: JSON.stringify({ question: gap.representative }),
      });
      const { proposed } = (await res.json()) as { proposed: ProposedEntry };
      if (proposed.status === 'drafted') {
        setTitle(proposed.entry.title);
        setBody(proposed.entry.body);
      } else {
        setTitle(gap.topic);
        setBody('');
        setNote(proposed.reason);
      }
      setPhase('review');
    } catch {
      setNote('Could not draft an answer. Try again or write one yourself.');
      setPhase('review');
    }
  }

  async function approve() {
    if (!title.trim() || !body.trim()) return;
    setPhase('publishing');
    try {
      await fetch('/api/operator/approve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        // Resolve the entire cluster — every member question.
        body: JSON.stringify({ questions: gap.members, title, body }),
      });
      await onApproved();
    } catch {
      setPhase('review');
    }
  }

  return (
    <div className="rounded-xl bg-white p-4 shadow-sm ring-1 ring-gray-200">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-md font-semibold text-gray-900">{gap.label}</p>
          <p className="mt-0.5 truncate text-sm text-gray-700">“{gap.representative}”</p>
        </div>
        <span className="shrink-0 rounded-full bg-red/10 px-2 py-0.5 text-sm font-semibold text-red-dark">
          asked {gap.count}× · {gap.phrasings} phrasings
        </span>
      </div>

      {gap.phrasings > 1 && (
        <div className="mt-2">
          <button
            type="button"
            onClick={() => setShowVariations((v) => !v)}
            aria-expanded={showVariations}
            className="text-sm font-medium text-blue hover:text-blue-dark"
          >
            {showVariations ? 'Hide variations' : `Show ${gap.phrasings} variations`}
          </button>
          {showVariations && (
            <ul className="mt-2 space-y-1 rounded-lg bg-gray-50 p-3">
              {gap.members.map((m) => (
                <li key={m} className="text-sm text-gray-700">
                  • {m}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {phase === 'idle' && (
        <button
          onClick={draft}
          className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-teal px-3 py-2 text-md font-medium text-white transition-colors hover:bg-teal-dark"
        >
          <SparkleIcon /> Draft answer with AI
        </button>
      )}

      {phase === 'drafting' && (
        <p className="mt-3 flex items-center gap-2 text-md text-pink-dark">
          <SparkleIcon /> Drafting a proposed handbook entry…
        </p>
      )}

      {(phase === 'review' || phase === 'publishing') && (
        <div className="mt-3 space-y-2">
          {note && (
            <p className="rounded-lg bg-amber/10 px-3 py-2 text-sm text-amber-dark">{note}</p>
          )}
          <div>
            <label className="text-sm font-medium uppercase tracking-caps text-gray-500">
              Entry title
            </label>
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="mt-1 w-full rounded-lg border border-gray-200 px-3 py-2 text-md outline-none focus:border-blue"
            />
          </div>
          <div>
            <label className="text-sm font-medium uppercase tracking-caps text-gray-500">
              Answer (this becomes source of truth)
            </label>
            <textarea
              value={body}
              onChange={(e) => setBody(e.target.value)}
              rows={4}
              placeholder="Write the official answer parents will get…"
              className="mt-1 w-full rounded-lg border border-gray-200 px-3 py-2 text-md outline-none focus:border-blue"
            />
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={approve}
              disabled={phase === 'publishing' || !title.trim() || !body.trim()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal px-3 py-2 text-md font-medium text-white transition-colors hover:bg-teal-dark disabled:opacity-40"
            >
              <CheckIcon /> {phase === 'publishing' ? 'Publishing…' : 'Approve & publish'}
            </button>
            <span className="text-sm text-gray-500">Resolves all {gap.phrasings} phrasings.</span>
          </div>
        </div>
      )}
    </div>
  );
}

function TabButton({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`flex-1 rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
        active ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-700 hover:text-gray-700'
      }`}
    >
      {children}
    </button>
  );
}

/** Compact segmented control for the gaps sort order. Mirrors TabButton, sized down. */
function SortButton({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`rounded-md px-2.5 py-1 text-sm font-medium transition-colors ${
        active ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-700 hover:text-gray-900'
      }`}
    >
      {children}
    </button>
  );
}

/** The status badge + the answer text the assistant actually gave. */
function answerSummary(answer: Answer): { label: string; tone: string; text: string } {
  switch (answer.status) {
    case 'answered':
      return { label: 'Answered', tone: 'bg-teal/10 text-teal-dark', text: answer.answer };
    case 'escalate':
      return {
        label: `Escalated · ${answer.category}`,
        tone: 'bg-red/10 text-red-dark',
        text: answer.answer ?? '(handed off to staff — no answer text shown to the parent)',
      };
    case 'unsure':
      return {
        label: 'Said “I don’t know”',
        tone: 'bg-gray-100 text-gray-700',
        text: 'Told the parent it wasn’t in the handbook yet.',
      };
    default:
      return { label: answer.status, tone: 'bg-gray-100 text-gray-700', text: '' };
  }
}

function FlaggedCard({
  flagged,
  onResolved,
}: {
  flagged: FlaggedAnswer;
  onResolved: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const summary = answerSummary(flagged.answer);

  async function toggleResolved() {
    setBusy(true);
    try {
      await fetch('/api/operator/feedback/resolve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: flagged.id, resolved: !flagged.resolved }),
      });
      await onResolved();
    } catch {
      setBusy(false);
    }
  }

  return (
    <div
      className={`rounded-xl bg-white p-4 shadow-sm ring-1 ${
        flagged.resolved ? 'opacity-60 ring-gray-100' : 'ring-gray-200'
      }`}
    >
      <div className="flex items-start justify-between gap-3">
        <p className="text-md font-semibold text-gray-900">“{flagged.question}”</p>
        <span className={`shrink-0 rounded-full px-2 py-0.5 text-sm font-semibold ${summary.tone}`}>
          {summary.label}
        </span>
      </div>

      <div className="mt-2 rounded-lg bg-gray-50 px-3 py-2">
        <p className="text-sm font-medium uppercase tracking-caps text-gray-500">Assistant said</p>
        <p className="mt-0.5 whitespace-pre-line text-md text-gray-700">{summary.text}</p>
        {flagged.sources.length > 0 && (
          <p className="mt-1.5 text-sm text-gray-500">
            Cited: {flagged.sources.map((s) => s.title).join(', ')}
          </p>
        )}
      </div>

      {flagged.comment && (
        <div className="mt-2 rounded-lg border border-red/20 bg-red/10 px-3 py-2">
          <p className="text-sm font-medium uppercase tracking-caps text-red/70">Parent said</p>
          <p className="mt-0.5 text-md text-red-dark">{flagged.comment}</p>
        </div>
      )}

      <div className="mt-3 flex items-center gap-2">
        <button
          onClick={toggleResolved}
          disabled={busy}
          className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-md font-medium transition-colors disabled:opacity-40 ${
            flagged.resolved
              ? 'bg-gray-100 text-gray-700 hover:bg-gray-200'
              : 'bg-teal text-white hover:bg-teal-dark'
          }`}
        >
          {flagged.resolved ? 'Reopen' : <><CheckIcon /> Mark reviewed</>}
        </button>
        <span className="text-sm text-gray-500">{relativeTime(flagged.flaggedAt)}</span>
      </div>
    </div>
  );
}

/** Compact "x ago" from an ISO timestamp; falls back to the raw date. */
function relativeTime(iso: string): string {
  const then = Date.parse(iso);
  if (Number.isNaN(then)) return '';
  const mins = Math.round((Date.now() - then) / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.round(hrs / 24)}d ago`;
}

function Stat({
  label,
  value,
  accent,
}: {
  label: string;
  value: number;
  accent: 'danger' | 'success' | 'staff' | 'warning';
}) {
  const color = {
    danger: 'text-red',
    success: 'text-teal',
    staff: 'text-pink',
    warning: 'text-amber-dark',
  }[accent];
  return (
    <div className="rounded-xl bg-white px-3 py-3 ring-1 ring-gray-100">
      <p className={`text-2xl font-semibold ${color}`}>{value}</p>
      <p className="text-sm text-gray-700">{label}</p>
    </div>
  );
}

function CheckIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
      <path d="M20 6 9 17l-5-5" />
    </svg>
  );
}

function Spinner() {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.4"
      strokeLinecap="round"
      className="animate-spin"
      aria-hidden="true"
    >
      <path d="M21 12a9 9 0 1 1-6.219-8.56" />
    </svg>
  );
}

function SparkleIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
      <path d="M12 2l1.9 5.1L19 9l-5.1 1.9L12 16l-1.9-5.1L5 9l5.1-1.9z" />
    </svg>
  );
}
