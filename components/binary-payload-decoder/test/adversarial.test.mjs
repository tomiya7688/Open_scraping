import assert from "node:assert/strict";
import test from "node:test";

import { decodeCbor } from "../binary-payload-decoder.mjs";

// 配列を Uint8Array にする
const arr = (list) => new Uint8Array(list);

/*
{
  "責務": "結果が { ok, value } か { ok: false, reason } の形で、例外なく返っているかを確かめる（テスト用）",
  "引数": { "result": "decodeCbor の戻り値" },
  "戻り値": "結果が真偽値の ok を持つオブジェクトなら true"
}
*/
function isWellFormedResult(result) {
  return result !== null && typeof result === "object" && typeof result.ok === "boolean";
}

// 目的: 配列の中に不定長マップ（bf ... ff）が入る入れ子を正しく読むこと（例外なし）
test("配列の中の不定長マップを例外なく読む", () => {
  // [ {_ "a": 1} ] → 81 bf 61 61 01 ff
  const result = decodeCbor(arr([0x81, 0xbf, 0x61, 0x61, 0x01, 0xff]));
  assert.ok(isWellFormedResult(result));
  assert.equal(result.ok, true);
});

// 目的: 不定長マップが閉じられていない入れ子でも例外なく ok:false を返すこと
test("配列の中の閉じていない不定長マップは例外なく失敗する", () => {
  const result = decodeCbor(arr([0x81, 0xbf, 0x61, 0x61, 0x01]));
  assert.ok(isWellFormedResult(result));
  assert.equal(result.ok, false);
});

// 目的: 半精度（f9）の 2 バイトの途中で切れた入力を例外なく ok:false にすること
test("半精度の浮動小数が途中で切れていても例外なく失敗する", () => {
  assert.ok(isWellFormedResult(decodeCbor(arr([0xf9]))));
  assert.equal(decodeCbor(arr([0xf9])).ok, false);
  const half = decodeCbor(arr([0xf9, 0x3c]));
  assert.ok(isWellFormedResult(half));
  assert.equal(half.ok, false);
});

// 目的: 単精度（fa）の 4 バイトの途中で切れた入力を例外なく ok:false にすること
test("単精度の浮動小数が途中で切れていても例外なく失敗する", () => {
  for (const bytes of [[0xfa], [0xfa, 0x3f], [0xfa, 0x3f, 0xc0], [0xfa, 0x3f, 0xc0, 0x00]]) {
    const result = decodeCbor(arr(bytes));
    assert.ok(isWellFormedResult(result), String(bytes.length));
    assert.equal(result.ok, false, String(bytes.length));
  }
});

// 目的: 倍精度（fb）の途中で切れた入力を例外なく ok:false にすること
test("倍精度の浮動小数が途中で切れていても例外なく失敗する", () => {
  const result = decodeCbor(arr([0xfb, 0x3f, 0xf1, 0x99]));
  assert.ok(isWellFormedResult(result));
  assert.equal(result.ok, false);
});

// 目的: 0xff だけの入力（対応する不定長の開始が無い break）で例外を投げず ok:false を返すこと
test("0xff だけの入力は例外なく ok:false を返す", () => {
  const result = decodeCbor(arr([0xff]));
  assert.ok(isWellFormedResult(result));
  assert.equal(result.ok, false);
});

// 目的: 0xff を連続させた入力でも例外なく ok:false を返すこと
test("0xff を連続させた入力は例外なく ok:false を返す", () => {
  const result = decodeCbor(arr(new Array(16).fill(0xff)));
  assert.ok(isWellFormedResult(result));
  assert.equal(result.ok, false);
});

// 目的: 1000 段の配列の入れ子で落ちず、深さ超過として ok:false（depth_exceeded）を返すこと
test("1000 段の深い入れ子は例外なく depth_exceeded を返す", () => {
  // 81 を 1000 個並べ、最後に 00 で終わる
  const bytes = new Uint8Array(1001);
  bytes.fill(0x81, 0, 1000);
  bytes[1000] = 0x00;
  let result;
  assert.doesNotThrow(() => {
    result = decodeCbor(bytes);
  });
  assert.ok(isWellFormedResult(result));
  assert.equal(result.ok, false);
  assert.equal(result.reason, "depth_exceeded");
});

// 目的: 1000 段の不定長配列（9f の入れ子）でも例外なく ok:false を返すこと
test("1000 段の不定長配列の入れ子は例外なく失敗する", () => {
  const bytes = new Uint8Array(1000);
  bytes.fill(0x9f);
  let result;
  assert.doesNotThrow(() => {
    result = decodeCbor(bytes);
  });
  assert.ok(isWellFormedResult(result));
  assert.equal(result.ok, false);
});
