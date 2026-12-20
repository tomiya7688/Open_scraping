import assert from "node:assert/strict";
import test from "node:test";

import { decodeEntries } from "../cache-export-decoder.mjs";

// 1 MiB の body の base64 上限（本体の上限と同じ計算）
const MAX_BASE64_LENGTH = 4 * Math.ceil((1024 * 1024) / 3);

/*
{
  "責務": { "entry": "書き出し JSON の 1 件を作る（テスト用）" },
  "処理": [ "url・status・headers・body_base64 を並べたオブジェクトを返す", "省略された項目は既定値にする" ],
  "引数": { "overrides": "既定値を上書きする項目のオブジェクト" },
  "戻り値": { "result": "エントリのオブジェクト" }
}
*/
function entry(overrides = {}) {
  return {
    url: "https://example.com/a.json",
    status: 200,
    headers: { "Content-Type": "application/json; charset=utf-8" },
    body_base64: Buffer.from('{"a":1}', "utf8").toString("base64"),
    ...overrides
  };
}

test("各エントリの url・status・content_type・size_bytes を一覧にする（body は含めない）", () => {
  const r = decodeEntries({ entries: [entry()] });
  assert.deepEqual(r, {
    ok: true,
    value: {
      entries: [{ url: "https://example.com/a.json", status: 200, content_type: "application/json", size_bytes: 7 }],
      warnings: []
    }
  });
  assert.equal("body_base64" in r.value.entries[0], false);
});

test("content-type は大文字小文字を問わず探し、無ければ null にする", () => {
  const r = decodeEntries({
    entries: [
      entry({ headers: { "CONTENT-TYPE": "Image/PNG" } }),
      entry({ headers: { "X-Other": "1" } })
    ]
  });
  assert.equal(r.ok, true);
  assert.equal(r.value.entries[0].content_type, "image/png");
  assert.equal(r.value.entries[1].content_type, null);
});

test("body_base64 が空文字列なら size_bytes は 0 で、警告は付かない", () => {
  const r = decodeEntries({ entries: [entry({ body_base64: "" })] });
  assert.equal(r.ok, true);
  assert.equal(r.value.entries[0].size_bytes, 0);
  assert.deepEqual(r.value.warnings, []);
});

test("body_base64 が不正なエントリは size_bytes を null にし、警告を付ける（処理は成功）", () => {
  const r = decodeEntries({
    entries: [entry(), entry({ url: "https://example.com/b", body_base64: "abc!" })]
  });
  assert.equal(r.ok, true);
  assert.equal(r.value.entries[1].size_bytes, null);
  assert.deepEqual(r.value.warnings, [{ index: 1, url: "https://example.com/b", reason: "invalid_base64" }]);
});

test("256 件は通り、257 件は too_many_entries で失敗する", () => {
  const ok = decodeEntries({ entries: Array.from({ length: 256 }, () => entry()) });
  assert.equal(ok.ok, true);
  assert.equal(ok.value.entries.length, 256);

  const ng = decodeEntries({ entries: Array.from({ length: 257 }, () => entry()) });
  assert.deepEqual(ng, { ok: false, reason: "too_many_entries" });
});

test("1MiB ちょうどの body は通り、1 バイト超えは entry_too_large で失敗する", () => {
  const exact = Buffer.alloc(1024 * 1024, 1).toString("base64");
  const r = decodeEntries({ entries: [entry({ body_base64: exact })] });
  assert.equal(r.ok, true);
  assert.equal(r.value.entries[0].size_bytes, 1024 * 1024);

  // 1MiB+1 バイトは 4 文字単位の base64 長が上限と同じなので、復号後の大きさで弾く
  const over = Buffer.alloc(1024 * 1024 + 1, 1).toString("base64");
  assert.equal(over.length, MAX_BASE64_LENGTH);
  assert.deepEqual(decodeEntries({ entries: [entry({ body_base64: over })] }), { ok: false, reason: "entry_too_large" });
});

test("inputs がオブジェクトでない、または entries が配列でなければ invalid_input", () => {
  assert.deepEqual(decodeEntries(null), { ok: false, reason: "invalid_input" });
  assert.deepEqual(decodeEntries("x"), { ok: false, reason: "invalid_input" });
  assert.deepEqual(decodeEntries({}), { ok: false, reason: "invalid_input" });
  assert.deepEqual(decodeEntries({ entries: {} }), { ok: false, reason: "invalid_input" });
});

test("エントリの形が不正なら invalid_entry で失敗する", () => {
  const bad = [
    null,
    entry({ url: 1 }),
    entry({ status: 0 }),
    entry({ status: "200" }),
    entry({ status: 600 }),
    entry({ headers: null }),
    entry({ headers: { "Content-Type": 5 } }),
    entry({ body_base64: undefined })
  ];
  for (const item of bad) {
    assert.deepEqual(decodeEntries({ entries: [item] }), { ok: false, reason: "invalid_entry" });
  }
});

test("空の entries は空の一覧を返す", () => {
  assert.deepEqual(decodeEntries({ entries: [] }), { ok: true, value: { entries: [], warnings: [] } });
});
