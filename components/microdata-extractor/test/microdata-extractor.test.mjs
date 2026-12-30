import assert from "node:assert/strict";
import test from "node:test";

import { extractMicrodata } from "../microdata-extractor.mjs";

test("itemscope の要素を item にし、type と properties と source_path を返す", () => {
  const result = extractMicrodata(
    '<div itemscope itemtype="https://schema.org/Person"><span itemprop="name">  Ada   Lovelace </span></div>'
  );
  assert.deepEqual(result, {
    ok: true,
    truncated: false,
    items: [
      {
        type: "https://schema.org/Person",
        properties: { name: ["Ada Lovelace"] },
        source_path: "/div[1]"
      }
    ]
  });
});

test("itemtype が無ければ type は null になる", () => {
  const result = extractMicrodata("<div itemscope><span itemprop=\"x\">1</span></div>");
  assert.equal(result.items[0].type, null);
  assert.deepEqual(result.items[0].properties, { x: ["1"] });
});

test("タグの種類に応じて値の取り方が変わる", () => {
  const html = [
    '<div itemscope>',
    '<meta itemprop="a" content="  m  ">',
    '<a itemprop="b" href="https://example.com/x">t</a>',
    '<link itemprop="c" href="/style.css">',
    '<img itemprop="d" src="/i.png" alt="x">',
    '<time itemprop="e" datetime="2026-01-02">Jan 2</time>',
    '<span itemprop="f">  text  </span>',
    "</div>"
  ].join("");
  assert.deepEqual(extractMicrodata(html).items[0].properties, {
    a: ["m"],
    b: ["https://example.com/x"],
    c: ["/style.css"],
    d: ["/i.png"],
    e: ["2026-01-02"],
    f: ["text"]
  });
});

test("itemprop は空白区切りの複数名に同じ値を入れる", () => {
  const result = extractMicrodata('<div itemscope><p itemprop="name alias">Bob</p></div>');
  assert.deepEqual(result.items[0].properties, { name: ["Bob"], alias: ["Bob"] });
});

test("同じ名前の値は文書順に配列へ入る", () => {
  const result = extractMicrodata(
    '<div itemscope><span itemprop="tag">a</span><span itemprop="tag">b</span></div>'
  );
  assert.deepEqual(result.items[0].properties, { tag: ["a", "b"] });
});

test("入れ子の itemscope は別 item になり、親の properties に入らない", () => {
  const html =
    '<div itemscope itemtype="T1"><span itemprop="name">parent</span>' +
    '<div itemprop="child" itemscope itemtype="T2"><span itemprop="name">child</span></div>' +
    "</div>";
  const result = extractMicrodata(html);
  assert.equal(result.items.length, 2);
  assert.deepEqual(result.items[0].properties, { name: ["parent"] });
  assert.equal(result.items[0].source_path, "/div[1]");
  assert.equal(result.items[1].type, "T2");
  assert.deepEqual(result.items[1].properties, { name: ["child"] });
  assert.equal(result.items[1].source_path, "/div[1]/div[1]");
});

test("itemref の参照先の itemprop を item に含める", () => {
  const html =
    '<div itemscope itemref="extra"><span itemprop="name">A</span></div>' +
    '<p id="extra"><span itemprop="price">100</span></p>';
  const result = extractMicrodata(html);
  assert.deepEqual(result.items[0].properties, { name: ["A"], price: ["100"] });
});

test("itemref で存在しない id は無視する", () => {
  const result = extractMicrodata('<div itemscope itemref="nope"><b itemprop="n">1</b></div>');
  assert.deepEqual(result.items[0].properties, { n: ["1"] });
});

test("文字参照を元の文字へ戻す", () => {
  const result = extractMicrodata('<div itemscope><p itemprop="q">A &amp; B &#x41;&#66;</p></div>');
  assert.deepEqual(result.items[0].properties, { q: ["A & B AB"] });
});

test("script と style の中身はタグとして読まない", () => {
  const html = '<script>var s = "<div itemscope><b itemprop=\\"x\\">no</b></div>";</script><style>p{}</style>';
  assert.deepEqual(extractMicrodata(html), { ok: true, items: [], truncated: false });
});

test("コメントは読み飛ばし、閉じられていない要素や余分な終了タグを許す", () => {
  const html = '<!-- <div itemscope> --><div itemscope><span itemprop="a">1</span></p></b><i itemprop="b">2';
  const result = extractMicrodata(html);
  assert.equal(result.items.length, 1);
  assert.deepEqual(result.items[0].properties, { a: ["1"], b: ["2"] });
});

test("兄弟の item は source_path で区別できる", () => {
  const result = extractMicrodata("<div itemscope></div><div itemscope></div>");
  assert.deepEqual(result.items.map((item) => item.source_path), ["/div[1]", "/div[2]"]);
});

test("__proto__ という itemprop も自身のプロパティとして扱う", () => {
  const result = extractMicrodata('<div itemscope><b itemprop="__proto__">v</b></div>');
  assert.deepEqual(Object.keys(result.items[0].properties), ["__proto__"]);
  assert.deepEqual(result.items[0].properties.__proto__, ["v"]);
});

test("文字列以外の入力は INVALID_INPUT を返す", () => {
  assert.deepEqual(extractMicrodata(123), { ok: false, reason: "INVALID_INPUT" });
  assert.deepEqual(extractMicrodata(undefined), { ok: false, reason: "INVALID_INPUT" });
});

test("256 KiB を超える入力は TOO_LARGE、ちょうどの大きさは受け付ける", () => {
  assert.deepEqual(extractMicrodata("x".repeat(256 * 1024 + 1)), { ok: false, reason: "TOO_LARGE" });
  assert.deepEqual(extractMicrodata("x".repeat(256 * 1024)), { ok: true, items: [], truncated: false });
});

test("256 KiB の判定は文字数ではなく UTF-8 のバイト数で行う", () => {
  // 「あ」は 3 バイトなので、約 87 千文字で上限を超える
  const html = "あ".repeat(Math.ceil((256 * 1024) / 3) + 1);
  assert.deepEqual(extractMicrodata(html), { ok: false, reason: "TOO_LARGE" });
});

test("item は 1000 件までに打ち切り、超えた時だけ truncated を true にする", () => {
  const exact = extractMicrodata("<i itemscope></i>".repeat(1000));
  assert.equal(exact.items.length, 1000);
  assert.equal(exact.truncated, false);

  const over = extractMicrodata("<i itemscope></i>".repeat(1001));
  assert.equal(over.items.length, 1000);
  assert.equal(over.truncated, true);
});
