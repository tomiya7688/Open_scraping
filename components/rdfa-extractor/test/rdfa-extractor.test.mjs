import assert from "node:assert/strict";
import test from "node:test";

import { extractRdfa } from "../rdfa-extractor.mjs";

// 目的: typeof と property から item の型・値・出典のパスを取り出せること
test("typeof と property から item の型と値と出典パスを取り出す", () => {
  const result = extractRdfa('<div typeof="Person"><span property="name">Ada  Lovelace</span></div>');
  assert.deepEqual(result, {
    ok: true,
    items: [{ type: "Person", vocab: null, properties: { name: ["Ada Lovelace"] }, source_path: "/div[1]" }],
    truncated: false
  });
});

// 目的: content 属性があれば、テキストより優先し前後の空白を取り除いて使うこと
test("content 属性はテキストより優先され、前後の空白は取り除かれる", () => {
  const result = extractRdfa('<div typeof="Offer"><span property="price" content=" 1200 ">約1,200円</span></div>');
  assert.deepEqual(result.items[0].properties, { price: ["1200"] });
});

// 目的: a の href と img の src を値として読むこと
test("a の href と img の src を値として読む", () => {
  const html = '<div typeof="Thing"><a property="url" href=" https://example.com/a ">link</a><img property="image" src="/x.png"></div>';
  const result = extractRdfa(html);
  assert.deepEqual(result.items[0].properties, {
    url: ["https://example.com/a"],
    image: ["/x.png"]
  });
});

// 目的: vocab は祖先から引き継ぎ、空の vocab でその範囲だけ既定値（null）に戻すこと
test("vocab は子孫へ引き継がれ、空の vocab で null に戻る", () => {
  const html =
    '<section vocab="https://schema.org/"><div typeof="Book"><span property="name">A</span></div>' +
    '<div vocab="" typeof="Other"></div></section>';
  const result = extractRdfa(html);
  assert.equal(result.ok, true);
  assert.equal(result.items[0].vocab, "https://schema.org/");
  assert.equal(result.items[0].source_path, "/section[1]/div[1]");
  assert.equal(result.items[1].vocab, null);
  assert.equal(result.items[1].source_path, "/section[1]/div[2]");
});

// 目的: typeof の複数の値は空白区切りのまま type になり、property の複数名は同じ値を全てに入れること
test("typeof の複数の値と property の複数名を扱う", () => {
  const result = extractRdfa('<div typeof="Person Agent"><span property="name alias">Ada</span></div>');
  assert.equal(result.items[0].type, "Person Agent");
  assert.deepEqual(result.items[0].properties, { name: ["Ada"], alias: ["Ada"] });
});

// 目的: 入れ子の typeof は別 item になり、親の properties に子孫の値を入れないこと
test("入れ子の typeof は別 item になり、値は混ざらない", () => {
  const html =
    '<div typeof="Event"><span property="name">Fes</span>' +
    '<div typeof="Place"><span property="name">Hall</span></div>' +
    '<span property="date">2026</span></div>';
  const result = extractRdfa(html);
  assert.deepEqual(result.items, [
    { type: "Event", vocab: null, properties: { name: ["Fes"], date: ["2026"] }, source_path: "/div[1]" },
    { type: "Place", vocab: null, properties: { name: ["Hall"] }, source_path: "/div[1]/div[1]" }
  ]);
});

// 目的: typeof の外にある property は item に入らないこと
test("typeof の外の property は item に入らない", () => {
  const html = '<span property="orphan">x</span><div typeof="T"><span property="a">1</span></div>';
  const result = extractRdfa(html);
  assert.deepEqual(result.items, [
    { type: "T", vocab: null, properties: { a: ["1"] }, source_path: "/div[1]" }
  ]);
});

// 目的: 同名の兄弟要素の番号が source_path に反映されること
test("source_path は同名の兄弟の中の番号を使う", () => {
  const result = extractRdfa('<div><p typeof="A"></p><p></p><p typeof="B"></p></div>');
  assert.deepEqual(result.items.map((item) => item.source_path), ["/div[1]/p[1]", "/div[1]/p[3]"]);
  assert.deepEqual(result.items[0].properties, {});
});

// 目的: 文字参照の復元と空白の整理が値に反映されること
test("文字参照を戻し、テキストの空白を 1 個に整理する", () => {
  const result = extractRdfa('<div typeof="Note"><p property="body">a &amp;  b\n&lt;c&gt; &#x3042;</p></div>');
  assert.deepEqual(result.items[0].properties, { body: ["a & b <c> あ"] });
});

// 目的: script の中身は読み飛ばし、その中の偽の property を値にしないこと
test("script の中身は property として読まない", () => {
  const html =
    '<div typeof="T"><script>var s = \'<span property="x">bad</span>\';</script>' +
    '<span property="y">ok</span></div>';
  const result = extractRdfa(html);
  assert.deepEqual(result.items[0].properties, { y: ["ok"] });
});

// 目的: 空白だけの typeof は item にならないこと
test("空の typeof は item を作らない", () => {
  const result = extractRdfa('<div typeof=" "><span property="x">1</span></div>');
  assert.deepEqual(result, { ok: true, items: [], truncated: false });
});

// 目的: options.maxItems で件数を絞ると、超えた分は落として truncated が真になること
test("maxItems で件数を絞ると truncated が真になる", () => {
  const html = '<div typeof="T"></div>'.repeat(3);
  const result = extractRdfa(html, { maxItems: 2 });
  assert.equal(result.ok, true);
  assert.equal(result.items.length, 2);
  assert.equal(result.truncated, true);
});
