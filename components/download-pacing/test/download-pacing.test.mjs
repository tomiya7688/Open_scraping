import assert from "node:assert/strict";
import test from "node:test";

import { nextAllowedAt, recordRequest } from "../download-pacing.mjs";

const base = { host: "example.com", lastRequestAt: 1000, minIntervalMs: 500, nowMs: 1100 };

test("前回要求が無ければ現在時刻に許可される", () => {
  const r = nextAllowedAt({ ...base, lastRequestAt: null });
  assert.deepEqual(r, { ok: true, allowedAt: 1100, waitMs: 0 });
  assert.deepEqual(nextAllowedAt({ ...base, lastRequestAt: undefined }), { ok: true, allowedAt: 1100, waitMs: 0 });
});

test("最小間隔が未経過なら前回時刻+間隔まで待つ", () => {
  const r = nextAllowedAt(base);
  assert.deepEqual(r, { ok: true, allowedAt: 1500, waitMs: 400 });
});

test("最小間隔が経過済みなら現在時刻に許可される", () => {
  const r = nextAllowedAt({ ...base, nowMs: 2000 });
  assert.deepEqual(r, { ok: true, allowedAt: 2000, waitMs: 0 });
});

test("ちょうど間隔が経過した時刻は許可される", () => {
  const r = nextAllowedAt({ ...base, nowMs: 1500 });
  assert.deepEqual(r, { ok: true, allowedAt: 1500, waitMs: 0 });
});

test("間隔0なら現在時刻に許可される", () => {
  const r = nextAllowedAt({ ...base, minIntervalMs: 0 });
  assert.deepEqual(r, { ok: true, allowedAt: 1100, waitMs: 0 });
});

test("不正な引数は例外ではなく reason で返す", () => {
  assert.deepEqual(nextAllowedAt({ ...base, host: "" }), { ok: false, reason: "host_invalid" });
  assert.deepEqual(nextAllowedAt({ ...base, host: 3 }), { ok: false, reason: "host_invalid" });
  assert.deepEqual(nextAllowedAt({ ...base, minIntervalMs: -1 }), { ok: false, reason: "min_interval_invalid" });
  assert.deepEqual(nextAllowedAt({ ...base, minIntervalMs: NaN }), { ok: false, reason: "min_interval_invalid" });
  assert.deepEqual(nextAllowedAt({ ...base, nowMs: "1" }), { ok: false, reason: "now_invalid" });
  assert.deepEqual(nextAllowedAt({ ...base, lastRequestAt: Infinity }), { ok: false, reason: "last_request_at_invalid" });
});

test("引数を省略しても例外にならない", () => {
  assert.deepEqual(nextAllowedAt(), { ok: false, reason: "host_invalid" });
});

test("記録は取得元の項目を末尾に足した新しい配列を返す", () => {
  const log = [];
  const r = recordRequest(log, { url: "https://Example.COM:8080/a?b=1", requestedAt: 10, status: 200 });
  assert.equal(r.ok, true);
  assert.deepEqual(r.log, [
    { url: "https://Example.COM:8080/a?b=1", host: "example.com", requestedAt: 10, status: 200 }
  ]);
  assert.notEqual(r.log, log);
});

test("記録は元の配列と項目を変更しない", () => {
  const first = recordRequest([], { url: "http://a.test/", requestedAt: 1, status: 200 });
  const snapshot = JSON.stringify(first.log);
  const second = recordRequest(first.log, { url: "http://b.test/", requestedAt: 2, status: null });
  assert.equal(second.ok, true);
  assert.equal(second.log.length, 2);
  assert.equal(first.log.length, 1);
  assert.equal(JSON.stringify(first.log), snapshot);
});

test("応答が無い取得は status null で記録できる", () => {
  const r = recordRequest([], { url: "https://a.test/", requestedAt: 5, status: null });
  assert.equal(r.ok, true);
  assert.equal(r.log[0].status, null);
});

test("記録の不正な入力は reason で返す", () => {
  const good = { url: "https://a.test/", requestedAt: 1, status: 200 };
  assert.deepEqual(recordRequest({}, good), { ok: false, reason: "log_not_array" });
  assert.deepEqual(recordRequest([], null), { ok: false, reason: "entry_not_object" });
  assert.deepEqual(recordRequest([], { ...good, url: 1 }), { ok: false, reason: "url_invalid" });
  assert.deepEqual(recordRequest([], { ...good, url: "not a url" }), { ok: false, reason: "url_invalid" });
  assert.deepEqual(recordRequest([], { ...good, url: "file:///etc/passwd" }), { ok: false, reason: "url_scheme_unsupported" });
  assert.deepEqual(recordRequest([], { ...good, requestedAt: "10" }), { ok: false, reason: "requested_at_invalid" });
  assert.deepEqual(recordRequest([], { ...good, status: 99 }), { ok: false, reason: "status_invalid" });
  assert.deepEqual(recordRequest([], { ...good, status: 600 }), { ok: false, reason: "status_invalid" });
  assert.deepEqual(recordRequest([], { ...good, status: 200.5 }), { ok: false, reason: "status_invalid" });
});
