import assert from "node:assert/strict";
import test from "node:test";

import { walkComposed } from "../composed-tree-walker.mjs";

// 目的: 木として扱えない入力（null・配列・文字列・tag 無し・tag が数値）を、例外なく ok:false にすること
test("木として不正な入力は例外なく ok:false", () => {
  for (const tree of [null, [], "x", {}, { tag: 1 }, undefined]) {
    assert.equal(walkComposed(tree).ok, false);
  }
});

// 目的: 自分自身を children と shadow_root に持つ循環でも、打ち切って有限に終わり truncated にならないこと
test("循環する木は打ち切られ truncated にならない", () => {
  const root = { tag: "a", children: [] };
  root.children.push(root);
  root.shadow_root = root;
  const result = walkComposed(root);
  assert.equal(result.ok, true);
  assert.equal(result.elements.length, 1);
  assert.equal(result.truncated, false);
});

// 目的: 深さ 10万段の鎖でも例外なく、深さ上限 64（根を含め 65 要素）で打ち切って truncated にすること
test("深さ 10万段の鎖は深さ上限で打ち切られる", () => {
  const root = { tag: "d", children: [] };
  let node = root;
  for (let i = 0; i < 100_000; i++) {
    const child = { tag: "d", children: [] };
    node.children.push(child);
    node = child;
  }
  const result = walkComposed(root);
  assert.equal(result.ok, true);
  assert.equal(result.elements.length, 65);
  assert.equal(result.truncated, true);
});

// 目的: options の不正値（負数・小数・文字列・NaN・0）は既定値に戻して扱い、options が null でも例外なく動くこと
test("options の不正値は既定値になり null でも例外が出ない", () => {
  const tree = { tag: "r", children: [{ tag: "a", children: [] }, { tag: "b", children: [] }, { tag: "c", children: [] }] };
  for (const options of [{ maxDepth: -1, maxElements: 0 }, { maxDepth: 1.5, maxElements: -5 }, { maxDepth: "3", maxElements: "2" }, { maxDepth: NaN }]) {
    const result = walkComposed(tree, options);
    assert.equal(result.elements.length, 4);
    assert.equal(result.truncated, false);
  }
  const nullResult = walkComposed(tree, null);
  assert.equal(nullResult.ok, true);
  assert.equal(nullResult.elements.length, 4);
});

// 目的: 子要素が 2万件の広い木で既定の要素数上限 10000 で止まり truncated になること、maxElements の指定でもその件数で止まること
test("広い木は要素数上限で止まり truncated になる", () => {
  const tree = { tag: "r", children: Array.from({ length: 20_000 }, () => ({ tag: "i", children: [] })) };
  const result = walkComposed(tree);
  assert.equal(result.elements.length, 10_000);
  assert.equal(result.truncated, true);
  const small = walkComposed(tree, { maxElements: 5 });
  assert.equal(small.elements.length, 5);
  assert.equal(small.truncated, true);
});

// 目的: children に null・数値・文字列・tag が数値の要素が混ざっても無視し、文字列でない text は寄与させないこと
test("子要素の型の混在は無視される", () => {
  const tree = {
    tag: "div",
    children: [null, 1, "x", { tag: 5 }, { tag: "p", text: "  a \n b  " }],
  };
  const result = walkComposed(tree);
  assert.equal(result.ok, true);
  assert.equal(result.elements.length, 2);
  assert.equal(result.elements[1].tag, "p");
  assert.equal(result.elements[1].path, "/div[0]/p[4]");
  assert.equal(result.elements[1].text, "a b");
});
