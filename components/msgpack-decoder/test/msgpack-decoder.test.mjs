import assert from "node:assert/strict";
import test from "node:test";

import { decodeMsgpack, decodeMsgpackBase64 } from "../msgpack-decoder.mjs";

// 16 進の列をバイト列にする（テスト用の入力を読みやすくするため）
const hex = (text) => Uint8Array.from((text.replace(/\s+/g, "").match(/../g) ?? []).map((h) => parseInt(h, 16)));

// 16 進の入力を復号する
const decodeHex = (text) => decodeMsgpack(hex(text));

test("nil・bool・fixint を復号する", () => {
  assert.deepEqual(decodeHex("c0"), { ok: true, value: null });
  assert.deepEqual(decodeHex("c3"), { ok: true, value: true });
  assert.deepEqual(decodeHex("c2"), { ok: true, value: false });
  assert.deepEqual(decodeHex("7f"), { ok: true, value: 127 });
  assert.deepEqual(decodeHex("ff"), { ok: true, value: -1 });
  assert.deepEqual(decodeHex("e0"), { ok: true, value: -32 });
});

test("uint と int の 8〜64 ビットを復号する", () => {
  assert.deepEqual(decodeHex("cc ff"), { ok: true, value: 255 });
  assert.deepEqual(decodeHex("cd 01 00"), { ok: true, value: 256 });
  assert.deepEqual(decodeHex("ce 00 01 00 00"), { ok: true, value: 65536 });
  assert.deepEqual(decodeHex("d0 80"), { ok: true, value: -128 });
  assert.deepEqual(decodeHex("d1 80 00"), { ok: true, value: -32768 });
  assert.deepEqual(decodeHex("d2 80 00 00 00"), { ok: true, value: -2147483648 });
  assert.deepEqual(decodeHex("d3 ff ff ff ff ff ff ff ff"), { ok: true, value: -1 });
});

test("精度を保てない大きな整数は 10 進数の文字列で返す", () => {
  // 2^53 は安全な整数の範囲外なので文字列になる
  assert.deepEqual(decodeHex("cf 00 20 00 00 00 00 00 00"), { ok: true, value: "9007199254740992" });
  // uint64 の最大値は int64 の範囲外なので文字列になる
  assert.deepEqual(decodeHex("cf ff ff ff ff ff ff ff ff"), { ok: true, value: "18446744073709551615" });
  // int64 の最小値も文字列になる
  assert.deepEqual(decodeHex("d3 80 00 00 00 00 00 00 00"), { ok: true, value: "-9223372036854775808" });
});

test("float32 と float64 を復号する", () => {
  assert.deepEqual(decodeHex("ca 3f 80 00 00"), { ok: true, value: 1 });
  assert.deepEqual(decodeHex("cb 40 09 21 fb 54 44 2d 18"), { ok: true, value: Math.PI });
});

test("fixstr と str 8・16・32 を復号する", () => {
  assert.deepEqual(decodeHex("a0"), { ok: true, value: "" });
  assert.deepEqual(decodeHex("a3 e3 81 82"), { ok: true, value: "あ" });
  assert.deepEqual(decodeHex("d9 01 61"), { ok: true, value: "a" });
  assert.deepEqual(decodeHex("da 00 01 61"), { ok: true, value: "a" });
  assert.deepEqual(decodeHex("db 00 00 00 01 61"), { ok: true, value: "a" });
});

test("不正な UTF-8 の文字列は INVALID になる", () => {
  assert.deepEqual(decodeHex("a1 ff"), { ok: false, reason: "INVALID" });
});

test("BOM から始まる文字列は BOM を残す", () => {
  assert.deepEqual(decodeHex("a3 ef bb bf"), { ok: true, value: "\uFEFF" });
});

test("bin 8・16・32 を base64 文字列で返す", () => {
  assert.deepEqual(decodeHex("c4 02 01 02"), { ok: true, value: "AQI=" });
  assert.deepEqual(decodeHex("c5 00 01 ff"), { ok: true, value: "/w==" });
  assert.deepEqual(decodeHex("c6 00 00 00 00"), { ok: true, value: "" });
});

test("fixarray と array 16・32 を復号する", () => {
  assert.deepEqual(decodeHex("93 01 02 03"), { ok: true, value: [1, 2, 3] });
  assert.deepEqual(decodeHex("dc 00 01 c0"), { ok: true, value: [null] });
  assert.deepEqual(decodeHex("dd 00 00 00 01 c3"), { ok: true, value: [true] });
});

