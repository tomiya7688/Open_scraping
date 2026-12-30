import assert from "node:assert/strict";
import test from "node:test";

import { bytesToRecords, extractKeptIds, recordsToQualityItems } from "../flow-item-bridge.mjs";

// 目的: items が配列でない・項目が非オブジェクト・id や bytes が不正な場合に、理由付きで失敗すること
test("bytesToRecords の入力の型違いは理由付きで失敗する", () => {
  assert.deepEqual(bytesToRecords(null), { ok: false, reason: "items_not_array" });
  assert.deepEqual(bytesToRecords([null]), { ok: false, reason: "item_not_object" });
  assert.deepEqual(bytesToRecords([{ bytes: "e30=" }]), { ok: false, reason: "missing_id" });
  assert.deepEqual(bytesToRecords([{ id: true, bytes: "e30=" }]), { ok: false, reason: "missing_id" });
  assert.deepEqual(bytesToRecords([{ id: "a", bytes: 5 }]), { ok: false, reason: "missing_bytes" });
  assert.deepEqual(bytesToRecords([{ id: "a", bytes: new ArrayBuffer(2) }]), { ok: false, reason: "missing_bytes" });
});

// 目的: JSON の "__proto__" キーを含む本文を読んでも、Object.prototype を汚染しないこと
test("本文の __proto__ キーで Object.prototype を汚染しない", () => {
  const bytes = Buffer.from('{"__proto__":{"polluted":true}}', "utf8");
  const r = bytesToRecords([{ id: "a", bytes }]);
  assert.equal(r.ok, true);
  assert.equal({}.polluted, undefined);
});

// 目的: JSON の配列や不正な UTF-8 のバイト列を例外なく文字列として扱うこと
test("JSON 配列と不正な UTF-8 は text として扱われる", () => {
  const r = bytesToRecords([
    { id: 1, bytes: Buffer.from("[1,2]", "utf8") },
    { id: 2, bytes: new Uint8Array([0xff, 0xfe, 0x41]) },
  ]);
  assert.equal(r.ok, true);
  assert.equal(r.records[0].text, "[1,2]");
  assert.equal(typeof r.records[1].text, "string");
});

// 目的: 不正な Base64 文字列や 1MB のバイト列でも例外を投げないこと
test("不正な Base64 と 1MB の入力でも例外を投げない", () => {
  assert.equal(bytesToRecords([{ id: "a", bytes: "!!!" }]).ok, true);
  const big = new Uint8Array(1_000_000).fill(0x61);
  const r = bytesToRecords([{ id: "big", bytes: big }]);
  assert.equal(r.ok, true);
  assert.equal(r.records[0].text.length, 1_000_000);
});

// 目的: recordsToQualityItems が text と name の型違いを扱い、text が無く name も文字列でない場合に missing_text になること
test("recordsToQualityItems は text と name の型違いを扱う", () => {
  assert.deepEqual(recordsToQualityItems([{ id: 1, text: null, name: "n" }]), {
    ok: true,
    items: [{ id: 1, text: "n" }],
  });
  assert.deepEqual(recordsToQualityItems([{ id: 1, name: 5 }]), { ok: false, reason: "missing_text" });
  assert.deepEqual(recordsToQualityItems([null]), { ok: false, reason: "record_not_object" });
});

// 目的: extractKeptIds が null・配列・kept が配列でない入力を理由付きで失敗させること
test("extractKeptIds の不正な結果は理由付きで失敗する", () => {
  assert.deepEqual(extractKeptIds(null), { ok: false, reason: "result_not_object" });
  assert.deepEqual(extractKeptIds([]), { ok: false, reason: "result_not_object" });
  assert.deepEqual(extractKeptIds({ kept: "abc" }), { ok: false, reason: "kept_not_array" });
  assert.deepEqual(extractKeptIds({}), { ok: false, reason: "kept_not_array" });
});

// 目的: 10万件の kept を例外なく複製し、元の配列と別の配列になること
test("10万件の kept を例外なく複製する", () => {
  const kept = Array.from({ length: 100_000 }, (_, i) => i);
  const r = extractKeptIds({ kept });
  assert.equal(r.ok, true);
  assert.equal(r.ids.length, 100_000);
  assert.notEqual(r.ids, kept);
});

// 目的: 空の入力（空配列・空の文字列本文）を例外なく空の結果として返すこと
test("空の入力は空の結果になる", () => {
  assert.deepEqual(bytesToRecords([]), { ok: true, records: [] });
  assert.deepEqual(recordsToQualityItems([]), { ok: true, items: [] });
  assert.deepEqual(bytesToRecords([{ id: "e", bytes: "" }]), { ok: true, records: [{ id: "e", text: "" }] });
});
