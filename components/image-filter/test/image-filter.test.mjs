import assert from "node:assert/strict";
import test from "node:test";

import { filterImages, measureFalseRejects } from "../image-filter.mjs";

const img = (id, over = {}) => ({
  id,
  width: 800,
  height: 600,
  format: "jpeg",
  bytes: 1000,
  ...over
});

const reasonOf = (r, id) => r.rejected.find((x) => x.item.id === id)?.reason;

test("条件を満たす画像は残る", () => {
  const r = filterImages([img("a")], { minWidth: 100, minHeight: 100, allowedFormats: ["jpeg"], maxBytes: 5000 });
  assert.deepEqual(r.kept.map((x) => x.id), ["a"]);
  assert.equal(r.rejected.length, 0);
});

test("最小幅・高さ未満は too_small", () => {
  const r = filterImages([img("w", { width: 99 }), img("h", { height: 99 }), img("ok", { width: 100, height: 100 })], {
    minWidth: 100,
    minHeight: 100
  });
  assert.equal(reasonOf(r, "w"), "too_small");
  assert.equal(reasonOf(r, "h"), "too_small");
  assert.deepEqual(r.kept.map((x) => x.id), ["ok"]);
});

test("許可外の形式は format_not_allowed、大文字小文字は区別しない", () => {
  const r = filterImages([img("png", { format: "png" }), img("jpg", { format: "JPEG" })], { allowedFormats: ["jpeg"] });
  assert.equal(reasonOf(r, "png"), "format_not_allowed");
  assert.deepEqual(r.kept.map((x) => x.id), ["jpg"]);
});

test("allowedFormats 未指定なら形式で除外しない", () => {
  const r = filterImages([img("png", { format: "png" })]);
  assert.deepEqual(r.kept.map((x) => x.id), ["png"]);
});

test("最大バイト数を超えると too_large、ちょうどは残る", () => {
  const r = filterImages([img("big", { bytes: 5001 }), img("edge", { bytes: 5000 })], { maxBytes: 5000 });
  assert.equal(reasonOf(r, "big"), "too_large");
  assert.deepEqual(r.kept.map((x) => x.id), ["edge"]);
});

test("不正なメタデータは invalid_metadata で例外にしない", () => {
  const items = [
    { id: "nowidth", height: 1, format: "jpeg", bytes: 1 },
    { id: "frac", width: 1.5, height: 1, format: "jpeg", bytes: 1 },
    { id: "nofmt", width: 1, height: 1, format: "", bytes: 1 },
    { id: "negbytes", width: 1, height: 1, format: "jpeg", bytes: -1 },
    { id: "badhash", width: 1, height: 1, format: "jpeg", bytes: 1, perceptualHash: "xyz" },
    { width: 1, height: 1, format: "jpeg", bytes: 1 },
    null,
    img("ok")
  ];
  const r = filterImages(items);
  assert.equal(r.rejected.length, 7);
  assert.ok(r.rejected.every((x) => x.reason === "invalid_metadata"));
  assert.deepEqual(r.kept.map((x) => x.id), ["ok"]);
});

test("pHash が近い画像は near_duplicate、先の代表を残す", () => {
  const r = filterImages(
    [img("a", { perceptualHash: "ff00" }), img("b", { perceptualHash: "ff01" }), img("c", { perceptualHash: "00ff" })],
    { maxHammingDistance: 1 }
  );
  assert.equal(reasonOf(r, "b"), "near_duplicate");
  assert.deepEqual(r.kept.map((x) => x.id), ["a", "c"]);
});

test("既定の閾値 5 でハミング距離 5 は重複、6 は別物", () => {
  // 0x1f は 5 ビット、0x3f は 6 ビット
  const near = filterImages([img("a", { perceptualHash: "00" }), img("b", { perceptualHash: "1f" })]);
  assert.equal(reasonOf(near, "b"), "near_duplicate");
  const far = filterImages([img("a", { perceptualHash: "00" }), img("b", { perceptualHash: "3f" })]);
  assert.deepEqual(far.kept.map((x) => x.id), ["a", "b"]);
});

test("pHash が片方にない、または桁数が違う場合は近似比較しない", () => {
  const r = filterImages([
    img("a", { perceptualHash: "ff" }),
    img("b"),
    img("c", { perceptualHash: "ff00" })
  ]);
  assert.deepEqual(r.kept.map((x) => x.id), ["a", "b", "c"]);
});

test("件数は入力と一致し、残った順序は入力順", () => {
  const items = [img("1"), img("2", { width: 1 }), img("3"), img("4", { format: "gif" }), img("5")];
  const r = filterImages(items, { minWidth: 10, allowedFormats: ["jpeg"] });
  assert.equal(r.kept.length + r.rejected.length, items.length);
  assert.deepEqual(r.kept.map((x) => x.id), ["1", "3", "5"]);
});

test("不正な options や items は TypeError", () => {
  assert.throws(() => filterImages("x"), TypeError);
  assert.throws(() => filterImages([], { maxHammingDistance: 1.5 }), TypeError);
  assert.throws(() => filterImages([], { allowedFormats: "jpeg" }), TypeError);
  assert.throws(() => filterImages([], { minWidth: -1 }), TypeError);
});

test("誤除外率: 期待 id のうち除外されたものを数える", () => {
  const r = filterImages([img("a"), img("b", { width: 1 }), img("c")], { minWidth: 10 });
  const m = measureFalseRejects(r, ["a", "b", "c", "a"]);
  assert.deepEqual(m.falseRejects, ["b"]);
  assert.ok(Math.abs(m.falseRejectRate - 1 / 3) < 1e-12);
});

test("誤除外率: 期待件数が 0 なら率は 0", () => {
  const r = filterImages([img("a")]);
  assert.deepEqual(measureFalseRejects(r, []), { falseRejectRate: 0, falseRejects: [] });
});

test("誤除外率: 全件残れば 0", () => {
  const r = filterImages([img("a"), img("b")]);
  assert.deepEqual(measureFalseRejects(r, ["a", "b"]), { falseRejectRate: 0, falseRejects: [] });
});
