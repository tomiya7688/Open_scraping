import { test } from "node:test";
import assert from "node:assert/strict";
import { buildSiteSearchUrl } from "../site-search-url-builder.mjs";

// 基本の入力を作る補助関数
const base = (overrides = {}) => ({
  baseUrl: "https://example.com/search",
  queryParam: "q",
  query: "cats",
  ...overrides,
});

test("通常の組立てで検索語をクエリに入れる", () => {
  assert.deepEqual(buildSiteSearchUrl(base()), {
    ok: true,
    url: "https://example.com/search?q=cats",
  });
});

test("検索語を URLSearchParams でエンコードする", () => {
  const result = buildSiteSearchUrl(base({ query: "a&b=c d" }));
  assert.equal(result.ok, true);
  const parsed = new URL(result.url);
  assert.equal(parsed.searchParams.get("q"), "a&b=c d");
  assert.equal(parsed.search, "?q=a%26b%3Dc+d");
});

test("前後の空白を除いた検索語を使う", () => {
  const result = buildSiteSearchUrl(base({ query: "  猫  " }));
  assert.equal(result.ok, true);
  assert.equal(new URL(result.url).searchParams.get("q"), "猫");
});

test("page が 2 以上なら既定の page パラメータを付ける", () => {
  const result = buildSiteSearchUrl(base({ page: 3 }));
  assert.equal(result.ok, true);
  assert.equal(new URL(result.url).searchParams.get("page"), "3");
});

test("page が 1 の時は pageParam を付けない", () => {
  const result = buildSiteSearchUrl(base({ page: 1, pageParam: "p" }));
  assert.equal(result.ok, true);
  assert.equal(new URL(result.url).searchParams.has("p"), false);
});

test("extraParams を検索語とともに追加する", () => {
  const result = buildSiteSearchUrl(base({ extraParams: { sort: "new", lang: "ja" } }));
  assert.equal(result.ok, true);
  const parsed = new URL(result.url);
  assert.equal(parsed.searchParams.get("sort"), "new");
  assert.equal(parsed.searchParams.get("lang"), "ja");
  assert.equal(parsed.searchParams.get("q"), "cats");
});

test("baseUrl の既存クエリを保持する", () => {
  const result = buildSiteSearchUrl(
    base({ baseUrl: "https://example.com/search?site=blog", page: 2 }),
  );
  assert.equal(result.ok, true);
  const parsed = new URL(result.url);
  assert.equal(parsed.searchParams.get("site"), "blog");
  assert.equal(parsed.searchParams.get("q"), "cats");
  assert.equal(parsed.searchParams.get("page"), "2");
});

test("http の baseUrl を受け付ける", () => {
  const result = buildSiteSearchUrl(base({ baseUrl: "http://example.com/s" }));
  assert.deepEqual(result, { ok: true, url: "http://example.com/s?q=cats" });
});

test("javascript: や file: や data: は unsafe_scheme", () => {
  for (const baseUrl of ["javascript:alert(1)", "file:///etc/passwd", "data:text/html,hi"]) {
    assert.deepEqual(buildSiteSearchUrl(base({ baseUrl })), { ok: false, reason: "unsafe_scheme" });
  }
});

test("認証情報を含む baseUrl は invalid_input", () => {
  assert.deepEqual(
    buildSiteSearchUrl(base({ baseUrl: "https://user:pass@example.com/search" })),
    { ok: false, reason: "invalid_input" },
  );
});

test("queryParam の形式が不正なら invalid_input", () => {
  assert.deepEqual(buildSiteSearchUrl(base({ queryParam: "q value" })), {
    ok: false,
    reason: "invalid_input",
  });
});

test("空の検索語は empty_query", () => {
  assert.deepEqual(buildSiteSearchUrl(base({ query: "   " })), {
    ok: false,
    reason: "empty_query",
  });
});

test("extraParams が queryParam と同名なら reserved_param", () => {
  assert.deepEqual(buildSiteSearchUrl(base({ extraParams: { q: "x" } })), {
    ok: false,
    reason: "reserved_param",
  });
});

test("extraParams が pageParam と同名なら reserved_param", () => {
  assert.deepEqual(buildSiteSearchUrl(base({ extraParams: { page: "5" } })), {
    ok: false,
    reason: "reserved_param",
  });
});
