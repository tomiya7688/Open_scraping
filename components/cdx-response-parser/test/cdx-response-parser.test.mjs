// cdx-response-parser の単体テスト（node:test）。HTTP は使わない。
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseCdxResponse } from "../cdx-response-parser.mjs";

// テスト用の列名（Internet Archive の CDX 形式に合わせる）
const HEADER = ["urlkey", "timestamp", "original", "mimetype", "statuscode", "digest", "length"];

test("正常: 2 行の応答を record の配列に変換する", () => {
  const body = JSON.stringify([
    HEADER,
    ["com,example)/", "20200101000000", "https://example.com/", "text/html", "200", "ABC123", "1024"],
    ["com,example)/a", "20210101120000", "https://example.com/a", "text/html", "404", "DEF456", "-"],
  ]);
  const result = parseCdxResponse({ body });
  assert.equal(result.ok, true);
  assert.equal(result.records.length, 2);
  assert.deepEqual(result.records[0], {
    urlkey: "com,example)/",
    timestamp: "20200101000000",
    original: "https://example.com/",
    mimetype: "text/html",
    statuscode: 200,
    digest: "ABC123",
    length: 1024,
  });
  // 数字でない length は null になる
  assert.equal(result.records[1].length, null);
  assert.equal(result.records[1].statuscode, 404);
});

test("空: 配列が空なら empty を返す", () => {
  assert.deepEqual(parseCdxResponse({ body: "[]" }), { ok: false, reason: "empty" });
});

test("空: 列名だけで行が無ければ empty を返す", () => {
  const body = JSON.stringify([HEADER]);
  assert.deepEqual(parseCdxResponse({ body }), { ok: false, reason: "empty" });
});

test("不正 JSON: 解析できない body は invalid_input を返す", () => {
  assert.deepEqual(parseCdxResponse({ body: "[[\"urlkey\", " }), { ok: false, reason: "invalid_input" });
});

test("不正入力: body が文字列でなければ invalid_input を返す", () => {
  assert.deepEqual(parseCdxResponse({ body: 123 }), { ok: false, reason: "invalid_input" });
  assert.deepEqual(parseCdxResponse(null), { ok: false, reason: "invalid_input" });
});

test("列数不一致: 行の列数が列名と違えば malformed_row を返す", () => {
  const body = JSON.stringify([
    HEADER,
    ["com,example)/", "20200101000000", "https://example.com/", "text/html", "200", "ABC123", "1024"],
    ["com,example)/a", "20210101120000", "https://example.com/a"],
  ]);
  assert.deepEqual(parseCdxResponse({ body }), { ok: false, reason: "malformed_row" });
});

test("timestamp 不正: 14 桁の数字でなければ malformed_row を返す", () => {
  const body = JSON.stringify([
    HEADER,
    ["com,example)/", "2020010100", "https://example.com/", "text/html", "200", "ABC123", "1024"],
  ]);
  assert.deepEqual(parseCdxResponse({ body }), { ok: false, reason: "malformed_row" });
});

test("statuscode 非数値: 数字でない statuscode は null になる", () => {
  const body = JSON.stringify([
    HEADER,
    ["com,example)/", "20200101000000", "https://example.com/", "text/html", "OK", "ABC123", "1024"],
  ]);
  const result = parseCdxResponse({ body });
  assert.equal(result.ok, true);
  assert.equal(result.records[0].statuscode, null);
  assert.equal(result.records[0].length, 1024);
});
