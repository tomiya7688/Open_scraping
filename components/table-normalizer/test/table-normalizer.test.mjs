import assert from "node:assert/strict";
import test from "node:test";

import { classifyTable, normalizeTable } from "../table-normalizer.mjs";

test("空の表・1列・全セル空は empty", () => {
  assert.equal(classifyTable([]).kind, "empty");
  assert.equal(classifyTable([["a"], ["b"]]).kind, "empty");
  assert.equal(classifyTable([["", " "], ["", ""]]).kind, "empty");
  assert.equal(classifyTable("not a table").kind, "empty");
});

test("ヘッダの後に数値が揃う表は data", () => {
  const r = classifyTable([
    ["国", "人口", "面積"],
    ["日本", "125,000", "377.9"],
    ["米国", "331,000", "9833"]
  ]);
  assert.deepEqual(r, { kind: "data", reason: "numeric_rows" });
});

test("日付を含む表も data", () => {
  const r = classifyTable([
    ["日付", "終値"],
    ["2024-01-05", "100"],
    ["2024/01/06", "101"],
    ["2024年1月7日", "102"]
  ]);
  assert.equal(r.kind, "data");
});

test("短い文字列の羅列は layout", () => {
  const r = classifyTable([
    ["メニュー", "リンク"],
    ["ホーム", "会社概要"],
    ["ニュース", "採用情報"]
  ]);
  assert.deepEqual(r, { kind: "layout", reason: "short_text" });
});

test("長い文章のセルは layout（long_text）", () => {
  const long = "これは説明文として書かれた長めの文字列で、表の数値とは関係がありません。";
  const r = classifyTable([["見出し", "本文"], [long, long], [long, long]]);
  assert.deepEqual(r, { kind: "layout", reason: "long_text" });
});

test("本文行が無い表は layout", () => {
  assert.deepEqual(classifyTable([["a", "b"]]), { kind: "layout", reason: "no_data_rows" });
});

test("空の列名は column_N に補完し、重複は _2 で回避する", () => {
  const r = normalizeTable([["名前", "", "名前", "名前_2"], ["x", "1", "y", "z"]]);
  assert.equal(r.ok, true);
  assert.deepEqual(r.header, ["名前", "column_2", "名前_3", "名前_2"]);
});

test("重複列名は _2 を付け、既存の名前と衝突しない", () => {
  const r = normalizeTable([["a", "a", "a_2"], ["1", "2", "3"]]);
  assert.deepEqual(r.header, ["a", "a_3", "a_2"]);
});

test("ヘッダの前後の空白は除かれる", () => {
  const r = normalizeTable([[" 名 ", "値"], ["x", "1"]]);
  assert.deepEqual(r.header, ["名", "値"]);
});

test("行の長さが不揃いなら空文字で埋め、欠損として null にする", () => {
  const r = normalizeTable([["a", "b", "c"], ["1"], ["2", "3", "4"]]);
  assert.equal(r.records.length, 2);
  assert.deepEqual(r.records[0].b, { raw: "", value: null });
  assert.deepEqual(r.records[0].c, { raw: "", value: null });
  assert.equal(r.records[1].c.value, 4);
});

test("数値は normalizeCell で解釈し、raw は元の文字列を保持する", () => {
  const r = normalizeTable([["人口", "率"], ["1,234", "５０%"], ["-", "なし"]]);
  assert.deepEqual(r.records[0]["人口"], { raw: "1,234", value: 1234 });
  assert.deepEqual(r.records[0]["率"], { raw: "５０%", value: 50 });
  assert.deepEqual(r.records[1]["人口"], { raw: "-", value: null });
  assert.deepEqual(r.records[1]["率"], { raw: "なし", value: null });
});

test("解釈できない文字列はトリム後の文字列を value にする", () => {
  const r = normalizeTable([["日付"], ["  2024-01-05  "]]);
  assert.deepEqual(r.records[0]["日付"], { raw: "  2024-01-05  ", value: "2024-01-05" });
});

test("headerRow を指定するとその行をヘッダにし、それ以前の行は捨てる", () => {
  const r = normalizeTable([["タイトル", ""], ["名前", "値"], ["x", "7"]], { headerRow: 1 });
  assert.deepEqual(r.header, ["名前", "値"]);
  assert.equal(r.records.length, 1);
  assert.equal(r.records[0]["値"].value, 7);
});

test("不正な入力は ok:false を返す", () => {
  assert.deepEqual(normalizeTable("x"), { ok: false, reason: "invalid_rows" });
  assert.deepEqual(normalizeTable([["a"]], { headerRow: 3 }), { ok: false, reason: "invalid_header_row" });
  assert.deepEqual(normalizeTable([["a"]], { headerRow: -1 }), { ok: false, reason: "invalid_header_row" });
  assert.deepEqual(normalizeTable([]), { ok: false, reason: "invalid_header_row" });
  assert.deepEqual(normalizeTable([[]]), { ok: false, reason: "empty" });
});
