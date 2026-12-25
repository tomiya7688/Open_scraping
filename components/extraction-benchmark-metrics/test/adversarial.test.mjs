import assert from "node:assert/strict";
import test from "node:test";

import { aggregateBenchmark } from "../extraction-benchmark-metrics.mjs";

// 目的: cases が配列でなければ INVALID_INPUT、空配列なら NO_CASES を返すこと
test("cases の型違いと空配列は理由付きで失敗する", () => {
  for (const cases of [null, "x", {}, undefined]) {
    assert.deepEqual(aggregateBenchmark(cases), { ok: false, reason: "INVALID_INPUT" });
  }
  assert.deepEqual(aggregateBenchmark([]), { ok: false, reason: "NO_CASES" });
});

// 目的: null・配列・数値のケースは not_object として除外され、例外を投げないこと
test("非オブジェクトのケースは除外される", () => {
  const r = aggregateBenchmark([null, [1], 5, { case_id: "ok", precision: 1, recall: 1, f1: 1 }]);
  assert.equal(r.evaluated_count, 1);
  assert.deepEqual(r.excluded.map((e) => e.reason), ["not_object", "not_object", "not_object"]);
});

// 目的: case_id が空文字・オブジェクトのとき case_id:missing として除外されること
test("case_id が空文字やオブジェクトなら除外される", () => {
  const r = aggregateBenchmark([
    { case_id: "ok", precision: 1, recall: 1, f1: 1 },
    { case_id: "", precision: 1, recall: 1, f1: 1 },
    { case_id: {}, precision: 1, recall: 1, f1: 1 },
  ]);
  assert.equal(r.evaluated_count, 1);
  assert.equal(r.failed_count, 2);
  assert.ok(r.excluded.every((e) => e.reason === "case_id:missing"));
});

// 目的: 指標の境界値（0 と 1 は有効、1 を超える・負・NaN・文字列・未指定は除外）を正しく判定すること
test("指標の境界値を正しく判定する", () => {
  const base = { case_id: "c", recall: 0.5, f1: 0.5 };
  assert.equal(aggregateBenchmark([{ ...base, precision: 0 }, { ...base, precision: 1 }]).evaluated_count, 2);
  for (const precision of [1.0000001, -0.0000001, NaN, Infinity, "0.5", undefined]) {
    const r = aggregateBenchmark([{ ...base, precision }]);
    assert.equal(r.reason, "ALL_CASES_EXCLUDED", String(precision));
  }
});

// 目的: tokens が無限大・負・文字列のケースは除外し、null の tokens は未指定として扱うこと
test("tokens の不正値は除外され、null は未指定扱いになる", () => {
  const base = { case_id: "c", precision: 1, recall: 1, f1: 1 };
  const r = aggregateBenchmark([
    { ...base, case_id: "a", tokens: Infinity },
    { ...base, case_id: "b", tokens: -1 },
    { ...base, case_id: "c", tokens: "10" },
    { ...base, case_id: "d", tokens: null },
  ]);
  assert.deepEqual(r.excluded.map((e) => e.reason), ["tokens:not_number", "tokens:negative", "tokens:not_number"]);
  assert.equal(r.evaluated_count, 1);
});

// 目的: tokens が極端に大きい場合でも micro 平均が 0〜1 の正しい値になること（tokens 合計のオーバーフロー対策）
test("tokens が極端に大きくても micro 平均が正しい", () => {
  const r = aggregateBenchmark([
    { case_id: "a", precision: 1, recall: 1, f1: 1, tokens: 1e308 },
    { case_id: "b", precision: 0, recall: 0, f1: 0, tokens: 1e308 },
  ]);
  assert.ok(Math.abs(r.micro.precision - 0.5) < 1e-9, String(r.micro.precision));
});

// 目的: 10万件のケースを例外なく集計し、件数とマクロ平均が正しいこと
test("10万件のケースを例外なく集計する", () => {
  const cases = Array.from({ length: 100_000 }, (_, i) => ({
    case_id: i,
    precision: i % 2,
    recall: 0.5,
    f1: 0.5,
  }));
  const r = aggregateBenchmark(cases);
  assert.equal(r.evaluated_count, 100_000);
  assert.ok(Math.abs(r.macro.precision - 0.5) < 1e-9);
});

// 目的: 全件が除外された場合は ALL_CASES_EXCLUDED を返すこと
test("全件除外なら ALL_CASES_EXCLUDED になる", () => {
  assert.deepEqual(aggregateBenchmark([null, { case_id: "" }]), { ok: false, reason: "ALL_CASES_EXCLUDED" });
});
