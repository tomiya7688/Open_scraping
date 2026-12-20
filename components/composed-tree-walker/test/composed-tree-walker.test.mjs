import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { walkComposed } from "../composed-tree-walker.mjs";

const componentDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
// テスト用の木ノードを作る
const n = (tag, extra = {}) => ({ tag, attrs: {}, text: "", children: [], ...extra });
// 列挙結果から path の並びだけを取り出す
const paths = (r) => r.elements.map((e) => e.path);

test("通常の子を文書順に列挙し origin は light", () => {
  const r = walkComposed(n("body", { children: [n("a", { text: "x" }), n("b")] }));
  assert.equal(r.ok, true);
  assert.deepEqual(paths(r), ["/body[0]", "/body[0]/a[0]", "/body[0]/b[1]"]);
  assert.deepEqual(r.elements.map((e) => e.origin), ["light", "light", "light"]);
  assert.equal(r.truncated, false);
});

test("shadow root の中身を origin shadow で列挙する", () => {
  const host = n("my-widget", {
    children: [n("p", { text: "light" })],
    shadow_root: n("#root", { children: [n("span", { text: "inside" })] })
  });
  const r = walkComposed(n("div", { children: [host] }));
  assert.deepEqual(paths(r), [
    "/div[0]",
    "/div[0]/my-widget[0]",
    "/div[0]/my-widget[0]/p[0]",
    "/div[0]/my-widget[0]/#shadow",
    "/div[0]/my-widget[0]/#shadow/span[0]"
  ]);
  assert.deepEqual(r.elements.map((e) => e.origin), ["light", "light", "light", "shadow", "shadow"]);
});

test("iframe の文書を origin frame で列挙し、その中の shadow も扱う", () => {
  const frameDoc = n("html", {
    children: [n("body", { text: "frame body" })],
    shadow_root: n("#s", { text: "frame shadow" })
  });
  const iframe = n("iframe", { frame_document: frameDoc });
  const r = walkComposed(n("main", { children: [iframe] }));
  const byPath = Object.fromEntries(r.elements.map((e) => [e.path, e]));
  assert.equal(byPath["/main[0]/iframe[0]/#frame"].origin, "frame");
  assert.equal(byPath["/main[0]/iframe[0]/#frame"].tag, "html");
  assert.equal(byPath["/main[0]/iframe[0]/#frame/body[0]"].origin, "frame");
  assert.equal(byPath["/main[0]/iframe[0]/#frame/#shadow"].origin, "shadow");
  assert.equal(byPath["/main[0]/iframe[0]/#frame/#shadow"].text, "frame shadow");
});

test("text は子孫を文書順に連結し空白を正規化する", () => {
  const tree = n("p", {
    text: "  alpha\n  beta ",
    children: [n("span", { text: "gamma\t" }), n("i", { text: " delta " })],
    shadow_root: n("#s", { text: "  epsilon" })
  });
  const r = walkComposed(tree);
  assert.equal(r.elements[0].text, "alpha beta gamma delta epsilon");
  assert.equal(r.elements[1].text, "gamma");
});

test("循環参照は検出して打ち切り、同じ要素を重複させない", () => {
  const a = n("a", { text: "A" });
  const b = n("b", { text: "B" });
  a.children.push(b);
  b.children.push(a);
  const r = walkComposed(a);
  assert.equal(r.ok, true);
  assert.deepEqual(paths(r), ["/a[0]", "/a[0]/b[0]"]);
  assert.equal(r.truncated, false);
});

test("shadow root が親自身を指す循環も打ち切る", () => {
  const host = n("host", { text: "H" });
  host.shadow_root = host;
  const r = walkComposed(n("div", { children: [host] }));
  assert.deepEqual(paths(r), ["/div[0]", "/div[0]/host[0]"]);
});

test("同じオブジェクトへの再訪は 1 回だけ列挙する", () => {
  const shared = n("shared", { text: "S" });
  const r = walkComposed(n("root", { children: [shared, shared] }));
  assert.deepEqual(paths(r), ["/root[0]", "/root[0]/shared[0]"]);
  assert.equal(r.truncated, false);
});

test("深さ上限を超えると truncated になり、その先は列挙しない", () => {
  const tree = n("a", { children: [n("b", { children: [n("c", { children: [n("d")] })] })] });
  const r = walkComposed(tree, { maxDepth: 1 });
  assert.equal(r.truncated, true);
  assert.deepEqual(paths(r), ["/a[0]", "/a[0]/b[0]"]);
});

test("深さ上限が iframe の入れ子にも効く", () => {
  const inner = n("html", { frame_document: n("html", { children: [n("p")] }) });
  const tree = n("html", { frame_document: inner });
  const r = walkComposed(tree, { maxDepth: 1 });
  assert.equal(r.truncated, true);
  assert.deepEqual(paths(r), ["/html[0]", "/html[0]/#frame"]);
});

test("要素数上限で止まり truncated になる", () => {
  const tree = n("ul", { children: [n("li"), n("li"), n("li")] });
  const r = walkComposed(tree, { maxElements: 2 });
  assert.equal(r.truncated, true);
  assert.equal(r.elements.length, 2);
});

test("要素数がちょうど上限なら truncated にならない", () => {
  const tree = n("ul", { children: [n("li"), n("li")] });
  const r = walkComposed(tree, { maxElements: 3 });
  assert.equal(r.truncated, false);
  assert.equal(r.elements.length, 3);
});

test("不正な木は ok:false", () => {
  assert.equal(walkComposed(null).ok, false);
  assert.equal(walkComposed([]).ok, false);
  assert.equal(walkComposed({ children: [] }).ok, false);
});

test("不正な子と不正な shadow_root・frame_document は読み飛ばす", () => {
  const tree = n("div", {
    children: [null, "text", 3, n("ok")],
    shadow_root: "not-a-node",
    frame_document: 42
  });
  const r = walkComposed(tree);
  assert.deepEqual(paths(r), ["/div[0]", "/div[0]/ok[3]"]);
  assert.equal(r.truncated, false);
});

test("manifest は validateComponentManifest で ok", async () => {
  const idx = resolve(componentDir, "..", "..", "packages", "contracts", "dist", "index.js");
  const { validateComponentManifest } = await import(pathToFileURL(idx).href);
  const manifest = JSON.parse(readFileSync(resolve(componentDir, "manifest.json"), "utf8"));
  const v = validateComponentManifest(manifest);
  assert.equal(v.ok, true, JSON.stringify(v.errors ?? v));
  assert.equal(manifest.contracts[0].operations[0].name, "walk_composed");
});
