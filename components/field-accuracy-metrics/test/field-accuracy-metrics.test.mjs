import assert from "node:assert/strict";
import test from "node:test";

import { computeFieldAccuracyMetrics } from "../field-accuracy-metrics.mjs";

// 不正入力の戻り値
const INVALID = { ok: false, reason: "invalid_input" };

test("完全一致のケースは全指標が1で、余分な出力も無い", () => {
  const r = computeFieldAccuracyMetrics({
    gold: [{ id: "g1", fields: { name: "A", price: "100" } }],
    output: [{ id: "o1", fields: { name: "A", price: "100" } }]
  });
  assert.equal(r.coverage.value, 1);
  assert.equal(r.extra_rate.value, 0);
  assert.equal(r.field_metrics.precision.value, 1);
  assert.equal(r.field_metrics.recall.value, 1);
  assert.equal(r.field_metrics.f1.value, 1);
  assert.equal(r.provenance.ok_rate.value, 1);
});

test("精度は一致した組だけで計算し、再現率と F1 は正解全体で計算する", () => {
  const r = computeFieldAccuracyMetrics({
    gold: [
      { id: "g1", fields: { name: "A", price: "1" } },
      { id: "g2", fields: { name: "B", price: "2" } }
    ],
    output: [{ id: "o1", fields: { name: "A", price: "1" } }]
  });
  assert.equal(r.coverage.value, 0.5);
  assert.equal(r.coverage.matched, 1);
  assert.equal(r.field_metrics.precision.value, 1);
  assert.equal(r.field_metrics.recall.value, 0.5);
  assert.ok(Math.abs(r.field_metrics.f1.value - 2 / 3) < 1e-12);
});

test("対応しない余分な出力は過剰率に数え、精度は変えない", () => {
  const r = computeFieldAccuracyMetrics({
    gold: [{ id: "g1", fields: { name: "A" } }],
    output: [
      { id: "o1", fields: { name: "A" } },
      { id: "o2", fields: { name: "Z" } }
    ]
  });
  assert.equal(r.coverage.value, 1);
  assert.equal(r.extra_rate.value, 0.5);
  assert.equal(r.extra_rate.extra, 1);
  assert.equal(r.field_metrics.precision.value, 1);
  assert.equal(r.field_metrics.recall.value, 1);
});

test("一致した組の誤値は FP と FN の両方に数える", () => {
  const r = computeFieldAccuracyMetrics({
    gold: [{ id: "g1", fields: { name: "A", price: "1" } }],
    output: [{ id: "o1", fields: { name: "A", price: "2" } }]
  });
  assert.equal(r.field_metrics.precision.value, 0.5);
  assert.equal(r.field_metrics.recall.value, 0.5);
});

test("分母が0の指標は value を null にし、reason に理由を入れる", () => {
  const empty = computeFieldAccuracyMetrics({ gold: [], output: [] });
  assert.equal(empty.coverage.value, null);
  assert.equal(empty.coverage.reason, "empty_gold");
  assert.equal(empty.extra_rate.value, null);
  assert.equal(empty.extra_rate.reason, "no_output");
  assert.equal(empty.provenance.ok_rate.value, null);
  assert.equal(empty.provenance.ok_rate.reason, "no_records");
  assert.equal(empty.field_metrics.precision.value, null);
  assert.equal(empty.field_metrics.recall.value, null);
  assert.equal(empty.field_metrics.f1.value, null);
});

test("来歴整合率は問題の無いレコード数を出力数で割り、コードごとの件数を数える", () => {
  const r = computeFieldAccuracyMetrics({
    gold: [],
    output: [
      { id: "o1", fields: { name: "a" } },
      { id: "o2", fields: { name: "b" } },
      { id: "o3", fields: { name: "c" } }
    ],
    provenance_issues: [
      { record_id: "o2", code: "missing_fetch_id" },
      { record_id: "o3", code: "source_empty" }
    ]
  });
  assert.equal(r.provenance.ok_rate.value, 1 / 3);
  assert.equal(r.provenance.ok_records, 1);
  assert.deepEqual(r.provenance.issue_counts, { missing_fetch_id: 1, source_empty: 1 });
});

test("inputs の形や対応付けキーが不正なら invalid_input を返す", () => {
  assert.deepEqual(computeFieldAccuracyMetrics(null), INVALID);
  assert.deepEqual(computeFieldAccuracyMetrics([]), INVALID);
  assert.deepEqual(computeFieldAccuracyMetrics({ gold: "x", output: [] }), INVALID);
  assert.deepEqual(computeFieldAccuracyMetrics({ gold: [], output: [], key: "" }), INVALID);
});

test("項目の形や来歴の問題の形が不正なら invalid_input を返す", () => {
  // 重複した id
  assert.deepEqual(
    computeFieldAccuracyMetrics({
      gold: [],
      output: [
        { id: "o1", fields: { name: "a" } },
        { id: "o1", fields: { name: "b" } }
      ]
    }),
    INVALID
  );
  // 値がオブジェクト
  assert.deepEqual(
    computeFieldAccuracyMetrics({ gold: [{ id: "g1", fields: { name: { x: 1 } } }], output: [] }),
    INVALID
  );
  // 来歴の問題に code が無い
  assert.deepEqual(
    computeFieldAccuracyMetrics({ gold: [], output: [], provenance_issues: [{ record_id: "o1" }] }),
    INVALID
  );
});
