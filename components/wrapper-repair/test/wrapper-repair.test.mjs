import assert from "node:assert/strict";
import test from "node:test";

import { detectBreakage, findBestMatch } from "../wrapper-repair.mjs";

// テスト用のノードを作る小さな補助関数
const n = (tag, attrs = {}, text = "", children = []) => ({ tag, attrs, text, children });

// 保存時の木を想定した基準の指紋
const fp = { tag: "span", classes: ["price", "main"], textHint: "円", path: ["html", "body", "span"] };

test("指紋と全条件が一致するノードは満点の6点になる", () => {
  const target = n("span", { class: "price main" }, "1,200円");
  const tree = n("html", {}, "", [n("body", {}, "", [n("span", { class: "other" }, "x"), target])]);
  const r = findBestMatch(tree, fp);
  assert.equal(r.ok, true);
  assert.equal(r.node, target);
  assert.equal(r.score, 6);
  assert.deepEqual(r.path, ["html", "body", "span"]);
});

test("クラスが一部だけ一致すれば割合に応じた点数になる", () => {
  // tag 2点 + classes 1/2*2=1点 + text 1点 = 4点（pathは末尾が一致しない）
  const target = n("span", { class: "price" }, "10円");
  const tree = n("div", {}, "", [target]);
  const r = findBestMatch(tree, fp);
  assert.equal(r.ok, true);
  assert.equal(r.score, 4);
});

test("path末尾が一致すると1点加算される", () => {
  // 完全一致のpathは末尾一致になり、path分の1点が入る
  const withPath = n("span", { class: "" }, "");
  const tree = n("html", {}, "", [n("body", {}, "", [withPath])]);
  const r = findBestMatch(tree, { tag: "span", classes: [], textHint: "", path: ["html", "body", "span"] });
  // tag 2点 + path 1点（classes・textHintは空なので0点）
  assert.equal(r.score, 3);
});

test("同点の候補は木の前順で先のノードを返す", () => {
  const first = n("span", { class: "price" }, "");
  const second = n("span", { class: "price" }, "");
  const tree = n("div", {}, "", [first, second]);
  const r = findBestMatch(tree, { tag: "span", classes: ["price"], textHint: "", path: [] });
  assert.equal(r.node, first);
});

test("前順では親が子より先に評価される", () => {
  const parent = n("span", { class: "price" }, "");
  const child = n("span", { class: "price" }, "");
  parent.children.push(child);
  const r = findBestMatch(parent, { tag: "span", classes: ["price"], textHint: "", path: [] });
  assert.equal(r.node, parent);
});

test("最良スコアがminScore未満ならnot_foundを返す", () => {
  // タグだけ一致（2点）は既定の閾値3未満
  const tree = n("div", {}, "", [n("span", { class: "zzz" }, "none")]);
  const r = findBestMatch(tree, fp);
  assert.deepEqual(r, { ok: false, reason: "not_found" });
});

test("minScoreを指定すると閾値を変えられる", () => {
  const tree = n("div", {}, "", [n("span", { class: "zzz" }, "none")]);
  const r = findBestMatch(tree, fp, 2);
  assert.equal(r.ok, true);
  assert.equal(r.score, 2);
});

test("空の木や子を持たない木はnot_found", () => {
  assert.deepEqual(findBestMatch(null, fp), { ok: false, reason: "not_found" });
  assert.deepEqual(findBestMatch(n("span", {}, "x"), fp), { ok: false, reason: "not_found" });
});

test("不正なノードは候補から除外され、その子孫も辿らない", () => {
  const hidden = n("span", { class: "price main" }, "1円");
  const broken = { tag: 7, attrs: {}, text: "", children: [hidden] };
  const tree = n("div", {}, "", [null, broken, "text"]);
  assert.deepEqual(findBestMatch(tree, fp), { ok: false, reason: "not_found" });
});

test("classesの値が配列でなくても例外にならず、その得点は0になる", () => {
  const tree = n("span", { class: 5 }, "円");
  const r = findBestMatch(tree, { tag: "span", classes: "price", textHint: "円", path: [] });
  // tag 2点 + text 1点
  assert.equal(r.score, 3);
});

test("入力木を変更しない", () => {
  const tree = n("html", {}, "", [n("body", {}, "", [n("span", { class: "price main" }, "1円")])]);
  const snapshot = JSON.parse(JSON.stringify(tree));
  findBestMatch(tree, fp);
  detectBreakage(tree, fp);
  assert.deepEqual(tree, snapshot);
});

test("fingerprintがオブジェクトでなければTypeErrorを投げる", () => {
  assert.throws(() => findBestMatch(n("span"), null), TypeError);
  assert.throws(() => findBestMatch(n("span"), "span"), TypeError);
});

test("minScoreが数値でなければTypeErrorを投げる", () => {
  assert.throws(() => findBestMatch(n("span"), fp, "3"), TypeError);
});

test("一致があれば破損なしを返す", () => {
  const tree = n("html", {}, "", [n("body", {}, "", [n("span", { class: "price main" }, "1,200円")])]);
  assert.deepEqual(detectBreakage(tree, fp), { broken: false });
});

test("一致がなければselector_driftとして破損を返す", () => {
  // 構造もクラスも文言も変わった木
  const tree = n("html", {}, "", [n("div", { class: "card" }, "新しい表記")]);
  assert.deepEqual(detectBreakage(tree, fp), { broken: true, reason: "selector_drift" });
});

test("detectBreakageは閾値をfindBestMatchへ渡す", () => {
  const tree = n("div", {}, "", [n("span", { class: "zzz" }, "none")]);
  assert.deepEqual(detectBreakage(tree, fp), { broken: true, reason: "selector_drift" });
  assert.deepEqual(detectBreakage(tree, fp, 2), { broken: false });
});
