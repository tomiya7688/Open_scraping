import assert from "node:assert/strict";
import test from "node:test";

import { extractRdfa } from "../rdfa-extractor.mjs";

// 目的: 文字列以外の入力（null・undefined・Buffer・数値・配列・オブジェクト）は INVALID_INPUT になり、例外を投げないこと
test("文字列以外の html は INVALID_INPUT になる", () => {
  for (const html of [null, undefined, Buffer.from('<div typeof="T"></div>'), 7, [], {}]) {
    assert.deepEqual(extractRdfa(html), { ok: false, reason: "INVALID_INPUT" });
  }
});

// 目的: 256KiB を 1 バイト超える HTML は TOO_LARGE になり、ちょうどの大きさは受け付けられること（マルチバイトも含む）
test("256KiB を超える HTML は TOO_LARGE になる", () => {
  const limit = 256 * 1024;
  const over = `<div typeof="T">${"x".repeat(limit)}</div>`;
  assert.deepEqual(extractRdfa(over), { ok: false, reason: "TOO_LARGE" });
  const multibyteOver = "あ".repeat(Math.floor(limit / 3) + 1);
  assert.deepEqual(extractRdfa(multibyteOver), { ok: false, reason: "TOO_LARGE" });
  const exact = "x".repeat(limit);
  assert.deepEqual(extractRdfa(exact), { ok: true, items: [], truncated: false });
});

// 目的: item が 1000 件ちょうどは全件、1001 件になると 1000 件に切られ truncated が真になること
test("item 数の上限 1000 の境界で truncated が切り替わる", () => {
  const scope = '<div typeof="Thing"></div>';
  const at1000 = extractRdfa(scope.repeat(1000));
  assert.equal(at1000.ok, true);
  assert.equal(at1000.items.length, 1000);
  assert.equal(at1000.truncated, false);
  const over = extractRdfa(scope.repeat(1001));
  assert.equal(over.items.length, 1000);
  assert.equal(over.truncated, true);
});

// 目的: property や typeof が __proto__・constructor などの名前でも、Object.prototype を汚さず自分の鍵として扱うこと
test("__proto__ や constructor の property はプロトタイプを汚さない", () => {
  const html =
    '<div typeof="Thing"><span property="__proto__">v1</span>' +
    '<span property="constructor">v2</span><span property="hasOwnProperty">v3</span></div>';
  const result = extractRdfa(html);
  assert.equal(result.ok, true);
  const props = result.items[0].properties;
  assert.ok(Object.hasOwn(props, "__proto__"));
  assert.deepEqual(props.__proto__, ["v1"]);
  assert.deepEqual(props.constructor, ["v2"]);
  assert.deepEqual(props.hasOwnProperty, ["v3"]);
  assert.equal({}.v1, undefined);
  assert.equal(Object.getPrototypeOf({}), Object.prototype);
});

// 目的: 要素の属性に __proto__・constructor・vocab が並んでも、item の組み立てに影響しないこと
test("__proto__ を属性に持つ要素でも item が壊れない", () => {
  const html = '<div typeof="__proto__" __proto__="x" constructor="y" vocab="https://e.example/" property="__proto__"></div>';
  const result = extractRdfa(html);
  assert.equal(result.ok, true);
  assert.equal(result.items.length, 1);
  assert.equal(result.items[0].type, "__proto__");
  assert.equal(result.items[0].vocab, "https://e.example/");
  assert.equal({}.polluted, undefined);
  assert.equal(Object.getPrototypeOf(result.items[0].properties), Object.prototype);
});

// 目的: options が null・未指定・不正な値の時は既定値（1000 件）として扱い、結果が既定値と同じになること
test("null・未指定・不正な options は既定値として扱う", () => {
  const html = '<div typeof="T"><span property="a">1</span></div>';
  const base = extractRdfa(html);
  assert.equal(base.ok, true);
  for (const options of [null, undefined, 5, "x", [], { maxItems: "3" }, { maxItems: 0 }, { maxItems: 1.5 }, { maxItems: -1 }, { maxItems: 1e9 }]) {
    assert.deepEqual(extractRdfa(html, options), base);
  }
});

// 目的: options の読み取りで例外が起きても、例外を投げず ok:false を返すこと
test("options の読み取りで例外が起きても ok:false を返す", () => {
  const throwing = new Proxy({}, {
    get() {
      throw new Error("読み取り失敗");
    }
  });
  assert.deepEqual(extractRdfa('<div typeof="T"></div>', throwing), { ok: false, reason: "INTERNAL_ERROR" });
});

// 目的: 深さ 5000 の入れ子タグでも例外や極端な再帰に落ちず、結果を返すこと
test("深い入れ子のタグでも例外なく結果を返す", () => {
  const depth = 5000;
  const html = '<div typeof="Deep"><span property="deep">' + "<div>".repeat(depth) + "中身" + "</div>".repeat(depth) + "</span></div>";
  const result = extractRdfa(html);
  assert.equal(result.ok, true);
  assert.equal(result.items.length, 1);
  assert.equal(result.items[0].type, "Deep");
});

// 目的: 長いテキストを含む深い property の入れ子でも、各値は VALUE_SCAN_CHARS（4096 文字）以内に収まること
test("長い入れ子の property の値は 4096 文字以内になる", () => {
  const html = '<div typeof="T">' + '<span property="p">'.repeat(3000) + "x".repeat(100000) + "</span>".repeat(3000) + "</div>";
  const result = extractRdfa(html);
  assert.equal(result.ok, true);
  assert.ok(Array.isArray(result.items[0].properties.p));
  for (const value of result.items[0].properties.p) {
    assert.ok(value.length <= 4096);
  }
});

// 目的: 閉じていない・属性が途中で切れたような壊れた HTML でも例外を投げず結果を返すこと
test("壊れた HTML でも例外を投げず結果を返す", () => {
  for (const html of [
    '<div typeof="T"><span property="',
    "<div typeof='T' <span",
    "<script>",
    '<div typeof="T"><script><div typeof="X"></script>',
    "<!-- 閉じていないコメント",
    "</div></div></div>",
    "</".repeat(1000),
    "<a ".repeat(500),
    "<a".repeat(100000),
    '<div typeof="T"><span property="x">'
  ]) {
    const result = extractRdfa(html);
    assert.equal(result.ok, true, html.slice(0, 40));
    assert.equal(typeof result.truncated, "boolean", html.slice(0, 40));
  }
});

// 目的: 不正な数値文字参照（範囲外・サロゲート・極端に長い桁）でも例外にならず、文字列として返ること
test("不正な数値文字参照でも例外にならない", () => {
  const html =
    '<div typeof="T"><span property="n">&#x110000; &#xD800; &#99999999999999999999; &#0;</span></div>';
  const result = extractRdfa(html);
  assert.equal(result.ok, true);
  assert.equal(typeof result.items[0].properties.n[0], "string");
});

// 目的: 空入力と空白だけの入力は items が空の成功として返ること
test("空の入力は items が空の成功になる", () => {
  assert.deepEqual(extractRdfa(""), { ok: true, items: [], truncated: false });
  assert.deepEqual(extractRdfa("   \n\t "), { ok: true, items: [], truncated: false });
});
