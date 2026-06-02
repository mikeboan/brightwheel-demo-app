import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classifyChatError, parseRetryDelaySeconds } from './chatError.ts';

// Synthetic Gemini-shaped errors. The SDK attaches `status` and structured
// `errorDetails` (RetryInfo / QuotaFailure); we duck-type the same shape here
// so the classifier is unit-testable without a network call.
function quotaError(opts: {
  status?: number;
  retryDelay?: string;
  reason?: string;
}): Error {
  const details: Record<string, unknown>[] = [];
  if (opts.retryDelay !== undefined) {
    details.push({
      '@type': 'type.googleapis.com/google.rpc.RetryInfo',
      retryDelay: opts.retryDelay,
    });
  }
  if (opts.reason !== undefined) {
    details.push({
      '@type': 'type.googleapis.com/google.rpc.QuotaFailure',
      reason: opts.reason,
    });
  }
  return Object.assign(new Error('429 Too Many Requests'), {
    status: opts.status,
    errorDetails: details,
  });
}

test('parseRetryDelaySeconds: parses the API "Ns" form, ceils fractions', () => {
  assert.equal(parseRetryDelaySeconds('38s'), 38);
  assert.equal(parseRetryDelaySeconds('0s'), 0);
  assert.equal(parseRetryDelaySeconds('1.5s'), 2);
});

test('parseRetryDelaySeconds: undefined/garbage -> undefined', () => {
  assert.equal(parseRetryDelaySeconds(undefined), undefined);
  assert.equal(parseRetryDelaySeconds(''), undefined);
  assert.equal(parseRetryDelaySeconds('soon'), undefined);
  assert.equal(parseRetryDelaySeconds('38'), undefined); // missing unit
});

test('classifyChatError: 429 with RetryInfo -> rate_limited with seconds', () => {
  assert.deepEqual(classifyChatError(quotaError({ status: 429, retryDelay: '38s' })), {
    kind: 'rate_limited',
    retryAfterSeconds: 38,
  });
});

test('classifyChatError: 429 without retryDelay -> rate_limited, seconds undefined', () => {
  assert.deepEqual(classifyChatError(quotaError({ status: 429 })), {
    kind: 'rate_limited',
    retryAfterSeconds: undefined,
  });
});

test('classifyChatError: RATE_LIMIT_EXCEEDED reason without numeric status -> rate_limited', () => {
  assert.deepEqual(
    classifyChatError(quotaError({ reason: 'RATE_LIMIT_EXCEEDED', retryDelay: '12s' })),
    { kind: 'rate_limited', retryAfterSeconds: 12 },
  );
});

test('classifyChatError: non-quota errors -> unavailable', () => {
  assert.deepEqual(classifyChatError(new Error('boom')), { kind: 'unavailable' });
  assert.deepEqual(classifyChatError('nope'), { kind: 'unavailable' });
  assert.deepEqual(classifyChatError(null), { kind: 'unavailable' });
  // a 500 from the API is an outage, not a rate limit
  assert.deepEqual(classifyChatError(quotaError({ status: 500 })), {
    kind: 'unavailable',
  });
});
