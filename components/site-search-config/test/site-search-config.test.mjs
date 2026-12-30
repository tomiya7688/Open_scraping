import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizeSiteConfigs, buildSearchUrl } from "../site-search-config.mjs";

const valid = {
  id: "docs-site",
  baseUrl: "https://example.com",
  searchPath: "/search?q={q}",
};

test("正常な設定を正規化し、enabled の既定値 true を補う", () => {
  const r = normalizeSiteConfigs([valid]);
  assert.equal(r.ok, true);
  assert.deepEqual(r.configs, [{ ...valid, enabled: true }]);
});

test("enabled に false を指定すればそのまま残る", () => {
  const r = normalizeSiteConfigs([{ ...valid, enabled: false }]);
  assert.equal(r.ok, true);
  assert.equal(r.configs[0].enabled, false);
});

test("空配列は成功として空の configs を返す", () => {
  assert.deepEqual(normalizeSiteConfigs([]), { ok: true, configs: [] });
});

test("配列でない入力は entries_not_array で拒否する", () => {
  assert.deepEqual(normalizeSiteConfigs(null), {
    ok: false,
    errors: [{ index: -1, reason: "entries_not_array" }],
  });
});

test("オブジェクトでない項目は拒否する", () => {
  const r = normalizeSiteConfigs([null, "x", [valid]]);
  assert.equal(r.ok, false);
  assert.deepEqual(r.errors.map((e) => e.reason), [
    "entry_not_object",
    "entry_not_object",
    "entry_not_object",
  ]);
});

test("baseUrl は http/https 以外を拒否する", () => {
  for (const baseUrl of ["ftp://example.com", "javascript:alert(1)", "example.com", "", 1]) {
    const r = normalizeSiteConfigs([{ ...valid, baseUrl }]);
    assert.equal(r.ok, false, `baseUrl=${String(baseUrl)}`);
    assert.deepEqual(r.errors, [{ index: 0, reason: "invalid_base_url" }]);
  }
});

test("baseUrl に http を使うのは許可する", () => {
  assert.equal(normalizeSiteConfigs([{ ...valid, baseUrl: "http://example.com" }]).ok, true);
});

test("id は英数字とハイフンのみ許可する", () => {
  for (const id of ["a b", "a_b", "日本語", "", "a/b", 3]) {
    const r = normalizeSiteConfigs([{ ...valid, id }]);
    assert.deepEqual(r.errors, [{ index: 0, reason: "invalid_id" }], `id=${String(id)}`);
  }
  assert.equal(normalizeSiteConfigs([{ ...valid, id: "Abc-123" }]).ok, true);
});

test("searchPath に {q} が無ければ拒否する", () => {
  const r = normalizeSiteConfigs([{ ...valid, searchPath: "/search" }]);
  assert.deepEqual(r.errors, [{ index: 0, reason: "missing_query_placeholder" }]);
});

test("searchPath が絶対URLや // 始まりなら拒否する", () => {
  for (const searchPath of ["https://evil.example/?q={q}", "//evil.example/?q={q}", 5]) {
    const r = normalizeSiteConfigs([{ ...valid, searchPath }]);
    assert.deepEqual(r.errors, [{ index: 0, reason: "invalid_search_path" }], `sp=${String(searchPath)}`);
  }
});

test("enabled が真偽値でなければ拒否する", () => {
  const r = normalizeSiteConfigs([{ ...valid, enabled: "yes" }]);
  assert.deepEqual(r.errors, [{ index: 0, reason: "invalid_enabled" }]);
});

test("id 重複は後から現れた方を duplicate_id として拒否する", () => {
  const r = normalizeSiteConfigs([valid, { ...valid, baseUrl: "https://b.example" }]);
  assert.equal(r.ok, false);
  assert.deepEqual(r.errors, [{ index: 1, reason: "duplicate_id" }]);
});

test("複数の違反は index 付きでまとめて返す", () => {
  const r = normalizeSiteConfigs([valid, { id: "x y", baseUrl: "https://a", searchPath: "/s?q={q}" }, null]);
  assert.deepEqual(r.errors, [
    { index: 1, reason: "invalid_id" },
    { index: 2, reason: "entry_not_object" },
  ]);
});

test("buildSearchUrl はクエリを encodeURIComponent する", () => {
  const config = normalizeSiteConfigs([valid]).configs[0];
  const url = buildSearchUrl(config, "a b&c/日本");
  assert.equal(url, `https://example.com/search?q=${encodeURIComponent("a b&c/日本")}`);
});

test("buildSearchUrl は {q} が複数あっても全て置換する", () => {
  const config = { baseUrl: "https://example.com/base/", searchPath: "/s/{q}?x={q}" };
  assert.equal(buildSearchUrl(config, "k"), "https://example.com/s/k?x=k");
});

test("buildSearchUrl は文字列以外のクエリで TypeError を投げる", () => {
  const config = normalizeSiteConfigs([valid]).configs[0];
  assert.throws(() => buildSearchUrl(config, 1), TypeError);
});
