import assert from "node:assert/strict";
import test from "node:test";

import { filterByDomainPolicy } from "../domain-policy-filter.mjs";

// 目的: items が配列でない場合や policy が null の場合に、仕様どおり TypeError を投げること
test("items が配列でない・policy が null なら TypeError になる", () => {
  for (const items of [null, "https://example.com", {}, undefined]) {
    assert.throws(() => filterByDomainPolicy(items, {}), TypeError);
  }
  assert.throws(() => filterByDomainPolicy([], null), TypeError);
});

// 目的: 10万件の URL を例外なく処理し、許可ドメインのものだけ残すこと
test("10万件の URL を例外なく処理する", () => {
  const items = Array.from({ length: 100_000 }, (_, i) => `https://a${i % 2}.example.com/x`);
  const result = filterByDomainPolicy(items, { allow: ["example.com"] });
  assert.equal(result.kept.length, 100_000);
  assert.equal(result.rejected.length, 0);
});

// 目的: null・数値・空オブジェクト・非 http スキーマ・壊れた URL の項目が invalid_url になり、例外を投げないこと
test("非 URL の候補は例外なく invalid_url になる", () => {
  const items = [null, 42, { url: 123 }, {}, "ftp://example.com/a", "javascript:alert(1)", "http://[::1", "a".repeat(100_000)];
  const result = filterByDomainPolicy(items, { allow: ["example.com"] });
  assert.equal(result.kept.length, 0);
  assert.equal(result.rejected.length, items.length);
  assert.ok(result.rejected.every((r) => r.reason === "invalid_url"));
});

// 目的: 部分文字列の一致（badexample.com）や偽のサブドメイン（example.com.evil.net）を許可しないこと
test("部分一致や偽のサブドメインは許可されない", () => {
  const result = filterByDomainPolicy(
    ["https://badexample.com/", "https://example.com.evil.net/"],
    { allow: ["example.com"] },
  );
  assert.deepEqual(result.rejected.map((r) => r.reason), ["not_allowed", "not_allowed"]);
});

// 目的: ドメイン指定の大文字・末尾ドット・先頭の *. を正規化して一致させること
test("ドメイン指定の大文字・末尾ドット・ワイルドカードを正規化する", () => {
  const result = filterByDomainPolicy(["https://EXAMPLE.com./a"], { allow: ["*.Example.COM."] });
  assert.equal(result.kept.length, 1);
});

// 目的: 空文字や空白だけの許可ドメインは無視され、許可リストが空扱いになること
test("空文字の許可ドメインは無視され全件が通る", () => {
  const result = filterByDomainPolicy(["https://x.test/"], { allow: ["", "   "] });
  assert.equal(result.kept.length, 1);
});

// 目的: 文字列以外の要素を許可・除外リストに入れた場合は TypeError になり、それ以外で落ちないこと
test("ドメイン指定に非文字列があれば TypeError になる", () => {
  assert.throws(() => filterByDomainPolicy(["https://x.test/"], { deny: [null] }), TypeError);
  assert.throws(() => filterByDomainPolicy(["https://x.test/"], { allow: [1] }), TypeError);
});

// 目的: IDN（日本語ドメイン）を含む除外指定が、punycode 表記の URL と一致して denied になること
test("IDN の除外指定が URL と一致する", () => {
  const result = filterByDomainPolicy(["https://例え.jp/a"], { deny: ["例え.jp"] });
  assert.deepEqual(result.rejected.map((r) => r.reason), ["denied"]);
});
