import assert from "node:assert/strict";
import test from "node:test";

import { buildShingles, detectNearDuplicates, jaccard } from "../near-duplicate.mjs";

// 目的: items が配列でない入力（null・undefined・文字列・オブジェクト）は items_not_array で返し、例外を投げないこと
test("items が配列でなければ items_not_array を返す", () => {
  for (const items of [null, undefined, "abc", { length: 1, 0: { id: 1, text: "a" } }, 42]) {
    const result = detectNearDuplicates({ items, threshold: 0.5 });
    assert.equal(result.ok, false);
    assert.equal(result.reason, "items_not_array");
  }
  // 引数を省略しても例外にならないこと
  assert.equal(detectNearDuplicates().reason, "items_not_array");
});

// 目的: threshold が 0・1 超え・NaN・文字列・Infinity の時は threshold_out_of_range になること
test("threshold が範囲外や非数なら threshold_out_of_range を返す", () => {
  for (const threshold of [0, -0.1, 1.5, NaN, "0.5", Infinity, null, undefined]) {
    const result = detectNearDuplicates({ items: [], threshold });
    assert.equal(result.ok, false, String(threshold));
    assert.equal(result.reason, "threshold_out_of_range", String(threshold));
  }
});

// 目的: shingleSize が 0・小数・負数・NaN・文字列の時は invalid_shingle_size になること
test("shingleSize が正の整数でなければ invalid_shingle_size を返す", () => {
  for (const shingleSize of [0, -1, 1.5, NaN, "3", Infinity]) {
    const result = detectNearDuplicates({ items: [], threshold: 0.5, shingleSize });
    assert.equal(result.ok, false, String(shingleSize));
    assert.equal(result.reason, "invalid_shingle_size", String(shingleSize));
  }
});

// 目的: 項目が null・数値・配列・id の無いオブジェクトなら missing_id として飛ばし、例外を投げないこと
test("id が無い項目は missing_id として飛ばされる", () => {
  const result = detectNearDuplicates({
    items: [null, 5, "text", [], { id: {}, text: "a" }, { id: true, text: "a" }],
    threshold: 0.5,
  });
  assert.equal(result.ok, true);
  assert.deepEqual(result.kept, []);
  assert.equal(result.rejected.length, 6);
  assert.ok(result.rejected.every((r) => r.reason === "missing_id"));
});

// 目的: text が文字列でない項目（null・数値・Symbol）は text_not_string として飛ばされること
test("text が文字列でない項目は text_not_string として飛ばされる", () => {
  const result = detectNearDuplicates({
    items: [
      { id: "a", text: null },
      { id: "b", text: 12345 },
      { id: "c", text: Symbol("s") },
      { id: "d" },
    ],
    threshold: 0.5,
  });
  assert.equal(result.ok, true);
  assert.deepEqual(result.kept, []);
  assert.deepEqual(
    result.rejected.map((r) => r.reason),
    ["text_not_string", "text_not_string", "text_not_string", "text_not_string"],
  );
});

// 目的: 空文字・記号のみの本文は shingle が 0 件になり empty_text として飛ばされること
test("空文字と記号だけの本文は empty_text になる", () => {
  const result = detectNearDuplicates({
    items: [
      { id: 1, text: "" },
      { id: 2, text: "!!! ??? 、。" },
    ],
    threshold: 0.5,
  });
  assert.equal(result.ok, true);
  assert.deepEqual(result.kept, []);
  assert.deepEqual(result.rejected, [
    { id: 1, reason: "empty_text" },
    { id: 2, reason: "empty_text" },
  ]);
});

// 目的: 10万文字の本文でも例外なく処理され、同じ本文同士は類似度 1 の重複になること
test("10万文字の本文でも例外なく同一本文を重複と判定する", () => {
  const words = Array.from({ length: 20_000 }, (_, i) => `word${i}`).join(" ");
  const result = detectNearDuplicates({
    items: [
      { id: "x", text: words },
      { id: "y", text: words },
    ],
    threshold: 1,
  });
  assert.equal(result.ok, true);
  assert.deepEqual(result.kept, ["x"]);
  assert.equal(result.duplicates.length, 1);
  assert.equal(result.duplicates[0].score, 1);
});

// 目的: shingleSize が極端に大きくても無限ループせず、本文全体が 1 つの shingle として扱われること
test("極端に大きい shingleSize でも全体を1つの shingle にして返す", () => {
  const set = buildShingles("alpha beta gamma", 1_000_000_000);
  assert.equal(set.size, 1);
  const result = detectNearDuplicates({
    items: [
      { id: 1, text: "alpha beta gamma" },
      { id: 2, text: "alpha beta gamma" },
    ],
    threshold: 0.5,
    shingleSize: 1_000_000_000,
  });
  assert.equal(result.ok, true);
  assert.equal(result.duplicates.length, 1);
});

// 目的: 全角と半角の差（NFKC）で同じ語になる本文は重複と判定され、jaccard の空集合は 0 を返すこと
test("全角と半角の差は NFKC で吸収され、空集合の jaccard は 0 になる", () => {
  const result = detectNearDuplicates({
    items: [
      { id: 1, text: "ＡＢＣ　ＤＥＦ　ＧＨＩ" },
      { id: 2, text: "abc def ghi" },
    ],
    threshold: 1,
  });
  assert.equal(result.ok, true);
  assert.equal(result.duplicates.length, 1);
  assert.equal(jaccard(new Set(), new Set()), 0);
});
