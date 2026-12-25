import assert from "node:assert/strict";
import test from "node:test";

import { buildQualityReport } from "../quality-report.mjs";

// 目的: 引数が無い・items が null・文字列の時は空として扱い、total と割合が 0、ok が false になること
test("入力が無い・配列でない時は空の報告になる", () => {
  const reports = [buildQualityReport(), buildQualityReport({ items: null }), buildQualityReport({ items: "abc" })];
  for (const r of reports) {
    assert.equal(r.total, 0);
    assert.equal(r.coverage, 0);
    assert.equal(r.validRate, 0);
    assert.equal(r.ok, false);
  }
});

// 目的: 引数オブジェクト自体が null の時も例外を投げず、ok:false を返すこと
test("引数が null でも例外なく ok:false", () => {
  const r = buildQualityReport(null);
  assert.equal(r.ok, false);
});

// 目的: requiredFields が配列でない時は必須なしとして扱い、分母 0 で validRate が 0 になること
test("requiredFields が配列でなければ必須なし扱い", () => {
  const items = [{ id: 1, fields: {}, provenance: { source: "s", capturedAt: "t" } }];
  const r = buildQualityReport({ items, requiredFields: "name" });
  assert.equal(r.total, 1);
  assert.equal(r.validRate, 0);
  assert.equal(r.ok, true);
});

// 目的: 未入力の判定で、null・空白のみ・空配列・未定義は未入力、0 と false は有効として数えること
test("フィールドの未入力と有効の判定", () => {
  const prov = { source: "s", capturedAt: "t" };
  const items = [
    { id: "ws", fields: { name: "   " }, provenance: prov },
    { id: "arr", fields: { name: [] }, provenance: prov },
    { id: "nul", fields: { name: null }, provenance: prov },
    { id: "zero", fields: { name: 0 }, provenance: prov },
    { id: "false", fields: { name: false }, provenance: prov },
  ];
  const r = buildQualityReport({ items, requiredFields: ["name"] });
  assert.equal(r.total, 5);
  assert.equal(r.coverage, 2 / 5);
  assert.equal(r.validRate, 2 / 5);
});

// 目的: 来歴の欠落と空を区別し、null・配列・数値の項目や fields・provenance が null でも例外なく理由を付けること
test("来歴の欠落と空を区別し、不正な項目も例外なく扱う", () => {
  const r = buildQualityReport({
    items: [
      { id: "blank", fields: {}, provenance: { source: "  ", capturedAt: "t" } },
      { id: "nosrc", fields: {}, provenance: { capturedAt: "t" } },
      { id: "nocap", fields: {}, provenance: { source: "s", capturedAt: "" } },
      { id: "nullfields", fields: null, provenance: null },
      null,
      [],
      42,
    ],
    requiredFields: ["name"],
  });
  assert.equal(r.total, 7);
  assert.equal(r.ok, false);
  assert.deepEqual(
    r.provenanceIssues.filter((x) => x.id === "blank"),
    [{ id: "blank", reason: "source_empty" }],
  );
  assert.deepEqual(
    r.provenanceIssues.filter((x) => x.id === "nosrc"),
    [{ id: "nosrc", reason: "source_missing" }],
  );
  assert.deepEqual(
    r.provenanceIssues.filter((x) => x.id === "nocap"),
    [{ id: "nocap", reason: "capturedAt_missing" }],
  );
  // null・配列・数値の 3 件はそれぞれ source と capturedAt の 2 件ずつ、id は null になる
  assert.equal(r.provenanceIssues.filter((x) => x.id === null).length, 6);
});

// 目的: 10万件の正常データを全件数え、全項目が満たされれば ok が true になること（境界と規模）
test("10万件の正常データは ok:true で全件数えられる", () => {
  const items = Array.from({ length: 100_000 }, (_, i) => ({
    id: i,
    fields: { name: "x" },
    provenance: { source: "s", capturedAt: "t" },
  }));
  const r = buildQualityReport({ items, requiredFields: ["name"] });
  assert.deepEqual(
    { total: r.total, coverage: r.coverage, validRate: r.validRate, ok: r.ok },
    { total: 100_000, coverage: 1, validRate: 1, ok: true },
  );
});
