import assert from "node:assert/strict";
import test from "node:test";

import { normalizeCell } from "../numeric-normalizer.mjs";

// 目的: 非文字列（null・undefined・数値・String オブジェクト・Symbol）で例外を投げず、not_string として返すこと
test("非文字列の入力は例外なく not_string になる", () => {
  for (const raw of [null, undefined, 42, new String("5"), Symbol("s"), ["5"], { a: 1 }]) {
    const result = normalizeCell(raw);
    assert.equal(typeof result.ok, "boolean");
    assert.equal(result.ok, false);
    assert.equal(result.reason, "not_string");
    assert.equal(result.value, null);
  }
});

// 目的: 10万桁の数字列でも例外なく、値を返す場合は有限の数値になること（Infinity を返さないこと）
test("10万桁の数字列は例外なく処理され有限でない値を返さない", () => {
  const result = normalizeCell("9".repeat(100_000));
  assert.equal(typeof result.ok, "boolean");
  if (result.ok) {
    assert.ok(Number.isFinite(result.value));
  } else {
    assert.equal(result.reason, "ambiguous");
  }
});

// 目的: 10万文字の単位文字列でも例外なく、単位を文字列として保持するか曖昧扱いにすること
test("10万文字の単位は例外なく処理される", () => {
  const result = normalizeCell(`5 ${"a".repeat(100_000)}`);
  assert.equal(typeof result.ok, "boolean");
  if (result.ok) {
    assert.equal(result.value, 5);
  } else {
    assert.equal(result.reason, "ambiguous");
  }
});

// 目的: 空文字・空白のみ・全角空白は欠損として扱われ、value が null のままであること
test("空文字と空白のみは欠損として扱われる", () => {
  for (const raw of ["", "   ", "\t\n"]) {
    const result = normalizeCell(raw);
    assert.equal(result.ok, true);
    assert.equal(result.missing, true);
    assert.equal(result.value, null);
  }
});

// 目的: 桁区切りの崩れ（1,2,3 や 1,0000）と符号の重複は値を作らず ambiguous になること
test("桁区切りや符号が壊れた表記は ambiguous になる", () => {
  for (const raw of ["1,2,3", "1,0000", "+-5", "--5", "1..5", ".5"]) {
    const result = normalizeCell(raw);
    assert.equal(result.ok, false, raw);
    assert.equal(result.value, null, raw);
    assert.equal(result.reason, "ambiguous", raw);
  }
});

// 目的: 位取り語を伴う単位（5万円・3億）は換算せず ambiguous になること
test("位取り語を伴う単位は換算されず ambiguous になる", () => {
  for (const raw of ["5万円", "3億", "12 千人"]) {
    const result = normalizeCell(raw);
    assert.equal(result.ok, false, raw);
    assert.equal(result.reason, "ambiguous", raw);
  }
});

// 目的: options が null・配列・数値でも例外なく動き、source は指定があった場合だけ結果に含まれること
test("options が不正な型でも例外なく処理される", () => {
  for (const options of [null, [1, 2], 7, "x", undefined]) {
    const result = normalizeCell("12", options);
    assert.equal(result.ok, true);
    assert.equal(result.value, 12);
    assert.equal(Object.prototype.hasOwnProperty.call(result, "source"), false);
  }
  const withSource = normalizeCell("12", { source: undefined });
  assert.equal(Object.prototype.hasOwnProperty.call(withSource, "source"), false);
});

// 目的: 全角の数字・記号（１２，３４５．６、－７）を半角と同じ値に寄せ、raw は元の文字列のまま残すこと
test("全角の数字と記号は半角と同じ値になり raw は書き換えられない", () => {
  const raw = "１２，３４５．６";
  const result = normalizeCell(raw);
  assert.equal(result.ok, true);
  assert.equal(result.value, 12345.6);
  assert.equal(result.raw, raw);
  assert.equal(normalizeCell("－７").value, -7);
});
