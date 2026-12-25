import assert from "node:assert/strict";
import test from "node:test";

import { detectBreakage, findBestMatch } from "../wrapper-repair.mjs";

// 目的: fingerprint が null・非オブジェクトの時に TypeError を投げること（仕様どおり）
test("fingerprint が null や非オブジェクトなら TypeError", () => {
  for (const fp of [null, undefined, "div", 3]) {
    assert.throws(() => findBestMatch({ tag: "div" }, fp), TypeError, String(fp));
  }
});

// 目的: minScore が数値でない・NaN の時に TypeError を投げること
test("minScore が数値でなければ TypeError", () => {
  for (const minScore of ["3", NaN, null]) {
    assert.throws(() => findBestMatch({ tag: "div" }, { tag: "div" }, minScore), TypeError, String(minScore));
  }
});

// 目的: tree が null・配列・文字列・tag の無いオブジェクトの時に not_found を返し、例外にならないこと
test("tree が不正なら not_found を返す", () => {
  for (const tree of [null, undefined, "div", [], { children: [] }]) {
    const r = findBestMatch(tree, { tag: "div" });
    assert.equal(r.ok, false, String(tree));
    assert.equal(r.reason, "not_found", String(tree));
  }
});

// 目的: 自分自身を子に持つ循環した木でも無限再帰せず、結果を返すこと
test("循環した木でも無限再帰せず結果を返す", () => {
  const node = { tag: "div", attrs: {}, text: "", children: [] };
  node.children.push(node);
  const r = findBestMatch(node, { tag: "div" }, 3);
  assert.equal(typeof r.ok, "boolean");
});

// 目的: 2 万段の深い木でもスタック溢れを起こさず、一致結果を返すこと
test("2 万段の深い木でも例外にならない", () => {
  let node = { tag: "span", attrs: {}, text: "leaf", children: [] };
  for (let i = 0; i < 20_000; i += 1) {
    node = { tag: "div", attrs: {}, text: "", children: [node] };
  }
  const r = findBestMatch(node, { tag: "span", textHint: "leaf" }, 1);
  assert.equal(typeof r.ok, "boolean");
});

// 目的: fingerprint の classes や path に文字列以外が入っても例外にならず、スコアで判定されること
test("fingerprint の classes と path の型違いで例外にならない", () => {
  const tree = { tag: "div", attrs: { class: "a b" }, text: "", children: [] };
  const fp = { tag: "div", classes: [null, 1, {}, "a"], path: "div", textHint: 5 };
  const r = findBestMatch(tree, fp, 0);
  assert.equal(r.ok, true);
});

// 目的: 1MB の class 属性と 10 万個の兄弟ノードでも例外にならず、detectBreakage が真偽値を返すこと
test("巨大な class 属性と大量の兄弟ノードでも判定できる", () => {
  const children = Array.from({ length: 100_000 }, () => ({ tag: "p", attrs: { class: " ".repeat(10) }, text: "", children: [] }));
  const tree = { tag: "body", attrs: { class: "x ".repeat(500_000) }, text: "", children };
  const r = detectBreakage(tree, { tag: "li", classes: ["x"] });
  assert.equal(typeof r.broken, "boolean");
});

// 目的: minScore が無限大の時は必ず not_found、負の無限大の時は必ず一致すること
test("minScore の無限大と負の無限大の境界", () => {
  const tree = { tag: "div", attrs: {}, text: "", children: [] };
  assert.equal(findBestMatch(tree, { tag: "div" }, Infinity).ok, false);
  assert.equal(findBestMatch(tree, { tag: "div" }, -Infinity).ok, true);
});
