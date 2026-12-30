import assert from "node:assert/strict";
import test from "node:test";

import { scoreBlocks, joinKept } from "../main-content-scorer.mjs";

/*
{
  "責務": "本文と判定される十分な長さのブロックを 1 件作る（テスト用の基準値）",
  "処理": "本文 40 字・タグ p・リンク長 0 のブロックを返す。上書き項目を引数で受け取り、マージする",
  "引数": "overrides: 上書きするフィールド（省略可）",
  "戻り値": "ブロックオブジェクト"
}
*/
function makeBlock(overrides = {}) {
  return { text: "本文の段落がここに入ります。十分に長い文章です。さらに続きの説明文を足します。", linkTextLength: 0, tagName: "p", ...overrides };
}

// 目的: blocks が配列でない入力（null・undefined・オブジェクト・文字列）は TypeError になること
test("scoreBlocks は配列でない入力で TypeError になる", () => {
  for (const input of [null, undefined, {}, "text"]) {
    assert.throws(() => scoreBlocks(input), TypeError, String(input));
  }
});

// 目的: ブロックが null・数値・文字列の時は invalid_block として除外し、例外にならないこと
test("非オブジェクトのブロックは invalid_block になる", () => {
  const result = scoreBlocks([null, 7, "text", makeBlock()]);
  assert.deepEqual(result.dropped.map((d) => d.reason), ["invalid_block", "invalid_block", "invalid_block"]);
  assert.deepEqual(result.kept, [3]);
});

// 目的: リンク長が本文長を超える場合や Infinity の場合に link_dense として除外されること
test("リンク長が異常に大きいブロックは link_dense になる", () => {
  const over = scoreBlocks([makeBlock({ linkTextLength: 1e9 })]);
  assert.equal(over.dropped[0].reason, "link_dense");
  const infinite = scoreBlocks([makeBlock({ linkTextLength: Infinity })]);
  assert.equal(infinite.dropped[0]?.reason, "link_dense");
});

// 目的: text・tagName・linkTextLength の型違い（数値・配列・null）で例外にならず、既定の扱いになること
test("フィールドの型違いで例外にならない", () => {
  const result = scoreBlocks([
    { text: 12345, tagName: ["p"], linkTextLength: null },
    { text: null, tagName: null, linkTextLength: "5" },
  ]);
  assert.deepEqual(result.dropped.map((d) => d.reason), ["empty", "empty"]);
});

// 目的: タグ名の大文字・小文字を区別せず、定型タグ（NAV）を boilerplate_tag として除外すること
test("大文字のタグ名も boilerplate_tag として除外する", () => {
  const result = scoreBlocks([makeBlock({ tagName: "NAV" }), makeBlock({ tagName: "Footer" })]);
  assert.deepEqual(result.dropped.map((d) => d.reason), ["boilerplate_tag", "boilerplate_tag"]);
});

// 目的: 循環参照を持つブロックと __proto__ の鍵を持つブロックでも例外にならず、Object.prototype が汚染されないこと
test("循環参照と __proto__ の鍵を持つブロックを安全に扱う", () => {
  const circular = makeBlock();
  circular.self = circular;
  assert.deepEqual(scoreBlocks([circular]).kept, [0]);
  const payload = JSON.parse('{"text":"本文の段落がここに入ります。十分に長い文章です。さらに続きの説明文を足します。","__proto__":{"polluted":"yes"}}');
  scoreBlocks([payload]);
  assert.equal({}.polluted, undefined);
});

// 目的: joinKept は範囲外・負数・小数・文字列の index を読み飛ばし、例外にならないこと
test("joinKept は不正な index を読み飛ばす", () => {
  const blocks = [makeBlock({ text: "一" }), makeBlock({ text: "二" })];
  assert.equal(joinKept(blocks, [-1, 1.5, 99, NaN]), "");
  assert.equal(joinKept(blocks, [0, 1, 5]), "一\n二");
});

// 目的: joinKept は kept や blocks が配列でない時に TypeError になり、空の kept では空文字を返すこと
test("joinKept の配列でない入力と空の kept を正しく扱う", () => {
  assert.throws(() => joinKept(null, []), TypeError);
  assert.throws(() => joinKept([], "0"), TypeError);
  assert.equal(joinKept([], []), "");
});
