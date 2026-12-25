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

// 目的: JavaScript として実行されてしまう形（関数呼び出し・式・算術）の右辺は states に入らないこと
test("JS として実行される形の右辺は取り出さない", () => {
  const cases = [
    "window.__INITIAL_STATE__ = (function () { return { a: 1 }; })();",
    "window.__INITIAL_STATE__ = { a: 1 + 1 };",
    "window.__INITIAL_STATE__ = { \"a\": (() => { throw new Error('x'); })() };",
    "window.__NUXT__ = fetch('/api').then(r => r.json());"
  ];
  for (const body of cases) {
    const result = extractHydrationStates("<script>" + body + "</script>");
    assert.equal(result.ok, true, body);
    assert.deepEqual(result.states, [], body);
  }
});

// 目的: 本文が上限を超えた取り出し対象の script は ok:false（BODY_TOO_LARGE）になり、例外にならないこと
test("2 MiB を超える JSON 本文は BODY_TOO_LARGE の ok:false になる", () => {
  const big = "\"" + "a".repeat(2 * 1024 * 1024) + "\"";
  const result = extractHydrationStates('<script type="application/json" id="big">' + big + "</script>");
  assert.equal(result.ok, false);
  assert.equal(result.code, "BODY_TOO_LARGE");
  assert.equal(typeof result.reason, "string");
});

// 目的: 取り出し対象でない巨大な JavaScript は上限の判定に掛からないこと
test("取り出し対象でない巨大な script は ok:false にしない", () => {
  const result = extractHydrationStates("<script>" + "var x = 1;".repeat(300_000) + "</script>");
  assert.deepEqual(result, { ok: true, states: [], errors: [] });
});

// 目的: maxBodyBytes に null・負数・小数・文字列を渡した時は既定の 2 MiB として扱うこと
test("maxBodyBytes の不正値は既定の 2 MiB として扱う", () => {
  const small = '<script type="application/json" id="s">{"a":1}</script>';
  const big = '<script type="application/json" id="b">"' + "a".repeat(2 * 1024 * 1024) + '"</script>';
  for (const bad of [null, undefined, -1, 0, 1.5, "10", NaN]) {
    const ok = extractHydrationStates(small, bad);
    assert.equal(ok.ok, true, String(bad));
    assert.equal(ok.states.length, 1, String(bad));
    assert.equal(extractHydrationStates(big, bad).code, "BODY_TOO_LARGE", String(bad));
  }
});

// 目的: 明示した maxBodyBytes で上限を変えられ、上限ちょうどの本文は通すこと
test("明示した maxBodyBytes の境界で判定する", () => {
  const body = '{"a":1}';
  const html = '<script type="application/json" id="x">' + body + "</script>";
  const size = Buffer.byteLength(body, "utf8");
  assert.equal(extractHydrationStates(html, size).ok, true);
  const over = extractHydrationStates(html, size - 1);
  assert.equal(over.ok, false);
  assert.equal(over.code, "BODY_TOO_LARGE");
});

// 目的: 壊れた入力の組み合わせでも例外を投げず、結果オブジェクトを返すこと
test("どんな入力でも例外を投げない", () => {
  const htmls = ["<script", "</script>", "<script>window.__NUXT__ = [", "<script type=application/json id=x>{}</script>", "\u0000<script>\uFFFF</script>"];
  for (const html of htmls) {
    for (const max of [undefined, null, 0, 1]) {
      assert.doesNotThrow(() => extractHydrationStates(html, max), html);
    }
  }
});
