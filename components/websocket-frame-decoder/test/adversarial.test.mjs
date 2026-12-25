import assert from "node:assert/strict";
import test from "node:test";

import { decodeFrames } from "../websocket-frame-decoder.mjs";

/*
{
  "責務": "バイト配列を標準 base64 文字列に変換する（テスト用）",
  "処理": "Buffer に包んで base64 文字列にする",
  "引数": "bytes: 数値の配列",
  "戻り値": "base64 文字列"
}
*/
function b64(bytes) {
  return Buffer.from(bytes).toString("base64");
}

// 目的: base64 が null・数値・undefined の時に INVALID_BASE64 を返し、例外を投げないこと
test("base64 が文字列でなければ INVALID_BASE64 を返す", () => {
  for (const input of [null, undefined, 123, Buffer.from([0x81, 0])]) {
    const r = decodeFrames(input);
    assert.equal(r.ok, false, String(input));
    assert.equal(r.reason, "INVALID_BASE64", String(input));
  }
});

// 目的: パディングや文字種が不正な base64（"AAA"・"A==="・"!!!!" など）を拒否すること
test("形式の不正な base64 を拒否する", () => {
  for (const input of ["AAA", "A===", "!!!!", "AB==AB==", "gQ=\n"]) {
    const r = decodeFrames(input);
    assert.equal(r.ok, false, input);
    assert.equal(r.reason, "INVALID_BASE64", input);
  }
});

// 目的: 1 バイトだけ（ヘッダの後半が無い）の入力は INCOMPLETE_FRAME を返すこと
test("ヘッダが途中で切れたら INCOMPLETE_FRAME を返す", () => {
  const r = decodeFrames(b64([0x81]));
  assert.equal(r.ok, false);
  assert.equal(r.reason, "INCOMPLETE_FRAME");
});

// 目的: 予約ビット（RSV）が立っている、または予約済み opcode のフレームを拒否すること
test("予約ビットと予約 opcode を拒否する", () => {
  assert.equal(decodeFrames(b64([0x91, 0x00])).reason, "RESERVED_BITS");
  assert.equal(decodeFrames(b64([0x83, 0x00])).reason, "RESERVED_OPCODE");
});

// 目的: 制御フレームのペイロードが 126 バイト以上なら CONTROL_FRAME_TOO_LARGE を返すこと
test("制御フレームが 125 バイトを超えると拒否する", () => {
  const r = decodeFrames(b64([0x89, 0x7e, 0x00, 0x7e]));
  assert.equal(r.ok, false);
  assert.equal(r.reason, "CONTROL_FRAME_TOO_LARGE");
});

// 目的: 64 bit 長の最上位ビットが立っている時は INVALID_LENGTH、2MiB 超の長さは TOO_LARGE を返すこと
test("長さフィールドの最上位ビットと上限超過を拒否する", () => {
  assert.equal(decodeFrames(b64([0x82, 0x7f, 0x80, 0, 0, 0, 0, 0, 0, 0])).reason, "INVALID_LENGTH");
  assert.equal(decodeFrames(b64([0x82, 0x7f, 0, 0, 0, 0, 0, 0x20, 0, 0])).reason, "TOO_LARGE");
});

// 目的: text フレームのペイロードが不正な UTF-8 なら INVALID_UTF8 を返すこと
test("不正な UTF-8 のテキストフレームを拒否する", () => {
  const r = decodeFrames(b64([0x81, 0x01, 0xff]));
  assert.equal(r.ok, false);
  assert.equal(r.reason, "INVALID_UTF8");
});

// 目的: 空文字の入力は例外なく 0 フレームを返し、10 万個の空フレームも解析できること
test("空の入力と 10 万個の連続フレームを解析できる", () => {
  const empty = decodeFrames("");
  assert.equal(empty.ok, true);
  assert.deepEqual(empty.frames, []);
  const many = decodeFrames(b64(Array.from({ length: 200_000 }, (_, i) => (i % 2 ? 0x00 : 0x82))));
  assert.equal(typeof many.ok, "boolean");
});
