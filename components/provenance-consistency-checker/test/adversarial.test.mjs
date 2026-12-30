import assert from "node:assert/strict";
import test from "node:test";

import { checkProvenanceConsistency } from "../provenance-consistency-checker.mjs";

const T = "2026-01-01T00:00:00Z";
const URL_A = "https://example.com/a";

/*
{
  "責務": "循環参照を持つオブジェクトを作る（自分自身を指す）",
  "処理": "空オブジェクトを作り、その self に自分自身を入れる",
  "引数": "なし",
  "戻り値": "循環参照を持つオブジェクト"
}
*/
function makeCircular() {
  const obj = {};
  obj.self = obj;
  return obj;
}

// 目的: 入力自体が非オブジェクト（null・未定義・数値・文字列）の時、invalid_input で失敗すること
test("非オブジェクトの入力は invalid_input になる", () => {
  for (const input of [null, undefined, 42, "records"]) {
    assert.deepEqual(checkProvenanceConsistency(input), { ok: false, reason: "invalid_input" }, String(input));
  }
});

// 目的: records と fetches が配列でない時、invalid_input で失敗すること
test("records と fetches が配列でなければ invalid_input になる", () => {
  for (const value of [null, "x", {}, 1]) {
    assert.equal(checkProvenanceConsistency({ records: value, fetches: [] }).reason, "invalid_input");
    assert.equal(checkProvenanceConsistency({ records: [], fetches: value }).reason, "invalid_input");
  }
});

// 目的: fetches の要素が null・配列・型の違う項目を含む時、invalid_input で失敗すること
test("fetches の要素の型が不正なら invalid_input になる", () => {
  for (const bad of [null, [], { id: 1, url: "u", fetchedAt: T }, { id: "f", url: null, fetchedAt: T }]) {
    assert.deepEqual(
      checkProvenanceConsistency({ records: [], fetches: [bad] }),
      { ok: false, reason: "invalid_input" },
      JSON.stringify(bad),
    );
  }
});

// 目的: records の要素が null・文字列・型の違う項目を含む時、invalid_input で失敗すること
test("records の要素の型が不正なら invalid_input になる", () => {
  for (const bad of [null, "r1", { id: 5 }, { id: "r", sourceUrl: 123 }, { id: "r", fetchedAt: {} }]) {
    assert.deepEqual(
      checkProvenanceConsistency({ records: [bad], fetches: [] }),
      { ok: false, reason: "invalid_input" },
      JSON.stringify(bad),
    );
  }
});

// 目的: 10万文字の id・URL を持つ整合したレコードで例外が出ず、問題なしと判定されること
test("10万文字の URL と id でも例外なく判定される", () => {
  const longUrl = `https://example.com/${"a".repeat(100_000)}`;
  const longId = "r".repeat(100_000);
  const result = checkProvenanceConsistency({
    records: [{ id: longId, sourceUrl: longUrl, fetchedAt: T, fetchId: "f1" }],
    fetches: [{ id: "f1", url: longUrl, fetchedAt: T }],
  });
  assert.deepEqual(result, { ok: true, issues: [] });
});

// 目的: 循環参照を出典URLに入れた時、型の検査で invalid_input になり例外が出ないこと
test("循環参照を出典URLに入れると invalid_input になる", () => {
  const result = checkProvenanceConsistency({
    records: [{ id: "r1", sourceUrl: makeCircular(), fetchId: "f1" }],
    fetches: [{ id: "f1", url: URL_A, fetchedAt: T }],
  });
  assert.deepEqual(result, { ok: false, reason: "invalid_input" });
});

// 目的: JSON 由来の __proto__ という鍵が fetchedAt の検査を書き換えず、Object.prototype も汚染しないこと
test("__proto__ の鍵は取得時刻の検査を書き換えない", () => {
  const input = JSON.parse(
    `{"records":[{"id":"r1","sourceUrl":"${URL_A}","fetchId":"f1","__proto__":{"fetchedAt":"not-a-date"}}],"fetches":[{"id":"f1","url":"${URL_A}","fetchedAt":"${T}"}]}`,
  );
  assert.deepEqual(checkProvenanceConsistency(input), { ok: true, issues: [] });
  assert.equal({}.fetchedAt, undefined);
});

// 目的: 空の入力（空の配列、空オブジェクト、出典URLが空文字のレコード）が、それぞれ問題なし・invalid_input になること
test("空の入力は問題なし、または invalid_input になる", () => {
  assert.deepEqual(checkProvenanceConsistency({ records: [], fetches: [] }), { ok: true, issues: [] });
  assert.deepEqual(checkProvenanceConsistency({}), { ok: false, reason: "invalid_input" });
  assert.deepEqual(
    checkProvenanceConsistency({ records: [{ id: "r1", sourceUrl: "" }], fetches: [] }),
    { ok: true, issues: [] },
  );
});
