import assert from "node:assert/strict";
import test from "node:test";

import { extractText } from "../text-extractor.mjs";

/*
{
  "責務": { "run": "extractText を呼び、成功時は blocks を返す" },
  "処理": [ "html を入力として extractText を呼ぶ", "ok が false なら失敗の結果をそのまま例外として投げる" ],
  "引数": { "html": "解析する HTML 文字列" },
  "戻り値": { "result": "blocks の配列" }
}
*/
function run(html) {
  const r = extractText({ html });
  assert.equal(r.ok, true, JSON.stringify(r));
  return r.value.blocks;
}

test("本文の段落と見出しを、出典のパスと開始オフセットつきで取り出す", () => {
  const html = "<html><body><h1>Title</h1><p>Hello world.</p></body></html>";
  const blocks = run(html);
  assert.deepEqual(blocks, [
    { text: "Title", path: "html[1]/body[1]/h1[1]", offset: html.indexOf("Title") },
    { text: "Hello world.", path: "html[1]/body[1]/p[1]", offset: html.indexOf("Hello") }
  ]);
});

test("offset は入力の中のテキストの最初の文字を指す", () => {
  const html = '<div>\n  <p class="a">  First  </p>\n  <p>Second &amp; third</p>\n</div>';
  const blocks = run(html);
  assert.equal(blocks.length, 2);
  assert.equal(html[blocks[0].offset], "F");
  assert.equal(html[blocks[1].offset], "S");
  assert.equal(blocks[0].path, "div[1]/p[1]");
  assert.equal(blocks[1].path, "div[1]/p[2]");
});

test("title・script・style・noscript・template の中身は本文に含めない", () => {
  const html = [
    "<html><head><title>Hidden title</title><style>p{color:red}</style></head>",
    "<body><script>var s = '<p>inside</p>';</script>",
    "<noscript>Enable JS</noscript><template><p>tpl</p></template>",
    "<p>Visible</p></body></html>"
  ].join("");
  const blocks = run(html);
  assert.deepEqual(blocks.map((b) => b.text), ["Visible"]);
});

test("インライン要素をまたぐテキストは 1 つのブロックにまとめる", () => {
  const blocks = run("<p>Hello <a href=\"https://example.com\">link</a> and <b>bold</b>.</p>");
  assert.deepEqual(blocks.map((b) => b.text), ["Hello link and bold."]);
  assert.equal(blocks[0].path, "p[1]");
});

test("br と li はブロックを分ける", () => {
  const blocks = run("<ul><li>one</li><li>two</li></ul>first<br>second");
  assert.deepEqual(blocks.map((b) => b.text), ["one", "two", "first", "second"]);
  assert.deepEqual(blocks.map((b) => b.path), ["ul[1]/li[1]", "ul[1]/li[2]", "", ""]);
});

test("実体参照を戻し、空白を 1 つにまとめる", () => {
  const blocks = run("<p>  a &lt;b&gt;   &quot;c&quot; &#65;&#x42;\n\t d&nbsp;e  </p>");
  assert.deepEqual(blocks.map((b) => b.text), ['a <b> "c" AB d e']);
});

test("未知の実体参照と範囲外の数値は書き換えない", () => {
  const blocks = run("<p>&unknown; &#0; &#x110000;</p>");
  assert.deepEqual(blocks.map((b) => b.text), ["&unknown; &#0; &#x110000;"]);
});

test("コメントと宣言は本文に含めず、テキストは前後をつなぐ", () => {
  const blocks = run("<!DOCTYPE html><p>a<!-- hidden -->b</p>");
  assert.deepEqual(blocks.map((b) => b.text), ["ab"]);
});

test("タグとして読めない < は文字として扱う", () => {
  const blocks = run("<p>1 < 2 and 3 > 2</p>");
  assert.deepEqual(blocks.map((b) => b.text), ["1 < 2 and 3 > 2"]);
});

test("閉じられていない要素や余分な閉じタグがあっても解析を続ける", () => {
  const blocks = run("<div><p>one<p>two</span></div></section>three");
  assert.deepEqual(blocks.map((b) => b.text), ["one", "two", "three"]);
});

test("同じ要素の兄弟は 1 始まりの番号で区別する", () => {
  const blocks = run("<table><tr><td>a</td><td>b</td></tr><tr><td>c</td></tr></table>");
  assert.deepEqual(blocks.map((b) => b.path), [
    "table[1]/tr[1]/td[1]",
    "table[1]/tr[1]/td[2]",
    "table[1]/tr[2]/td[1]"
  ]);
});

test("空白だけの HTML は blocks が空になる", () => {
  assert.deepEqual(run("   \n\t  "), []);
  assert.deepEqual(run(""), []);
});

test("上限ちょうどの 256KiB は受け付け、超えると input_too_large になる", () => {
  const limit = 256 * 1024;
  const exact = "a".repeat(limit);
  assert.equal(extractText({ html: exact }).ok, true);
  assert.deepEqual(extractText({ html: exact + "a" }), { ok: false, reason: "input_too_large" });
});

test("上限は UTF-8 のバイト数で数える", () => {
  // 1 文字 3 バイトの文字を、バイト数の上限を超える数だけ並べる
  const html = "あ".repeat(Math.ceil((256 * 1024) / 3) + 1);
  assert.deepEqual(extractText({ html }), { ok: false, reason: "input_too_large" });
});

test("入力が不正な時は理由を返す", () => {
  assert.deepEqual(extractText(null), { ok: false, reason: "invalid_input" });
  assert.deepEqual(extractText({}), { ok: false, reason: "missing_html" });
  assert.deepEqual(extractText({ html: null }), { ok: false, reason: "missing_html" });
  assert.deepEqual(extractText({ html: 3 }), { ok: false, reason: "invalid_html" });
});

test("< が大量に並ぶ入力でも線形に終わる", () => {
  const blocks = run("<".repeat(200000) + "<p>end</p>");
  // 先頭の < の列は文字として 1 つのブロックになり、後ろの段落は別に取り出す
  assert.equal(blocks.length, 2);
  assert.equal(blocks[0].text, "<".repeat(200000));
  assert.equal(blocks[1].text, "end");
});

test("深く入れ子になった要素でも例外にならない", () => {
  const html = "<div>".repeat(5000) + "deep" + "</div>".repeat(5000);
  const blocks = run(html);
  assert.equal(blocks.length, 1);
  assert.equal(blocks[0].text, "deep");
});
