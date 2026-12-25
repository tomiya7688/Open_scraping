import assert from "node:assert/strict";
import test from "node:test";

import { scoreFields } from "../extraction-metrics.mjs";

// 目的: cases が配列でなければ仕様どおり TypeError を投げること
test("cases が配列でなければ TypeError になる", () => {
  for (const cases of [null, "x", {}, undefined]) {
    assert.throws(() => scoreFields(cases), TypeError);
  }
});

// 目的: 空配列の入力で case_count が 0 になり、指標は 0 と理由付きで返ること
test("空配列は指標 0 と理由付きで返る", () => {
  const r = scoreFields([]);
  assert.equal(r.case_count, 0);
  assert.equal(r.macro.f1.value, 0);
  assert.notEqual(r.macro.f1.reason, null);
  assert.equal(r.micro.f1.value, 0);
});

// 目的: null・数値・文字列のケースと expected/actual が無いケースを空として扱い、例外を投げないこと
test("非オブジェクトのケースは空として扱われる", () => {
  assert.doesNotThrow(() => scoreFields([null, 0, "x", {}, { expected: null, actual: 5 }]));
  const r = scoreFields([null, 0, "x", {}]);
  assert.equal(r.case_count, 4);
  assert.deepEqual(r.fields, {});
});

// 目的: 前後の空白と連続空白の違いを吸収して一致とみなし、TP になること
test("空白の違いは正規化して一致とみなす", () => {
  const r = scoreFields([{ expected: { name: "  A   B " }, actual: { name: "A B" } }]);
  assert.equal(r.fields.name.tp, 1);
  assert.equal(r.fields.name.fp, 0);
  assert.equal(r.fields.name.fn, 0);
});

// 目的: 10万文字の同一値を例外なく比較し、TP になること
test("10万文字の同一値を例外なく比較する", () => {
  const big = "あ".repeat(100_000);
  const r = scoreFields([{ expected: { body: big }, actual: { body: big } }]);
  assert.equal(r.fields.body.tp, 1);
});

// 目的: 文字列化できない値（toString を持たない null プロトタイプのオブジェクト）でも例外を投げないこと
test("null プロトタイプの値でも例外を投げない", () => {
  const value = Object.create(null);
  assert.doesNotThrow(() => scoreFields([{ expected: { f: value }, actual: { f: "x" } }]));
});

// 目的: JSON 由来の "__proto__" というフィールド名が、結果の fields に自身のキーとして残ること
test("フィールド名 __proto__ は fields に自身のキーとして残る", () => {
  const expected = JSON.parse('{"__proto__":"x"}');
  const r = scoreFields([{ expected, actual: {} }]);
  assert.ok(Object.prototype.hasOwnProperty.call(r.fields, "__proto__"));
  assert.equal({}.tp, undefined);
});

// 目的: 10万件のケースを例外なく集計し、マイクロ平均の TP 合計が件数と一致すること
test("10万件のケースを例外なく集計する", () => {
  const cases = Array.from({ length: 100_000 }, (_, i) => ({ expected: { v: String(i) }, actual: { v: String(i) } }));
  const r = scoreFields(cases);
  assert.equal(r.fields.v.tp, 100_000);
  assert.equal(r.micro.precision.value, 1);
});
