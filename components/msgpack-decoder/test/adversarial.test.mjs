import assert from "node:assert/strict";
import test from "node:test";

import { decodeMsgpack, decodeMsgpackBase64 } from "../msgpack-decoder.mjs";

/*
{
  "責務": "任意の長さの繰り返しバイト列を作る",
  "処理": "指定した値を指定回数並べた Uint8Array を作る",
  "引数": "value: 0〜255 の整数, count: 個数（非負の整数）",
  "戻り値": "Uint8Array"
}
*/
function repeatByte(value, count) {
  return new Uint8Array(count).fill(value);
}

// 目的: 空のバイト列・途中で切れた入力は INVALID になり、例外を投げないこと
test("空のバイト列と途中で切れた入力は INVALID になる", () => {
  assert.deepEqual(decodeMsgpack(new Uint8Array(0)), { ok: false, reason: "INVALID" });
  // str8 で長さ 5 を宣言しているのに本体が 1 バイトしかない
  assert.deepEqual(decodeMsgpack(Uint8Array.from([0xd9, 0x05, 0x61])), { ok: false, reason: "INVALID" });
  // float64 の途中で切れている
  assert.deepEqual(decodeMsgpack(Uint8Array.from([0xcb, 0x00, 0x00])), { ok: false, reason: "INVALID" });
});

// 目的: 要素数が 2^32-1 と宣言されても本体が無ければ、大量の確保をせず INVALID になること
test("要素数が極端に大きい配列・map 宣言は本体が無ければ INVALID になる", () => {
  assert.deepEqual(decodeMsgpack(Uint8Array.from([0xdd, 0xff, 0xff, 0xff, 0xff])), { ok: false, reason: "INVALID" });
  assert.deepEqual(decodeMsgpack(Uint8Array.from([0xdf, 0xff, 0xff, 0xff, 0xff])), { ok: false, reason: "INVALID" });
  assert.deepEqual(decodeMsgpack(Uint8Array.from([0xc6, 0xff, 0xff, 0xff, 0xff])), { ok: false, reason: "INVALID" });
});

// 目的: 入れ子の深さが上限（64）ちょうどは成功し、65 を超えると TOO_DEEP になること
test("入れ子の深さの境界で 64 は成功し 65 は TOO_DEEP になる", () => {
  const ok64 = Uint8Array.from([...repeatByte(0x91, 64), 0xc0]);
  assert.equal(decodeMsgpack(ok64).ok, true);
  const deep65 = Uint8Array.from([...repeatByte(0x91, 65), 0xc0]);
  assert.deepEqual(decodeMsgpack(deep65), { ok: false, reason: "TOO_DEEP" });
});

// 目的: 非バイト列の入力（null・文字列・数値）でも例外を投げず、ok が偽の結果を返すこと
test("バイト列以外の入力でも例外を投げず ok が偽になる", () => {
  for (const bytes of [null, undefined, "abc", 42, {}]) {
    const result = decodeMsgpack(bytes);
    assert.equal(typeof result.ok, "boolean");
    assert.equal(result.ok, false);
  }
});

// 目的: 不正な UTF-8 の文字列、未使用の型バイト（0xc1）、ext 型は INVALID・UNSUPPORTED_EXT になること
test("不正な UTF-8・未使用の型・ext 型は適切な reason になる", () => {
  // fixstr 2 バイトに不正な UTF-8 を入れる
  assert.deepEqual(decodeMsgpack(Uint8Array.from([0xa2, 0xff, 0xfe])), { ok: false, reason: "INVALID" });
  assert.deepEqual(decodeMsgpack(Uint8Array.from([0xc1])), { ok: false, reason: "INVALID" });
  // fixext 1（0xd4）は内容を読まずに UNSUPPORTED_EXT
  assert.deepEqual(decodeMsgpack(Uint8Array.from([0xd4, 0x01, 0x02])), { ok: false, reason: "UNSUPPORTED_EXT" });
});

// 目的: 1 つの値の後に余りバイトがあれば TRAILING_BYTES になること
test("余りのバイトがあれば TRAILING_BYTES になる", () => {
  assert.deepEqual(decodeMsgpack(Uint8Array.from([0xc0, 0x00])), { ok: false, reason: "TRAILING_BYTES" });
});

// 目的: uint64 の最大値・int64 の最小値は精度を保つ 10 進数の文字列で返ること
test("64 ビット整数の範囲外は 10 進数の文字列で返る", () => {
  const umax = Uint8Array.from([0xcf, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff]);
  assert.deepEqual(decodeMsgpack(umax), { ok: true, value: "18446744073709551615" });
  const imin = Uint8Array.from([0xd3, 0x80, 0, 0, 0, 0, 0, 0, 0]);
  assert.deepEqual(decodeMsgpack(imin), { ok: true, value: "-9223372036854775808" });
});

// 目的: map のキーが文字列でない時は JSON 文字列にし、__proto__ のキーでもプロトタイプを汚さないこと
test("map のキーは文字列化され __proto__ でも汚染されない", () => {
  const numericKey = decodeMsgpack(Uint8Array.from([0x81, 0x01, 0x02]));
  assert.equal(numericKey.ok, true);
  assert.equal(numericKey.value["1"], 2);

  const protoKey = Buffer.from([0x81, 0xa9, ...Buffer.from("__proto__"), 0x01]);
  const result = decodeMsgpack(protoKey);
  assert.equal(result.ok, true);
  assert.equal(Object.getPrototypeOf(result.value), null);
  assert.equal({}.polluted, undefined);
});

// 目的: 親の Buffer の一部（byteOffset が 0 でない部分配列）を渡しても、その範囲だけを読むこと
test("部分配列として渡されたバイト列は範囲内だけを読む", () => {
  const whole = Buffer.from([0xff, 0xc3, 0xff]);
  assert.deepEqual(decodeMsgpack(whole.subarray(1, 2)), { ok: true, value: true });
});

// 目的: base64 の入口は空文字・非文字列・空白入り・base64url を INVALID にし、正しい形式だけ復号すること
test("base64 の入力は形式が正しいものだけ復号される", () => {
  assert.deepEqual(decodeMsgpackBase64(null), { ok: false, reason: "INVALID" });
  assert.deepEqual(decodeMsgpackBase64(5), { ok: false, reason: "INVALID" });
  assert.deepEqual(decodeMsgpackBase64("w8M= "), { ok: false, reason: "INVALID" });
  assert.deepEqual(decodeMsgpackBase64("-_8="), { ok: false, reason: "INVALID" });
  assert.deepEqual(decodeMsgpackBase64(""), { ok: false, reason: "INVALID" });
  // 正しい形式（"w8M=" は 0xc3 の true ではなく 0xc3 0xc3 のため TRAILING_BYTES 扱い）
  assert.equal(decodeMsgpackBase64("w8M=").ok, false);
});
