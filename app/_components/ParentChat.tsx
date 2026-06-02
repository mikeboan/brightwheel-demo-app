'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { CENTER, DEMO_NOTICE, SUGGESTED_QUESTIONS } from './center.ts';
import { BotAvatar } from './BotAvatar.tsx';
import type { ChatResult, Source } from './types.ts';

type Message =
  | { role: 'user'; text: string }
  // `id` is a stable per-answer key (reused as the feedback id); `question` is
  // the prompt that produced it, so a thumbs-down can post the full snapshot.
  | { role: 'assistant'; result: ChatResult; id: string; question: string }
  // A failed ask. `kind` drives the copy/recovery (the view derives the text);
  // `question` lets us re-ask, and `retryAfterSeconds` seeds the rate-limit
  // countdown. `id` makes the notice removable when we retry.
  | {
      role: 'error';
      id: string;
      kind: 'rate_limited' | 'unavailable';
      question: string;
      retryAfterSeconds?: number;
    };

/** sessionStorage key for the in-progress conversation (survives navigation). */
const CHAT_STORAGE_KEY = 'frontdesk.chat.v1';

function loadMessages(): Message[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.sessionStorage.getItem(CHAT_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    return Array.isArray(parsed) ? (parsed as Message[]) : [];
  } catch {
    return []; // corrupt value must never crash the chat
  }
}

export function ParentChat() {
  // Lazy initializer restores the conversation on mount (incl. after <Link>
  // navigation to /operator and back, and in-tab refresh).
  const [messages, setMessages] = useState<Message[]>(loadMessages);
  const [input, setInput] = useState('');
  const [pending, setPending] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  // Persist on every change.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      window.sessionStorage.setItem(CHAT_STORAGE_KEY, JSON.stringify(messages));
    } catch {
      // storage unavailable/full — non-fatal, just skip persistence
    }
  }, [messages]);

  function newChat() {
    setMessages([]);
    setInput('');
    if (typeof window !== 'undefined') {
      try {
        window.sessionStorage.removeItem(CHAT_STORAGE_KEY);
      } catch {
        // ignore
      }
    }
  }

  // `isRetry` re-asks a question whose user bubble is already in the thread
  // (after a rate-limit notice), so we skip appending a duplicate.
  async function ask(question: string, opts?: { isRetry?: boolean }) {
    const q = question.trim();
    if (!q || pending) return;
    setInput('');
    if (!opts?.isRetry) setMessages((m) => [...m, { role: 'user', text: q }]);
    setPending(true);
    try {
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question: q }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        const kind = body?.kind === 'rate_limited' ? 'rate_limited' : 'unavailable';
        setMessages((m) => [
          ...m,
          {
            role: 'error',
            id: crypto.randomUUID(),
            kind,
            question: q,
            retryAfterSeconds: body?.retryAfterSeconds,
          },
        ]);
        return;
      }
      const result: ChatResult = await res.json();
      setMessages((m) => [
        ...m,
        { role: 'assistant', result, id: crypto.randomUUID(), question: q },
      ]);
    } catch {
      // network/parse failure — treat as a generic outage
      setMessages((m) => [
        ...m,
        { role: 'error', id: crypto.randomUUID(), kind: 'unavailable', question: q },
      ]);
    } finally {
      setPending(false);
      requestAnimationFrame(() =>
        scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' }),
      );
    }
  }

  // Drop the failed notice and re-ask without a new user bubble.
  function retry(id: string, question: string) {
    setMessages((m) => m.filter((x) => !(x.role === 'error' && x.id === id)));
    ask(question, { isRetry: true });
  }

  const started = messages.length > 0;

  return (
    <div className="mx-auto flex h-dvh w-full max-w-md flex-col bg-white">
      <header className="flex items-center justify-between border-b border-gray-100 px-4 py-3">
        <div className="flex items-center gap-2.5">
          <img
            src="https://www.cabq.gov/assets/one-abq-banner-logos/family_oneabq.svg"
            alt=""
            className="h-8 aspect-auto"
          />
          <div>
            <p className="flex items-center gap-1.5 text-md font-semibold leading-tight text-gray-900">
              DCFD Front Desk
              <span className="rounded bg-amber/20 px-1.5 py-0.5 text-sm font-bold uppercase tracking-caps text-amber-dark">
                Demo
              </span>
            </p>
            <p className="text-sm leading-tight text-blue">
              Front Desk · usually instant
            </p>
          </div>
        </div>
        <div className="flex items-center gap-3">
          {started && (
            <button
              type="button"
              onClick={newChat}
              aria-label="Start a new chat"
              className="flex items-center gap-1 text-sm font-medium text-gray-700 transition-colors hover:text-gray-800 hover:cursor-pointer"
            >
              <ComposeIcon /> New
            </button>
          )}
          <Link
            href="/operator"
            className="text-sm font-medium text-gray-500 hover:text-gray-700"
          >
            Staff →
          </Link>
        </div>
      </header>

      <div
        ref={scrollRef}
        className="flex-1 space-y-4 overflow-y-auto px-4 py-5"
      >
        {!started && <Welcome onPick={ask} />}
        {messages.map((m, i) => (
          <MessageView key={i} message={m} onAsk={ask} onRetry={retry} />
        ))}
        {pending && <TypingIndicator />}
        {/* A single persistent presence: waits under the pills in the zero-state,
            then sits just below the latest message as the conversation goes. */}
        <BotPresence started={started} pending={pending} />
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          ask(input);
        }}
        className="flex items-center gap-2 border-t border-gray-300 px-3 py-3"
      >
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Ask the front desk anything…"
          className="flex-1 rounded-full border border-gray-400 bg-gray-50 px-4 py-2.5 text-md text-gray-900 outline-none placeholder:text-gray-700 focus:border-blue focus:bg-white"
        />
        <button
          type="submit"
          disabled={pending || !input.trim()}
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-blue text-white transition-colors hover:bg-blue-dark disabled:opacity-80"
          aria-label="Send"
        >
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M5 12h14M13 6l6 6-6 6" />
          </svg>
        </button>
      </form>

      <p className="border-t border-gray-300 px-4 py-2 text-center text-sm leading-snug text-gray-500">
        {DEMO_NOTICE}
      </p>
    </div>
  );
}

