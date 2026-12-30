import assert from "node:assert/strict";
import test from "node:test";

import { classifyBlocks, DEFAULT_THRESHOLDS } from "../boilerplate-block-classifier.mjs";

// 目的: 配列でない blocks（null・undefined・文字列・数値・オブジェクト）を空として扱い、例外にしないこと
test("blocks が配列でなければ空の結果を返し、例外を投げない", () => {
  for (const blocks of [null, undefined, "text", 42, { length: 3 }, true]) {
    const result = classifyBlocks(blocks);
    assert.deepEqual(result.labels, []);
    assert.equal(result.truncated, false);
  }
});

// 目的: null の引数（blocks・overrides）は既定値扱いになり、例外にならないこと
test("null の overrides は既定値として扱う", () => {
  const result = classifyBlocks([{ text: "あいう", link_text_length: 0, tag: "p" }], null);
  assert.deepEqual(result.thresholds, DEFAULT_THRESHOLDS);
  assert.deepEqual(result.rejected_overrides, []);
  assert.equal(result.labels.length, 1);
});

// 目的: 配列の要素が null・数値・文字列・配列など不正な場合は INVALID_BLOCK の不明になること
test("不正な要素は INVALID_BLOCK の不明になり、他の要素は影響を受けない", () => {
  const result = classifyBlocks([null, 1, "text", [], { text: "あ".repeat(300), link_text_length: 0, tag: "p" }]);
  for (const c of result.labels.slice(0, 4)) {
    assert.deepEqual(c, { label: "unknown", reason: "INVALID_BLOCK" });
  }
  assert.deepEqual(result.labels[4], { label: "main", reason: "LONG_TEXT" });
});

// 目的: text が文字列でない・空の場合に既定の扱い（EMPTY_TEXT）になること
test("text が非文字列や空文字なら不明（EMPTY_TEXT）になる", () => {
  const result = classifyBlocks([
    { text: null, link_text_length: 0, tag: "p" },
    { text: 123, link_text_length: 0, tag: "p" },
    { text: "", link_text_length: 0, tag: "p" }
  ]);
  for (const c of result.labels) assert.deepEqual(c, { label: "unknown", reason: "EMPTY_TEXT" });
});

// 目的: 負の文字数・NaN・Infinity・非数値の link_text_length は 0 として扱うこと
test("負の文字数・NaN・Infinity・文字列の link_text_length は 0 として扱う", () => {
  const base = "あ".repeat(300);
  for (const link_text_length of [-5, NaN, Infinity, -Infinity, "10", null, undefined]) {
    const result = classifyBlocks([{ text: base, link_text_length, tag: "p" }]);
    assert.deepEqual(result.labels[0], { label: "main", reason: "LONG_TEXT" });
  }
});

// 目的: リンク文字数が本文の文字数を超えても、密度が 1 以下に丸められること
test("link_text_length が text の文字数を超えても密度は 1 に丸められ例外にならない", () => {
  const result = classifyBlocks([{ text: "あいう", link_text_length: 1e9, tag: "p" }]);
  assert.deepEqual(result.labels[0], { label: "boilerplate", reason: "LINK_DENSITY_HIGH" });
});

// 目的: tag が文字列でない場合は空のタグとして扱い、例外にならないこと
test("tag が非文字列でも例外にならず、タグ指定が無いものとして扱う", () => {
  const result = classifyBlocks([
    { text: "あ".repeat(100), link_text_length: 0, tag: null },
    { text: "あ".repeat(100), link_text_length: 0, tag: { name: "nav" } },
    { text: "あ".repeat(100), link_text_length: 0 }
  ]);
  for (const c of result.labels) assert.deepEqual(c, { label: "unknown", reason: "MEDIUM_TEXT" });
});

