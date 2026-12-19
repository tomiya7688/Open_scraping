import assert from "node:assert/strict";
import test from "node:test";

import { buildQualityReport } from "../quality-report.mjs";

const prov = { source: "https://example.test/a", capturedAt: "2026-01-01T00:00:00Z" };
const item = (id, fields, provenance = prov) => ({ id, fields, provenance });

test("必須フィールドが全て埋まった項目の割合を網羅度とする", () => {
  const r = buildQualityReport({
    items: [item("a", { name: "x", price: "1" }), item("b", { name: "y", price: "" })],
    requiredFields: ["name", "price"]
  });
  assert.equal(r.total, 2);
  assert.equal(r.coverage, 0.5);
});

test("有効値の割合は項目数と必須フィールド数で割る", () => {
  const r = buildQualityReport({
    items: [item("a", { name: "x", price: null }), item("b", { name: "y", price: "2" })],
    requiredFields: ["name", "price"]
  });
  assert.equal(r.validRate, 0.75);
});

test("空白のみの文字列と空配列は未入力とみなす", () => {
  const r = buildQualityReport({
    items: [item("a", { name: "   ", tags: [] })],
    requiredFields: ["name", "tags"]
  });
  assert.equal(r.coverage, 0);
  assert.equal(r.validRate, 0);
});

test("分母0は0を返し ok は false になる", () => {
  const r = buildQualityReport({ items: [], requiredFields: ["name"] });
  assert.deepEqual(r, { total: 0, coverage: 0, validRate: 0, provenanceIssues: [], ok: false });
});

test("必須フィールドが空なら網羅度は全件、有効率は0になる", () => {
  const r = buildQualityReport({ items: [item("a", {})], requiredFields: [] });
  assert.equal(r.coverage, 1);
  assert.equal(r.validRate, 0);
});

test("source 欠落・空・capturedAt 欠落を来歴不整合として報告する", () => {
  const r = buildQualityReport({
    items: [
      item("a", { name: "x" }, { capturedAt: "2026-01-01" }),
      item("b", { name: "x" }, { source: "   ", capturedAt: "2026-01-01" }),
      item("c", { name: "x" }, { source: "s" })
    ],
    requiredFields: ["name"]
  });
  assert.deepEqual(r.provenanceIssues, [
    { id: "a", reason: "source_missing" },
    { id: "b", reason: "source_empty" },
    { id: "c", reason: "capturedAt_missing" }
  ]);
  assert.equal(r.ok, false);
});

test("来歴不整合が無く件数が1以上なら ok は true", () => {
  const r = buildQualityReport({ items: [item("a", { name: "x" })], requiredFields: ["name"] });
  assert.deepEqual(r.provenanceIssues, []);
  assert.equal(r.ok, true);
});

test("項目が配列でない入力は空の集計として扱う", () => {
  const r = buildQualityReport({ items: null, requiredFields: ["name"] });
  assert.equal(r.total, 0);
  assert.equal(r.ok, false);
});