function Welcome({ onPick }: { onPick: (q: string) => void }) {
  return (
    <div className="pt-6">
      <h1 className="text-xl font-semibold text-gray-900">Hi there!</h1>
      <p className="mt-1 text-md text-gray-700">
        I&apos;m {CENTER.shortName}{" "} assistant. Ask me anything from our family handbook — hours,
        holidays, illness policy, enrollment — and I&apos;ll point you to exactly where it&apos;s
        covered.
      </p>
      <div className="mt-5 flex flex-col gap-2">
        {SUGGESTED_QUESTIONS.map((q) => (
          <button
            key={q}
            onClick={() => onPick(q)}
            className="rounded-2xl border border-gray-200 bg-gray-50 px-4 py-2.5 text-left text-md text-gray-700 transition-colors hover:border-blue-muted hover:bg-blue/5"
          >
            {q}
          </button>
        ))}
      </div>
    </div>
  );
}

function MessageView({
  message,
  onAsk,
  onRetry,
}: {
  message: Message;
  onAsk: (q: string) => void;
  onRetry: (id: string, question: string) => void;
}) {
  if (message.role === 'user') {
    return (
      <div className="flex justify-end">
        <div className="max-w-[80%] rounded-2xl rounded-br-md bg-blue px-4 py-2.5 text-md text-white">
          {message.text}
        </div>
      </div>
    );
  }
  if (message.role === 'error') {
    if (message.kind === 'rate_limited') {
      return (
        <RateLimitNotice
          retryAfterSeconds={message.retryAfterSeconds}
          onRetry={() => onRetry(message.id, message.question)}
        />
      );
    }
    return (
      <div className="rounded-2xl bg-amber/10 px-4 py-3 text-md text-gray-900">
        Sorry — something went wrong. Please call us at{' '}
        <a href={`tel:${CENTER.phone}`} className="font-medium underline">
          {CENTER.phone}
        </a>
        .
      </div>
    );
  }
  return (
    <div className="space-y-2">
      <AssistantAnswer result={message.result} onAsk={onAsk} />
      {/* A clarify is a question back to the parent, not an answer to rate. */}
      {message.result.answer.status !== 'clarify' && (
        <FeedbackControl
          id={message.id}
          question={message.question}
          result={message.result}
        />
      )}
    </div>
  );
}

