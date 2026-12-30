import assert from "node:assert/strict";
import test from "node:test";

import { scoreBlocks, joinKept } from "../main-content-scorer.mjs";

const long = "これは十分に長い本文の段落です。説明文が続きます。";

test("十分な長さでリンクが少ない段落は本文になる", () => {
  const r = scoreBlocks([{ text: long, linkTextLength: 0, tagName: "p" }]);
  assert.deepEqual(r.kept, [0]);
  assert.deepEqual(r.dropped, []);
});

test("空白のみの text は empty で除外される", () => {
  const r = scoreBlocks([{ text: "   ", linkTextLength: 0, tagName: "p" }]);
  assert.deepEqual(r.dropped, [{ index: 0, reason: "empty" }]);
});

test("短すぎる text は too_short で除外される", () => {
  const r = scoreBlocks([{ text: "短い", linkTextLength: 0, tagName: "p" }]);
  assert.deepEqual(r.dropped, [{ index: 0, reason: "too_short" }]);
});

test("minTextLength を指定できる", () => {
  const r = scoreBlocks([{ text: "短い", linkTextLength: 0, tagName: "p" }], { minTextLength: 2 });
  assert.deepEqual(r.kept, [0]);
});

test("リンク密度が閾値を超えると link_dense で除外される", () => {
  const text = "リンクだらけの段落テキストで本文長は十分にあります。";
  const r = scoreBlocks([{ text, linkTextLength: text.length, tagName: "div" }]);
  assert.deepEqual(r.dropped, [{ index: 0, reason: "link_dense" }]);
});

test("リンク密度が閾値ちょうどなら除外しない", () => {
  // 長さ 100 の本文でリンク長 33 は密度 0.33 で閾値と同じ
  const text = "あ".repeat(100);
  const r = scoreBlocks([{ text, linkTextLength: 33, tagName: "p" }]);
  assert.deepEqual(r.kept, [0]);
});

test("nav/footer/aside/header は boilerplate_tag で除外される", () => {
  const blocks = ["nav", "FOOTER", "aside", "header"].map((tagName) => ({
    text: long,
    linkTextLength: 0,
    tagName
  }));
  const r = scoreBlocks(blocks);
  assert.deepEqual(r.kept, []);
  assert.deepEqual(r.dropped.map((d) => d.reason), [
    "boilerplate_tag", "boilerplate_tag", "boilerplate_tag", "boilerplate_tag"
  ]);
});

test("件数は kept と dropped の合計で保たれ順序も維持される", () => {
  const blocks = [
    { text: long, linkTextLength: 0, tagName: "p" },
    { text: "", linkTextLength: 0, tagName: "p" },
    { text: long, linkTextLength: 0, tagName: "nav" },
    { text: long, linkTextLength: 0, tagName: "article" }
  ];
  const r = scoreBlocks(blocks);
  assert.equal(r.kept.length + r.dropped.length, blocks.length);
  assert.deepEqual(r.kept, [0, 3]);
  assert.deepEqual(r.dropped, [
    { index: 1, reason: "empty" },
    { index: 2, reason: "boilerplate_tag" }
  ]);
});

test("オブジェクトでないブロックは invalid_block になる", () => {
  const r = scoreBlocks([null, "text"]);
  assert.deepEqual(r.dropped, [
    { index: 0, reason: "invalid_block" },
    { index: 1, reason: "invalid_block" }
  ]);
});

test("blocks が配列でなければ TypeError", () => {
  assert.throws(() => scoreBlocks("not array"), TypeError);
});

test("joinKept は kept の順に本文を改行で連結する", () => {
  const blocks = [
    { text: "一つ目", linkTextLength: 0, tagName: "p" },
    { text: "除外", linkTextLength: 0, tagName: "nav" },
    { text: "二つ目", linkTextLength: 0, tagName: "p" }
  ];
  assert.equal(joinKept(blocks, [0, 2]), "一つ目\n二つ目");
});

test("kept が空なら空文字を返す", () => {
  assert.equal(joinKept([{ text: "x", linkTextLength: 0, tagName: "p" }], []), "");
});

test("joinKept は範囲外の index を読み飛ばす", () => {
  const blocks = [{ text: "本文", linkTextLength: 0, tagName: "p" }];
  assert.equal(joinKept(blocks, [0, 5]), "本文");
});

test("joinKept は配列でない引数で TypeError", () => {
  assert.throws(() => joinKept(null, []), TypeError);
  assert.throws(() => joinKept([], "0"), TypeError);
});
