import test from "node:test";
import assert from "node:assert/strict";
import { parseRetryAfter, decideRetry } from "../dist/index.js";

// 基準時刻: 2026-10-21 07:00:00 GMT
const NOW = Date.parse("Wed, 21 Oct 2026 07:00:00 GMT");
const MINUTE = 60 * 1000;
const DAY_MS = 86400 * 1000;
const HOUR_MS = 3600 * 1000;

test("Retry-After の秒数は nowMs に加算した時刻を返す", () => {
  assert.equal(parseRetryAfter("120", NOW), NOW + 120 * 1000);
  assert.equal(parseRetryAfter("0", NOW), NOW);
});

test("Retry-After の HTTP 日付はその時刻のミリ秒を返す", () => {
  assert.equal(parseRetryAfter("Wed, 21 Oct 2026 07:28:00 GMT", NOW), NOW + 28 * MINUTE);
});

test("Retry-After の HTTP 日付が過去なら nowMs を返す", () => {
  assert.equal(parseRetryAfter("Wed, 21 Oct 2026 06:00:00 GMT", NOW), NOW);
});

test("Retry-After の不正値・負・小数・空・undefined は null を返す", () => {
  assert.equal(parseRetryAfter(undefined, NOW), null);
  assert.equal(parseRetryAfter("", NOW), null);
  assert.equal(parseRetryAfter("-1", NOW), null);
  assert.equal(parseRetryAfter("1.5", NOW), null);
  assert.equal(parseRetryAfter("abc", NOW), null);
  assert.equal(parseRetryAfter("Wed, 99 Foo 2026 07:28:00 GMT", NOW), null);
});

test("Retry-After の秒数は1日（86400秒）で切り捨てる", () => {
  assert.equal(parseRetryAfter("999999", NOW), NOW + DAY_MS);
  assert.equal(parseRetryAfter("86400", NOW), NOW + DAY_MS);
});

test("Retry-After の HTTP 日付も1日を超える場合は1日で切り捨てる", () => {
  assert.equal(parseRetryAfter("Thu, 22 Oct 2026 07:00:00 GMT", NOW), NOW + DAY_MS);
});

test("429 と 503 は再試行し、404 は再試行しない", () => {
  const base = { attempt: 1, maxAttempts: 3, baseDelayMs: 100, nowMs: NOW };
  assert.equal(decideRetry({ ...base, status: 429 }).retry, true);
  assert.equal(decideRetry({ ...base, status: 503 }).retry, true);
  assert.deepEqual(decideRetry({ ...base, status: 404 }), {
    retry: false,
    reason: "not_retryable",
  });
  assert.deepEqual(decideRetry({ ...base, status: 200 }), {
    retry: false,
    reason: "not_retryable",
  });
});

test("networkError は再試行する", () => {
  const r = decideRetry({ attempt: 1, maxAttempts: 3, baseDelayMs: 100, nowMs: NOW, networkError: true });
  assert.deepEqual(r, { retry: true, delayMs: 100, nextAttemptAt: NOW + 100 });
});

test("attempt が maxAttempts に達したら attempts_exhausted を返す", () => {
  const r = decideRetry({ status: 503, attempt: 3, maxAttempts: 3, baseDelayMs: 100, nowMs: NOW });
  assert.deepEqual(r, { retry: false, reason: "attempts_exhausted" });
});

test("遅延は baseDelayMs から指数的に増える（100, 200, 400）", () => {
  const delays = [1, 2, 3].map((attempt) => {
    const r = decideRetry({ status: 500, attempt, maxAttempts: 10, baseDelayMs: 100, nowMs: NOW });
    assert.equal(r.retry, true);
    assert.equal(r.nextAttemptAt, NOW + r.delayMs);
    return r.delayMs;
  });
  assert.deepEqual(delays, [100, 200, 400]);
});

test("retryAfterMs が数で与えられればバックオフより優先する", () => {
  const r = decideRetry({
    status: 429,
    attempt: 1,
    maxAttempts: 3,
    baseDelayMs: 100,
    nowMs: NOW,
    retryAfterMs: NOW + 2000,
  });
  assert.deepEqual(r, { retry: true, delayMs: 2000, nextAttemptAt: NOW + 2000 });
});

test("retryAfterMs が現在時刻より前なら待ち時間は0", () => {
  const r = decideRetry({
    status: 429,
    attempt: 1,
    maxAttempts: 3,
    baseDelayMs: 100,
    nowMs: NOW,
    retryAfterMs: NOW - 5000,
  });
  assert.deepEqual(r, { retry: true, delayMs: 0, nextAttemptAt: NOW });
});

test("待ち時間は1時間（3600000ミリ秒）で切り捨てる", () => {
  const r = decideRetry({ status: 503, attempt: 20, maxAttempts: 30, baseDelayMs: 1000, nowMs: NOW });
  assert.deepEqual(r, { retry: true, delayMs: HOUR_MS, nextAttemptAt: NOW + HOUR_MS });
});

test("不正な入力は TypeError か RangeError を投げる", () => {
  const base = { status: 503, attempt: 1, maxAttempts: 3, baseDelayMs: 100, nowMs: NOW };
  assert.throws(() => decideRetry({ ...base, attempt: 0 }), RangeError);
  assert.throws(() => decideRetry({ ...base, attempt: 1.5 }), TypeError);
  assert.throws(() => decideRetry({ ...base, maxAttempts: "3" }), TypeError);
  assert.throws(() => decideRetry({ ...base, baseDelayMs: -1 }), RangeError);
  assert.throws(() => decideRetry({ ...base, nowMs: Number.NaN }), TypeError);
  assert.throws(() => decideRetry({ ...base, retryAfterMs: "x" }), TypeError);
});
