import assert from "node:assert/strict";
import test from "node:test";

import { buildSiteSearchUrl } from "../site-search-url-builder.mjs";

/*
{
  "責務": "テスト用の有効な検索設定を作る",
  "処理": "baseUrl、queryParam、query を持つ入力を返す",
  "引数": "なし",
  "戻り値": "buildSiteSearchUrl に渡せる入力オブジェクト"
}
*/
function validInput() {
  return { baseUrl: "https://example.com/search", queryParam: "q", query: "abc" };
}

// 目的: 入力自体が非オブジェクト（null・未定義・数値・文字列）の時、invalid_input で失敗すること
test("非オブジェクトの入力は invalid_input になる", () => {
  for (const input of [null, undefined, 42, "text"]) {
    assert.deepEqual(buildSiteSearchUrl(input), { ok: false, reason: "invalid_input" }, String(input));
  }
});

// 目的: baseUrl・query が文字列でない（null・未定義・数値・配列・オブジェクト）時、invalid_input で失敗すること
test("baseUrl と query が文字列でなければ invalid_input になる", () => {
  for (const value of [null, undefined, 123, ["https://example.com"], {}]) {
    assert.equal(buildSiteSearchUrl({ ...validInput(), baseUrl: value }).reason, "invalid_input", `baseUrl=${String(value)}`);
    assert.equal(buildSiteSearchUrl({ ...validInput(), query: value }).reason, "invalid_input", `query=${String(value)}`);
  }
});

// 目的: extraParams が配列・null・文字列などのオブジェクト以外、または値が文字列でない時、invalid_input になること
test("extraParams の形や値が不正なら invalid_input になる", () => {
  for (const extraParams of [null, "x", ["a"]]) {
    assert.equal(buildSiteSearchUrl({ ...validInput(), extraParams }).reason, "invalid_input", `extraParams=${String(extraParams)}`);
  }
  for (const value of [1, null, {}]) {
    assert.equal(buildSiteSearchUrl({ ...validInput(), extraParams: { a: value } }).reason, "invalid_input", `value=${String(value)}`);
  }
});

// 目的: 10万文字の query と baseUrl で例外が出ず、結果が ok か理由付きの失敗のいずれかで返ること
test("10万文字の query と baseUrl でも例外なく結果を返す", () => {
  const longQuery = buildSiteSearchUrl({ ...validInput(), query: "a".repeat(100_000) });
  assert.equal(longQuery.ok, true);
  const longBase = buildSiteSearchUrl({
    ...validInput(),
    baseUrl: `https://example.com/${"b".repeat(100_000)}`,
  });
  assert.equal(typeof longBase.ok, "boolean");
});

// 目的: 循環参照を持つ extraParams（自分自身を値に含む）が、値の型検査で invalid_input になること
test("循環参照を含む入力は invalid_input になる", () => {
  const input = validInput();
  input.extraParams = input;
  assert.deepEqual(buildSiteSearchUrl(input), { ok: false, reason: "invalid_input" });
});

// 目的: JSON 由来の __proto__ という鍵が page を書き換えず、extraParams としては通常の鍵として扱われること
test("__proto__ の鍵は page を書き換えず、汚染も起きない", () => {
  const input = JSON.parse(
    '{"baseUrl":"https://example.com/","queryParam":"q","query":"a","__proto__":{"page":3}}',
  );
  const result = buildSiteSearchUrl(input);
  assert.equal(result.ok, true);
  assert.ok(!result.url.includes("page="), result.url);
  assert.equal({}.page, undefined);

  const extra = JSON.parse(
    '{"baseUrl":"https://example.com/","queryParam":"q","query":"a","extraParams":{"__proto__":"x"}}',
  );
  const extraResult = buildSiteSearchUrl(extra);
  assert.equal(extraResult.ok, true);
  assert.ok(extraResult.url.includes("__proto__=x"), extraResult.url);
});

// 目的: 空の入力（空文字・空白だけの query、空の baseUrl、空のパラメータ名）が、それぞれ正しい理由で失敗すること
test("空の入力は empty_query か invalid_input で失敗する", () => {
  assert.deepEqual(buildSiteSearchUrl({ ...validInput(), query: "" }), { ok: false, reason: "empty_query" });
  assert.deepEqual(buildSiteSearchUrl({ ...validInput(), query: "   " }), { ok: false, reason: "empty_query" });
  assert.deepEqual(buildSiteSearchUrl({ ...validInput(), baseUrl: "" }), { ok: false, reason: "invalid_input" });
  assert.deepEqual(buildSiteSearchUrl({ ...validInput(), queryParam: "" }), { ok: false, reason: "invalid_input" });
  assert.deepEqual(buildSiteSearchUrl({}), { ok: false, reason: "invalid_input" });
});
