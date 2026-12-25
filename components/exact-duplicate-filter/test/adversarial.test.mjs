import assert from "node:assert/strict";
import test from "node:test";

import { detectExactDuplicates } from "../exact-duplicate.mjs";

/*
{
  "責務": "循環参照を持つオブジェクトを作る（自分自身を指す）",
  "処理": "空オブジェクトを作り、その self に自分自身を入れる",
  "引数": "なし",
  "戻り値": "循環参照を持つオブジェクト"
}
*/
function makeCircular() {
  const obj = {};
  obj.self = obj;
  return obj;
}

// 目的: items が配列でない場合に items_not_array を返し、例外を投げないこと
test("items が配列でなければ items_not_array を返す", () => {
  for (const items of [null, undefined, "abc", {}]) {
    const r = detectExactDuplicates(items);
    assert.deepEqual(r.rejected, [{ index: -1, id: null, reason: "items_not_array" }]);
    assert.deepEqual(r.kept, []);
  }
});

// 目的: null・数値・文字列の項目を item_not_object として飛ばし、残りの項目を処理すること
test("非オブジェクトの項目は飛ばして残りを処理する", () => {
  const r = detectExactDuplicates([null, 42, "x", { id: "a", bytes: new Uint8Array([1]) }]);
  assert.deepEqual(r.kept, ["a"]);
  assert.deepEqual(r.rejected.map((x) => x.reason), ["item_not_object", "item_not_object", "item_not_object"]);
});

// 目的: id が無い・真偽値・bytes が文字列や ArrayBuffer のとき、それぞれ missing_id・missing_bytes になること
test("id と bytes の型違いは理由付きで拒否される", () => {
  const r = detectExactDuplicates([
    { bytes: new Uint8Array([1]) },
    { id: true, bytes: new Uint8Array([1]) },
    { id: "s", bytes: "abc" },
    { id: "t", bytes: new ArrayBuffer(4) },
  ]);
  assert.deepEqual(r.rejected.map((x) => x.reason), ["missing_id", "missing_id", "missing_bytes", "missing_bytes"]);
  assert.deepEqual(r.kept, []);
});

// 目的: 空のバイト列どうしは同じ内容として重複扱いになること
test("空のバイト列は互いに重複になる", () => {
  const r = detectExactDuplicates([
    { id: "a", bytes: new Uint8Array(0) },
    { id: "b", bytes: new Uint8Array(0) },
  ]);
  assert.deepEqual(r.kept, ["a"]);
  assert.deepEqual(r.duplicates, [{ id: "b", of: "a", sources: [] }]);
});

// 目的: 10万件の同一内容を例外なく処理し、代表は1件、重複は99999件になること
test("10万件の同一内容を例外なく処理する", () => {
  const items = Array.from({ length: 100_000 }, (_, i) => ({ id: i, bytes: new Uint8Array([7]) }));
  const r = detectExactDuplicates(items);
  assert.deepEqual(r.kept, [0]);
  assert.equal(r.duplicates.length, 99_999);
});

// 目的: 出典に循環参照や BigInt が入っていても、重複の統合で例外を投げないこと
test("出典に循環参照や BigInt があっても例外を投げない", () => {
  const bytes = new Uint8Array([1, 2, 3]);
  assert.doesNotThrow(() =>
    detectExactDuplicates([
      { id: "a", bytes, sources: [makeCircular()] },
      { id: "b", bytes, sources: [makeCircular()] },
    ]),
  );
  assert.doesNotThrow(() =>
    detectExactDuplicates([
      { id: "a", bytes, sources: [1n] },
      { id: "b", bytes, sources: [2n] },
    ]),
  );
});

// 目的: id が "__proto__" でも Object.prototype を汚染しないこと
test("id が __proto__ でも Object.prototype を汚染しない", () => {
  detectExactDuplicates([{ id: "__proto__", bytes: new Uint8Array([1]), sources: [{ polluted: true }] }]);
  assert.equal({}.polluted, undefined);
  assert.equal({}.bytes, undefined);
});

// 目的: id が "__proto__" の出典が sources のオブジェクトに自身のキーとして残ること
test("id が __proto__ の出典は自身のキーとして保持される", () => {
  const r = detectExactDuplicates([{ id: "__proto__", bytes: new Uint8Array([1]), sources: ["s1"] }]);
  assert.ok(Object.prototype.hasOwnProperty.call(r.sources, "__proto__"));
  assert.deepEqual(r.sources["__proto__"], ["s1"]);
});
