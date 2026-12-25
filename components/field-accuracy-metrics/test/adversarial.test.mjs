import assert from "node:assert/strict";
import test from "node:test";

import { computeFieldAccuracyMetrics, summarizeRun } from "../field-accuracy-metrics.mjs";

// 不正入力の戻り値
const INVALID = { ok: false, reason: "invalid_input" };

test("__proto__ と constructor をフィールド名に持つ入力でも例外を投げず、プロトタイプを汚さない", () => {
  const gold = JSON.parse('[{"id":"g1","fields":{"name":"A","__proto__":"x","constructor":"y"}}]');
  const output = JSON.parse('[{"id":"o1","fields":{"name":"A"}}]');
  const r = computeFieldAccuracyMetrics({ gold, output });
  assert.equal(r.coverage.value, 1);
  // 正解の __proto__ と constructor は FN として数える（3フィールド中 1件一致）
  assert.equal(r.field_metrics.recall.value, 1 / 3);
  assert.equal(({}).x, undefined);
});

test("対応付けキーの値が正解または出力で重複する場合は一致させない", () => {
  const r = computeFieldAccuracyMetrics({
    gold: [
      { id: "g1", fields: { name: "A" } },
      { id: "g2", fields: { name: "A" } }
    ],
    output: [{ id: "o1", fields: { name: "A" } }]
  });
  assert.equal(r.coverage.matched, 0);
  assert.equal(r.coverage.value, 0);
  assert.equal(r.field_metrics.precision.value, null);
  assert.equal(r.field_metrics.recall.value, 0);
  assert.equal(r.field_metrics.f1.value, null);
});

test("数値 0 は値が有る扱い、空文字は値が無い扱いで比較する", () => {
  const same = computeFieldAccuracyMetrics({
    gold: [{ id: "g1", fields: { name: "A", stock: 0 } }],
    output: [{ id: "o1", fields: { name: "A", stock: "0" } }]
  });
  assert.equal(same.field_metrics.precision.value, 1);
  const blank = computeFieldAccuracyMetrics({
    gold: [{ id: "g1", fields: { name: "A", stock: 0 } }],
    output: [{ id: "o1", fields: { name: "A", stock: "" } }]
  });
  assert.equal(blank.field_metrics.recall.value, 0.5);
  assert.equal(blank.field_metrics.precision.value, 1);
});

test("来歴の問題が出力に無い record_id を指す場合は整合率に影響させない", () => {
  const r = computeFieldAccuracyMetrics({
    gold: [],
    output: [{ id: "o1", fields: { name: "a" } }],
    provenance_issues: [{ record_id: "unknown", code: "unknown_fetch" }]
  });
  assert.equal(r.provenance.ok_records, 1);
  assert.equal(r.provenance.ok_rate.value, 1);
});

test("配列やネストした値を含む入力は invalid_input を返し、例外を投げない", () => {
  assert.deepEqual(
    computeFieldAccuracyMetrics({ gold: [{ id: "g1", fields: { name: ["a"] } }], output: [] }),
    INVALID
  );
  assert.deepEqual(
    computeFieldAccuracyMetrics({ gold: [{ id: "g1", fields: [] }], output: [] }),
    INVALID
  );
  assert.deepEqual(computeFieldAccuracyMetrics({ gold: [null], output: [] }), INVALID);
  assert.deepEqual(computeFieldAccuracyMetrics(undefined), INVALID);
});

test("件数が多い入力でも完了し、指標が正しい", () => {
  const n = 5000;
  const gold = [];
  const output = [];
  for (let i = 0; i < n; i += 1) {
    gold.push({ id: `g${i}`, fields: { name: `item-${i}`, price: String(i) } });
    output.push({ id: `o${i}`, fields: { name: `item-${i}`, price: String(i) } });
  }
  const r = computeFieldAccuracyMetrics({ gold, output });
  assert.equal(r.coverage.matched, n);
  assert.equal(r.field_metrics.f1.value, 1);
  assert.equal(r.extra_rate.value, 0);
});

test("summarizeRun: status が3つの値以外（大文字・未知の値・null・数値）なら invalid_input を返す", () => {
  const metrics = computeFieldAccuracyMetrics({ gold: [], output: [] });
  for (const status of ["OK", "done", "", null, 1, true, ["ok"], {}]) {
    assert.deepEqual(summarizeRun({ status, provenance_issues: 0, metrics }), INVALID, String(status));
  }
});

test("summarizeRun: 出典の件数が0以上の整数でなければ invalid_input を返す", () => {
  const metrics = computeFieldAccuracyMetrics({ gold: [], output: [] });
  for (const provenance_issues of [-1, 1.5, "1", NaN, Infinity, null, [1], {}]) {
    assert.deepEqual(
      summarizeRun({ status: "ok", provenance_issues, metrics }),
      INVALID,
      String(provenance_issues)
    );
  }
});

test("summarizeRun: 精度指標が無い・不正な・invalid_input の結果なら invalid_input を返す", () => {
  assert.deepEqual(summarizeRun({ status: "ok" }), INVALID);
  assert.deepEqual(summarizeRun({ status: "ok", metrics: null }), INVALID);
  assert.deepEqual(summarizeRun({ status: "ok", metrics: "x" }), INVALID);
  // computeFieldAccuracyMetrics が invalid_input を返した結果をそのまま渡す
  const invalidMetrics = computeFieldAccuracyMetrics(null);
  assert.deepEqual(summarizeRun({ status: "ok", metrics: invalidMetrics }), INVALID);
  // 精度の値が null でも数値でもない
  assert.deepEqual(
    summarizeRun({ status: "ok", metrics: { field_metrics: { precision: { value: "1" } } } }),
    INVALID
  );
});

test("summarizeRun: inputs が通常のオブジェクトでなければ invalid_input を返し、例外を投げない", () => {
  const metrics = computeFieldAccuracyMetrics({ gold: [], output: [] });
  assert.deepEqual(summarizeRun(undefined), INVALID);
  assert.deepEqual(summarizeRun(null), INVALID);
  assert.deepEqual(summarizeRun("ok"), INVALID);
  assert.deepEqual(summarizeRun([{ status: "ok", metrics }]), INVALID);
});
