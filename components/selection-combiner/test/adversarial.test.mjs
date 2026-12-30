import assert from "node:assert/strict";
import test from "node:test";

import { combineVerdicts } from "../selection-combiner.mjs";

// 目的: 入力が null・undefined・非オブジェクトの時に例外を投げず ok:false を返すこと
test("入力が null や undefined なら ok:false を返す", () => {
  for (const input of [null, undefined, 0, "x", []]) {
    const r = combineVerdicts(input);
    assert.equal(r.ok, false, String(input));
  }
});

// 目的: mode が無い・大文字・型違いの時に invalid_mode を返すこと
test("mode が許可外なら invalid_mode を返す", () => {
  for (const mode of [undefined, "ALL", "any ", 1, null]) {
    const r = combineVerdicts({ items: [], mode });
    assert.equal(r.ok, false, String(mode));
    assert.equal(r.reason, "invalid_mode", String(mode));
  }
});

// 目的: items が配列でない、または要素が不正（id の型違い・verdicts が配列）の時に検出すること
test("items と各要素の型違いを検出する", () => {
  assert.equal(combineVerdicts({ items: { 0: {} }, mode: "all" }).reason, "items_not_array");
  assert.equal(combineVerdicts({ items: [null], mode: "all" }).reason, "item_not_object");
  assert.equal(combineVerdicts({ items: [{ id: null, verdicts: { a: "keep" } }], mode: "all" }).reason, "invalid_id");
  assert.equal(combineVerdicts({ items: [{ id: 1, verdicts: ["keep"] }], mode: "all" }).reason, "missing_verdicts");
  assert.equal(combineVerdicts({ items: [{ id: 1, verdicts: {} }], mode: "all" }).reason, "empty_verdicts");
  assert.equal(combineVerdicts({ items: [{ id: 1, verdicts: { a: ["keep"] } }], mode: "all" }).reason, "unknown_verdict");
});

// 目的: JSON 由来の __proto__ という判定名を持っても例外にならず、Object.prototype を汚染しないこと
test("__proto__ の判定名で汚染されず例外にもならない", () => {
  const verdicts = JSON.parse('{"__proto__":"keep","other":"reject"}');
  const r = combineVerdicts({ items: [{ id: "x", verdicts }], mode: "any" });
  assert.equal(typeof r.ok, "boolean");
  assert.equal({}.keep, undefined);
});

// 目的: 10万件の項目を含む入力でも例外なく全 id が kept・rejected・review のいずれか1つに入ること
test("10万件の項目でも全 id が一度ずつ振り分けられる", () => {
  const items = Array.from({ length: 100_000 }, (_, i) => ({ id: i, verdicts: { a: i % 2 ? "keep" : "reject" } }));
  const r = combineVerdicts({ items, mode: "all" });
  assert.equal(r.ok, true);
  assert.equal(r.kept.length + r.rejected.length + r.review.length, 100_000);
});

// 目的: 1項目に1万個の判定名を持たせても例外にならず、判定が 1 つに決まること
test("1項目に1万個の判定名があっても1つの判定に決まる", () => {
  const verdicts = {};
  for (let i = 0; i < 10_000; i += 1) verdicts[`f${i}`] = "keep";
  verdicts.last = "review";
  const r = combineVerdicts({ items: [{ id: "big", verdicts }], mode: "all" });
  assert.equal(r.ok, true);
  assert.deepEqual(r.review, ["big"]);
});

// 目的: 凍結された入力（Object.freeze）でも例外を投げず、元データを変更しないこと
test("凍結された入力でも例外にならず結果を返す", () => {
  const items = Object.freeze([Object.freeze({ id: 1, verdicts: Object.freeze({ a: "keep" }) })]);
  const r = combineVerdicts(Object.freeze({ items, mode: "any" }));
  assert.equal(r.ok, true);
  assert.deepEqual(r.kept, [1]);
});
