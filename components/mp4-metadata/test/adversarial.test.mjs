import assert from "node:assert/strict";
import test from "node:test";

import { readMp4Metadata } from "../mp4-metadata.mjs";

/*
{
  "責務": "テスト用に 1 つの MP4 箱（ヘッダー 8 バイト + 本体）のバイト列を作る",
  "処理": "32bit のサイズと 4 文字の型を先頭に置き、本体を後ろに連結する",
  "引数": "type: 4 文字の型, body: 本体のバイト配列（Uint8Array か配列）",
  "戻り値": "Uint8Array"
}
*/
function box(type, body = []) {
  const bodyBytes = Uint8Array.from(body);
  const out = new Uint8Array(8 + bodyBytes.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, out.length);
  for (let i = 0; i < 4; i += 1) out[4 + i] = type.charCodeAt(i);
  out.set(bodyBytes, 8);
  return out;
}

/*
{
  "責務": "箱の配列を 1 本のバイト列に連結する",
  "処理": "渡された Uint8Array を順に連結する",
  "引数": "parts: Uint8Array の配列",
  "戻り値": "Uint8Array"
}
*/
function concat(parts) {
  const total = parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(total);
  let pos = 0;
  for (const p of parts) {
    out.set(p, pos);
    pos += p.length;
  }
  return out;
}

// 目的: Uint8Array 以外の入力（null・文字列・ArrayBuffer・配列・DataView）は input_not_bytes になり、例外を投げないこと
test("Uint8Array 以外の入力は input_not_bytes になる", () => {
  for (const bytes of [null, undefined, "ftyp", 42, new ArrayBuffer(16), [0, 0, 0, 8], new DataView(new ArrayBuffer(8))]) {
    assert.deepEqual(readMp4Metadata(bytes), { ok: false, reason: "input_not_bytes" });
  }
});

// 目的: 空の Uint8Array は empty_input、1〜7 バイトの途中で切れた箱ヘッダーは truncated_box_header になること
test("空の入力と箱ヘッダーの途中で切れた入力を区別して返す", () => {
  assert.deepEqual(readMp4Metadata(new Uint8Array(0)), { ok: false, reason: "empty_input" });
  for (let n = 1; n < 8; n += 1) {
    assert.deepEqual(readMp4Metadata(new Uint8Array(n)), { ok: false, reason: "truncated_box_header" }, String(n));
  }
});

// 目的: 箱のサイズが 8 未満（size 4）や、入力を超える（size 9 で 8 バイトのみ）の時は適切な reason になること
test("箱のサイズが不正なら invalid_box_size や box_out_of_range になる", () => {
  const sizeFour = Uint8Array.from([0, 0, 0, 4, 0x66, 0x72, 0x65, 0x65]);
  assert.deepEqual(readMp4Metadata(sizeFour), { ok: false, reason: "invalid_box_size" });
  const sizeNine = Uint8Array.from([0, 0, 0, 9, 0x66, 0x72, 0x65, 0x65]);
  assert.deepEqual(readMp4Metadata(sizeNine), { ok: false, reason: "box_out_of_range" });
});

// 目的: largesize（64bit）が 16 未満・入力より大きい・ヘッダーが足りない時の reason を確かめること
test("largesize が不正なら適切な reason になる", () => {
  const withLargeSize = (size64) => {
    const out = new Uint8Array(16);
    const view = new DataView(out.buffer);
    view.setUint32(0, 1);
    out.set([0x66, 0x72, 0x65, 0x65], 4);
    view.setBigUint64(8, size64);
    return out;
  };
  assert.deepEqual(readMp4Metadata(withLargeSize(8n)), { ok: false, reason: "invalid_box_size" });
  assert.deepEqual(readMp4Metadata(withLargeSize(2n ** 60n)), { ok: false, reason: "box_out_of_range" });
  // size32 が 1 なのに largesize を読むための 8 バイトが足りない
  assert.deepEqual(readMp4Metadata(Uint8Array.from([0, 0, 0, 1, 0x66, 0x72, 0x65, 0x65])), {
    ok: false,
    reason: "truncated_box_header",
  });
});

