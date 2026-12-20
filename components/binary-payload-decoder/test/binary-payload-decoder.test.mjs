import assert from "node:assert/strict";
import test from "node:test";

import { decodeCbor, decodeProtobuf } from "../binary-payload-decoder.mjs";

// 配列を Uint8Array にする
const arr = (list) => new Uint8Array(list);

test("protobuf: varint の値（field 1 = 150）を読む", () => {
  const r = decodeProtobuf(arr([0x08, 0x96, 0x01]));
  assert.deepEqual(r, { ok: true, fields: [{ field_number: 1, wire_type: 0, wire_type_name: "varint", value: "150" }] });
});

test("protobuf: length-delimited は base64 で返し、長さを持つ", () => {
  const r = decodeProtobuf(arr([0x12, 0x03, 0x61, 0x62, 0x63]));
  assert.equal(r.ok, true);
  assert.deepEqual(r.fields[0], {
    field_number: 2, wire_type: 2, wire_type_name: "length_delimited", length: 3, value_base64: "YWJj"
  });
});

test("protobuf: fixed32 と fixed64 を little-endian で読む", () => {
  const r32 = decodeProtobuf(arr([0x1d, 0x01, 0x00, 0x00, 0x00]));
  assert.deepEqual(r32.fields, [{ field_number: 3, wire_type: 5, wire_type_name: "fixed32", value: 1 }]);
  const r64 = decodeProtobuf(arr([0x09, 0x01, 0, 0, 0, 0, 0, 0, 0]));
  assert.deepEqual(r64.fields, [{ field_number: 1, wire_type: 1, wire_type_name: "fixed64", value: "1" }]);
});

test("protobuf: 空の入力は空の一覧になる", () => {
  assert.deepEqual(decodeProtobuf(new Uint8Array(0)), { ok: true, fields: [] });
});

test("protobuf: uint64 の最大値を精度を落とさず返す", () => {
  const r = decodeProtobuf(arr([0x08, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0x01]));
  assert.equal(r.fields[0].value, "18446744073709551615");
});

test("protobuf: 途中で切れた入力は truncated_input", () => {
  assert.deepEqual(decodeProtobuf(arr([0x12, 0x05, 0x61])), { ok: false, reason: "truncated_input" });
  assert.deepEqual(decodeProtobuf(arr([0x08])), { ok: false, reason: "truncated_input" });
  assert.deepEqual(decodeProtobuf(arr([0x09, 0x01])), { ok: false, reason: "truncated_input" });
  assert.deepEqual(decodeProtobuf(arr([0x1d, 0x01])), { ok: false, reason: "truncated_input" });
});

test("protobuf: 継続ビットが続く varint は varint_too_long", () => {
  const bytes = arr([0x08, ...new Array(10).fill(0x80)]);
  assert.deepEqual(decodeProtobuf(bytes), { ok: false, reason: "varint_too_long" });
});

test("protobuf: uint64 を超える varint は varint_overflow", () => {
  const bytes = arr([0x08, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0x7f]);
  assert.deepEqual(decodeProtobuf(bytes), { ok: false, reason: "varint_overflow" });
});

test("protobuf: フィールド番号 0 と範囲外は invalid_field_number", () => {
  assert.deepEqual(decodeProtobuf(arr([0x00, 0x01])), { ok: false, reason: "invalid_field_number" });
  // 2^29 のフィールド番号: key = 2^29 << 3 = 0x100000000 を varint にする
  const big = arr([0x80, 0x80, 0x80, 0x80, 0x10, 0x00]);
  assert.deepEqual(decodeProtobuf(big), { ok: false, reason: "invalid_field_number" });
});

test("protobuf: group（3・4）と 6・7 は unsupported_wire_type", () => {
  for (const wire of [3, 4, 6, 7]) {
    assert.deepEqual(decodeProtobuf(arr([(1 << 3) | wire])), { ok: false, reason: "unsupported_wire_type" });
  }
});

test("protobuf: Uint8Array 以外は input_not_bytes", () => {
  assert.deepEqual(decodeProtobuf("abc"), { ok: false, reason: "input_not_bytes" });
  assert.deepEqual(decodeProtobuf(null), { ok: false, reason: "input_not_bytes" });
});

