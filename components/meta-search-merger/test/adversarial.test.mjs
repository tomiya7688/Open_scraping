import assert from "node:assert/strict";
import test from "node:test";

import { mergeSearchResults } from "../meta-search-merger.mjs";

/*
{
  "責務": "検索結果の項目を 1 件作る（テスト用の基準値）",
  "処理": "rank・title・url・snippet を持つ項目を返す。上書き項目を引数で受け取り、マージする",
  "引数": "overrides: 上書きするフィールド（省略可）",
  "戻り値": "検索結果項目のオブジェクト"
}
*/
function makeItem(overrides = {}) {
  return { rank: 1, title: "t", url: "https://example.com/a", snippet: "s", ...overrides };
}

// 目的: lists が配列でない入力（null・undefined・オブジェクト・文字列）は lists_not_array を返すこと
test("lists が配列でなければ lists_not_array を返す", () => {
  for (const input of [null, undefined, {}, "lists"]) {
    assert.deepEqual(mergeSearchResults(input), { ok: false, reason: "lists_not_array" }, String(input));
  }
});

// 目的: リストの要素が配列でない時（null・オブジェクト・文字列）は list_not_array を返すこと
test("要素が配列でなければ list_not_array を返す", () => {
  for (const element of [null, {}, "x"]) {
    assert.deepEqual(mergeSearchResults([[makeItem()], element]), { ok: false, reason: "list_not_array" });
  }
});

// 目的: k が 0・負数・NaN・Infinity・文字列・null の時は invalid_k を返すこと
test("k が正の有限数でなければ invalid_k を返す", () => {
  for (const k of [0, -1, NaN, Infinity, "60", null]) {
    assert.deepEqual(mergeSearchResults([[makeItem()]], { k }), { ok: false, reason: "invalid_k" }, String(k));
  }
});

// 目的: 空の lists と空のリストでは空の merged が返り、10万件の 1 リストも件数が一致すること
test("空の入力と10万件の入力を扱える", () => {
  assert.deepEqual(mergeSearchResults([]), { ok: true, merged: [], skipped: 0 });
  const big = Array.from({ length: 100_000 }, (_, i) => makeItem({ url: `https://e.com/${i}`, rank: i + 1 }));
  const result = mergeSearchResults([big]);
  assert.equal(result.ok, true);
  assert.equal(result.merged.length, 100_000);
});

// 目的: url が非文字列・解析不能・http/https 以外の項目は読み飛ばされ、skipped に数えられること
test("扱えない項目は読み飛ばして skipped に数える", () => {
  const list = [
    null,
    7,
    makeItem({ url: 12 }),
    makeItem({ url: "not a url" }),
    makeItem({ url: "javascript:alert(1)" }),
    makeItem({ url: "https://ok.example/" }),
  ];
  const result = mergeSearchResults([list]);
  assert.equal(result.skipped, 5);
  assert.equal(result.merged.length, 1);
});

// 目的: 同じリスト内で同じ URL（http と https、末尾スラッシュ違い）が並ぶと、最良の順位 1 回だけ加点されること
test("同じリスト内の同一 URL は最良の順位だけを使う", () => {
  const list = [
    makeItem({ url: "https://e.com/a/", rank: 5 }),
    makeItem({ url: "http://e.com/a", rank: 1 }),
  ];
  const result = mergeSearchResults([list]);
  assert.equal(result.merged.length, 1);
  assert.ok(Math.abs(result.merged[0].score - 1 / 61) < 1e-12);
  assert.deepEqual(result.merged[0].sources, [0]);
});

// 目的: 100,000 個の末尾スラッシュを含む URL でも、現実的な時間で正規化されること
test("長い末尾スラッシュを含む URL の正規化が遅くならない", () => {
  const url = "https://e.com/a" + "/".repeat(20_000) + "b";
  const started = Date.now();
  const result = mergeSearchResults([[makeItem({ url })]]);
  assert.equal(result.ok, true);
  assert.ok(Date.now() - started < 2000, "正規化に 2 秒以上かかった");
});

// 目的: 循環参照と __proto__ の鍵を持つ項目でも例外にならず、Object.prototype が汚染されないこと
test("循環参照と __proto__ の鍵を持つ項目を安全に扱う", () => {
  const circular = makeItem({ url: "https://c.example/" });
  circular.self = circular;
  assert.equal(mergeSearchResults([[circular]]).ok, true);
  const payload = JSON.parse('{"rank":1,"url":"https://p.example/","__proto__":{"polluted":"yes"}}');
  mergeSearchResults([[payload]]);
  assert.equal({}.polluted, undefined);
});
