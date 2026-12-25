import assert from "node:assert/strict";
import test from "node:test";

import { parseSearchResults } from "../search-result-parser.mjs";

// 目的: 未知のエンジン名（プロトタイプ由来の名前や型違いを含む）を UNKNOWN_ENGINE で拒否すること
test("未知のエンジン名は UNKNOWN_ENGINE で拒否される", () => {
  for (const engine of [null, undefined, 42, "yahoo2", "__proto__", "constructor", "BING"]) {
    const r = parseSearchResults(engine, "<html></html>");
    assert.equal(r.ok, false, String(engine));
    assert.equal(r.reason, "UNKNOWN_ENGINE", String(engine));
  }
});

// 目的: html が文字列でない時は INVALID_HTML を返し、例外を投げないこと
test("html が文字列でなければ INVALID_HTML を返す", () => {
  for (const html of [null, undefined, 123, ["<div>"], { length: 1 }]) {
    const r = parseSearchResults("bing", html);
    assert.equal(r.ok, false, String(typeof html));
    assert.equal(r.reason, "INVALID_HTML", String(typeof html));
  }
});

// 目的: 空文字の html で 0 件の結果と仕様変更の警告を返すこと
test("空の html は 0 件と警告を返す", () => {
  const r = parseSearchResults("google", "");
  assert.equal(r.ok, true);
  assert.deepEqual(r.results, []);
  assert.equal(r.warnings.length, 1);
});

// 目的: 1MB の閉じていない結果ブロックでも例外を投げず、結果を返すこと
test("閉じていない結果ブロックの大量入力で例外にならない", () => {
  const html = '<div class="result">'.repeat(50_000);
  const r = parseSearchResults("duckduckgo", html);
  assert.equal(typeof r.ok, "boolean");
  assert.ok(Array.isArray(r.warnings));
});

// 目的: href が扱えない URL（javascript:・data:・空）の結果は除外され、残りは rank が 1 から連番になること
test("扱えない href の結果は除外され rank は連番になる", () => {
  const html = [
    '<li class="b_algo"><h2><a href="javascript:alert(1)">x</a></h2></li>',
    '<li class="b_algo"><h2><a href="data:text/html,hi">y</a></h2></li>',
    '<li class="b_algo"><h2><a href="">z</a></h2></li>',
  ].join("\n");
  const r = parseSearchResults("bing", html);
  assert.equal(r.ok, true);
  for (const [i, item] of r.results.entries()) {
    assert.equal(item.rank, i + 1);
    assert.ok(/^https?:\/\//.test(item.url), item.url);
  }
});

// 目的: 属性値や未閉じタグに > や引用符の乱れを含む HTML でも例外を投げないこと
test("壊れた属性・未閉じタグを含む HTML で例外にならない", () => {
  const html = '<div class="result" data-x="a>b"><a href="https://example.com/">\u0000<<<>>>"\'</div';
  const r = parseSearchResults("yahoo", html);
  assert.equal(typeof r.ok, "boolean");
});

// 目的: 1 件に数万文字の title・snippet を含んでも例外にならず、ok が真であること
test("巨大な title と snippet を含む結果でも ok を返す", () => {
  const big = "t".repeat(200_000);
  const html = `<div class="algo"><h3><a href="https://example.com/a">${big}</a></h3><div>${big}</div></div>`;
  const r = parseSearchResults("yahoo", html);
  assert.equal(r.ok, true);
  assert.ok(Array.isArray(r.results));
});
