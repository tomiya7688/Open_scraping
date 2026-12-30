import assert from "node:assert/strict";
import test from "node:test";

import { normalizeUnit } from "../unit-normalizer.mjs";

// 目的: 文字列以外（数値・真偽値・配列・オブジェクト・Symbol・BigInt）を渡しても例外にならず not_string になること
test("文字列以外の raw は not_string の失敗になり例外を投げない", () => {
  for (const raw of [42, true, [], {}, Symbol("x"), 10n, () => 1]) {
    const r = normalizeUnit(raw);
    assert.equal(r.ok, false);
    assert.equal(r.reason, "not_string");
    assert.equal(r.original, null);
    assert.equal(r.value, null);
  }
});

// 目的: raw が null や undefined の時は欠損として既定値扱いにすること
test("raw が null と undefined の時は欠損として扱う", () => {
  for (const raw of [null, undefined]) {
    assert.deepEqual(normalizeUnit(raw), { ok: true, original: "", value: null, unit: null, missing: true });
  }
});

// 目的: options が null や文字列・数値でも例外にならず、既定値（出典なし）で解析すること
test("options が null や非オブジェクトでも既定値で解析する", () => {
  for (const options of [null, undefined, "x", 5, true]) {
    const r = normalizeUnit("1 kg", options);
    assert.equal(r.ok, true);
    assert.equal(r.value, 1);
    assert.equal("source" in r, false);
  }
});

// 目的: options.source が文字列でなければ無視し、結果に出典を含めないこと
test("source が文字列でなければ結果に含めない", () => {
  const r = normalizeUnit("1 kg", { source: 7 });
  assert.equal("source" in r, false);
});

// 目的: 上限長を超える極端に長い文字列を解析せず too_long で返すこと
test("10万文字の入力は too_long になり例外を投げない", () => {
  const raw = "1".repeat(100_000) + " kg";
  const r = normalizeUnit(raw);
  assert.equal(r.ok, false);
  assert.equal(r.reason, "too_long");
  assert.equal(r.value, null);
});

// 目的: 上限内でも数値として有限にできない長い桁数は out_of_range になること
test("900 桁の数字は有限の値にならず out_of_range になる", () => {
  const r = normalizeUnit("9".repeat(900));
  assert.equal(r.ok, false);
  assert.equal(r.reason, "out_of_range");
});

// 目的: 位取り語を連ねた入力や単位の繰り返しでも例外にならず曖昧または不明として返すこと
test("位取り語の連続や単位の繰り返しは失敗として返す", () => {
  assert.equal(normalizeUnit("1万万円").ok, false);
  assert.equal(normalizeUnit("1 kgkg").reason, "unknown_unit");
  assert.equal(normalizeUnit("1 kg kg").reason, "unknown_unit");
});

// 目的: Object.prototype の名前（__proto__・constructor・toString）を単位として受け入れないこと
test("__proto__ などの名前は単位として登録されていないため unknown_unit になる", () => {
  for (const unit of ["__proto__", "constructor", "toString", "hasOwnProperty", "valueOf"]) {
    const r = normalizeUnit(`1 ${unit}`);
    assert.equal(r.ok, false, unit);
    assert.equal(r.reason, "unknown_unit", unit);
    assert.equal(r.unit, null, unit);
  }
});

// 目的: JSON 由来の __proto__ キーを持つ options で Object.prototype を汚染しないこと
test("options の __proto__ キーで Object.prototype を汚染しない", () => {
  const options = JSON.parse('{"__proto__": {"source": "悪意", "polluted": true}}');
  const r = normalizeUnit("2 kg", options);
  assert.equal(r.ok, true);
  assert.equal("source" in r, false);
  assert.equal({}.polluted, undefined);
  assert.equal({}.source, undefined);
});

// 目的: 制御文字・NUL・孤立サロゲート・絵文字を含んでも例外を投げず、失敗として返すこと
test("制御文字や孤立サロゲートを含む入力でも例外を投げない", () => {
  for (const raw of ["\u0000", "1\u0000kg", "\uD800", "12\uDC00 kg", "1 😀", "\uFEFF1 kg", "\t\n\r"]) {
    assert.doesNotThrow(() => normalizeUnit(raw));
    const r = normalizeUnit(raw);
    assert.equal(typeof r.ok, "boolean");
  }
});

// 目的: 符号だけや記号だけの入力は数値がないので ambiguous になること
test("符号だけ・記号だけ・指数表記は ambiguous か unknown_unit になる", () => {
  for (const raw of ["+", "-.", "--1", "1e5", "Infinity", "NaN", ".", ","]) {
    const r = normalizeUnit(raw);
    assert.equal(r.ok, false, raw);
    assert.ok(["ambiguous", "unknown_unit"].includes(r.reason), raw);
  }
});

// 目的: 任意の入力に対して例外を投げず、結果の形（ok・original・value・unit・missing）が常に揃うこと
test("疑似乱数の多数入力でも例外を投げず結果の形が揃う", () => {
  // 目的の再現性のため、線形合同法で決まった列を生成する
  let seed = 12345;
  const pool = "0123456789,.-+%円万億兆kgｋｇ ０１２３４５６７８９，．－％abc\u0000\uD800\u3000約〜";
  for (let i = 0; i < 2000; i++) {
    let raw = "";
    seed = (seed * 1103515245 + 12345) >>> 0;
    const length = seed % 12;
    for (let j = 0; j < length; j++) {
      seed = (seed * 1103515245 + 12345) >>> 0;
      raw += pool[seed % pool.length];
    }
    const r = normalizeUnit(raw);
    assert.equal(typeof r.ok, "boolean");
    assert.equal(r.original, raw);
    assert.ok(Object.keys(r).length >= 5);
    if (r.ok === false) assert.equal(typeof r.reason, "string");
  }
});
