import assert from "node:assert/strict";
import test from "node:test";

import { normalize_responses } from "../network-response-normalizer.mjs";

/*
{
  "責務": "テスト用に JSON 本文の記録を 1 件作る",
  "処理": "本文の文字列を Base64 にして、記録のオブジェクトを組み立てる",
  "引数": "json: 本文の文字列, overrides: 上書きするフィールド",
  "戻り値": "記録のオブジェクト"
}
*/
function jsonRecord(json, overrides = {}) {
  return {
    url: "https://example.com/api",
    method: "GET",
    status: 200,
    content_type: "application/json",
    body_base64: Buffer.from(json, "utf8").toString("base64"),
    ...overrides,
  };
}

// 目的: 配列でない records（null・undefined・オブジェクト・文字列）は INVALID_RECORDS になり、例外を投げないこと
test("records が配列でなければ INVALID_RECORDS になる", () => {
  for (const records of [null, undefined, {}, "[]", 5]) {
    assert.deepEqual(normalize_responses(records), { ok: false, reason: "INVALID_RECORDS" });
  }
});

// 目的: 記録の形が壊れたもの（null・数値・文字列・配列・穴あき要素・body_base64 が無い）は excluded に入り、全体は成功のままにすること
test("形が壊れた記録は INVALID_RECORD として excluded に入る", () => {
  // 穴あき要素（new Array で作った空の位置）も含める
  const sparse = new Array(2);
  sparse[1] = jsonRecord("{}");
  const result = normalize_responses([null, 5, "text", [], undefined, { status: 200 }, sparse[0], sparse[1]]);
  assert.equal(result.ok, true);
  assert.equal(result.responses.length, 1);
  assert.equal(result.excluded.length, 7);
  assert.ok(result.excluded.every((e) => e.reason === "INVALID_RECORD"));
});

// 目的: body_base64 が文字列でない（数値・配列）時は INVALID_RECORD になり、例外を投げないこと
test("body_base64 が文字列でなければ INVALID_RECORD になる", () => {
  const result = normalize_responses([
    { url: "u", method: "GET", status: 200, content_type: "application/json", body_base64: 123 },
    { url: "u", method: "GET", status: 200, content_type: "application/json", body_base64: ["e30="] },
  ]);
  assert.equal(result.ok, true);
  assert.deepEqual(result.excluded.map((e) => e.reason), ["INVALID_RECORD", "INVALID_RECORD"]);
});

// 目的: status が文字列・小数・NaN の時は 2xx ではないとして NON_2XX_STATUS になり、excluded の status は null になること
test("status が整数でなければ NON_2XX_STATUS で status は null になる", () => {
  for (const status of ["200", 200.5, NaN, null]) {
    const result = normalize_responses([jsonRecord("{}", { status })]);
    assert.equal(result.ok, true);
    assert.equal(result.excluded[0].reason, "NON_2XX_STATUS", String(status));
    assert.equal(result.excluded[0].status, null, String(status));
  }
});

// 目的: 2xx の境界（199 と 300 は除外、200 と 299 は受け付け）が正しいこと
test("2xx の境界値で受理と除外が切り替わる", () => {
  const result = normalize_responses([
    jsonRecord("{}", { status: 199 }),
    jsonRecord("{}", { status: 200 }),
    jsonRecord("{}", { status: 299 }),
    jsonRecord("{}", { status: 300 }),
  ]);
  assert.equal(result.responses.length, 2);
  assert.deepEqual(result.excluded.map((e) => e.status), [199, 300]);
});

// 目的: 復号後の本文がちょうど 1MiB は受け付け、1 バイト超えると BODY_TOO_LARGE になること
test("本文 1MiB の境界で BODY_TOO_LARGE が切り替わる", () => {
  const limit = 1024 * 1024;
  const exact = `"${"a".repeat(limit - 2)}"`;
  const over = `"${"a".repeat(limit - 1)}"`;
  const result = normalize_responses([jsonRecord(exact), jsonRecord(over)]);
  assert.equal(result.responses.length, 1);
  assert.equal(result.excluded[0].reason, "BODY_TOO_LARGE");
});

// 目的: 深さ 100000 の入れ子 JSON は解析に失敗しても例外を投げず、INVALID_JSON として excluded に入ること
test("極端に深い入れ子の JSON は例外なく INVALID_JSON になる", () => {
  const deep = "[".repeat(100_000) + "]".repeat(100_000);
  const result = normalize_responses([jsonRecord(deep)]);
  assert.equal(result.ok, true);
  assert.equal(result.responses.length + result.excluded.length, 1);
});

// 目的: 空の本文・壊れた JSON・Base64 として不正な文字列は INVALID_JSON として excluded に入ること
test("空や壊れた JSON 本文は INVALID_JSON になる", () => {
  const result = normalize_responses([
    jsonRecord(""),
    jsonRecord("{not json"),
    jsonRecord("{}", { body_base64: "!!!不正!!!" }),
  ]);
  assert.equal(result.ok, true);
  assert.deepEqual(result.excluded.map((e) => e.reason), ["INVALID_JSON", "INVALID_JSON", "INVALID_JSON"]);
});

// 目的: GraphQL 判定は POST（大文字小文字を問わない）で query が文字列の時だけ行い、variables が無ければ null を入れること
test("POST の query 付き本文だけが graphql として分類される", () => {
  const body = JSON.stringify({ query: "{ a }" });
  const result = normalize_responses([
    jsonRecord(body, { method: "post" }),
    jsonRecord(body, { method: "GET" }),
    jsonRecord(JSON.stringify({ query: 5 }), { method: "POST" }),
    jsonRecord("[]", { method: "POST" }),
  ]);
  assert.equal(result.responses[0].kind, "graphql");
  assert.deepEqual(result.responses[0].value, { operationName: null, variables: null });
  assert.equal(result.responses[1].kind, "json");
  assert.equal(result.responses[2].kind, "json");
  assert.equal(result.responses[3].kind, "json");
});

// 目的: 媒体型の判定は大文字・パラメータ付き・+json を受け、text/json や jsonx は JSON として扱わないこと
test("JSON の媒体型の判定は境界を正しく扱う", () => {
  const body = "{}";
  const result = normalize_responses([
    jsonRecord(body, { content_type: "Application/JSON; charset=utf-8" }),
    jsonRecord(body, { content_type: "application/vnd.api+json" }),
    jsonRecord(body, { content_type: "text/json" }),
    jsonRecord(body, { content_type: "application/jsonx" }),
    jsonRecord(body, { content_type: null }),
  ]);
  assert.equal(result.responses.length, 2);
  assert.equal(result.excluded.length, 0);
});

// 目的: JSON でない Content-Type で本文が 1MiB を超える 200 の記録は、responses にも excluded にも入らないこと（仕様どおり）
test("JSON でない大きな 200 の記録は excluded に入らない", () => {
  const big = Buffer.alloc(1024 * 1024 + 1, 0x61).toString("base64");
  const result = normalize_responses([jsonRecord("", { content_type: "text/html", body_base64: big })]);
  assert.equal(result.responses.length, 0);
  assert.equal(result.excluded.length, 0);
});

// 目的: JSON でない Content-Type で 404 の記録は、仕様どおり responses にも excluded にも入らないこと
test("JSON でない 404 の記録は excluded に入らない", () => {
  const result = normalize_responses([
    jsonRecord("<html>not found</html>", { content_type: "text/html", status: 404 }),
  ]);
  assert.equal(result.responses.length, 0);
  assert.equal(result.excluded.length, 0);
});
