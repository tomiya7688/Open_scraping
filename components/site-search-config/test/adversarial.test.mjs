import assert from "node:assert/strict";
import test from "node:test";

import { buildSearchUrl, normalizeSiteConfigs } from "../site-search-config.mjs";

// 目的: entries が配列でない時に index -1 の entries_not_array を返すこと
test("entries が配列でなければ index -1 のエラーを返す", () => {
  for (const entries of [null, undefined, "abc", { 0: {} }, 1]) {
    const r = normalizeSiteConfigs(entries);
    assert.equal(r.ok, false, String(entries));
    assert.deepEqual(r.errors, [{ index: -1, reason: "entries_not_array" }], String(entries));
  }
});

// 目的: 要素が null・配列・文字列の時に entry_not_object を、その index で返すこと
test("要素がオブジェクトでなければ index 付きで entry_not_object を返す", () => {
  const r = normalizeSiteConfigs([null, [], "x"]);
  assert.equal(r.ok, false);
  assert.deepEqual(r.errors.map((e) => e.index), [0, 1, 2]);
  assert.ok(r.errors.every((e) => e.reason === "entry_not_object"));
});

// 目的: baseUrl が http・https 以外（javascript:・file:・壊れたURL）の時に拒否すること
test("baseUrl が http・https 以外なら invalid_base_url を返す", () => {
  for (const baseUrl of ["javascript:alert(1)", "file:///etc/passwd", "http://", "", null, 42]) {
    const r = normalizeSiteConfigs([{ id: "a", baseUrl, searchPath: "/s?q={q}" }]);
    assert.equal(r.ok, false, String(baseUrl));
    assert.equal(r.errors[0].reason, "invalid_base_url", String(baseUrl));
  }
});

// 目的: searchPath が絶対URL・プロトコル相対・{q} 無し・型違いの時にそれぞれ拒否すること
test("searchPath の不正な形を拒否する", () => {
  const base = { id: "a", baseUrl: "https://example.com" };
  assert.equal(normalizeSiteConfigs([{ ...base, searchPath: "//evil.example/{q}" }]).errors[0].reason, "invalid_search_path");
  assert.equal(normalizeSiteConfigs([{ ...base, searchPath: "https://evil.example/{q}" }]).errors[0].reason, "invalid_search_path");
  assert.equal(normalizeSiteConfigs([{ ...base, searchPath: "/s?q=" }]).errors[0].reason, "missing_query_placeholder");
  assert.equal(normalizeSiteConfigs([{ ...base, searchPath: 5 }]).errors[0].reason, "invalid_search_path");
});

// 目的: id に __proto__ や空白を含む時、enabled が文字列の時にそれぞれ拒否すること
test("id と enabled の型違いや不正な形を拒否する", () => {
  const ok = { baseUrl: "https://example.com", searchPath: "/s?q={q}" };
  assert.equal(normalizeSiteConfigs([{ ...ok, id: "__proto__" }]).errors[0].reason, "invalid_id");
  assert.equal(normalizeSiteConfigs([{ ...ok, id: "a b" }]).errors[0].reason, "invalid_id");
  assert.equal(normalizeSiteConfigs([{ ...ok, id: "a", enabled: "yes" }]).errors[0].reason, "invalid_enabled");
});

// 目的: 非文字列のクエリ（null・数値・undefined）で TypeError を投げ、それ以外の型は例外を投げないこと
test("buildSearchUrl は非文字列のクエリで TypeError を投げる", () => {
  const config = { baseUrl: "https://example.com", searchPath: "/s?q={q}" };
  for (const query of [null, undefined, 42, ["a"]]) {
    assert.throws(() => buildSearchUrl(config, query), TypeError);
  }
});

// 目的: 10万文字の検索語でも例外にならず、同じ origin の絶対URLを返すこと
test("10万文字の検索語でも同じ origin の URL を返す", () => {
  const config = { baseUrl: "https://example.com", searchPath: "/s?q={q}" };
  const href = buildSearchUrl(config, "あ".repeat(100_000));
  assert.equal(typeof href, "string");
  assert.ok(href.startsWith("https://example.com/s?q="));
});

// 目的: 検索語の {q} と記号（/・?・#・%・改行）が URL の構造を壊さず、エンコードされること
test("検索語の記号はエンコードされ URL の構造を壊さない", () => {
  const config = { baseUrl: "https://example.com", searchPath: "/s?q={q}&x={q}" };
  const href = buildSearchUrl(config, "a/b?c#d%e\n\u0000");
  const url = new URL(href);
  assert.equal(url.origin, "https://example.com");
  assert.equal(url.hash, "");
  assert.ok(!href.includes("\n") && !href.includes("\u0000"));
});
