import assert from "node:assert/strict";
import test from "node:test";

import { extractJsonLd } from "../jsonld-extractor.mjs";

/*
{
  "責務": "JSON-LD の script 要素を 1 つ含む HTML を作る（テスト用）",
  "処理": "type 属性を application/ld+json にした script で本文を包んだ HTML 文字列を返す",
  "引数": "body: script 本文の文字列",
  "戻り値": "HTML 文字列"
}
*/
function wrap(body) {
  return `<html><script type="application/ld+json">${body}</script></html>`;
}

// 目的: html が文字列でない入力（null・undefined・数値・Buffer）は例外なく ok:false を返すこと
test("html が文字列でなければ ok:false を返す", () => {
  for (const input of [null, undefined, 42, Buffer.from("<script></script>")]) {
    const result = extractJsonLd(input);
    assert.equal(result.ok, false, String(input));
    assert.equal(typeof result.reason, "string");
  }
});

// 目的: options が null・文字列・maxBlockBytes が NaN でも例外にならず、既定の上限で解析すること
test("options が不正でも例外にならず既定値で解析する", () => {
  const html = wrap('{"@type":"Product"}');
  assert.equal(extractJsonLd(html, null).items.length, 1);
  assert.equal(extractJsonLd(html, "abc").items.length, 1);
  assert.equal(extractJsonLd(html, { maxBlockBytes: NaN }).items.length, 1);
});

// 目的: maxBlockBytes が 0 や負数でも、全ブロックが上限超過として errors に記録され、例外にならないこと
test("maxBlockBytes が 0 以下なら全ブロックが errors になる", () => {
  for (const max of [0, -1]) {
    const result = extractJsonLd(wrap('{"@type":"Product"}'), { maxBlockBytes: max });
    assert.equal(result.ok, true);
    assert.equal(result.items.length, 0);
    assert.equal(result.errors.length, 1);
  }
});

// 目的: 既定の 1MB を超える 2MB の本文は解析されず、上限超過の errors になること
test("既定上限を超える巨大ブロックは errors に記録される", () => {
  const big = '{"@type":"Article","text":"' + "x".repeat(2 * 1024 * 1024) + '"}';
  const result = extractJsonLd(wrap(big));
  assert.equal(result.ok, true);
  assert.equal(result.items.length, 0);
  assert.equal(result.errors[0].index, 0);
});

// 目的: @type の配列に文字列以外（数値・null）が混じっても文字列だけを残し、例外にならないこと
test("@type の配列は文字列だけを残す", () => {
  const result = extractJsonLd(wrap('{"@type": ["Product", 1, null, "Offer"]}'));
  assert.deepEqual(result.items[0].type, ["Product", "Offer"]);
});

// 目的: 1,000段の入れ子配列や途中で切れた JSON は例外にならず、errors として記録されること
test("深い入れ子と切れた JSON は errors に記録され例外にならない", () => {
  const deep = "[".repeat(100_000) + "]".repeat(100_000);
  const deepResult = extractJsonLd(wrap(deep), { maxBlockBytes: 1e9 });
  assert.equal(deepResult.ok, true);
  const truncated = extractJsonLd(wrap('{"@type":"Product"'));
  assert.equal(truncated.errors.length, 1);
});

// 目的: __proto__ の鍵を持つ JSON-LD で Object.prototype が汚染されないこと
test("__proto__ の鍵を持つ JSON-LD で Object.prototype を汚染しない", () => {
  extractJsonLd(wrap('{"__proto__":{"polluted":"yes"},"@type":"Product"}'));
  assert.equal({}.polluted, undefined);
});

// 目的: data-type など type で終わる別属性の値を JSON-LD と誤認しないこと（属性名の境界）
test("data-type 属性の application/ld+json を JSON-LD と誤認しない", () => {
  const html = '<script data-type="application/ld+json">{"@type":"Product"}</script>';
  const result = extractJsonLd(html);
  assert.equal(result.items.length, 0);
});
