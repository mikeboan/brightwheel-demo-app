import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createGeminiLog,
  describePrompt,
  extractQuota,
  resolveLogConfig,
  tokensOf,
} from './geminiLog.ts';

// The impure edge (clock + console) is injectable, so the whole module is
// unit-testable without a network call or real env mutation.

test('resolveLogConfig: on by default in dev, off in production', () => {
  assert.deepEqual(resolveLogConfig({ NODE_ENV: 'development' }), {
    enabled: true,
    verbose: false,
  });
  assert.deepEqual(resolveLogConfig({ NODE_ENV: 'production' }), {
    enabled: false,
    verbose: false,
  });
  assert.deepEqual(resolveLogConfig({}), { enabled: true, verbose: false });
});

test('resolveLogConfig: GEMINI_LOG overrides the env default either way', () => {
  // off-switch wins even in dev
  assert.equal(
    resolveLogConfig({ NODE_ENV: 'development', GEMINI_LOG: 'off' }).enabled,
    false,
  );
  assert.equal(
    resolveLogConfig({ NODE_ENV: 'development', GEMINI_LOG: '0' }).enabled,
    false,
  );
  // on-switch wins even in prod
  assert.equal(
    resolveLogConfig({ NODE_ENV: 'production', GEMINI_LOG: 'on' }).enabled,
    true,
  );
  assert.equal(
    resolveLogConfig({ NODE_ENV: 'production', GEMINI_LOG: '1' }).enabled,
    true,
  );
});

test('resolveLogConfig: verbose enables full-prompt logging', () => {
  assert.deepEqual(resolveLogConfig({ GEMINI_LOG: 'verbose' }), {
    enabled: true,
    verbose: true,
  });
  assert.deepEqual(resolveLogConfig({ GEMINI_LOG: 'full' }), {
    enabled: true,
    verbose: true,
  });
});

test('describePrompt: previews by default, full text when verbose', () => {
  const long = 'x'.repeat(500);
  const preview = describePrompt(long, false);
  assert.equal(preview.promptChars, 500);
  assert.equal((preview.preview as string).length, 301); // 300 + ellipsis
  assert.equal(preview.prompt, undefined);

  const verbose = describePrompt(long, true);
  assert.equal(verbose.prompt, long);
  assert.equal(verbose.preview, undefined);
});

test('tokensOf: maps usageMetadata, omitting absent cache count', () => {
  assert.deepEqual(
    tokensOf({
      promptTokenCount: 100,
      candidatesTokenCount: 20,
      totalTokenCount: 120,
    }),
    { prompt: 100, output: 20, total: 120 },
  );
  assert.deepEqual(
    tokensOf({
      promptTokenCount: 100,
      candidatesTokenCount: 20,
      totalTokenCount: 120,
      cachedContentTokenCount: 30,
    }),
    { prompt: 100, output: 20, total: 120, cached: 30 },
  );
  assert.equal(tokensOf(undefined), undefined);
});

test('extractQuota: pulls status, retryDelay, and violations from a 429', () => {
  const err = Object.assign(new Error('Too Many Requests'), {
    status: 429,
    statusText: 'Too Many Requests',
    errorDetails: [
      {
        '@type': 'type.googleapis.com/google.rpc.QuotaFailure',
        violations: [{ quotaMetric: 'generate_requests', quotaId: 'free' }],
      },
      {
        '@type': 'type.googleapis.com/google.rpc.RetryInfo',
        retryDelay: '38s',
      },
      {
        '@type': 'type.googleapis.com/google.rpc.ErrorInfo',
        reason: 'RATE_LIMIT_EXCEEDED',
      },
    ],
  });
  assert.deepEqual(extractQuota(err), {
    status: 429,
    statusText: 'Too Many Requests',
    retryDelay: '38s',
    reasons: ['RATE_LIMIT_EXCEEDED'],
    violations: [{ quotaMetric: 'generate_requests', quotaId: 'free' }],
  });
});

test('extractQuota: returns undefined for a plain error', () => {
  assert.equal(extractQuota(new Error('boom')), undefined);
  assert.equal(extractQuota('boom'), undefined);
  assert.equal(extractQuota(null), undefined);
});

test('createGeminiLog: disabled is a transparent pass-through (no logging)', async () => {
  const lines: string[] = [];
  const log = createGeminiLog({
    config: { enabled: false, verbose: false },
    sink: (l) => lines.push(l),
    clock: () => 0,
  });
  const result = await log.call('answer', { model: 'm' }, async () => 42);
  assert.equal(result, 42);
  assert.deepEqual(lines, []);
});

test('createGeminiLog: logs request then response with elapsed + resMeta', async () => {
  const lines: string[] = [];
  let t = 1000;
  const log = createGeminiLog({
    config: { enabled: true, verbose: false },
    sink: (l) => lines.push(l),
    clock: () => (t += 50),
  });

  const result = await log.call(
    'embed',
    { model: 'e', texts: 3 },
    async () => ['v'],
    (r) => ({ vectors: r.length }),
  );

  assert.deepEqual(result, ['v']);
  assert.equal(lines.length, 2);
  assert.match(lines[0], /^\[gemini\] /);
  const req = JSON.parse(lines[0].replace('[gemini] ', ''));
  const res = JSON.parse(lines[1].replace('[gemini] ', ''));
  assert.deepEqual(req, { op: 'embed', phase: 'request', model: 'e', texts: 3 });
  assert.equal(res.op, 'embed');
  assert.equal(res.phase, 'response');
  assert.equal(res.vectors, 1);
  assert.equal(typeof res.ms, 'number');
});

test('createGeminiLog: logs quota info on failure and rethrows', async () => {
  const lines: string[] = [];
  const log = createGeminiLog({
    config: { enabled: true, verbose: false },
    sink: (l) => lines.push(l),
    clock: () => 0,
  });

  const err = Object.assign(new Error('429'), {
    status: 429,
    errorDetails: [
      {
        '@type': 'type.googleapis.com/google.rpc.RetryInfo',
        retryDelay: '12s',
      },
    ],
  });

  await assert.rejects(
    () =>
      log.call('answer', { model: 'm' }, async () => {
        throw err;
      }),
    /429/,
  );

  const errLine = JSON.parse(lines[1].replace('[gemini] ', ''));
  assert.equal(errLine.phase, 'error');
  assert.equal(errLine.quota.status, 429);
  assert.equal(errLine.quota.retryDelay, '12s');
});
