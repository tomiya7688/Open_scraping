import test from "node:test";
import assert from "node:assert/strict";
import { detectNearDuplicates } from "../near-duplicate.mjs";

const base = "the quick brown fox jumps over the lazy dog near the river bank";

test("完全一致は score 1 の重複", () => {
  const r = detectNearDuplicates({ items: [{ id: "a", text: base }, { id: "b", text: base }], threshold: 1 });
  assert.deepEqual(r.kept, ["a"]);
  assert.deepEqual(r.duplicates, [{ id: "b", of: "a", score: 1 }]);
});

test("わずかな差は閾値以上で重複、未満で別扱い", () => {
  const near = base + " today";
  const items = [{ id: "a", text: base }, { id: "b", text: near }];
  const lo = detectNearDuplicates({ items, threshold: 0.8 });
  assert.equal(lo.duplicates.length, 1);
  assert.ok(lo.duplicates[0].score >= 0.8 && lo.duplicates[0].score < 1);
  const hi = detectNearDuplicates({ items, threshold: 0.99 });
  assert.deepEqual(hi.kept, ["a", "b"]);
});

test("無関係な文は別扱い", () => {
  const r = detectNearDuplicates({ items: [{ id: "a", text: base }, { id: "b", text: "completely different sentence about cooking pasta tonight" }], threshold: 0.1 });
  assert.deepEqual(r.kept, ["a", "b"]);
});

test("日本語は文字3-gramで判定", () => {
  const r = detectNearDuplicates({ items: [{ id: "a", text: "今日は東京で重要な会議が開かれました" }, { id: "b", text: "今日は東京で重要な会議が開かれた" }, { id: "c", text: "明日の天気は雨になるでしょう" }], threshold: 0.6 });
  assert.deepEqual(r.kept, ["a", "c"]);
  assert.equal(r.duplicates[0].of, "a");
});

test("代表は先勝ち", () => {
  const r = detectNearDuplicates({ items: [{ id: "x", text: base }, { id: "y", text: base }, { id: "z", text: base }], threshold: 0.9 });
  assert.deepEqual(r.kept, ["x"]);
  assert.deepEqual(r.duplicates.map((d) => d.of), ["x", "x"]);
});

test("不正入力は例外にしない", () => {
  assert.equal(detectNearDuplicates({ items: [], threshold: 0 }).ok, false);
  assert.equal(detectNearDuplicates({ items: [], threshold: 1.5 }).ok, false);
  assert.equal(detectNearDuplicates({ items: "x", threshold: 0.5 }).ok, false);
  const r = detectNearDuplicates({ items: [{ text: "a b c d" }, { id: "t", text: 5 }, null, { id: "e", text: "  " }], threshold: 0.5 });
  assert.equal(r.ok, true);
  assert.equal(r.rejected.length, 4);
});

test("kept と duplicates と rejected の合計は入力件数", () => {
  const items = [{ id: "a", text: base }, { id: "b", text: base }, { id: "c", text: 1 }, { text: "x" }, { id: "d", text: "unrelated words go right here now" }];
  const r = detectNearDuplicates({ items, threshold: 0.5 });
  assert.equal(r.kept.length + r.duplicates.length + r.rejected.length, items.length);
});
