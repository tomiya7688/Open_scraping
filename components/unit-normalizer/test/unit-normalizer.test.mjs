import assert from "node:assert/strict";
import test from "node:test";

import { normalizeUnit } from "../unit-normalizer.mjs";

// 目的: 桁区切りカンマを外して数値にし、単位なしは unit が null で original を保持すること
test("桁区切り付きの数値と単位なしを読み、original を保持する", () => {
  const r = normalizeUnit("1,234.5");
  assert.deepEqual(r, { ok: true, original: "1,234.5", value: 1234.5, unit: null, missing: false });
});

// 目的: 単位付きの値を数値と正規の単位名に分けること
test("1,234.5 kg を数値 1234.5 と単位 kg にする", () => {
  const r = normalizeUnit("1,234.5 kg");
  assert.equal(r.ok, true);
  assert.equal(r.value, 1234.5);
  assert.equal(r.unit, "kg");
  assert.equal(r.original, "1,234.5 kg");
});

// 目的: 全角数字と全角記号を半角として読み、original は全角のまま残すこと
test("全角の数字・記号と単位を読み、original は変えない", () => {
  const r = normalizeUnit("１，２３４．５ｋｇ");
  assert.equal(r.ok, true);
  assert.equal(r.value, 1234.5);
  assert.equal(r.unit, "kg");
  assert.equal(r.original, "１，２３４．５ｋｇ");
});

// 目的: 位取り語の万を指数として掛け、単位の円を残すこと
test("12 万円 を 120000 円にする", () => {
  const r = normalizeUnit("12 万円");
  assert.equal(r.ok, true);
  assert.equal(r.value, 120000);
  assert.equal(r.unit, "円");
});

// 目的: 小数と位取り語の組み合わせでも浮動小数点の誤差が出ないこと
test("1.1万円 は誤差なく 11000 円になる", () => {
  const r = normalizeUnit("1.1万円");
  assert.equal(r.value, 11000);
  assert.equal(r.unit, "円");
});

// 目的: 割合の % を割合に換算せず、表記どおりの数値と単位 % にすること
test("3.5% を数値 3.5 と単位 % にする（換算しない）", () => {
  const r = normalizeUnit("3.5%");
  assert.equal(r.ok, true);
  assert.equal(r.value, 3.5);
  assert.equal(r.unit, "%");
});

// 目的: 全角の ％ と ５ を含む表記も % として読むこと
test("全角の３．５％ を 3.5 % にする", () => {
  const r = normalizeUnit("３．５％");
  assert.equal(r.value, 3.5);
  assert.equal(r.unit, "%");
});

// 目的: 単位の別名（キログラム・KG）を正規の単位名 kg にまとめること
test("キログラムと大文字の KG は kg として扱う", () => {
  assert.equal(normalizeUnit("5キログラム").unit, "kg");
  assert.equal(normalizeUnit("2 KG").unit, "kg");
  assert.equal(normalizeUnit("2 KG").value, 2);
});

// 目的: 欠損表記（空文字・-・N/A・なし）を missing:true の成功として返すこと
test("欠損表記は ok:true で missing:true、value は null になる", () => {
  for (const raw of ["", "-", "－", "—", "ー", "N/A", "n/a", "なし", "  "]) {
    const r = normalizeUnit(raw);
    assert.deepEqual(r, { ok: true, original: raw, value: null, unit: null, missing: true });
  }
});

// 目的: 符号付きの値と小数だけの値を読むこと
test("+5 人 と -.5 kg を読む", () => {
  assert.deepEqual(normalizeUnit("+5 人"), { ok: true, original: "+5 人", value: 5, unit: "人", missing: false });
  const r = normalizeUnit("-.5 kg");
  assert.equal(r.value, -0.5);
  assert.equal(r.unit, "kg");
});

// 目的: 推測が必要な表記（約・範囲・不正な区切り・数字の間の空白）は ambiguous にすること
test("曖昧な表記は ok:false と reason ambiguous にする", () => {
  for (const raw of ["約100", "1,2,3", "1 234", "1〜3 kg", "1,234,56"]) {
    const r = normalizeUnit(raw);
    assert.equal(r.ok, false, raw);
    assert.equal(r.reason, "ambiguous", raw);
    assert.equal(r.value, null);
    assert.equal(r.unit, null);
  }
});

// 目的: 表にない単位は推測せず unknown_unit で失敗すること
test("別名表にない単位は unknown_unit で失敗する", () => {
  const r = normalizeUnit("12 foo");
  assert.deepEqual(r, { ok: false, original: "12 foo", value: null, unit: null, missing: false, reason: "unknown_unit" });
});

// 目的: 位取り語だけで数値が無い入力は曖昧にすること
test("数値の無い万円は ambiguous になる", () => {
  assert.equal(normalizeUnit("万円").reason, "ambiguous");
});

// 目的: 出典 source を指定した時だけ結果に含め、指定しなければ含めないこと
test("source を指定した時だけ結果に source を含める", () => {
  assert.equal(normalizeUnit("1 kg", { source: "表1" }).source, "表1");
  assert.equal("source" in normalizeUnit("1 kg"), false);
});
