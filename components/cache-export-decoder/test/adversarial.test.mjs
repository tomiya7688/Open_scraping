import assert from "node:assert/strict";
import test from "node:test";

import { decodeEntries } from "../cache-export-decoder.mjs";

// 目的: 入力がオブジェクトでない・entries が配列でない場合に、例外なく invalid_input とすること
test("inputs の不正は例外なく invalid_input", () => {
  for (const inputs of [null, undefined, [], "x", { entries: "x" }]) {
    assert.deepEqual(decodeEntries(inputs), { ok: false, reason: "invalid_input" });
  }
});

// 目的: 件数の境界（256件は通り、257件は too_many_entries）を確かめること
test("エントリ件数の上限 256 の境界", () => {
  const entry = { url: "https://example.com/", status: 200, headers: {}, body_base64: "" };
  const ok = decodeEntries({ entries: Array(256).fill(entry) });
  assert.equal(ok.ok, true);
  assert.equal(ok.value.entries.length, 256);
  assert.deepEqual(decodeEntries({ entries: Array(257).fill(entry) }), { ok: false, reason: "too_many_entries" });
});

// 目的: body_base64 が 1MiB 相当の境界を超える場合（復号後 1MiB 超え、文字数超え）に entry_too_large とし、境界内は通すこと
test("body_base64 の 1MiB 境界", () => {
  const entry = (body) => ({ url: "https://example.com/", status: 200, headers: {}, body_base64: body });
  assert.equal(decodeEntries({ entries: [entry("A".repeat(1_398_100))] }).ok, true);
  assert.deepEqual(decodeEntries({ entries: [entry("A".repeat(1_398_104))] }), { ok: false, reason: "entry_too_large" });
  assert.deepEqual(decodeEntries({ entries: [entry("A".repeat(1_398_108))] }), { ok: false, reason: "entry_too_large" });
});

// 目的: 不正な base64（長さ不足・不正文字・非正規の末尾ビット）は失敗にせず、size_bytes を null にした警告を付けること
test("不正な base64 は size_bytes null と invalid_base64 の警告になる", () => {
  const bodies = ["abc", "@@@@", "QR=="];
  const result = decodeEntries({
    entries: bodies.map((body) => ({ url: "u", status: 200, headers: {}, body_base64: body })),
  });
  assert.equal(result.ok, true);
  assert.deepEqual(result.value.entries.map((r) => r.size_bytes), [null, null, null]);
  assert.deepEqual(result.value.warnings.map((w) => [w.index, w.reason]), [[0, "invalid_base64"], [1, "invalid_base64"], [2, "invalid_base64"]]);
});

// 目的: 型の不正（null・文字列の要素、status の範囲外・小数・文字列、url 非文字列、headers の配列・値の非文字列）を、すべて invalid_entry とすること
test("エントリの型の不正は invalid_entry", () => {
  const good = { url: "u", status: 200, headers: {}, body_base64: "" };
  const bad = [
    null,
    "x",
    { ...good, status: 99 },
    { ...good, status: 600 },
    { ...good, status: 200.5 },
    { ...good, status: "200" },
    { ...good, url: 123 },
    { ...good, headers: ["a"] },
    { ...good, headers: { "x": 1 } },
    { ...good, body_base64: null },
  ];
  for (const entry of bad) {
    assert.deepEqual(decodeEntries({ entries: [entry] }), { ok: false, reason: "invalid_entry" });
  }
});

// 目的: content-type の正規化（大文字・パラメータ・空白）と、ヘッダーが無い場合の null、JSON 由来の __proto__ ヘッダーで例外が出ないこと
test("content-type の正規化と __proto__ ヘッダーの扱い", () => {
  const headers = JSON.parse('{"Text/HTML; charset=UTF-8": "x"}');
  const result = decodeEntries({
    entries: [
      { url: "a", status: 200, headers: { "Content-Type": "Text/HTML; charset=UTF-8" }, body_base64: "" },
      { url: "b", status: 200, headers: { "content-type": "   " }, body_base64: "" },
      { url: "c", status: 200, headers: {}, body_base64: "" },
      { url: "d", status: 200, headers: JSON.parse('{"__proto__": "x"}'), body_base64: "" },
      { url: "e", status: 200, headers, body_base64: "" },
    ],
  });
  assert.equal(result.ok, true);
  assert.deepEqual(result.value.entries.map((r) => r.content_type), ["text/html", null, null, null, null]);
});

// 目的: ヘッダーが 1万件あっても例外なく扱い、Content-Type の無いエントリとして通すこと
test("ヘッダーが 1万件あっても例外なく処理する", () => {
  const headers = {};
  for (let i = 0; i < 10_000; i++) headers[`x-${i}`] = "v";
  const result = decodeEntries({ entries: [{ url: "u", status: 200, headers, body_base64: "" }] });
  assert.equal(result.ok, true);
  assert.equal(result.value.entries[0].content_type, null);
});
