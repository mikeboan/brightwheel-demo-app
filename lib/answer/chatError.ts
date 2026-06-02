import { extractQuota } from './geminiLog.ts';

/**
 * What went wrong when `store.ask` throws, as far as the parent-facing chat
 * cares. A discriminated union so the route can map it to an HTTP status and
 * the UI can choose its copy/recovery without re-parsing the raw SDK error.
 *
 *   rate_limited — Gemini returned a 429 (free-tier quota). Transient; the
 *                  caller should back off and retry. `retryAfterSeconds` is the
 *                  API's own suggested wait, when it gave one.
 *   unavailable  — anything else (bad key, 5xx, timeout, parse error). Not
 *                  something the parent can fix by waiting.
 */
export type ChatError =
  | { kind: 'rate_limited'; retryAfterSeconds?: number }
  | { kind: 'unavailable' };

/**
 * Parse Gemini's RetryInfo.retryDelay (e.g. "38s", "1.5s") into whole seconds,
 * rounding up so we never under-wait. Returns undefined for a missing or
 * unrecognized value — the unit must be present.
 */
export function parseRetryDelaySeconds(
  retryDelay: string | undefined,
): number | undefined {
  if (!retryDelay) return undefined;
  const match = /^(\d+(?:\.\d+)?)s$/.exec(retryDelay.trim());
  if (!match) return undefined;
  return Math.ceil(Number(match[1]));
}

/**
 * Classify a thrown error from the answer path. Reuses `extractQuota` (the same
 * duck-typed parser the logger uses) so a 429 — by HTTP status or by a
 * RATE_LIMIT_EXCEEDED reason — becomes `rate_limited`; everything else is
 * `unavailable`.
 */
export function classifyChatError(err: unknown): ChatError {
  const quota = extractQuota(err);
  const isRateLimited =
    quota?.status === 429 ||
    (quota?.reasons?.includes('RATE_LIMIT_EXCEEDED') ?? false);

  if (isRateLimited) {
    return {
      kind: 'rate_limited',
      retryAfterSeconds: parseRetryDelaySeconds(quota?.retryDelay),
    };
  }
  return { kind: 'unavailable' };
}
