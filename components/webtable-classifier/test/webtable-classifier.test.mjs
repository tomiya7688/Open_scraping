import { test } from "node:test";
import assert from "node:assert/strict";
import { classifyWebtable } from "../webtable-classifier.mjs";

// 試験用のデータ表（th あり、文字列列と数値列）
const DATA_ROWS = [
  ["名前", "価格"],
  ["りんご", "100"],
  ["みかん", "200"],
  ["ばなな", "300"]
];

test("データ表は data と判定され、理由に th_present を含む", () => {
  const result = classifyWebtable({ rows: DATA_ROWS, hasTh: true });
  assert.equal(result.ok, true);
  assert.equal(result.kind, "data");
  assert.ok(result.confidence >= 0.6 && result.confidence <= 1);
  assert.ok(result.reasons.includes("th_present"));
});

test("入れ子の表が多い表はレイアウト寄りの layout と判定される", () => {
  const result = classifyWebtable({
    rows: [
      ["a", "1"],
      ["b", "x"],
      ["3", "y"]
    ],
    nestedTableCount: 2
  });
  assert.equal(result.ok, true);
  assert.equal(result.kind, "layout");
  assert.ok(result.reasons.some((r) => r.startsWith("nested_tables:")));
});

test("空の行列（rows が空）は unknown と判定される", () => {
  const result = classifyWebtable({ rows: [] });
  assert.deepEqual(result, { ok: true, kind: "unknown", confidence: 0, reasons: ["empty_table"] });
});

test("全セルが空の表は unknown と判定される", () => {
  const result = classifyWebtable({
    rows: [
      ["", ""],
      ["", ""]
    ]
  });
  assert.equal(result.ok, true);
  assert.equal(result.kind, "unknown");
  assert.deepEqual(result.reasons, ["empty_table"]);
});

test("rows が配列でない入力は invalid_input を返し、例外を投げない", () => {
  assert.doesNotThrow(() => classifyWebtable({ rows: "abc" }));
  assert.deepEqual(classifyWebtable({ rows: "abc" }), { ok: false, reason: "invalid_input" });
  assert.deepEqual(classifyWebtable(null), { ok: false, reason: "invalid_input" });
});

test("行の要素が配列でない入力は invalid_input を返す", () => {
  assert.deepEqual(classifyWebtable({ rows: [["a", "b"], "c"] }), {
    ok: false,
    reason: "invalid_input"
  });
});

test("1行目が文字だけならヘッダ有りとみなし header_row を理由に含める", () => {
  const result = classifyWebtable({ rows: DATA_ROWS, hasTh: false });
  assert.equal(result.ok, true);
  assert.ok(result.reasons.includes("header_row"));
  assert.ok(!result.reasons.includes("th_present"));
});

test("1行目に数値があればヘッダとみなさない", () => {
  const result = classifyWebtable({
    rows: [
      ["1", "10"],
      ["2", "20"],
      ["3", "30"]
    ],
    hasTh: false
  });
  assert.equal(result.ok, true);
  assert.ok(!result.reasons.includes("header_row"));
  assert.ok(!result.reasons.includes("th_present"));
});

test("キャプションがあると confidence が上がる", () => {
  const without = classifyWebtable({ rows: DATA_ROWS, hasTh: true, hasCaption: false });
  const withCaption = classifyWebtable({ rows: DATA_ROWS, hasTh: true, hasCaption: true });
  assert.equal(withCaption.kind, "data");
  assert.ok(withCaption.reasons.includes("caption_present"));
  assert.ok(withCaption.confidence > without.confidence);
});

test("数値列の型がそろっていると consistent_columns が全列数になる", () => {
  const result = classifyWebtable({
    rows: [
      ["1", "10"],
      ["2", "20"],
      ["3", "30"]
    ]
  });
  assert.equal(result.ok, true);
  assert.equal(result.kind, "data");
  assert.ok(result.reasons.includes("consistent_columns:2/2"));
});

test("型が混在する列は一貫性が低く、consistent_columns に反映される", () => {
  const result = classifyWebtable({
    rows: [
      ["1", "x"],
      ["a", "1"],
      ["2", "y"]
    ]
  });
  assert.equal(result.ok, true);
  assert.ok(result.reasons.includes("consistent_columns:0/2"));
  assert.notEqual(result.kind, "data");
});

test("空セル比率が 0.6 を超えると high_empty_ratio でレイアウト寄りになる", () => {
  const result = classifyWebtable({
    rows: [
      ["a", ""],
      ["", ""],
      ["", "b"]
    ]
  });
  assert.equal(result.ok, true);
  assert.equal(result.kind, "layout");
  assert.ok(result.reasons.some((r) => r.startsWith("high_empty_ratio:")));
});

test("2行2列未満の表は below_min_size の layout と判定される", () => {
  const result = classifyWebtable({ rows: [["a", "b", "c"]] });
  assert.equal(result.ok, true);
  assert.equal(result.kind, "layout");
  assert.deepEqual(result.reasons, ["below_min_size"]);
});
