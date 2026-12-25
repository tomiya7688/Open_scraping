import assert from "node:assert/strict";
import test from "node:test";

import { classifyBlocks, DEFAULT_THRESHOLDS } from "../boilerplate-block-classifier.mjs";

// 指定の文字数の文字列を作る（テスト用）
const textOf = (n) => "あ".repeat(n);

// 1 ブロックだけ分類し、先頭の結果を返す
const classifyOne = (block, overrides) => classifyBlocks([block], overrides).labels[0];

test("既定の閾値はリンク密度 0.2、短い文字数 70、長い文字数 200 である", () => {
  assert.deepEqual(DEFAULT_THRESHOLDS, { maxLinkDensity: 0.2, shortLength: 70, longLength: 200 });
  const result = classifyBlocks([]);
  assert.deepEqual(result.thresholds, DEFAULT_THRESHOLDS);
  assert.deepEqual(result.labels, []);
  assert.deepEqual(result.rejected_overrides, []);
  assert.equal(result.truncated, false);
});

test("リンク密度が高いブロックは定型文になる", () => {
  const result = classifyOne({ text: textOf(100), link_text_length: 80, tag: "div" });
  assert.deepEqual(result, { label: "boilerplate", reason: "LINK_DENSITY_HIGH" });
});

test("長いリンクの少ない段落は本文になる", () => {
  const result = classifyOne({ text: textOf(300), link_text_length: 0, tag: "p" });
  assert.deepEqual(result, { label: "main", reason: "LONG_TEXT" });
});

test("定型文のタグで短い文字はタグを理由に定型文になる", () => {
  const result = classifyOne({ text: textOf(30), link_text_length: 0, tag: "NAV" });
  assert.deepEqual(result, { label: "boilerplate", reason: "BOILERPLATE_TAG" });
});

test("本文のタグで中くらいの長さの文字は本文になる", () => {
  const result = classifyOne({ text: textOf(100), link_text_length: 0, tag: " Article " });
  assert.deepEqual(result, { label: "main", reason: "MAIN_TAG" });
});

test("短い文字で本文タグでもない場合は不明（SHORT_TEXT）になる", () => {
  const result = classifyOne({ text: textOf(30), link_text_length: 0, tag: "div" });
  assert.deepEqual(result, { label: "unknown", reason: "SHORT_TEXT" });
});

test("中くらいの文字で本文タグでもない場合は不明（MEDIUM_TEXT）になる", () => {
  const result = classifyOne({ text: textOf(100), link_text_length: 0, tag: "div" });
  assert.deepEqual(result, { label: "unknown", reason: "MEDIUM_TEXT" });
});

test("結果は入力と同じ順序で、各要素に reason が付く", () => {
  const result = classifyBlocks([
    { text: textOf(300), link_text_length: 0, tag: "p" },
    { text: textOf(50), link_text_length: 50, tag: "a" },
    { text: textOf(10), link_text_length: 0, tag: "span" }
  ]);
  assert.deepEqual(
    result.labels.map((c) => c.label),
    ["main", "boilerplate", "unknown"]
  );
  for (const c of result.labels) assert.equal(typeof c.reason, "string");
});

test("リンク密度の境界: ちょうど maxLinkDensity は定型文にならず、超えると定型文になる", () => {
  // 100 文字中 20 文字のリンクは密度 0.2 で、閾値と等しいので定型文ではない
  const equal = classifyOne({ text: textOf(100), link_text_length: 20, tag: "div" });
  assert.notEqual(equal.reason, "LINK_DENSITY_HIGH");
  // 21 文字なら密度が 0.21 で超える
  const over = classifyOne({ text: textOf(100), link_text_length: 21, tag: "div" });
  assert.deepEqual(over, { label: "boilerplate", reason: "LINK_DENSITY_HIGH" });
});

test("文字数の境界: longLength ちょうどは本文、1 少ないと本文ではない", () => {
  const atLong = classifyOne({ text: textOf(DEFAULT_THRESHOLDS.longLength), link_text_length: 0, tag: "div" });
  assert.deepEqual(atLong, { label: "main", reason: "LONG_TEXT" });
  const belowLong = classifyOne({ text: textOf(DEFAULT_THRESHOLDS.longLength - 1), link_text_length: 0, tag: "div" });
  assert.deepEqual(belowLong, { label: "unknown", reason: "MEDIUM_TEXT" });
});

test("文字数の境界: shortLength ちょうどは本文タグなら本文、1 少ないと本文タグでも本文にならない", () => {
  const atShort = classifyOne({ text: textOf(DEFAULT_THRESHOLDS.shortLength), link_text_length: 0, tag: "p" });
  assert.deepEqual(atShort, { label: "main", reason: "MAIN_TAG" });
  const belowShort = classifyOne({ text: textOf(DEFAULT_THRESHOLDS.shortLength - 1), link_text_length: 0, tag: "p" });
  assert.deepEqual(belowShort, { label: "unknown", reason: "SHORT_TEXT" });
});

test("サロゲートペアは 1 文字として数える", () => {
  // 絵文字 2 個は文字数 2 として扱うため、長さの閾値 200 には届かない
  const result = classifyOne({ text: "😀".repeat(100), link_text_length: 0, tag: "div" });
  assert.deepEqual(result, { label: "unknown", reason: "MEDIUM_TEXT" });
});

test("閾値の上書きは有効な値だけ採用され、結果の thresholds に反映される", () => {
  const result = classifyBlocks([{ text: textOf(100), link_text_length: 0, tag: "p" }], {
    maxLinkDensity: 0.5,
    shortLength: 10,
    longLength: 90
  });
  assert.deepEqual(result.thresholds, { maxLinkDensity: 0.5, shortLength: 10, longLength: 90 });
  assert.deepEqual(result.labels[0], { label: "main", reason: "LONG_TEXT" });
  assert.deepEqual(result.rejected_overrides, []);
});

test("上書きでリンク密度の閾値を 0 にすると、リンクが 1 文字でもあれば定型文になる", () => {
  const result = classifyOne({ text: textOf(100), link_text_length: 1, tag: "p" }, { maxLinkDensity: 0 });
  assert.deepEqual(result, { label: "boilerplate", reason: "LINK_DENSITY_HIGH" });
});

test("上書きの境界: maxLinkDensity が 0 と 1 はそのまま採用される", () => {
  assert.equal(classifyBlocks([], { maxLinkDensity: 0 }).thresholds.maxLinkDensity, 0);
  assert.equal(classifyBlocks([], { maxLinkDensity: 1 }).thresholds.maxLinkDensity, 1);
});

test("上書きで short が long より大きい組み合わせは両方とも既定値に戻り、却下される", () => {
  const result = classifyBlocks([], { shortLength: 300, longLength: 100 });
  assert.deepEqual(result.thresholds, DEFAULT_THRESHOLDS);
  assert.deepEqual(result.rejected_overrides.sort(), ["longLength", "shortLength"]);
});
