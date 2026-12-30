import assert from "node:assert/strict";
import test from "node:test";

import { decodeFrames } from "../websocket-frame-decoder.mjs";

// バイト配列を base64 にする
const b64 = (bytes) => Buffer.from(bytes).toString("base64");

// 4 バイトのマスクキーで payload を XOR してマスク済みフレームを作る
const maskedFrame = (first, payload, key = [0x37, 0xfa, 0x21, 0x3d]) => {
  const body = Buffer.from(payload).map((b, i) => b ^ key[i % 4]);
  return [first, 0x80 | body.length, ...key, ...body];
};

test("非マスクのテキストフレームを UTF-8 の文字列として読む", () => {
  const bytes = [0x81, 0x05, ...Buffer.from("hello")];
  assert.deepEqual(decodeFrames(b64(bytes)), {
    ok: true,
    frames: [{ fin: true, opcode: 1, masked: false, payload_text: "hello" }]
  });
});

test("マスクされたテキストフレームのマスクを外す（RFC 6455 の例）", () => {
  const bytes = maskedFrame(0x81, "Hello");
  assert.deepEqual(decodeFrames(b64(bytes)), {
    ok: true,
    frames: [{ fin: true, opcode: 1, masked: true, payload_text: "Hello" }]
  });
});

test("バイナリフレームは payload_base64 を持ち、payload_text は持たない", () => {
  const bytes = [0x82, 0x03, 0x01, 0x02, 0xff];
  assert.deepEqual(decodeFrames(b64(bytes)), {
    ok: true,
    frames: [{ fin: true, opcode: 2, masked: false, payload_base64: b64([1, 2, 0xff]) }]
  });
});

test("FIN が 0 の断片は fin:false として読む", () => {
  const bytes = [0x01, 0x02, 0x61, 0x62, 0x80, 0x01, 0x63];
  const result = decodeFrames(b64(bytes));
  assert.equal(result.ok, true);
  assert.deepEqual(result.frames, [
    { fin: false, opcode: 1, masked: false, payload_text: "ab" },
    { fin: true, opcode: 0, masked: false, payload_base64: b64([0x63]) }
  ]);
});

test("16bit の拡張長（126）を読む", () => {
  const payload = "a".repeat(200);
  const bytes = [0x81, 126, 0x00, 200, ...Buffer.from(payload)];
  const result = decodeFrames(b64(bytes));
  assert.equal(result.ok, true);
  assert.equal(result.frames[0].payload_text, payload);
});

test("64bit の拡張長（127）を読む", () => {
  const payload = "b".repeat(70000);
  const len = Buffer.alloc(8);
  len.writeBigUInt64BE(BigInt(payload.length));
  const bytes = [0x81, 127, ...len, ...Buffer.from(payload)];
  const result = decodeFrames(b64(bytes));
  assert.equal(result.ok, true);
  assert.equal(result.frames[0].payload_text.length, 70000);
});

test("64bit の最上位ビットが立つ長さは INVALID_LENGTH になる", () => {
  const bytes = [0x81, 127, 0x80, 0, 0, 0, 0, 0, 0, 1];
  assert.deepEqual(decodeFrames(b64(bytes)), { ok: false, reason: "INVALID_LENGTH" });
});

test("複数のフレームを先頭から順に読む", () => {
  const bytes = [0x81, 0x01, 0x61, 0x89, 0x00];
  const result = decodeFrames(b64(bytes));
  assert.equal(result.ok, true);
  assert.deepEqual(result.frames.map((f) => f.opcode), [1, 9]);
});

test("空の入力は frames が空配列の成功になる", () => {
  assert.deepEqual(decodeFrames(""), { ok: true, frames: [] });
});

test("base64 でない入力は INVALID_BASE64 になる", () => {
  assert.deepEqual(decodeFrames("abc"), { ok: false, reason: "INVALID_BASE64" });
  assert.deepEqual(decodeFrames("ab!d"), { ok: false, reason: "INVALID_BASE64" });
  assert.deepEqual(decodeFrames("gQVo=Zxs"), { ok: false, reason: "INVALID_BASE64" });
});

test("未完了のヘッダーとペイロードは INCOMPLETE_FRAME になる", () => {
  assert.deepEqual(decodeFrames(b64([0x81])), { ok: false, reason: "INCOMPLETE_FRAME" });
  assert.deepEqual(decodeFrames(b64([0x81, 126, 0x00])), { ok: false, reason: "INCOMPLETE_FRAME" });
  assert.deepEqual(decodeFrames(b64([0x81, 0x05, 0x68, 0x65])), { ok: false, reason: "INCOMPLETE_FRAME" });
  assert.deepEqual(decodeFrames(b64([0x81, 0x80 | 1, 0x01, 0x02])), { ok: false, reason: "INCOMPLETE_FRAME" });
});

test("予約ビット RSV1〜RSV3 が立つと RESERVED_BITS になる", () => {
  for (const bit of [0x40, 0x20, 0x10]) {
    assert.deepEqual(decodeFrames(b64([0x81 | bit, 0x00])), { ok: false, reason: "RESERVED_BITS" });
  }
});

test("予約済みのオペコードは RESERVED_OPCODE になる", () => {
  assert.deepEqual(decodeFrames(b64([0x83, 0x00])), { ok: false, reason: "RESERVED_OPCODE" });
  assert.deepEqual(decodeFrames(b64([0x8b, 0x00])), { ok: false, reason: "RESERVED_OPCODE" });
});

test("長さ 126 を超える制御フレームは CONTROL_FRAME_TOO_LARGE になる", () => {
  // 制御フレームは 16bit 長で 126 バイトを宣言する
  const bytes = [0x89, 126, 0x00, 126, ...Buffer.alloc(126)];
  assert.deepEqual(decodeFrames(b64(bytes)), { ok: false, reason: "CONTROL_FRAME_TOO_LARGE" });
});

test("長さ 125 の制御フレームは読める", () => {
  const bytes = [0x89, 125, ...Buffer.alloc(125)];
  const result = decodeFrames(b64(bytes));
  assert.equal(result.ok, true);
  assert.equal(result.frames[0].opcode, 9);
});

test("ペイロードが 1MiB を超えると TOO_LARGE になる", () => {
  // 宣言された長さだけで判定するため、本体が無くても失敗する
  const len = Buffer.alloc(8);
  len.writeBigUInt64BE(BigInt(1024 * 1024 + 1));
  assert.deepEqual(decodeFrames(b64([0x82, 127, ...len])), { ok: false, reason: "TOO_LARGE" });
});

test("ペイロードがちょうど 1MiB なら上限内として読む", () => {
  const len = Buffer.alloc(8);
  len.writeBigUInt64BE(BigInt(1024 * 1024));
  const payload = Buffer.alloc(1024 * 1024, 0x41);
  const result = decodeFrames(b64([0x82, 127, ...len, ...payload]));
  assert.equal(result.ok, true);
  assert.equal(result.frames[0].payload_base64.length, Math.ceil(1024 * 1024 / 3) * 4);
});

test("テキストフレームの不正な UTF-8 は INVALID_UTF8 になる", () => {
  assert.deepEqual(decodeFrames(b64([0x81, 0x01, 0xff])), { ok: false, reason: "INVALID_UTF8" });
});
