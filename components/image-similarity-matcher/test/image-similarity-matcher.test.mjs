import assert from "node:assert/strict";
import test from "node:test";

import { matchSimilarImages } from "../image-similarity-matcher.mjs";

// 目的: 同じメタ情報・同じハッシュの画像が 1 つのグループにまとまること
test("同じハッシュの画像は同一グループにまとまる", () => {
  const result = matchSimilarImages({
    images: [
      { id: "a", width: 100, height: 100, format: "jpeg", hash: "ff00ff00ff00ff00" },
      { id: "b", width: 200, height: 200, format: "png", hash: "ff00ff00ff00ff00" }
    ]
  });
  assert.deepEqual(result, { ok: true, groups: [["a", "b"]] });
});

// 目的: ハミング距離がちょうど閾値（既定 8）の画像は類似とみなされること
test("ハミング距離が既定の閾値 8 ちょうどなら同一グループになる", () => {
  // 0x00 と 0xff の差は 8 ビット
  const result = matchSimilarImages({
    images: [
      { id: "a", width: 1, height: 1, format: "png", hash: "0000000000000000" },
      { id: "b", width: 1, height: 1, format: "png", hash: "00000000000000ff" }
    ]
  });
  assert.deepEqual(result.groups, [["a", "b"]]);
});

// 目的: ハミング距離が閾値を 1 超える画像は別グループになること
test("ハミング距離が閾値を 1 超えると別グループになる", () => {
  // 0x000 と 0x1ff の差は 9 ビット
  const result = matchSimilarImages({
    images: [
      { id: "a", width: 1, height: 1, format: "png", hash: "0000000000000000" },
      { id: "b", width: 1, height: 1, format: "png", hash: "00000000000001ff" }
    ]
  });
  assert.deepEqual(result.groups, [["a"], ["b"]]);
});

// 目的: threshold を 0 にすると、ハッシュが完全一致の画像だけがまとまること
test("閾値 0 は完全一致のみを同一グループにする", () => {
  const images = [
    { id: "a", width: 1, height: 1, format: "png", hash: "abcdabcdabcdabcd" },
    { id: "b", width: 1, height: 1, format: "png", hash: "abcdabcdabcdabcc" },
    { id: "c", width: 1, height: 1, format: "png", hash: "ABCDABCDABCDABCD" }
  ];
  const result = matchSimilarImages({ images, threshold: 0 });
  assert.deepEqual(result, { ok: true, groups: [["a", "c"], ["b"]] });
});

// 目的: threshold を hashBits と同じ値にすると、どの画像も同一グループになること
test("閾値がハッシュ長と同じなら全件が 1 グループになる", () => {
  const result = matchSimilarImages({
    images: [
      { id: "a", width: 1, height: 1, format: "png", hash: "0000000000000000" },
      { id: "b", width: 1, height: 1, format: "png", hash: "ffffffffffffffff" }
    ],
    threshold: 64
  });
  assert.deepEqual(result.groups, [["a", "b"]]);
});

// 目的: hashBits を 16 に変えたとき、その長さのハッシュで比較されること
test("hashBits を指定すると短いハッシュで比較される", () => {
  const result = matchSimilarImages({
    images: [
      { id: "a", width: 1, height: 1, format: "png", hash: "0000" },
      { id: "b", width: 1, height: 1, format: "png", hash: "000f" }
    ],
    hashBits: 16,
    threshold: 4
  });
  assert.deepEqual(result.groups, [["a", "b"]]);
});

// 目的: 入力順に代表が決まり、グループの先頭が代表・各 id は入力順になること
test("グループは入力順で、先頭が代表になる", () => {
  const result = matchSimilarImages({
    images: [
      { id: "x", width: 1, height: 1, format: "png", hash: "0000000000000000" },
      { id: "y", width: 1, height: 1, format: "png", hash: "ffffffffffffffff" },
      { id: "z", width: 1, height: 1, format: "png", hash: "0000000000000001" }
    ]
  });
  assert.deepEqual(result.groups, [["x", "z"], ["y"]]);
});

// 目的: 空配列は失敗ではなく、グループ 0 件の成功になること
test("空配列は成功で groups が空になる", () => {
  assert.deepEqual(matchSimilarImages({ images: [] }), { ok: true, groups: [] });
});

// 目的: threshold と hashBits を省略・null にした時に既定値で動くこと
test("threshold と hashBits の省略と null は既定値（8 と 64）になる", () => {
  const images = [
    { id: "a", width: 1, height: 1, format: "png", hash: "0000000000000000" },
    { id: "b", width: 1, height: 1, format: "png", hash: "00000000000000ff" }
  ];
  assert.deepEqual(matchSimilarImages({ images }), { ok: true, groups: [["a", "b"]] });
  assert.deepEqual(matchSimilarImages({ images, threshold: null, hashBits: null }), {
    ok: true,
    groups: [["a", "b"]]
  });
});
