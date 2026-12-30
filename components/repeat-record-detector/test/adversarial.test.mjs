import assert from "node:assert/strict";
import test from "node:test";

import { detectRepeats } from "../repeat-record-detector.mjs";

/*
{
  "責務": "テスト用の簡易 DOM ノードを作る",
  "処理": "tag・attrs・children・text を持つオブジェクトを返す",
  "引数": "tag: タグ名 / children: 子の配列（省略可）",
  "戻り値": "{ tag, attrs, children, text } のオブジェクト"
}
*/
function node(tag, children = []) {
  return { tag, attrs: {}, children, text: "" };
}

// 目的: tree が null・未定義・配列・文字列・数値、または tag が文字列でない時は ok:false を返し、例外を投げないこと
test("tree が不正なら ok:false", () => {
  for (const tree of [null, undefined, [], "div", 42, {}, { tag: 1, children: [] }]) {
    assert.equal(detectRepeats(tree).ok, false, String(tree));
  }
});

// 目的: children が配列でない時や子が null・数値・文字列の時は、それらを無視して例外なく終えること
test("不正な children は無視される", () => {
  assert.deepEqual(detectRepeats({ tag: "ul", children: "abc" }).regions, []);
  const r = detectRepeats(node("ul", [null, 5, "x", node("li")]));
  assert.equal(r.ok, true);
  assert.deepEqual(r.regions, []);
});

// 目的: 同じ署名の兄弟が2件以上並ぶと領域になり、records の index が親の children の位置を指すこと
test("同じ署名の兄弟は領域になり index は子の位置を指す", () => {
  const r = detectRepeats(node("ul", [node("li"), node("h2"), node("li"), node("li")]));
  assert.equal(r.ok, true);
  assert.equal(r.regions.length, 1);
  assert.equal(r.regions[0].path, "/ul[0]");
  assert.equal(r.regions[0].count, 3);
  assert.deepEqual(
    r.regions[0].records.map((x) => x.index),
    [0, 2, 3],
  );
});

// 目的: 自分自身を子に持つ循環する木でも停止し、打ち切りを truncated で示すこと
test("循環する木でも停止し truncated になる", () => {
  const root = node("div");
  root.children.push(root);
  const r = detectRepeats(root);
  assert.equal(r.ok, true);
  assert.equal(r.truncated, true);
  assert.ok(r.visited <= 10000);
});

// 目的: 10万段の深い木は既定の深さ上限 64 で打ち切られ、スタックが溢れずに終わること
test("深い木は深さ上限で打ち切られる", () => {
  let deep = node("span");
  for (let i = 0; i < 100_000; i++) deep = node("span", [deep]);
  const r = detectRepeats(deep);
  assert.equal(r.ok, true);
  assert.equal(r.truncated, true);
  assert.ok(r.visited <= 66, `visited ${r.visited}`);
});

// 目的: 同じタグの兄弟が10万件あってもノード数の上限 10000 で打ち切られ、不正な上限値は既定値に戻ること（境界）
test("ノード数の上限と不正な上限値", () => {
  const wide = node(
    "ul",
    Array.from({ length: 100_000 }, () => node("li")),
  );
  const r = detectRepeats(wide, { maxNodes: 10_000 });
  assert.equal(r.ok, true);
  assert.equal(r.truncated, true);
  assert.equal(r.visited, 10_000);
  // 0 は不正な上限なので既定値になり、3 ノードの木は打ち切られない
  const small = detectRepeats(node("ul", [node("li"), node("li")]), { maxNodes: 0 });
  assert.equal(small.truncated, false);
  // 小数と負の深さも既定値に戻り、10万件の木は既定の上限 10000 で打ち切られる
  assert.equal(detectRepeats(wide, { maxNodes: 1.5, maxDepth: -1 }).visited, 10_000);
});

// 目的: options が null の時も例外を投げず、既定値で動くこと
test("options が null でも例外なく既定値で動く", () => {
  const r = detectRepeats(node("ul", [node("li"), node("li")]), null);
  assert.equal(r.ok, true);
  assert.equal(r.regions.length, 1);
});
