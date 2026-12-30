import assert from "node:assert/strict";
import test from "node:test";

import { decodeCbor } from "../binary-payload-decoder.mjs";

// 配列を Uint8Array にする
const arr = (list) => new Uint8Array(list);

test("cbor: 半精度・単精度・倍精度の浮動小数を number で返す", () => {
  // 半精度: 1.0・-2.0・2^-24（最小の非正規化数）
  assert.deepEqual(decodeCbor(arr([0xf9, 0x3c, 0x00])), { ok: true, value: { type: "float", value: 1 } });
  assert.deepEqual(decodeCbor(arr([0xf9, 0xc0, 0x00])), { ok: true, value: { type: "float", value: -2 } });
  assert.deepEqual(decodeCbor(arr([0xf9, 0x00, 0x01])), { ok: true, value: { type: "float", value: 2 ** -24 } });
  // 単精度: 1.5 ／ 倍精度: 1.1 と -Infinity
  assert.deepEqual(decodeCbor(arr([0xfa, 0x3f, 0xc0, 0x00, 0x00])), { ok: true, value: { type: "float", value: 1.5 } });
  assert.deepEqual(decodeCbor(arr([0xfb, 0x3f, 0xf1, 0x99, 0x99, 0x99, 0x99, 0x99, 0x9a])), {
    ok: true, value: { type: "float", value: 1.1 }
  });
  assert.deepEqual(decodeCbor(arr([0xfb, 0xff, 0xf0, 0, 0, 0, 0, 0, 0])), { ok: true, value: { type: "float", value: -Infinity } });
});

test("cbor: NaN と Infinity は number として返す", () => {
  const nan = decodeCbor(arr([0xf9, 0x7e, 0x00]));
  assert.equal(nan.ok, true);
  assert.equal(nan.value.type, "float");
  assert.ok(Number.isNaN(nan.value.value));
  assert.deepEqual(decodeCbor(arr([0xf9, 0x7c, 0x00])), { ok: true, value: { type: "float", value: Infinity } });
  assert.deepEqual(decodeCbor(arr([0xfa, 0x7f, 0x80, 0x00, 0x00])), { ok: true, value: { type: "float", value: Infinity } });
});

test("cbor: 不定長の文字列（bytes・text）は断片を連結して返す", () => {
  // (_ h'0102' h'03') → AQID
  assert.deepEqual(decodeCbor(arr([0x5f, 0x42, 0x01, 0x02, 0x41, 0x03, 0xff])), {
    ok: true, value: { type: "bytes", value_base64: "AQID" }
  });
  // (_ "a" "b") → "ab"、「あ」を 1 断片に収めた例を続ける
  assert.deepEqual(decodeCbor(arr([0x7f, 0x61, 0x61, 0x61, 0x62, 0xff])), { ok: true, value: { type: "text", value: "ab" } });
  assert.deepEqual(decodeCbor(arr([0x7f, 0x63, 0xe3, 0x81, 0x82, 0x61, 0x61, 0xff])), {
    ok: true, value: { type: "text", value: "あa" }
  });
  // 文字の途中で断片が切れると、断片ごとの UTF-8 検査で invalid_utf8
  assert.deepEqual(decodeCbor(arr([0x7f, 0x61, 0xe3, 0x62, 0x81, 0x82, 0xff])), { ok: false, reason: "invalid_utf8" });
});

test("cbor: 不定長の配列とマップを終端 0xff まで読む", () => {
  // [_ 1, [2, 3]]
  assert.deepEqual(decodeCbor(arr([0x9f, 0x01, 0x82, 0x02, 0x03, 0xff])), {
    ok: true,
    value: {
      type: "array",
      items: [{ type: "integer", value: "1" }, { type: "array", items: [{ type: "integer", value: "2" }, { type: "integer", value: "3" }] }]
    }
  });
  // 空の不定長配列
  assert.deepEqual(decodeCbor(arr([0x9f, 0xff])), { ok: true, value: { type: "array", items: [] } });
  // {_ "a": 1, "b": 2}
  assert.deepEqual(decodeCbor(arr([0xbf, 0x61, 0x61, 0x01, 0x61, 0x62, 0x02, 0xff])), {
    ok: true,
    value: {
      type: "map",
      entries: [
        { key: { type: "text", value: "a" }, value: { type: "integer", value: "1" } },
        { key: { type: "text", value: "b" }, value: { type: "integer", value: "2" } }
      ]
    }
  });
});

test("cbor: 途中で切れた入力（終端なし・値の欠け・断片の欠け）は truncated_input", () => {
  assert.deepEqual(decodeCbor(arr([0x9f, 0x01])), { ok: false, reason: "truncated_input" });
  assert.deepEqual(decodeCbor(arr([0xbf, 0x61, 0x61])), { ok: false, reason: "truncated_input" });
  assert.deepEqual(decodeCbor(arr([0x7f, 0x61, 0x61])), { ok: false, reason: "truncated_input" });
  assert.deepEqual(decodeCbor(arr([0x5f, 0x41, 0x01])), { ok: false, reason: "truncated_input" });
  assert.deepEqual(decodeCbor(arr([0xfa, 0x3f, 0x80])), { ok: false, reason: "truncated_input" });
  assert.deepEqual(decodeCbor(arr([0xf9, 0x3c])), { ok: false, reason: "truncated_input" });
});

test("cbor: 不定長の要素数は入力のバイト数で抑えられ、終端がなければ失敗する", () => {
  // 要素 300 個と終端なし: 残りのバイトが尽きた時点で truncated_input（巨大な確保をしない）
  const noEnd = arr([0x9f, ...new Array(300).fill(0x00)]);
  assert.deepEqual(decodeCbor(noEnd), { ok: false, reason: "truncated_input" });
  // 同じ要素数で終端があれば、300 要素の配列として読める
  const withEnd = arr([0x9f, ...new Array(300).fill(0x00), 0xff]);
  const r = decodeCbor(withEnd);
  assert.equal(r.ok, true);
  assert.equal(r.value.items.length, 300);
});

test("cbor: 不定長の不正な形（想定外の終端・断片の型違い・入れ子の不定長・予約済み）は失敗", () => {
  // マップのキーの直後に終端が来る
  assert.deepEqual(decodeCbor(arr([0xbf, 0x61, 0x61, 0xff])), { ok: false, reason: "unexpected_break" });
  // 対応する不定長の外に単独の 0xff
  assert.deepEqual(decodeCbor(arr([0xff])), { ok: false, reason: "unexpected_break" });
  // 文字列の断片の型が違う、断片がさらに不定長
  assert.deepEqual(decodeCbor(arr([0x5f, 0x61, 0x61, 0xff])), { ok: false, reason: "invalid_indefinite_chunk" });
  assert.deepEqual(decodeCbor(arr([0x5f, 0x5f, 0xff, 0xff])), { ok: false, reason: "invalid_indefinite_chunk" });
  // 整数（major 0・1）に不定長は使えない。予約済みの追加情報 28〜30 も失敗
  assert.deepEqual(decodeCbor(arr([0x1f])), { ok: false, reason: "invalid_additional_info" });
  assert.deepEqual(decodeCbor(arr([0x3f])), { ok: false, reason: "invalid_additional_info" });
  assert.deepEqual(decodeCbor(arr([0xfc])), { ok: false, reason: "invalid_additional_info" });
  // 未対応の単純値（undefined は 0xf7 だが、1 バイト形式の 0xf8 は未対応）
  assert.deepEqual(decodeCbor(arr([0xf8, 0x20])), { ok: false, reason: "unsupported_simple_value" });
});
