import assert from "node:assert/strict";
import test from "node:test";

import { checkProvenanceConsistency } from "../provenance-consistency-checker.mjs";

const T = "2026-01-01T00:00:00Z";
const fetches = [{ id: "f1", url: "https://example.com/a", fetchedAt: T }];

test("正常系: 整合したレコードは問題なし", () => {
  const r = checkProvenanceConsistency({
    records: [{ id: "r1", sourceUrl: "https://example.com/a", fetchedAt: T, fetchId: "f1" }],
    fetches,
  });
  assert.deepEqual(r, { ok: true, issues: [] });
});

test("duplicate_record_id: レコードidの重複を検出する", () => {
  const r = checkProvenanceConsistency({
    records: [{ id: "r1" }, { id: "r1" }],
    fetches,
  });
  assert.equal(r.ok, false);
  assert.deepEqual(r.issues, [{ recordId: "r1", code: "duplicate_record_id" }]);
});

test("missing_fetch_id: 出典URLがあるのに取得idが無い", () => {
  const r = checkProvenanceConsistency({
    records: [{ id: "r1", sourceUrl: "https://example.com/a" }],
    fetches,
  });
  assert.deepEqual(r.issues, [{ recordId: "r1", code: "missing_fetch_id" }]);
});

test("unknown_fetch: 取得idが取得記録に無い", () => {
  const r = checkProvenanceConsistency({
    records: [{ id: "r1", fetchId: "nope" }],
    fetches,
  });
  assert.deepEqual(r.issues, [{ recordId: "r1", code: "unknown_fetch" }]);
});

test("url_mismatch: 出典URLと取得URLが違う", () => {
  const r = checkProvenanceConsistency({
    records: [{ id: "r1", sourceUrl: "https://example.com/b", fetchId: "f1" }],
    fetches,
  });
  assert.deepEqual(r.issues, [{ recordId: "r1", code: "url_mismatch" }]);
});

test("末尾スラッシュだけの違いは同一とみなす", () => {
  const r = checkProvenanceConsistency({
    records: [{ id: "r1", sourceUrl: "https://example.com/a/", fetchId: "f1" }],
    fetches,
  });
  assert.deepEqual(r, { ok: true, issues: [] });
});

test("time_mismatch: 取得時刻が取得記録と違う", () => {
  const r = checkProvenanceConsistency({
    records: [{ id: "r1", fetchedAt: "2026-02-01T00:00:00Z", fetchId: "f1" }],
    fetches,
  });
  assert.deepEqual(r.issues, [{ recordId: "r1", code: "time_mismatch" }]);
});

test("invalid_time: 取得時刻がISO 8601として不正", () => {
  const r = checkProvenanceConsistency({
    records: [{ id: "r1", fetchedAt: "not-a-date", fetchId: "f1" }],
    fetches,
  });
  assert.deepEqual(r.issues, [{ recordId: "r1", code: "invalid_time" }]);
});

test("不正入力は invalid_input を返し例外を投げない", () => {
  assert.deepEqual(checkProvenanceConsistency(null), { ok: false, reason: "invalid_input" });
  assert.deepEqual(checkProvenanceConsistency({ records: "x", fetches: [] }), { ok: false, reason: "invalid_input" });
  assert.deepEqual(checkProvenanceConsistency({ records: [null], fetches: [] }), { ok: false, reason: "invalid_input" });
  assert.deepEqual(checkProvenanceConsistency({ records: [], fetches: [{ id: 1 }] }), { ok: false, reason: "invalid_input" });
});

test("複数の問題を同時に検出する", () => {
  const r = checkProvenanceConsistency({
    records: [
      { id: "r1", sourceUrl: "https://example.com/a", fetchId: "f1", fetchedAt: "bad" },
      { id: "r2", sourceUrl: "https://example.com/a" },
    ],
    fetches,
  });
  assert.equal(r.ok, false);
  assert.deepEqual(r.issues, [
    { recordId: "r1", code: "invalid_time" },
    { recordId: "r2", code: "missing_fetch_id" },
  ]);
});
