import assert from "node:assert/strict";
import test from "node:test";

import { classifyWebtable } from "../webtable-classifier.mjs";

/*
{
  "責務": "循環参照を持つオブジェクトを作る（自分自身を指す）",
  "処理": "空オブジェクトを作り、その self に自分自身を入れる",
  "引数": "なし",
  "戻り値": "循環参照を持つオブジェクト"
}
*/
function makeCircular() {
  const obj = {};
  obj.self = obj;
  return obj;
}

// 目的: 入力自体が非オブジェクト（null・数値・文字列・真偽値・未定義）の時、invalid_input で失敗すること
test("非オブジェクトの入力は invalid_input になる", () => {
  for (const input of [null, undefined, 42, "rows", true]) {
    assert.deepEqual(classifyWebtable(input), { ok: false, reason: "invalid_input" }, String(input));
  }
});

// 目的: rows が配列でない、または行が配列でない時、invalid_input で失敗すること
test("rows が配列でない、または行が配列でなければ invalid_input になる", () => {
  for (const rows of ["a", 1, {}, null]) {
    assert.equal(classifyWebtable({ rows }).reason, "invalid_input", `rows=${String(rows)}`);
  }
  assert.equal(classifyWebtable({ rows: [["a"], "b"] }).reason, "invalid_input");
});

// 目的: セルに数値・null・undefined・オブジェクトを入れても例外なく、文字列として扱われて判定されること
test("非文字列のセルは文字列化されて判定される", () => {
  const result = classifyWebtable({
    rows: [
      [1, null],
      [undefined, {}],
    ],
  });
  assert.equal(result.ok, true);
  assert.ok(["data", "layout", "unknown"].includes(result.kind));
});

// 目的: 循環参照を持つセルがあっても例外が出ず、判定結果を返すこと（JSON.stringify で落ちないこと）
test("循環参照を持つセルでも例外なく判定される", () => {
  const circular = makeCircular();
  const result = classifyWebtable({ rows: [[circular, "a"], ["b", "c"]] });
  assert.equal(result.ok, true);
});

// 目的: 10万文字のセルを含む表で例外が出ず、判定結果を返すこと
test("10万文字のセルでも例外なく判定される", () => {
  const result = classifyWebtable({
    rows: [["a".repeat(100_000), "1"], ["b", "2"]],
  });
  assert.equal(result.ok, true);
  assert.ok(["data", "layout", "unknown"].includes(result.kind));
});

// 目的: JSON 由来の __proto__ という鍵が hasTh などの設定を書き換えず、Object.prototype も汚染しないこと
test("__proto__ の鍵は hasTh の設定を書き換えない", () => {
  const input = JSON.parse('{"rows":[["名前","価格"],["a","1"]],"__proto__":{"hasTh":true}}');
  const result = classifyWebtable(input);
  assert.equal(result.ok, true);
  assert.equal({}.hasTh, undefined);
});

// 目的: 空の入力（空オブジェクト・空の表）が、それぞれ invalid_input と unknown になること
test("空の入力は invalid_input か unknown になる", () => {
  assert.deepEqual(classifyWebtable({}), { ok: false, reason: "invalid_input" });
  const empty = classifyWebtable({ rows: [] });
  assert.equal(empty.ok, true);
  assert.equal(empty.kind, "unknown");
});