/**
 * Thumbs up/down on an assistant answer. Thumbs-up is local-only (a quiet
 * acknowledgement). Thumbs-down flags the answer immediately — posting the full
 * snapshot — then reveals an optional comment box; submitting the comment posts
 * the same id again so the latest event (with the comment) wins server-side.
 * The vote is a local toggle; un-voting never deletes the server record.
 */
function FeedbackControl({
  id,
  question,
  result,
}: {
  id: string;
  question: string;
  result: ChatResult;
}) {
  const [vote, setVote] = useState<'up' | 'down' | null>(null);
  const [comment, setComment] = useState('');
  const [commentSent, setCommentSent] = useState(false);

  function post(extra: { comment?: string }) {
    fetch('/api/chat/feedback', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id,
        question,
        answer: result.answer,
        sources: result.sources,
        ...extra,
      }),
    }).catch(() => {
      // best-effort — a dropped feedback ping must never disrupt the chat
    });
  }

  function thumbUp() {
    setVote((v) => (v === 'up' ? null : 'up'));
  }

  function thumbDown() {
    if (vote === 'down') {
      setVote(null); // un-flag locally; server keeps its append-only record
      return;
    }
    setVote('down');
    post({}); // flag immediately; the comment is a bonus
  }

  function sendComment() {
    post({ comment });
    setCommentSent(true);
  }

  return (
    <div className="pl-1">
      <div className="flex items-center gap-1.5">
        <span className="text-sm text-gray">Was this helpful?</span>
        <button
          type="button"
          onClick={thumbUp}
          aria-pressed={vote === 'up'}
          aria-label="Helpful"
          className={`rounded-md p-1 transition-colors hover:bg-gray-100 hover:text-gray ${
            vote === 'up' ? 'text-teal' : 'text-gray-500'
          }`}
        >
          <ThumbIcon up />
        </button>
        <button
          type="button"
          onClick={thumbDown}
          aria-pressed={vote === 'down'}
          aria-label="Not helpful"
          className={`rounded-md p-1 transition-colors hover:bg-gray-100 hover:text-gray ${
            vote === 'down' ? 'text-red' : 'text-gray-500'
          }`}
        >
          <ThumbIcon />
        </button>
      </div>

      {vote === 'down' && !commentSent && (
        <div className="mt-2 max-w-[85%]">
          <textarea
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            rows={2}
            placeholder="What was wrong? (optional)"
            className="w-full rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-sm text-gray-800 outline-none focus:border-teal focus:bg-white"
          />
          <button
            type="button"
            onClick={sendComment}
            disabled={!comment.trim()}
            className="mt-1 rounded-md bg-teal px-2.5 py-1 text-sm font-medium text-white transition-colors hover:bg-teal-dark disabled:opacity-40"
          >
            Send feedback
          </button>
        </div>
      )}

      {vote === 'down' && commentSent && (
        <p className="mt-1.5 text-sm text-gray-500">Thanks — we&apos;ve flagged this for our staff.</p>
      )}
    </div>
  );
}

