import assert from "node:assert/strict";
import test from "node:test";

import { normalizeCell } from "../numeric-normalizer.mjs";

test("桁区切りカンマを外して数値にし、raw は保持する", () => {
  const r = normalizeCell("1,234.5");
  assert.equal(r.ok, true);
  assert.equal(r.value, 1234.5);
  assert.equal(r.unit, null);
  assert.equal(r.missing, false);
  assert.equal(r.raw, "1,234.5");
});

test("桁区切りの位置が不正な表記は曖昧にする", () => {
  const r = normalizeCell("1,2,3");
  assert.equal(r.ok, false);
  assert.equal(r.reason, "ambiguous");
  assert.equal(r.value, null);
});

test("全角数字と全角記号を半角として解釈する", () => {
  const r = normalizeCell("１，２３４．５");
  assert.equal(r.ok, true);
  assert.equal(r.value, 1234.5);
  assert.equal(r.raw, "１，２３４．５");
  assert.equal(normalizeCell("－３").value, -3);
});

test("末尾の単位は文字列として保持し換算しない", () => {
  const r = normalizeCell("1,200円");
  assert.equal(r.ok, true);
  assert.equal(r.value, 1200);
  assert.equal(r.unit, "円");
  assert.equal(normalizeCell("3件").unit, "件");
  assert.equal(normalizeCell("5人").unit, "人");
  assert.equal(normalizeCell("2.5kg").unit, "kg");
  assert.equal(normalizeCell("2.5 kg").unit, "kg");
});

test("%は単位として保持し値は割合に換算しない", () => {
  const r = normalizeCell("12.5%");
  assert.equal(r.ok, true);
  assert.equal(r.value, 12.5);
  assert.equal(r.unit, "%");
  assert.equal(normalizeCell("８０％").unit, "％");
  assert.equal(normalizeCell("８０％").value, 80);
});

test("欠損表記は missing:true で value を null にする", () => {
  for (const token of ["", "-", "—", "ー", "N/A", "n/a", "なし", "  -  "]) {
    const r = normalizeCell(token);
    assert.equal(r.ok, true, `token=${token}`);
    assert.equal(r.missing, true, `token=${token}`);
    assert.equal(r.value, null, `token=${token}`);
    assert.equal(r.unit, null, `token=${token}`);
    assert.equal(r.raw, token, `token=${token}`);
  }
});

test("解釈できない表記は ambiguous にし値を作らない", () => {
  for (const raw of ["約100", "1〜3", "1,2,3", "100〜200円", "1 234", "1.2.3", "1.5万円", "abc"]) {
    const r = normalizeCell(raw);
    assert.equal(r.ok, false, `raw=${raw}`);
    assert.equal(r.reason, "ambiguous", `raw=${raw}`);
    assert.equal(r.value, null, `raw=${raw}`);
    assert.equal(r.raw, raw, `raw=${raw}`);
  }
});

test("文字列以外は not_string とし値を作らない", () => {
  const r = normalizeCell(12);
  assert.equal(r.ok, false);
  assert.equal(r.reason, "not_string");
  assert.equal(r.value, null);
  assert.equal(r.raw, 12);
});

test("options.source があれば結果に含め、なければ含めない", () => {
  const withSrc = normalizeCell("10件", { source: "表1 出典A" });
  assert.equal(withSrc.source, "表1 出典A");
  assert.equal(withSrc.value, 10);
  const missingWithSrc = normalizeCell("-", { source: "表1 出典A" });
  assert.equal(missingWithSrc.source, "表1 出典A");
  const ambiguousWithSrc = normalizeCell("約100", { source: "表2" });
  assert.equal(ambiguousWithSrc.source, "表2");
  assert.equal("source" in normalizeCell("10"), false);
  assert.equal("source" in normalizeCell("10", {}), false);
});
