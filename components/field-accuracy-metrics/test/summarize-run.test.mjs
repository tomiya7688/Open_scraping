import assert from "node:assert/strict";
import test from "node:test";

import { computeFieldAccuracyMetrics, summarizeRun } from "../field-accuracy-metrics.mjs";

// 精度の値が有る指標（完全一致の1件）
const GOOD_METRICS = computeFieldAccuracyMetrics({
  gold: [{ id: "g1", fields: { name: "A", price: "100" } }],
  output: [{ id: "o1", fields: { name: "A", price: "100" } }]
});

// 精度の値が null の指標（正解も出力も無く、分母が0）
const NULL_PRECISION_METRICS = computeFieldAccuracyMetrics({ gold: [], output: [] });

test("status が ok で出典の不整合も精度の欠落も無ければ ok を返す", () => {
  const r = summarizeRun({ status: "ok", provenance_issues: 0, metrics: GOOD_METRICS });
  assert.deepEqual(r, { ok: true, state: "ok", reasons: [] });
});

test("status が省略され、出典の件数も省略されたら ok として扱う", () => {
  const r = summarizeRun({ metrics: GOOD_METRICS });
  assert.deepEqual(r, { ok: true, state: "ok", reasons: [] });
});

test("status が partial で他に問題が無ければ partial を返す", () => {
  const r = summarizeRun({ status: "partial", provenance_issues: 0, metrics: GOOD_METRICS });
  assert.deepEqual(r, { ok: true, state: "partial", reasons: ["status_partial"] });
});

test("status が failed なら failed を返す", () => {
  const r = summarizeRun({ status: "failed", provenance_issues: 0, metrics: GOOD_METRICS });
  assert.deepEqual(r, { ok: true, state: "failed", reasons: ["status_failed"] });
});

test("status が ok でも出典の不整合が1件以上あれば partial を返す", () => {
  const r = summarizeRun({ status: "ok", provenance_issues: 1, metrics: GOOD_METRICS });
  assert.deepEqual(r, { ok: true, state: "partial", reasons: ["provenance_issues"] });
});

test("精度の値が null（分母0）なら partial を返す", () => {
  const r = summarizeRun({ status: "ok", provenance_issues: 0, metrics: NULL_PRECISION_METRICS });
  assert.deepEqual(r, { ok: true, state: "partial", reasons: ["precision_unavailable"] });
});

test("組み合わせ: status が failed は出典の不整合や精度の欠落があっても failed", () => {
  const r = summarizeRun({ status: "failed", provenance_issues: 3, metrics: NULL_PRECISION_METRICS });
  assert.equal(r.ok, true);
  assert.equal(r.state, "failed");
  assert.deepEqual(r.reasons, ["status_failed", "provenance_issues", "precision_unavailable"]);
});

test("組み合わせ: status が partial で出典の不整合があっても partial（failed に上がらない）", () => {
  const r = summarizeRun({ status: "partial", provenance_issues: 2, metrics: GOOD_METRICS });
  assert.equal(r.state, "partial");
  assert.deepEqual(r.reasons, ["status_partial", "provenance_issues"]);
});

test("組み合わせ: status が ok で出典の不整合と精度の欠落が両方あれば partial に根拠を両方入れる", () => {
  const r = summarizeRun({ status: "ok", provenance_issues: 1, metrics: NULL_PRECISION_METRICS });
  assert.equal(r.state, "partial");
  assert.deepEqual(r.reasons, ["provenance_issues", "precision_unavailable"]);
});

test("組み合わせ: 出典の件数が0なら不整合の根拠を付けない", () => {
  const r = summarizeRun({ status: "ok", provenance_issues: 0, metrics: NULL_PRECISION_METRICS });
  assert.equal(r.reasons.includes("provenance_issues"), false);
});

test("computeFieldAccuracyMetrics の結果をそのまま渡し、一致した結果から状態を決める", () => {
  const metrics = computeFieldAccuracyMetrics({
    gold: [
      { id: "g1", fields: { name: "A", price: "1" } },
      { id: "g2", fields: { name: "B", price: "2" } }
    ],
    output: [{ id: "o1", fields: { name: "A", price: "1" } }],
    provenance_issues: [{ record_id: "o1", code: "missing_fetch_id" }]
  });
  const r = summarizeRun({ status: "ok", provenance_issues: 1, metrics });
  assert.equal(r.state, "partial");
  assert.deepEqual(r.reasons, ["provenance_issues"]);
});
