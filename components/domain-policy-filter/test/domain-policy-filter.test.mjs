import assert from "node:assert/strict";
import test from "node:test";

import { filterByDomainPolicy } from "../domain-policy-filter.mjs";

test("allow未指定なら全件通す", () => {
  const items = ["https://a.test/", "http://b.test/x"];
  const r = filterByDomainPolicy(items);
  assert.deepEqual(r.kept, items);
  assert.deepEqual(r.rejected, []);
});

test("allow に一致するドメインだけ通し、不一致は not_allowed", () => {
  const r = filterByDomainPolicy(
    ["https://example.com/a", "https://other.test/b"],
    { allow: ["example.com"] }
  );
  assert.deepEqual(r.kept, ["https://example.com/a"]);
  assert.deepEqual(r.rejected, [{ item: "https://other.test/b", reason: "not_allowed" }]);
});

test("サブドメインは親ドメインに一致する", () => {
  const r = filterByDomainPolicy(
    ["https://www.example.com/", "https://a.b.example.com/"],
    { allow: ["example.com"] }
  );
  assert.equal(r.kept.length, 2);
});

test("部分文字列の一致は一致とみなさない", () => {
  const r = filterByDomainPolicy(["https://badexample.com/"], { allow: ["example.com"] });
  assert.deepEqual(r.kept, []);
  assert.deepEqual(r.rejected, [{ item: "https://badexample.com/", reason: "not_allowed" }]);
});

test("deny は allow より優先される", () => {
  const r = filterByDomainPolicy(
    ["https://ads.example.com/", "https://example.com/"],
    { allow: ["example.com"], deny: ["ads.example.com"] }
  );
  assert.deepEqual(r.kept, ["https://example.com/"]);
  assert.deepEqual(r.rejected, [{ item: "https://ads.example.com/", reason: "denied" }]);
});

test("deny の親ドメインはそのサブドメインも除外する", () => {
  const r = filterByDomainPolicy(["https://x.spam.test/"], { deny: ["spam.test"] });
  assert.deepEqual(r.rejected, [{ item: "https://x.spam.test/", reason: "denied" }]);
});

test("解析できない URL は invalid_url", () => {
  const r = filterByDomainPolicy(["not a url", "", "https://ok.test/"], {});
  assert.deepEqual(r.kept, ["https://ok.test/"]);
  assert.deepEqual(r.rejected.map((x) => x.reason), ["invalid_url", "invalid_url"]);
});

test("http / https 以外のスキームは invalid_url", () => {
  const r = filterByDomainPolicy(["mailto:a@example.com", "ftp://example.com/"]);
  assert.deepEqual(r.rejected.map((x) => x.reason), ["invalid_url", "invalid_url"]);
});

test("大文字小文字と末尾のドット、先頭の *. は無視する", () => {
  const r = filterByDomainPolicy(
    ["https://WWW.Example.COM./"],
    { allow: ["*.example.com."] }
  );
  assert.deepEqual(r.kept, ["https://WWW.Example.COM./"]);
});

test("IDN は punycode で比較する", () => {
  const r = filterByDomainPolicy(["https://例え.jp/"], { deny: ["例え.jp"] });
  assert.deepEqual(r.kept, []);
  assert.equal(r.rejected[0].reason, "denied");
});

test("{ url } 形式の項目も判定し、元の項目を返す", () => {
  const items = [{ url: "https://a.test/", id: 1 }, { url: "https://b.test/", id: 2 }];
  const r = filterByDomainPolicy(items, { allow: ["a.test"] });
  assert.deepEqual(r.kept, [items[0]]);
  assert.deepEqual(r.rejected, [{ item: items[1], reason: "not_allowed" }]);
});

test("url を持たないオブジェクトは invalid_url", () => {
  const r = filterByDomainPolicy([{ id: 1 }, null, 42]);
  assert.deepEqual(r.rejected.map((x) => x.reason), ["invalid_url", "invalid_url", "invalid_url"]);
});

test("入力順を保ち、件数が合計と一致する", () => {
  const items = [
    "https://c.test/", "https://a.test/", "bad", "https://b.test/", "https://a.test/2"
  ];
  const r = filterByDomainPolicy(items, { allow: ["a.test", "c.test"], deny: ["b.test"] });
  assert.deepEqual(r.kept, ["https://c.test/", "https://a.test/", "https://a.test/2"]);
  assert.equal(r.kept.length + r.rejected.length, items.length);
});

test("入力が配列でなければ TypeError", () => {
  assert.throws(() => filterByDomainPolicy("https://a.test/"), TypeError);
});

test("allow / deny の型が不正なら TypeError", () => {
  assert.throws(() => filterByDomainPolicy([], { allow: "a.test" }), TypeError);
  assert.throws(() => filterByDomainPolicy([], { deny: [1] }), TypeError);
});

test("入力を書き換えない", () => {
  const items = ["https://a.test/"];
  const policy = { allow: ["a.test"], deny: [] };
  filterByDomainPolicy(items, policy);
  assert.deepEqual(items, ["https://a.test/"]);
  assert.deepEqual(policy, { allow: ["a.test"], deny: [] });
});