test("cbor: 整数（正・負・uint64 の最大）を exact な 10 進文字列で返す", () => {
  assert.deepEqual(decodeCbor(arr([0x17])), { ok: true, value: { type: "integer", value: "23" } });
  assert.deepEqual(decodeCbor(arr([0x18, 0x64])), { ok: true, value: { type: "integer", value: "100" } });
  assert.deepEqual(decodeCbor(arr([0x20])), { ok: true, value: { type: "integer", value: "-1" } });
  assert.deepEqual(decodeCbor(arr([0x38, 0x1f])), { ok: true, value: { type: "integer", value: "-32" } });
  const max = decodeCbor(arr([0x1b, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff]));
  assert.deepEqual(max, { ok: true, value: { type: "integer", value: "18446744073709551615" } });
});

test("cbor: バイト列は base64 で返す", () => {
  assert.deepEqual(decodeCbor(arr([0x43, 0x01, 0x02, 0x03])), {
    ok: true, value: { type: "bytes", value_base64: "AQID" }
  });
});

test("cbor: 文字列は UTF-8 として返す", () => {
  assert.deepEqual(decodeCbor(arr([0x63, 0x61, 0x62, 0x63])), { ok: true, value: { type: "text", value: "abc" } });
  // 「あ」は E3 81 82
  assert.deepEqual(decodeCbor(arr([0x63, 0xe3, 0x81, 0x82])), { ok: true, value: { type: "text", value: "あ" } });
});

test("cbor: 不正な UTF-8 の文字列は invalid_utf8", () => {
  assert.deepEqual(decodeCbor(arr([0x62, 0xff, 0xfe])), { ok: false, reason: "invalid_utf8" });
});

test("cbor: 配列とマップを入れ子で読む", () => {
  // [1, [2]]
  assert.deepEqual(decodeCbor(arr([0x82, 0x01, 0x81, 0x02])), {
    ok: true,
    value: {
      type: "array",
      items: [{ type: "integer", value: "1" }, { type: "array", items: [{ type: "integer", value: "2" }] }]
    }
  });
  // {"a": 1}
  assert.deepEqual(decodeCbor(arr([0xa1, 0x61, 0x61, 0x01])), {
    ok: true,
    value: { type: "map", entries: [{ key: { type: "text", value: "a" }, value: { type: "integer", value: "1" } }] }
  });
});

test("cbor: 未対応の型（タグ・単純値・浮動小数）は reason 付きで失敗", () => {
  assert.deepEqual(decodeCbor(arr([0xc0, 0x00])), { ok: false, reason: "unsupported_tag" });
  assert.deepEqual(decodeCbor(arr([0xf5])), { ok: false, reason: "unsupported_simple_value" });
  assert.deepEqual(decodeCbor(arr([0xf9, 0x00, 0x00])), { ok: false, reason: "unsupported_simple_value" });
});

test("cbor: 不定長と予約済みの追加情報は失敗", () => {
  assert.deepEqual(decodeCbor(arr([0x5f, 0xff])), { ok: false, reason: "indefinite_length_unsupported" });
  assert.deepEqual(decodeCbor(arr([0x1c])), { ok: false, reason: "invalid_additional_info" });
});

test("cbor: 長さが残りを超える入力は truncated_input（巨大な確保をしない）", () => {
  assert.deepEqual(decodeCbor(arr([0x5b, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff])), {
    ok: false, reason: "truncated_input"
  });
  assert.deepEqual(decodeCbor(arr([0x82, 0x01])), { ok: false, reason: "truncated_input" });
  assert.deepEqual(decodeCbor(arr([])), { ok: false, reason: "truncated_input" });
});

test("cbor: 1 項目の後の余りのバイトは trailing_bytes", () => {
  assert.deepEqual(decodeCbor(arr([0x00, 0x00])), { ok: false, reason: "trailing_bytes" });
});

test("cbor: 入れ子が深すぎると depth_exceeded", () => {
  const deep = arr([...new Array(40).fill(0x81), 0x00]);
  assert.deepEqual(decodeCbor(deep), { ok: false, reason: "depth_exceeded" });
});

test("cbor: Uint8Array 以外は input_not_bytes", () => {
  assert.deepEqual(decodeCbor([0x00]), { ok: false, reason: "input_not_bytes" });
});
