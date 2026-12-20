import assert from "node:assert/strict";
import test from "node:test";

import { aggregateBenchmark } from "../extraction-benchmark-metrics.mjs";

test("件数と平均・最小最大を集計する（tokens 無しは件数ベースで代用）", () => {
  const r = aggregateBenchmark([
    { case_id: "a", precision: 1, recall: 0.5, f1: 0.6 },
    { case_id: "b", precision: 0.5, recall: 1, f1: 0.8 }
  ]);
  assert.equal(r.case_count, 2);
  assert.equal(r.evaluated_count, 2);
  assert.equal(r.failed_count, 0);
  assert.deepEqual(r.excluded, []);
  assert.equal(r.macro.precision, 0.75);
  assert.equal(r.macro.recall, 0.75);
  assert.equal(r.macro.f1, 0.7);
  assert.equal(r.micro.precision, 0.75);
  assert.deepEqual(r.range.precision, { min: 0.5, max: 1 });
  assert.deepEqual(r.range.f1, { min: 0.6, max: 0.8 });
  assert.match(r.method, /件数ベースの単純平均で代用/);
});

test("tokens が全件にあればマイクロ平均は tokens 加重平均になる", () => {
  const r = aggregateBenchmark([
    { case_id: "a", precision: 1, recall: 1, f1: 1, tokens: 100 },
    { case_id: "b", precision: 0, recall: 0, f1: 0, tokens: 300 }
  ]);
  assert.equal(r.macro.precision, 0.5);
  assert.equal(r.micro.precision, 0.25);
  assert.equal(r.micro.f1, 0.25);
  assert.match(r.method, /tokens 加重平均/);
});

test("tokens が一部だけの場合は件数ベースで代用し method に書く", () => {
  const r = aggregateBenchmark([
    { case_id: "a", precision: 1, recall: 1, f1: 1, tokens: 100 },
    { case_id: "b", precision: 0, recall: 0, f1: 0 }
  ]);
  assert.equal(r.micro.precision, 0.5);
  assert.match(r.method, /未指定/);
});

test("tokens の合計が 0 の場合も件数ベースで代用する", () => {
  const r = aggregateBenchmark([
    { case_id: "a", precision: 1, recall: 1, f1: 1, tokens: 0 },
    { case_id: "b", precision: 0, recall: 0, f1: 0, tokens: 0 }
  ]);
  assert.equal(r.micro.recall, 0.5);
  assert.match(r.method, /合計が 0/);
});

test("範囲外・非数・欠損のケースは除外し、理由を記録する", () => {
  const r = aggregateBenchmark([
    { case_id: "ok", precision: 1, recall: 1, f1: 1 },
    { case_id: "high", precision: 1.5, recall: 1, f1: 1 },
    { case_id: "text", precision: "0.5", recall: 1, f1: 1 },
    { case_id: "missing", precision: 1, recall: 1 },
    { case_id: "nan", precision: NaN, recall: 1, f1: 1 },
    { case_id: "neg-tokens", precision: 1, recall: 1, f1: 1, tokens: -1 }
  ]);
  assert.equal(r.evaluated_count, 1);
  assert.equal(r.failed_count, 5);
  assert.equal(r.case_count, 6);
  const byId = Object.fromEntries(r.excluded.map((e) => [e.case_id, e.reason]));
  assert.equal(byId.high, "precision:out_of_range");
  assert.equal(byId.text, "precision:not_number");
  assert.equal(byId.missing, "f1:missing");
  assert.equal(byId.nan, "precision:not_number");
  assert.equal(byId["neg-tokens"], "tokens:negative");
});

test("case_id が無い・オブジェクトでないケースも除外する", () => {
  const r = aggregateBenchmark([
    { precision: 1, recall: 1, f1: 1 },
    null,
    "text",
    { case_id: "ok", precision: 0.5, recall: 0.5, f1: 0.5 }
  ]);
  assert.equal(r.evaluated_count, 1);
  assert.equal(r.excluded[0].case_id, "index:0");
  assert.equal(r.excluded[0].reason, "case_id:missing");
  assert.equal(r.excluded[1].reason, "not_object");
  assert.equal(r.excluded[2].reason, "not_object");
});

test("全件除外は reason 付きの失敗になる", () => {
  const r = aggregateBenchmark([{ case_id: "a", precision: 2, recall: 1, f1: 1 }]);
  assert.deepEqual(r, { ok: false, reason: "ALL_CASES_EXCLUDED" });
});

test("空配列と配列以外は失敗の reason を返す", () => {
  assert.deepEqual(aggregateBenchmark([]), { ok: false, reason: "NO_CASES" });
  assert.deepEqual(aggregateBenchmark(undefined), { ok: false, reason: "INVALID_INPUT" });
  assert.deepEqual(aggregateBenchmark({}), { ok: false, reason: "INVALID_INPUT" });
});

test("入力配列を破壊せず、数値の case_id も扱える", () => {
  const input = [{ case_id: 7, precision: 1, recall: 0, f1: 0 }];
  const snapshot = JSON.stringify(input);
  const r = aggregateBenchmark(input);
  assert.equal(JSON.stringify(input), snapshot);
  assert.equal(r.evaluated_count, 1);
  assert.equal(r.macro.precision, 1);
});