// 目的: size 0 の箱は親の終端まで（入力の残り全体）として扱われ、無限ループせず成功すること
test("size 0 の箱は入力の終端まで読んで成功する", () => {
  const bytes = Uint8Array.from([0, 0, 0, 0, 0x66, 0x72, 0x65, 0x65, 1, 2, 3, 4]);
  const result = readMp4Metadata(bytes);
  assert.equal(result.ok, true);
  assert.deepEqual(result.metadata, { brands: [], duration_seconds: null, tracks: [] });
});

// 目的: moov の入れ子が 8 段を超えると box_nesting_too_deep になり、例外にならないこと
test("箱の入れ子が深すぎると box_nesting_too_deep になる", () => {
  let inner = box("free");
  for (let i = 0; i < 10; i += 1) inner = box("moov", [...inner]);
  assert.deepEqual(readMp4Metadata(inner), { ok: false, reason: "box_nesting_too_deep" });
});

// 目的: ftyp の本体が 8 バイト未満、または 4 の倍数でない時は invalid_ftyp、8 バイトちょうどは brand が 1 つ残ること
test("ftyp の本体の長さの境界で結果が変わる", () => {
  const short = box("ftyp", new Array(6).fill(0x69));
  assert.deepEqual(readMp4Metadata(short), { ok: false, reason: "invalid_ftyp" });
  const badAlign = box("ftyp", new Array(10).fill(0x69));
  assert.deepEqual(readMp4Metadata(badAlign), { ok: false, reason: "invalid_ftyp" });
  const exact = box("ftyp", [0x69, 0x73, 0x6f, 0x6d, 0, 0, 0, 0]);
  const result = readMp4Metadata(exact);
  assert.equal(result.ok, true);
  assert.deepEqual(result.metadata.brands, ["isom"]);
});

// 目的: mvhd の version が 0・1 以外、timescale が 0、本体が足りない場合に適切な reason になること
test("mvhd の不正な version・timescale・長さを検出する", () => {
  const zeros = (n) => new Array(n).fill(0);
  const v2 = box("moov", [...box("mvhd", [2, ...zeros(99)])]);
  assert.deepEqual(readMp4Metadata(v2), { ok: false, reason: "unsupported_box_version" });
  const tsZero = box("moov", [...box("mvhd", [0, ...zeros(19)])]);
  assert.deepEqual(readMp4Metadata(tsZero), { ok: false, reason: "invalid_timescale" });
  const shortV0 = box("moov", [...box("mvhd", [0, ...zeros(10)])]);
  assert.deepEqual(readMp4Metadata(shortV0), { ok: false, reason: "invalid_mvhd" });
});

// 目的: mvhd の version 1 で duration が 2^64-1 の最大値でも、例外にならず有限の秒数を返すこと
test("mvhd version 1 の最大 duration でも有限の秒数を返す", () => {
  const body = new Uint8Array(108);
  const view = new DataView(body.buffer);
  body[0] = 1;
  view.setUint32(20, 1); // timescale
  view.setBigUint64(24, 2n ** 64n - 1n); // duration
  const result = readMp4Metadata(concat([box("moov", [...box("mvhd", [...body.slice(0, 100)])])]));
  assert.equal(result.ok, true);
  assert.equal(typeof result.metadata.duration_seconds, "number");
});

// 目的: tkhd の本体が短すぎる時は invalid_tkhd、version が未知の時は unsupported_box_version になること
test("tkhd の不正な長さと version を検出する", () => {
  const shortTkhd = box("moov", [...box("trak", [...box("tkhd", [0, ...new Array(20).fill(0)])])]);
  assert.deepEqual(readMp4Metadata(shortTkhd), { ok: false, reason: "invalid_tkhd" });
  const badVersion = box("moov", [...box("trak", [...box("tkhd", [9, ...new Array(90).fill(0)])])]);
  assert.deepEqual(readMp4Metadata(badVersion), { ok: false, reason: "unsupported_box_version" });
});

// 目的: 乱数に近い 300 件の入力でも例外を投げず、ok が真偽値の結果を返すこと（決まった乱数列を使う）
test("乱数に近い入力 300 件でも例外を投げない", () => {
  let seed = 12345;
  const next = () => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed & 0xff;
  };
  for (let i = 0; i < 300; i += 1) {
    const len = next() % 64;
    const bytes = Uint8Array.from({ length: len }, () => next());
    const result = readMp4Metadata(bytes);
    assert.equal(typeof result.ok, "boolean", `case ${i}`);
  }
});