test("fixmap と map 16・32 を復号し、プロトタイプを持たないオブジェクトにする", () => {
  const result = decodeHex("81 a1 61 01");
  assert.equal(result.ok, true);
  assert.equal(Object.getPrototypeOf(result.value), null);
  assert.equal(result.value.a, 1);

  const map16 = decodeHex("de 00 01 a1 62 02");
  assert.deepEqual(map16.value, Object.assign(Object.create(null), { b: 2 }));
  const map32 = decodeHex("df 00 00 00 01 a1 63 03");
  assert.equal(map32.value.c, 3);
});

test("文字列でないキーは JSON 化した文字列にする", () => {
  // キーが整数 1 の map
  const intKey = decodeHex("81 01 a1 78");
  assert.deepEqual(Object.keys(intKey.value), ["1"]);
  assert.equal(intKey.value["1"], "x");

  // キーが nil の map
  const nilKey = decodeHex("81 c0 01");
  assert.equal(nilKey.value.null, 1);

  // キーが配列の map
  const arrayKey = decodeHex("81 91 01 01");
  assert.equal(arrayKey.value["[1]"], 1);
});

test("__proto__ などのキーでプロトタイプを汚さない", () => {
  // キー "__proto__" と値 1 の map
  const result = decodeHex("81 a9 5f 5f 70 72 6f 74 6f 5f 5f 01");
  assert.equal(result.ok, true);
  assert.equal(Object.getPrototypeOf(result.value), null);
  assert.equal(result.value.__proto__, 1);
  assert.equal({}.polluted, undefined);
  assert.equal(Object.prototype.polluted, undefined);
});

test("入れ子の深さが 64 まではよく、65 で TOO_DEEP になる", () => {
  // 深さ 64 の fixarray の入れ子（最後の要素は nil）
  const ok64 = "91".repeat(64) + "c0";
  assert.equal(decodeHex(ok64).ok, true);

  const deep65 = "91".repeat(65) + "c0";
  assert.deepEqual(decodeHex(deep65), { ok: false, reason: "TOO_DEEP" });
});

test("ext 型は fixext・ext・timestamp を含めて UNSUPPORTED_EXT になる", () => {
  // timestamp 32（fixext 4、type -1）
  assert.deepEqual(decodeHex("d6 ff 00 00 00 01"), { ok: false, reason: "UNSUPPORTED_EXT" });
  // fixext 1
  assert.deepEqual(decodeHex("d4 01 aa"), { ok: false, reason: "UNSUPPORTED_EXT" });
  // ext 8
  assert.deepEqual(decodeHex("c7 00 01 05"), { ok: false, reason: "UNSUPPORTED_EXT" });
  // ext 32 の入れ子の中でも拒否する
  assert.deepEqual(decodeHex("91 c9 00 00 00 00 01 05"), { ok: false, reason: "UNSUPPORTED_EXT" });
});

test("余りのバイトがあれば TRAILING_BYTES になる", () => {
  assert.deepEqual(decodeHex("01 02"), { ok: false, reason: "TRAILING_BYTES" });
});

test("途中で切れた入力や空の入力は INVALID になる", () => {
  assert.deepEqual(decodeHex(""), { ok: false, reason: "INVALID" });
  assert.deepEqual(decodeHex("cd 01"), { ok: false, reason: "INVALID" });
  assert.deepEqual(decodeHex("a5 61"), { ok: false, reason: "INVALID" });
  assert.deepEqual(decodeHex("93 01 02"), { ok: false, reason: "INVALID" });
  // 宣言された要素数が 65535 でも、実データが無ければ INVALID（事前確保しない）
  assert.deepEqual(decodeHex("dc ff ff"), { ok: false, reason: "INVALID" });
});

test("未使用の型バイト 0xc1 は INVALID になる", () => {
  assert.deepEqual(decodeHex("c1"), { ok: false, reason: "INVALID" });
});

test("base64 文字列を復号する", () => {
  const result = decodeMsgpackBase64("gaFhAQ==");
  assert.equal(result.ok, true);
  assert.equal(result.value.a, 1);
});

test("base64 として不正な文字列は INVALID になる", () => {
  assert.deepEqual(decodeMsgpackBase64("gaFhAQ"), { ok: false, reason: "INVALID" });
  assert.deepEqual(decodeMsgpackBase64("gaF*AQ=="), { ok: false, reason: "INVALID" });
  assert.deepEqual(decodeMsgpackBase64(42), { ok: false, reason: "INVALID" });
});
