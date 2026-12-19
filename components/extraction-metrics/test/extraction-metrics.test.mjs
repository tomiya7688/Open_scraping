import assert from "node:assert/strict";
import test from "node:test";

import { scoreFields } from "../extraction-metrics.mjs";

test("完全一致のケースは全指標が1", () => {
  const r = scoreFields([{ id: "a", expected: { title: "X", price: "100" }, actual: { title: "X", price: "100" } }]);
  assert.equal(r.fields.title.tp, 1);
  assert.equal(r.fields.price.tp, 1);
  assert.equal(r.micro.f1.value, 1);
  assert.equal(r.macro.recall.value, 1);
  assert.equal(r.micro.f1.reason, null);
});

test("前後の空白と連続空白は正規化して比較する", () => {
  const r = scoreFields([{ id: "a", expected: { title: "a  b" }, actual: { title: "  a b \n" } }]);
  assert.equal(r.fields.title.tp, 1);
  assert.equal(r.fields.title.fp, 0);
  assert.equal(r.fields.title.fn, 0);
});

test("大文字小文字の違いは別の値として扱う", () => {
  const r = scoreFields([{ id: "a", expected: { title: "Abc" }, actual: { title: "abc" } }]);
  assert.equal(r.fields.title.tp, 0);
  assert.equal(r.fields.title.fp, 1);
  assert.equal(r.fields.title.fn, 1);
});

test("誤値は FP と FN の両方に数えられる", () => {
  const r = scoreFields([{ id: "a", expected: { price: "100" }, actual: { price: "200" } }]);
  assert.deepEqual([r.fields.price.tp, r.fields.price.fp, r.fields.price.fn], [0, 1, 1]);
  assert.equal(r.fields.price.precision.value, 0);
  assert.equal(r.fields.price.recall.value, 0);
});

test("抽出漏れは FN、余計な抽出は FP", () => {
  const r = scoreFields([
    { id: "a", expected: { title: "X", price: "1" }, actual: { title: "X" } },
    { id: "b", expected: { title: "Y" }, actual: { title: "Y", author: "Z" } }
  ]);
  assert.deepEqual([r.fields.price.tp, r.fields.price.fn, r.fields.price.fp], [0, 1, 0]);
  assert.deepEqual([r.fields.author.tp, r.fields.author.fp, r.fields.author.fn], [0, 1, 0]);
  assert.equal(r.fields.title.tp, 2);
});

test("空値は抽出なし扱いになる", () => {
  const r = scoreFields([{ id: "a", expected: { title: "X" }, actual: { title: "   " } }]);
  assert.deepEqual([r.fields.title.tp, r.fields.title.fp, r.fields.title.fn], [0, 0, 1]);
  const r2 = scoreFields([{ id: "a", expected: { title: null }, actual: { title: "X" } }]);
  assert.deepEqual([r2.fields.title.tp, r2.fields.title.fp, r2.fields.title.fn], [0, 1, 0]);
});

test("マイクロ平均は件数を合算して計算する", () => {
  const r = scoreFields([
    { id: "a", expected: { f: "1", g: "2" }, actual: { f: "1", g: "9" } },
    { id: "b", expected: { f: "3" }, actual: { f: "3", g: "4" } }
  ]);
  // f: tp2 fp0 fn0 / g: tp0 fp2 fn1 → 合算 tp2 fp2 fn1
  assert.deepEqual([r.micro.tp, r.micro.fp, r.micro.fn], [2, 2, 1]);
  assert.equal(r.micro.precision.value, 0.5);
  assert.equal(r.micro.recall.value, 2 / 3);
  assert.equal(r.micro.f1.value, 4 / 7);
});

test("マクロ平均はフィールドの単純平均になる", () => {
  const r = scoreFields([
    { id: "a", expected: { f: "1", g: "2" }, actual: { f: "1", g: "9" } }
  ]);
  // f: P=1 R=1 / g: P=0 R=0 → 平均 0.5
  assert.equal(r.macro.precision.value, 0.5);
  assert.equal(r.macro.recall.value, 0.5);
  assert.equal(r.macro.f1.value, 0.5);
});

test("分母0の指標は0と理由を返す", () => {
  // 抽出が無いフィールドは precision の分母（TP+FP）が0
  const r = scoreFields([{ id: "a", expected: { f: "1" }, actual: {} }]);
  assert.equal(r.fields.f.precision.value, 0);
  assert.match(r.fields.f.precision.reason, /分母が0/);
  assert.equal(r.fields.f.recall.value, 0);
  assert.equal(r.fields.f.f1.value, 0);
  // F1 の分母は 2TP+FP+FN = 1 で0ではないので理由は付かない
  assert.equal(r.fields.f.f1.reason, null);
});

test("ケースが空の入力は全指標0で理由付き", () => {
  const r = scoreFields([]);
  assert.equal(r.case_count, 0);
  assert.deepEqual(r.fields, {});
  assert.equal(r.macro.f1.value, 0);
  assert.equal(r.micro.f1.value, 0);
  assert.notEqual(r.macro.f1.reason, null);
  assert.notEqual(r.micro.precision.reason, null);
});

test("expected や actual が欠けたケースは空として扱う", () => {
  const r = scoreFields([{ id: "a", expected: { f: "1" } }, { id: "b", actual: { f: "1" } }]);
  assert.equal(r.fields.f.tp, 0);
  assert.equal(r.fields.f.fn, 1);
  assert.equal(r.fields.f.fp, 1);
});

test("配列以外の入力は TypeError", () => {
  assert.throws(() => scoreFields(null), TypeError);
  assert.throws(() => scoreFields({}), TypeError);
});

test("入力オブジェクトを変更しない", () => {
  const cases = [{ id: "a", expected: { f: " 1 " }, actual: { f: "1" } }];
  const snapshot = JSON.stringify(cases);
  scoreFields(cases);
  assert.equal(JSON.stringify(cases), snapshot);
});
