import assert from "node:assert/strict";
import test from "node:test";

import { extractMicrodata } from "../microdata-extractor.mjs";

// 目的: 文字列以外の入力（null・undefined・Buffer・数値）は INVALID_INPUT になり、例外を投げないこと
test("文字列以外の入力は INVALID_INPUT になる", () => {
  for (const html of [null, undefined, Buffer.from("<div itemscope></div>"), 7, []]) {
    assert.deepEqual(extractMicrodata(html), { ok: false, reason: "INVALID_INPUT" });
  }
});

// 目的: 256KiB を 1 バイト超える HTML は TOO_LARGE になり、ちょうどの大きさは受け付けられること
test("256KiB を超える HTML は TOO_LARGE になる", () => {
  const limit = 256 * 1024;
  const over = `<div itemscope>${"x".repeat(limit)}</div>`;
  assert.deepEqual(extractMicrodata(over), { ok: false, reason: "TOO_LARGE" });
  const exact = "x".repeat(limit);
  const result = extractMicrodata(exact);
  assert.equal(result.ok, true);
  assert.equal(result.truncated, false);
});

// 目的: itemscope が 1000 個ちょうどは全件、1001 個になると 1000 件に切られ truncated が真になること
test("item 数の上限 1000 の境界で truncated が切り替わる", () => {
  const scope = '<div itemscope itemtype="https://schema.org/Thing"></div>';
  const at1000 = extractMicrodata(scope.repeat(1000));
  assert.equal(at1000.ok, true);
  assert.equal(at1000.items.length, 1000);
  assert.equal(at1000.truncated, false);
  const over = extractMicrodata(scope.repeat(1001));
  assert.equal(over.items.length, 1000);
  assert.equal(over.truncated, true);
});

// 目的: itemref が互いを参照する循環や、自分自身を指す itemref でも無限ループせず結果を返すこと
test("itemref の循環があっても無限ループせず結果を返す", () => {
  const html =
    '<div id="a" itemscope itemref="b a"><span itemprop="x">1</span></div>' +
    '<div id="b" itemscope itemref="a"><span itemprop="y">2</span></div>';
  const result = extractMicrodata(html);
  assert.equal(result.ok, true);
  assert.equal(result.items.length, 2);
});

// 目的: 深さ 5000 の入れ子タグでも例外や極端な再帰に落ちず、結果を返すこと
test("深い入れ子のタグでも例外なく結果を返す", () => {
  const depth = 5000;
  const html = '<div itemscope><span itemprop="deep">' + "<div>".repeat(depth) + "中身" + "</div>".repeat(depth) + "</span></div>";
  const result = extractMicrodata(html);
  assert.equal(result.ok, true);
  assert.equal(result.items.length, 1);
});

// 目的: タグが閉じていない・属性が途中で切れたような壊れた HTML でも例外を投げないこと
test("壊れた HTML でも例外を投げず結果を返す", () => {
  for (const html of [
    '<div itemscope><span itemprop="',
    "<div itemscope <span",
    "<script>",
    '<div itemscope><script><div itemscope></script>',
    "<!-- 閉じていないコメント",
    "</div></div></div>",
  ]) {
    const result = extractMicrodata(html);
    assert.equal(result.ok, true, html);
    assert.equal(typeof result.truncated, "boolean", html);
  }
});

// 目的: 不正な数値文字参照（範囲外・サロゲート・極端に長い桁）でも例外にならず、文字列として返ること
test("不正な数値文字参照でも例外にならない", () => {
  const html =
    '<div itemscope><span itemprop="n">&#x110000; &#xD800; &#99999999999999999999; &#0;</span></div>';
  const result = extractMicrodata(html);
  assert.equal(result.ok, true);
  assert.equal(typeof result.items[0].properties.n[0], "string");
});

// 目的: itemprop に __proto__ や constructor を指定しても、Object.prototype を汚さず自分の鍵として扱うこと
test("__proto__ や constructor の itemprop はプロトタイプを汚さない", () => {
  const html = '<div itemscope><span itemprop="__proto__">v1</span><span itemprop="constructor">v2</span></div>';
  const result = extractMicrodata(html);
  assert.equal(result.ok, true);
  const props = result.items[0].properties;
  assert.ok(Object.hasOwn(props, "__proto__"));
  assert.deepEqual(props.constructor, ["v2"]);
  assert.equal({}.v1, undefined);
  assert.equal(Object.getPrototypeOf({}), Object.prototype);
});

// 目的: 空入力と空白だけの入力は items が空の成功として返ること
test("空の入力は items が空の成功になる", () => {
  assert.deepEqual(extractMicrodata(""), { ok: true, items: [], truncated: false });
  assert.deepEqual(extractMicrodata("   \n\t "), { ok: true, items: [], truncated: false });
});