// 目的: 不正な閾値の上書き（負数・範囲外・NaN・文字列）は既定値に戻し、rejected に記録すること
test("不正な閾値の上書きは既定値に戻り、項目名が rejected_overrides に入る", () => {
  const result = classifyBlocks([], {
    maxLinkDensity: 2,
    shortLength: -1,
    longLength: NaN
  });
  assert.deepEqual(result.thresholds, DEFAULT_THRESHOLDS);
  assert.deepEqual(result.rejected_overrides.sort(), ["longLength", "maxLinkDensity", "shortLength"]);

  const textual = classifyBlocks([], { maxLinkDensity: "0.5" });
  assert.deepEqual(textual.thresholds, DEFAULT_THRESHOLDS);
  assert.deepEqual(textual.rejected_overrides, ["maxLinkDensity"]);
});

// 目的: 配列でない overrides（文字列・配列・関数）は既定値扱いになること
test("overrides がオブジェクトでなければ既定値として扱う", () => {
  for (const overrides of ["x", [1, 2], () => 1, 0]) {
    const result = classifyBlocks([], overrides);
    assert.deepEqual(result.thresholds, DEFAULT_THRESHOLDS);
    assert.deepEqual(result.rejected_overrides, []);
  }
});

// 目的: 既定値を書き換えられないこと（上書きで DEFAULT_THRESHOLDS が変わらない）
test("上書きは既定値の定数を書き換えない", () => {
  classifyBlocks([], { maxLinkDensity: 0 });
  assert.equal(DEFAULT_THRESHOLDS.maxLinkDensity, 0.2);
  assert.equal(Object.isFrozen(DEFAULT_THRESHOLDS), true);
});

// 目的: __proto__ や constructor などの名前を持つ要素・上書きで Object.prototype を汚染しないこと
test("__proto__ や constructor を含む入力で汚染されない", () => {
  const block = JSON.parse('{"__proto__":{"polluted":true},"text":"あいう","link_text_length":0,"tag":"p"}');
  const result = classifyBlocks([block], JSON.parse('{"__proto__":{"x":1},"constructor":{"prototype":{"y":1}}}'));
  assert.equal(result.labels.length, 1);
  assert.equal({}.polluted, undefined);
  assert.equal({}.x, undefined);
  assert.equal({}.y, undefined);
});

// 目的: 巨大な配列でも件数が上限で打ち切られ、例外にならず truncated が true になること
test("上限を超える配列は打ち切られ truncated が true になる", () => {
  const big = new Array(50000).fill({ text: "あいう", link_text_length: 0, tag: "p" });
  const result = classifyBlocks(big);
  assert.equal(result.labels.length, 10000);
  assert.equal(result.truncated, true);
});

// 目的: 疎な配列（長さだけが大きく中身が無い）でもメモリを使い果たさず、要素は不正として扱うこと
test("疎な巨大配列は長さを上限で抑え、穴の要素は INVALID_BLOCK になる", () => {
  const sparse = [];
  sparse.length = 4294967295;
  const result = classifyBlocks(sparse);
  assert.equal(result.labels.length, 10000);
  assert.equal(result.truncated, true);
  assert.deepEqual(result.labels[0], { label: "unknown", reason: "INVALID_BLOCK" });
});

// 目的: 非常に長い文字列（1MB 規模）でも例外にならず分類できること
test("1MB 規模の text でも例外にならず分類される", () => {
  const result = classifyBlocks([{ text: "あ".repeat(1024 * 1024), link_text_length: 0, tag: "p" }]);
  assert.deepEqual(result.labels[0], { label: "main", reason: "LONG_TEXT" });
});

// 目的: 入力の配列とオブジェクトが呼び出し後も変更されないこと
test("入力を変更しない", () => {
  const blocks = [{ text: "あいう", link_text_length: 1, tag: "p" }];
  const snapshot = JSON.stringify(blocks);
  const overrides = { maxLinkDensity: 0.3 };
  classifyBlocks(blocks, overrides);
  assert.equal(JSON.stringify(blocks), snapshot);
  assert.deepEqual(overrides, { maxLinkDensity: 0.3 });
});