function AssistantAnswer({ result, onAsk }: { result: ChatResult; onAsk: (q: string) => void }) {
  const { answer, sources } = result;

  if (answer.status === 'clarify') {
    return (
      <div className="rounded-2xl rounded-bl-md bg-gray-100 px-4 py-3">
        <p className="text-md text-gray-800">{answer.clarifyPrompt}</p>
        <div className="mt-3 flex flex-col gap-2">
          {answer.options.map((opt) => (
            <button
              key={opt.query}
              onClick={() => onAsk(opt.query)}
              className="rounded-2xl border border-gray-200 bg-white px-4 py-2.5 text-left text-md text-gray-700 transition-colors hover:border-blue-muted hover:bg-blue/5"
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>
    );
  }

  if (answer.status === 'escalate') {
    return (
      <div className="space-y-2">
        <div className="rounded-2xl rounded-bl-md border border-red/30 bg-red/10 px-4 py-3">
          <p className="flex items-center gap-1.5 text-md font-semibold text-red-dark">
            <DotIcon /> This may need a person
          </p>
          <p className="mt-1 text-md text-red-dark">
            For your child&apos;s safety, please call us now at{' '}
            <a href={`tel:${CENTER.phone}`} className="font-semibold underline">
              {CENTER.phone}
            </a>
            . Every child is different and our staff can help right away.
          </p>
        </div>
        {answer.answer && (
          <div className="rounded-2xl rounded-bl-md bg-gray-100 px-4 py-3">
            <p className="mb-1 text-sm font-medium uppercase tracking-caps text-gray-500">
              From our handbook
            </p>
            <p className="whitespace-pre-line text-md text-gray-800">{answer.answer}</p>
            <SourcePills sources={sources} />
          </div>
        )}
      </div>
    );
  }

  if (answer.status === 'unsure') {
    return (
      <div className="rounded-2xl rounded-bl-md bg-gray-100 px-4 py-3">
        <p className="text-md text-gray-800">
          I don&apos;t have that in our handbook yet, so I don&apos;t want to guess. I&apos;ve
          flagged it for our staff — they&apos;ll get an answer added. In the meantime you can reach
          us at{' '}
          <a href={`tel:${CENTER.phone}`} className="font-medium text-blue underline">
            {CENTER.phone}
          </a>
          .
        </p>
      </div>
    );
  }

  return (
    <div className="rounded-2xl rounded-bl-md bg-gray-100 px-4 py-3">
      <p className="whitespace-pre-line text-md text-gray-800">{answer.answer}</p>
      <SourcePills sources={sources} />
    </div>
  );
}

function SourcePills({ sources }: { sources: Source[] }) {
  if (sources.length === 0) return null;
  return (
    <div className="mt-2.5 flex flex-col gap-1.5">
      {sources.map((s) => (
        <SourcePill key={s.id} source={s} />
      ))}
    </div>
  );
}

/**
 * A tappable citation. Collapsed it shows the entry title (book icon + chevron);
 * expanded it reveals the exact handbook passage that grounded the answer —
 * making the structural-groundedness mechanism visible to the parent.
 */
function SourcePill({ source }: { source: Source }) {
  const [expanded, setExpanded] = useState(false);
  return (
    <div>
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        aria-expanded={expanded}
        className="inline-flex max-w-full items-center gap-1 rounded-full bg-white px-2.5 py-1 text-sm font-medium text-gray-700 ring-1 ring-gray-200 transition-colors hover:text-gray-700 hover:ring-gray-300"
      >
        <BookIcon />
        <span className="truncate">{source.title}</span>
        <ChevronIcon expanded={expanded} />
      </button>
      {expanded && (
        <div className="mt-1.5 rounded-xl bg-white p-3 ring-1 ring-gray-200">
          <p className="mb-1 text-sm font-semibold text-gray-700">{source.title}</p>
          <p className="max-h-48 overflow-y-auto whitespace-pre-line text-sm leading-relaxed text-gray-500">
            {source.excerpt || 'No passage available for this source.'}
          </p>
        </div>
      )}
    </div>
  );
}

/** Fallback wait when the API didn't tell us how long to back off. */
const DEFAULT_RETRY_SECONDS = 30;

/**
 * Warm rate-limit recovery: counts down the API-suggested wait, then re-asks the
 * question automatically (once — guarded by a ref so re-renders can't double-fire).
 * Cancel stops the timer and leaves a manual "Try again" instead. The countdown
 * resets if this notice is restored from sessionStorage on reload — at most one
 * extra retry per limit hit, never a tight loop, since each failure yields a
 * fresh notice.
 */
function RateLimitNotice({
  retryAfterSeconds,
  onRetry,
}: {
  retryAfterSeconds?: number;
  onRetry: () => void;
}) {
  const initial = retryAfterSeconds ?? DEFAULT_RETRY_SECONDS;
  const [remaining, setRemaining] = useState(initial);
  const [cancelled, setCancelled] = useState(false);
  const fired = useRef(false);

  function fire() {
    if (fired.current) return;
    fired.current = true;
    onRetry();
  }

  useEffect(() => {
    if (cancelled) return;
    if (remaining <= 0) {
      fire();
      return;
    }
    const t = setTimeout(() => setRemaining((s) => s - 1), 1000);
    return () => clearTimeout(t);
    // fire() is ref-guarded; onRetry identity changes are harmless.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [remaining, cancelled]);

  const pct = initial > 0 ? Math.max(0, Math.min(1, remaining / initial)) : 0;

  return (
    <div className="rounded-2xl rounded-bl-md bg-amber/10 px-4 py-3">
      <p className="text-md text-gray-800">
        We&apos;re getting a lot of questions right now.
      </p>
      {/* Demo-honest attribution: the parent sees the warm line above; a reviewer
          poking at the prototype sees this is a free-tier quota cap, not an app bug. */}
      <p className="mt-1 text-sm text-gray">
        Demo note: this prototype runs on Gemini&apos;s free tier, which limits
        requests per minute — not an app error. It clears on its own.
      </p>
      {cancelled ? (
        <button
          type="button"
          onClick={fire}
          className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-blue px-3.5 py-1.5 text-sm font-medium text-white transition-colors hover:bg-blue-dark"
        >
          <RetryIcon /> Try again
        </button>
      ) : (
        <>
          <p className="mt-0.5 text-sm text-gray-500">
            Retrying automatically in {remaining}s…
          </p>
          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-amber/20">
            <div
              className="h-full rounded-full bg-amber transition-[width] duration-1000 ease-linear"
              style={{ width: `${pct * 100}%` }}
            />
          </div>
          <div className="mt-2 flex items-center gap-3">
            <button
              type="button"
              onClick={fire}
              className="text-sm font-medium text-blue hover:text-blue-dark"
            >
              Try now
            </button>
            <button
              type="button"
              onClick={() => setCancelled(true)}
              className="text-sm font-medium text-gray-500 hover:text-gray-700"
            >
              Cancel
            </button>
          </div>
        </>
      )}
    </div>
  );
}

function RetryIcon() {
  return (
    <svg
      width="13"
      height="13"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
      <path d="M3 3v5h5" />
    </svg>
  );
}

/**
 * The assistant's standing presence at the foot of the thread. Caption follows
 * state: greeting in the zero-state, "Thinking…" while a request is in flight,
 * and a quiet "here to help" once a conversation is underway.
 */
function BotPresence({ started, pending }: { started: boolean; pending: boolean }) {
  const caption = pending
    ? 'Thinking…'
    : started
      ? 'Front desk · here to help'
      : 'Ready when you are';
  return (
    <div className="flex items-center gap-2.5 pt-1">
      <BotAvatar size={60} thinking={pending} />
      <span className="text-sm text-gray-600">{caption}</span>
    </div>
  );
}

function TypingIndicator() {
  return (
    <div className="flex gap-1 rounded-2xl rounded-bl-md bg-gray-100 px-4 py-3.5 w-fit">
      {[0, 150, 300].map((d) => (
        <span
          key={d}
          className="h-2 w-2 animate-bounce rounded-full bg-gray-400"
          style={{ animationDelay: `${d}ms` }}
        />
      ))}
    </div>
  );
}

function BookIcon() {
  return (
    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20M4 19.5A2.5 2.5 0 0 0 6.5 22H20V2H6.5A2.5 2.5 0 0 0 4 4.5z" />
    </svg>
  );
}

function ChevronIcon({ expanded }: { expanded: boolean }) {
  return (
    <svg
      width="11"
      height="11"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`shrink-0 transition-transform ${expanded ? 'rotate-180' : ''}`}
      aria-hidden="true"
    >
      <path d="m6 9 6 6 6-6" />
    </svg>
  );
}

function DotIcon() {
  return <span className="inline-block h-2 w-2 rounded-full bg-red" />;
}

function ThumbIcon({ up = false }: { up?: boolean }) {
  return (
    <svg
      width="15"
      height="15"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={up ? '' : 'rotate-180'}
      aria-hidden="true"
    >
      <path d="M7 10v12" />
      <path d="M15 5.88 14 10h5.83a2 2 0 0 1 1.92 2.56l-2.33 8A2 2 0 0 1 17.5 22H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h2.76a2 2 0 0 0 1.79-1.11L12 2a3.13 3.13 0 0 1 3 3.88Z" />
    </svg>
  );
}

function ComposeIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 20h9" />
      <path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z" />
    </svg>
  );
}
