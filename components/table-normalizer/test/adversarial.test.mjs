import assert from "node:assert/strict";
import test from "node:test";

import { classifyTable, normalizeTable } from "../table-normalizer.mjs";

// 目的: rows が配列でない、または行が配列でない時に invalid_rows を返すこと
test("rows が配列でなければ invalid_rows を返す", () => {
  for (const rows of [null, undefined, "a,b", { 0: ["a"] }, [["a"], "b"], [null]]) {
    const r = normalizeTable(rows);
    assert.equal(r.ok, false, String(rows));
    assert.equal(r.reason, "invalid_rows", String(rows));
  }
});

// 目的: headerRow が範囲外・小数・文字列・NaN の時に invalid_header_row を返すこと
test("headerRow が不正なら invalid_header_row を返す", () => {
  const rows = [["a"], ["1"]];
  for (const headerRow of [-1, 2, 1.5, "0", NaN, Infinity]) {
    const r = normalizeTable(rows, { headerRow });
    assert.equal(r.ok, false, String(headerRow));
    assert.equal(r.reason, "invalid_header_row", String(headerRow));
  }
  assert.equal(normalizeTable([], {}).reason, "invalid_header_row");
});

// 目的: 全行が空の配列（列 0）の時に empty を返すこと
test("列が 0 の表は empty を返す", () => {
  const r = normalizeTable([[]]);
  assert.equal(r.ok, false);
  assert.equal(r.reason, "empty");
});

// 目的: セルに数値・null・オブジェクト・真偽値が混ざっても例外にならず、ok:true を返すこと
test("非文字列のセルが混ざっても例外にならない", () => {
  const rows = [
    [null, 1, true, { x: 1 }],
    [undefined, 2, [3], "text"],
  ];
  const r = normalizeTable(rows, { headerRow: 0 });
  assert.equal(r.ok, true);
  assert.equal(r.records.length, 1);
});

// 目的: options が null・非オブジェクトの時は既定値（headerRow 0）として扱われること
test("options が null や非オブジェクトでも既定値で動く", () => {
  for (const options of [null, 5, "x"]) {
    const r = normalizeTable([["h"], ["v"]], options);
    assert.equal(r.ok, true, String(options));
    assert.deepEqual(r.header, ["h"]);
  }
});

// 目的: 10万列の 1 行表でも例外にならず、列数分のヘッダが作られること
test("10万列の表でもヘッダ数が列数と一致する", () => {
  const wide = Array.from({ length: 100_000 }, (_, i) => `c${i % 10}`);
  const r = normalizeTable([wide, wide.map(() => "1")], { headerRow: 0 });
  assert.equal(r.ok, true);
  assert.equal(r.header.length, 100_000);
  assert.equal(new Set(r.header).size, 100_000);
});

// 目的: 同名・空・空白だけのヘッダがあっても、重複のないヘッダ名になること
test("重複・空のヘッダ名は一意な列名になる", () => {
  const r = normalizeTable([["a", "a", "", "   ", "a"], ["1", "2", "3", "4", "5"]]);
  assert.equal(r.ok, true);
  assert.equal(new Set(r.header).size, r.header.length);
});

// 目的: classifyTable に null・空配列・null の行を渡しても例外にならず kind を返すこと
test("classifyTable は不正な入力でも kind を返す", () => {
  for (const rows of [null, undefined, [], [[]], [["x"], null], [["h"], undefined]]) {
    const r = classifyTable(rows);
    assert.ok(["layout", "data", "empty"].includes(r.kind), String(rows));
    assert.equal(typeof r.reason, "string");
  }
});
