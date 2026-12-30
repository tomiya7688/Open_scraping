import assert from "node:assert/strict";
import test from "node:test";

import { parseCdxResponse } from "../cdx-response-parser.mjs";

// テスト用の列名（Internet Archive の CDX 形式に合わせる）
const HEADER = ["urlkey", "timestamp", "original", "mimetype", "statuscode", "digest", "length"];

/*
{
  "責務": "CDX の 1 行分の配列を作る（列名 HEADER の順に値を並べる）",
  "処理": "各値を引数の順に並べた配列を返す",
  "引数": { "overrides": "上書きする列の値（列名ごとの連想配列。省略可）" },
  "戻り値": "HEADER と同じ列数の 1 行分の配列",
  "補足": [ "既定値は正常な行（timestamp 14 桁、statuscode 200、length 1024）" ]
}
*/
function makeRow(overrides = {}) {
  const base = {
    urlkey: "com,example)/",
    timestamp: "20200101000000",
    original: "https://example.com/",
    mimetype: "text/html",
    statuscode: "200",
    digest: "ABC123",
    length: "1024",
  };
  const merged = { ...base, ...overrides };
  return HEADER.map((name) => merged[name]);
}

// 目的: 10万行の応答でも例外を投げず、全行を record として返すこと
test("10万行の応答でも落ちずに全行を返す", () => {
  const rows = [HEADER];
  for (let i = 0; i < 100_000; i += 1) {
    rows.push(makeRow({ urlkey: `com,example)/${i}` }));
  }
  const result = parseCdxResponse({ body: JSON.stringify(rows) });
  assert.equal(typeof result.ok, "boolean");
  assert.equal(result.ok, true);
  assert.equal(result.records.length, 100_000);
  assert.equal(result.records[99_999].urlkey, "com,example)/99999");
});

// 目的: 非常に長い文字列の列（10万文字）でも例外を投げず、そのまま record に入ること
test("10万文字の列を含む行でも例外なく解析する", () => {
  const longValue = "x".repeat(100_000);
  const body = JSON.stringify([HEADER, makeRow({ urlkey: longValue, original: longValue })]);
  const result = parseCdxResponse({ body });
  assert.equal(typeof result.ok, "boolean");
  assert.equal(result.ok, true);
  assert.equal(result.records[0].urlkey.length, 100_000);
});

// 目的: body が null や数値のときは例外を投げず invalid_input を返すこと
test("body が null や数値なら invalid_input を返す", () => {
  for (const body of [null, 0, 42, -1, Number.NaN, true]) {
    const result = parseCdxResponse({ body });
    assert.equal(typeof result.ok, "boolean", String(body));
    assert.deepEqual(result, { ok: false, reason: "invalid_input" }, String(body));
  }
});

// 目的: 列名が空の配列のときは例外を投げず、検査に失敗した結果を返すこと
test("列名が空の配列なら例外なく失敗を返す", () => {
  // 列名の行だけ（行が無い）の場合は empty
  const onlyHeader = parseCdxResponse({ body: JSON.stringify([[]]) });
  assert.equal(typeof onlyHeader.ok, "boolean");
  assert.deepEqual(onlyHeader, { ok: false, reason: "empty" });

  // 列名が空でデータ行がある場合は必須列が無いため malformed_row
  const withRow = parseCdxResponse({ body: JSON.stringify([[], []]) });
  assert.equal(typeof withRow.ok, "boolean");
  assert.deepEqual(withRow, { ok: false, reason: "malformed_row" });
});

// 目的: urlkey に \u0000（ヌル文字）を含んでも例外なく、値をそのまま保持すること
test("urlkey に \\u0000 を含んでも例外なく解析する", () => {
  const urlkey = "com,example)/\u0000a\u0000";
  const body = JSON.stringify([HEADER, makeRow({ urlkey })]);
  const result = parseCdxResponse({ body });
  assert.equal(typeof result.ok, "boolean");
  assert.equal(result.ok, true);
  assert.equal(result.records[0].urlkey, urlkey);
});

// 目的: timestamp の境界（13 桁・15 桁・全角数字）は例外なく malformed_row になること
test("timestamp が 13 桁・15 桁・全角数字なら malformed_row を返す", () => {
  const invalidTimestamps = [
    "2020010100000", // 13 桁
    "202001010000000", // 15 桁
    "２０２００１０１０００００００", // 全角数字 14 桁
  ];
  for (const timestamp of invalidTimestamps) {
    const body = JSON.stringify([HEADER, makeRow({ timestamp })]);
    const result = parseCdxResponse({ body });
    assert.equal(typeof result.ok, "boolean", timestamp);
    assert.deepEqual(result, { ok: false, reason: "malformed_row" }, timestamp);
  }
});

// 目的: statuscode に負数・小数の文字列を入れても例外なく、statuscode が null になること
test("statuscode が負数や小数の文字列なら null になる", () => {
  for (const statuscode of ["-1", "1.5", "2e2", " 200 "]) {
    const body = JSON.stringify([HEADER, makeRow({ statuscode })]);
    const result = parseCdxResponse({ body });
    assert.equal(typeof result.ok, "boolean", statuscode);
    assert.equal(result.ok, true, statuscode);
    assert.equal(result.records[0].statuscode, null, statuscode);
  }
});
