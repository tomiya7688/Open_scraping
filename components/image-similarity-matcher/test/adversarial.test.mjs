import assert from "node:assert/strict";
import test from "node:test";

import { matchSimilarImages } from "../image-similarity-matcher.mjs";

// 1 件の正しい画像を作る補助関数（テスト用）
function image(id, hash = "0000000000000000") {
  return { id, width: 10, height: 10, format: "png", hash };
}

// 目的: 閾値が範囲外や非整数・非数の時は threshold_out_of_range になり、例外を投げないこと
test("threshold が 0 未満・hashBits 超え・非整数なら threshold_out_of_range", () => {
  for (const threshold of [-1, 65, 8.5, NaN, Infinity, "8", true]) {
    const result = matchSimilarImages({ images: [], threshold });
    assert.deepEqual(result, { ok: false, reason: "threshold_out_of_range" }, String(threshold));
  }
});

// 目的: ハッシュ長が 4 の倍数でない・範囲外・非整数の時は invalid_hash_bits になること
test("hashBits が不正なら invalid_hash_bits", () => {
  for (const hashBits of [0, 3, 6, 516, -4, 64.5, "64", NaN]) {
    const result = matchSimilarImages({ images: [], hashBits });
    assert.deepEqual(result, { ok: false, reason: "invalid_hash_bits" }, String(hashBits));
  }
});

// 目的: 画像同士でハッシュ長が違う時は hash_length_mismatch になること
test("ハッシュ長が画像ごとに違えば hash_length_mismatch", () => {
  const result = matchSimilarImages({
    images: [image("a", "0000000000000000"), image("b", "00000000")]
  });
  assert.deepEqual(result, { ok: false, reason: "hash_length_mismatch" });
});

// 目的: hashBits と合わないハッシュ長は、画像が 1 件でも hash_length_mismatch になること
test("hashBits と長さが合わない 1 件でも全体を失敗にする", () => {
  const result = matchSimilarImages({ images: [image("a", "00000000")], hashBits: 64 });
  assert.deepEqual(result, { ok: false, reason: "hash_length_mismatch" });
});

// 目的: 16 進文字列でないハッシュは invalid_hash になること
test("hash が 16 進でなければ invalid_hash", () => {
  for (const hash of ["xyz0000000000000", "", "00 00000000000000", 12345, null]) {
    const result = matchSimilarImages({ images: [image("a", hash)] });
    assert.equal(result.ok, false, String(hash));
    assert.ok(["invalid_hash", "invalid_image"].includes(result.reason), String(hash));
  }
});

// 目的: images が配列でない（null・undefined・文字列・オブジェクト）時は images_not_array になること
test("images が配列でなければ images_not_array", () => {
  for (const images of [null, undefined, "abc", { 0: image("a") }, 42]) {
    assert.deepEqual(matchSimilarImages({ images }), { ok: false, reason: "images_not_array" });
  }
});

// 目的: 引数オブジェクトそのものが無い・不正でも例外にならず、images_not_array になること
test("引数が無い・null・配列でも例外にならない", () => {
  for (const inputs of [undefined, null, 5, "x", []]) {
    assert.doesNotThrow(() => matchSimilarImages(inputs));
    assert.deepEqual(matchSimilarImages(inputs), { ok: false, reason: "images_not_array" });
  }
});

// 目的: 画像の中身が不正（null・数値・配列・欠けた項目）なら invalid_image になること
test("画像の形式が不正なら invalid_image", () => {
  const broken = [
    null,
    7,
    ["a"],
    { id: "", width: 1, height: 1, format: "png", hash: "0000000000000000" },
    { id: "a", width: 0, height: 1, format: "png", hash: "0000000000000000" },
    { id: "a", width: 1.5, height: 1, format: "png", hash: "0000000000000000" },
    { id: "a", width: 1, height: -1, format: "png", hash: "0000000000000000" },
    { id: "a", width: 1, height: 1, format: "", hash: "0000000000000000" },
    { id: 1, width: 1, height: 1, format: "png", hash: "0000000000000000" },
    { width: 1, height: 1, format: "png", hash: "0000000000000000" }
  ];
  for (const item of broken) {
    const result = matchSimilarImages({ images: [item] });
    assert.deepEqual(result, { ok: false, reason: "invalid_image" }, JSON.stringify(item));
  }
});

// 目的: 同じ id の画像が 2 件あれば duplicate_id になること
test("id が重複すれば duplicate_id", () => {
  const result = matchSimilarImages({ images: [image("a"), image("a", "ffffffffffffffff")] });
  assert.deepEqual(result, { ok: false, reason: "duplicate_id" });
});

// 目的: 空配列の入力（images 空、閾値・ハッシュ長の既定値）は成功で groups が空になること
test("空配列と既定値の組み合わせは成功で空のグループ", () => {
  assert.deepEqual(matchSimilarImages({ images: [], threshold: undefined, hashBits: undefined }), {
    ok: true,
    groups: []
  });
});

// 目的: 不正入力でも例外を投げず、失敗は必ず ok:false の形で返ること
test("どの不正入力でも例外を投げず ok:false の形で返す", () => {
  const cases = [
    { images: [image("a")], threshold: "x" },
    { images: [image("a")], hashBits: [] },
    { images: [{ id: "a", width: 1, height: 1, format: "png", hash: "zz" }] },
    { images: [image("a"), null] },
    Object.create(null)
  ];
  for (const inputs of cases) {
    let result;
    assert.doesNotThrow(() => {
      result = matchSimilarImages(inputs);
    });
    assert.equal(result.ok, false);
    assert.equal(typeof result.reason, "string");
  }
});

// 目的: 値を取り出す時に例外が起きても、内部で捕捉して internal_error を返すこと
test("getter が例外を投げても internal_error で返す", () => {
  const inputs = {
    get images() {
      throw new Error("boom");
    }
  };
  assert.deepEqual(matchSimilarImages(inputs), { ok: false, reason: "internal_error" });
});
