import assert from "node:assert/strict";
import test from "node:test";

import { filterImages, measureFalseRejects } from "../image-filter.mjs";

/*
{
  "責務": "正常な画像メタデータを 1 件作る（テスト用の基準値）",
  "処理": "id・寸法・形式・バイト数を持つ項目を返す。上書き項目を引数で受け取り、マージする",
  "引数": "overrides: 上書きする項目のフィールド（省略可）",
  "戻り値": "画像メタデータのオブジェクト"
}
*/
function makeItem(overrides = {}) {
  return { id: "a", width: 800, height: 600, format: "PNG", bytes: 1000, ...overrides };
}

// 目的: 配列でない items（null・undefined・オブジェクト・文字列）は TypeError になること
test("items が配列でなければ TypeError になる", () => {
  for (const input of [null, undefined, {}, "items", 3]) {
    assert.throws(() => filterImages(input), TypeError, String(input));
  }
});

// 目的: 不正な options（NaN の幅・負のバイト数・文字列の形式配列・小数の距離）は TypeError になること
test("不正な options は TypeError になる", () => {
  const items = [makeItem()];
  assert.throws(() => filterImages(items, { minWidth: NaN }), TypeError);
  assert.throws(() => filterImages(items, { maxBytes: -1 }), TypeError);
  assert.throws(() => filterImages(items, { allowedFormats: [1] }), TypeError);
  assert.throws(() => filterImages(items, { maxHammingDistance: 1.5 }), TypeError);
});

// 目的: 空配列は kept と rejected が空になり、2000件の異なる項目では件数が入力と一致すること
test("空配列と2000件の入力で件数が一致する", () => {
  assert.deepEqual(filterImages([]), { kept: [], rejected: [] });
  const items = Array.from({ length: 2000 }, (_, i) => makeItem({ id: i, perceptualHash: i.toString(16).padStart(16, "0") }));
  const result = filterImages(items);
  assert.equal(result.kept.length + result.rejected.length, 2000);
});

// 目的: 幅・高さ・バイト数の Infinity・NaN・小数・文字列を不正メタデータとして除外すること
test("数値の境界外の値は invalid_metadata になる", () => {
  const bad = [
    makeItem({ width: Infinity }),
    makeItem({ height: NaN }),
    makeItem({ width: 1.5 }),
    makeItem({ bytes: NaN }),
    makeItem({ bytes: Infinity }),
    makeItem({ format: "" }),
  ];
  const result = filterImages(bad);
  assert.equal(result.kept.length, 0);
  assert.ok(result.rejected.every((r) => r.reason === "invalid_metadata"));
});

// 目的: 空・非16進・長さ違いの pHash は近似比較せず、長さ違いは重複扱いにもしないこと
test("pHash の空文字・非16進・桁数違いを正しく扱う", () => {
  const empty = filterImages([makeItem({ perceptualHash: "" })]);
  assert.equal(empty.rejected[0].reason, "invalid_metadata");
  const nonHex = filterImages([makeItem({ perceptualHash: "zz" })]);
  assert.equal(nonHex.rejected[0].reason, "invalid_metadata");
  const mixedLength = filterImages([
    makeItem({ id: "x", perceptualHash: "ff" }),
    makeItem({ id: "y", perceptualHash: "ffff" }),
  ]);
  assert.equal(mixedLength.kept.length, 2);
});

// 目的: 10万文字の pHash を含んでも例外にならず、判定結果が返ること
test("10万文字の pHash でも例外なく判定する", () => {
  const long = "f".repeat(100_000);
  const result = filterImages([
    makeItem({ id: "p", perceptualHash: long }),
    makeItem({ id: "q", perceptualHash: long }),
  ]);
  assert.equal(result.kept.length + result.rejected.length, 2);
  assert.equal(result.rejected[0]?.reason, "near_duplicate");
});

// 目的: 循環参照を持つ項目と __proto__ の鍵を持つ項目でも例外にならず、Object.prototype が汚染されないこと
test("循環参照と __proto__ の鍵を持つ項目を安全に扱う", () => {
  const circular = makeItem({ id: "c", width: 0 });
  circular.self = circular;
  const result = filterImages([circular]);
  assert.equal(result.rejected[0].reason, "invalid_metadata");
  const payload = JSON.parse('{"id":"p","width":800,"height":600,"format":"png","bytes":1,"__proto__":{"polluted":"yes"}}');
  filterImages([payload], { allowedFormats: ["png"] });
  assert.equal({}.polluted, undefined);
});

// 目的: measureFalseRejects は results が無くても誤除外率 1 を返し、期待 id の重複を数えないこと
test("measureFalseRejects は結果が無くても例外にならず、重複 id を数えない", () => {
  const missing = measureFalseRejects(null, ["a", "a", "b"]);
  assert.equal(missing.falseRejectRate, 1);
  assert.deepEqual(missing.falseRejects, ["a", "b"]);
  const empty = measureFalseRejects({ kept: [] }, []);
  assert.deepEqual(empty, { falseRejectRate: 0, falseRejects: [] });
  assert.throws(() => measureFalseRejects({ kept: [] }, "a"), TypeError);
});
