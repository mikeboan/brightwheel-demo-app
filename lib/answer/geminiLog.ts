import type { UsageMetadata } from '@google/generative-ai';

/**
 * Operational logging for the Gemini edge. On the free tier the painful part is
 * *visibility*: which calls fired, how many tokens they cost, and — when a 429
 * lands — how long the quota says to back off. This module gives every Gemini
 * adapter a single `call` wrapper that logs the request, then the token usage on
 * success or the quota/retry info on failure.
 *
 * Split into a pure core (config resolution + error parsing + record building,
 * all unit-tested) and a thin impure edge (`createGeminiLog`, which owns the
 * clock and `console`). When logging is disabled the wrapper adds zero overhead
 * — it just awaits the call — so it is safe to leave wired in production.
 *
 * Note on "headers": the @google/generative-ai SDK (v0.24) surfaces no response
 * headers on the success path, so the observable signals are `usageMetadata`
 * (token counts) on success and the structured `errorDetails` (QuotaFailure /
 * RetryInfo) on a failed call. We log both.
 */

/** Whether logging runs at all, and whether it includes full prompt text. */
export type LogConfig = { enabled: boolean; verbose: boolean };

/**
 * Resolve logging behavior from the environment. Default: ON everywhere except
 * production (so it's there for local/demo work without being asked), OFF in
 * production. `GEMINI_LOG` overrides either way — the prod off-switch *and* the
 * way to crank up detail:
 *   off|false|0|no      -> disabled (the prod default; also forces it off in dev)
 *   verbose|full|debug  -> enabled, logs full prompt text (not just a preview)
 *   on|true|1|yes|...    -> enabled with previews
 */
export function resolveLogConfig(env: {
  GEMINI_LOG?: string;
  NODE_ENV?: string;
}): LogConfig {
  const raw = env.GEMINI_LOG?.trim().toLowerCase();

  if (raw === undefined || raw === '') {
    return { enabled: env.NODE_ENV !== 'production', verbose: false };
  }
  if (['off', 'false', '0', 'no'].includes(raw)) {
    return { enabled: false, verbose: false };
  }
  if (['verbose', 'full', 'debug'].includes(raw)) {
    return { enabled: true, verbose: true };
  }
  return { enabled: true, verbose: false };
}

/** Quota / rate-limit signal pulled out of a failed Gemini call. */
export type QuotaInfo = {
  status?: number;
  statusText?: string;
  retryDelay?: string; // e.g. "38s" — how long the API says to wait
  reasons?: string[]; // e.g. "RATE_LIMIT_EXCEEDED"
  violations?: unknown[]; // raw QuotaFailure.violations, for the metric/limit
};

/**
 * Best-effort extraction of quota/rate info from a thrown Gemini error. Structural
 * (duck-typed) rather than `instanceof GoogleGenerativeAIFetchError` so it stays
 * decoupled from the SDK's class identity and survives re-wrapping. Returns
 * undefined when the error carries no recognizable HTTP/quota detail.
 */
export function extractQuota(err: unknown): QuotaInfo | undefined {
  if (err === null || typeof err !== 'object') return undefined;
  const e = err as {
    status?: unknown;
    statusText?: unknown;
    errorDetails?: unknown;
  };

  const status = typeof e.status === 'number' ? e.status : undefined;
  const statusText =
    typeof e.statusText === 'string' ? e.statusText : undefined;
  const details = Array.isArray(e.errorDetails) ? e.errorDetails : [];

  let retryDelay: string | undefined;
  const reasons: string[] = [];
  let violations: unknown[] | undefined;

  for (const d of details) {
    if (d === null || typeof d !== 'object') continue;
    const detail = d as Record<string, unknown>;
    const type = String(detail['@type'] ?? '');

    if (type.endsWith('RetryInfo') && typeof detail.retryDelay === 'string') {
      retryDelay = detail.retryDelay;
    }
    if (type.endsWith('QuotaFailure') && Array.isArray(detail.violations)) {
      violations = detail.violations;
    }
    if (typeof detail.reason === 'string') reasons.push(detail.reason);
  }

  if (
    status === undefined &&
    statusText === undefined &&
    retryDelay === undefined &&
    reasons.length === 0 &&
    violations === undefined
  ) {
    return undefined;
  }
  return {
    status,
    statusText,
    retryDelay,
    reasons: reasons.length ? reasons : undefined,
    violations,
  };
}

/** Token counts pulled from a generateContent response's usageMetadata. */
export function tokensOf(
  usage: UsageMetadata | undefined,
): Record<string, number> | undefined {
  if (!usage) return undefined;
  return {
    prompt: usage.promptTokenCount,
    output: usage.candidatesTokenCount,
    total: usage.totalTokenCount,
    ...(usage.cachedContentTokenCount
      ? { cached: usage.cachedContentTokenCount }
      : {}),
  };
}

const PREVIEW_CHARS = 300;

/** Describe a prompt for the request log: its size, plus text per verbosity. */
export function describePrompt(
  prompt: string,
  verbose: boolean,
): Record<string, unknown> {
  return {
    promptChars: prompt.length,
    ...(verbose
      ? { prompt }
      : {
          preview:
            prompt.length > PREVIEW_CHARS
              ? prompt.slice(0, PREVIEW_CHARS) + '…'
              : prompt,
        }),
  };
}

/** Metadata describing a request before it goes out. */
export type RequestMeta = Record<string, unknown>;

/** The logging facility a Gemini adapter calls into. */
export type GeminiLog = {
  enabled: boolean;
  verbose: boolean;
  /**
   * Run `op` while logging it. When disabled this is a transparent pass-through.
   * `resMeta` pulls response-side fields to log (token counts, vector dims, …);
   * on a throw we log the elapsed time and any quota/retry info, then rethrow so
   * callers' degradation handling is unchanged.
   */
  call<T>(
    op: string,
    meta: RequestMeta,
    run: () => Promise<T>,
    resMeta?: (result: T) => Record<string, unknown>,
  ): Promise<T>;
};

type Sink = (line: string) => void;
type Clock = () => number;

/**
 * Build a logger from the ambient environment. The clock and sink are injectable
 * for tests; the defaults are the real `Date.now` / `console.log`. Each log line
 * is a single greppable `[gemini]` tag followed by a JSON record.
 */
export function createGeminiLog(opts?: {
  config?: LogConfig;
  sink?: Sink;
  clock?: Clock;
}): GeminiLog {
  const { enabled, verbose } =
    opts?.config ?? resolveLogConfig(process.env);
  const sink = opts?.sink ?? ((line) => console.log(line));
  const clock = opts?.clock ?? (() => Date.now());

  const emit = (record: Record<string, unknown>): void => {
    sink(`[gemini] ${JSON.stringify(record)}`);
  };

  return {
    enabled,
    verbose,
    async call(op, meta, run, resMeta) {
      if (!enabled) return run();

      emit({ op, phase: 'request', ...meta });
      const startedAt = clock();
      try {
        const result = await run();
        emit({
          op,
          phase: 'response',
          ms: clock() - startedAt,
          ...(resMeta ? resMeta(result) : {}),
        });
        return result;
      } catch (err) {
        emit({
          op,
          phase: 'error',
          ms: clock() - startedAt,
          message: err instanceof Error ? err.message : String(err),
          ...(extractQuota(err) ? { quota: extractQuota(err) } : {}),
        });
        throw err;
      }
    },
  };
}
