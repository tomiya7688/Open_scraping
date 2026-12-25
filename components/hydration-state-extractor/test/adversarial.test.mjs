import assert from "node:assert/strict";
import test from "node:test";

import { extractHydrationStates } from "../hydration-state-extractor.mjs";

// 目的: html が文字列でない入力（null・undefined・数値・Buffer）は例外なく ok:false を返すこと
test("html が文字列でなければ ok:false を返す", () => {
  for (const input of [null, undefined, 42, Buffer.from("<script></script>")]) {
    const result = extractHydrationStates(input);
    assert.equal(result.ok, false, String(input));
    assert.equal(typeof result.reason, "string");
  }
});

// 目的: 空文字列と script を含まない 10万文字の HTML では、状態が 0 件で ok:true になること
test("空文字列と script の無い巨大 HTML は状態 0 件で成功する", () => {
  assert.deepEqual(extractHydrationStates(""), { ok: true, states: [], errors: [] });
  const result = extractHydrationStates("<p>" + "x".repeat(100_000) + "</p>");
  assert.equal(result.ok, true);
  assert.equal(result.states.length, 0);
});

// 目的: 括弧が閉じない・対応しない window 代入は、例外にならず errors に記録されること
test("閉じない括弧の window 代入は errors に記録される", () => {
  const unclosed = extractHydrationStates('<script>window.__INITIAL_STATE__ = {"a":[1,2}</script>');
  assert.equal(unclosed.ok, true);
  assert.equal(unclosed.states.length, 0);
  assert.equal(unclosed.errors.length, 1);
  const mismatched = extractHydrationStates('<script>window.__NUXT__ = {"a":[1}</script>');
  assert.equal(mismatched.errors[0].locator, "__NUXT__");
});

// 目的: 文字列リテラルの中の括弧や、エスケープされた引用符を正しく読み飛ばすこと
test("文字列の中の括弧とエスケープを正しく扱う", () => {
  const result = extractHydrationStates('<script>window.__NUXT__ = {"s":"}}]","q":"a\\"}"};</script>');
  assert.equal(result.errors.length, 0);
  assert.deepEqual(result.states[0].value, { s: "}}]", q: 'a"}' });
});

// 目的: 10万段の入れ子を含んでも例外にならず、ok:true で失敗が errors に記録されること
test("深い入れ子の window 代入は例外にならない", () => {
  const deep = "[".repeat(100_000) + "]".repeat(100_000);
  const result = extractHydrationStates(`<script>window.__INITIAL_STATE__ = ${deep}</script>`);
  assert.equal(result.ok, true);
  assert.equal(result.states.length + result.errors.length, 1);
});

// 目的: data-id="__NEXT_DATA__" のような別属性を id と誤認しないこと（属性名の境界）
test("data-id 属性を id と誤認しない", () => {
  const result = extractHydrationStates('<script type="application/json" data-id="__NEXT_DATA__">{"x":1}</script>');
  assert.equal(result.states[0].source_kind, "application_json");
  assert.equal(result.states[0].locator, "script[0]");
});

// 目的: 壊れた JSON と __proto__ の鍵は errors に記録され、Object.prototype を汚染しないこと
test("壊れた JSON と __proto__ の鍵を安全に扱う", () => {
  const broken = extractHydrationStates('<script type="application/json">{bad</script>');
  assert.equal(broken.errors[0].source_kind, "application_json");
  assert.equal(broken.errors[0].locator, "script[0]");
  extractHydrationStates('<script type="application/json">{"__proto__":{"polluted":"yes"}}</script>');
  assert.equal({}.polluted, undefined);
});

// 目的: 同じ変数への代入が複数あれば、それぞれを独立した状態として取り出すこと
test("同じ window 変数への複数代入を全て取り出す", () => {
  const result = extractHydrationStates('<script>window.__INITIAL_STATE__ = {"x":1};window.__INITIAL_STATE__ = {"y":2};</script>');
  assert.equal(result.states.length, 2);
  assert.deepEqual(result.states.map((s) => s.value), [{ x: 1 }, { y: 2 }]);
});
