import assert from "node:assert/strict";
import test from "node:test";

import { inspectCapture } from "../render-capture-decoder.mjs";

/*
{
  "責務": "テスト用に PNG の先頭 33 バイト（シグネチャと IHDR）を base64 で作る",
  "処理": "シグネチャ、チャンク長、型、幅、高さ、ビット深度、色種の順に並べる。CRC は検査されないため 0 のまま",
  "引数": "opts: { width, height, bitDepth, colorType, chunkLength, type }（省略時は 1x1、8 ビット、色種 2、IHDR）",
  "戻り値": "base64 文字列"
}
*/
function makePng({ width = 1, height = 1, bitDepth = 8, colorType = 2, chunkLength = 13, type = "IHDR" } = {}) {
  const buf = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(buf, 0);
  buf.writeUInt32BE(chunkLength, 8);
  buf.write(type, 12, "ascii");
  buf.writeUInt32BE(width, 16);
  buf.writeUInt32BE(height, 20);
  buf[24] = bitDepth;
  buf[25] = colorType;
  return buf.toString("base64");
}

/*
{
  "責務": "テスト用に JPEG の先頭（SOI と SOF0）を base64 で作る",
  "処理": "FF D8 の後に SOF0 セグメント（長さ 17、精度 8、高さ、幅）を並べ、続けて 0 で埋める",
  "引数": "opts: { width, height }（省略時は 32 x 16）",
  "戻り値": "base64 文字列"
}
*/
function makeJpeg({ width = 32, height = 16 } = {}) {
  const head = Buffer.from([0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08]);
  const dims = Buffer.alloc(4);
  dims.writeUInt16BE(height, 0);
  dims.writeUInt16BE(width, 2);
  return Buffer.concat([head, dims, Buffer.alloc(11)]).toString("base64");
}

// 目的: inputs が null・未定義・文字列・数値の時は invalid_input になること
test("inputs がオブジェクトでなければ invalid_input", () => {
  for (const inputs of [null, undefined, "x", 42]) {
    assert.deepEqual(inspectCapture(inputs), { ok: false, reason: "invalid_input" });
  }
});

// 目的: max_base64_length が正の整数でない（0・負・小数・文字列・null・NaN・無限大）時は invalid_max_length になること
test("max_base64_length が不正なら invalid_max_length", () => {
  for (const max of [0, -1, 1.5, "10", null, NaN, Infinity]) {
    const r = inspectCapture({ data_base64: makePng(), max_base64_length: max });
    assert.equal(r.reason, "invalid_max_length", String(max));
  }
});

// 目的: data_base64 が無い・文字列でない時は missing_data_base64、空文字は empty_data_base64 になること
test("data_base64 の欠落・型違い・空を区別する", () => {
  for (const data of [undefined, null, 42, ["iVBOR"]]) {
    assert.equal(inspectCapture({ data_base64: data }).reason, "missing_data_base64", String(data));
  }
  assert.equal(inspectCapture({ data_base64: "" }).reason, "empty_data_base64");
});

// 目的: 長さの上限ちょうどは通り、1 文字でも超えると capture_too_large になること（境界）
test("長さの上限の境界", () => {
  const data = makePng();
  assert.equal(inspectCapture({ data_base64: data, max_base64_length: data.length }).ok, true);
  assert.equal(inspectCapture({ data_base64: data, max_base64_length: data.length - 1 }).reason, "capture_too_large");
});

// 目的: 正規の base64 でない文字列（長さが4の倍数でない・空白を含む・末尾の余りビットが非0・記号だけ）は invalid_base64 になり、未対応の形式は unsupported_format になること
test("正規でない base64 と未対応の形式", () => {
  const good = makePng();
  const badBase64 = [good.slice(0, -1), good.slice(0, 8) + " " + good.slice(9), "AB==", "@@@@"];
  for (const data of badBase64) {
    assert.equal(inspectCapture({ data_base64: data }).reason, "invalid_base64", data);
  }
  assert.equal(inspectCapture({ data_base64: Buffer.from("hello").toString("base64") }).reason, "unsupported_format");
});

// 目的: PNG の寸法の境界（1 と 2^31-1 は通り、0・2^31・2^32-1 は invalid_dimensions）と、ヘッダー不正（組み合わせ・チャンク・シグネチャのみ）を正しい reason で返すこと
test("PNG の寸法の境界とヘッダーの不正", () => {
  assert.deepEqual(inspectCapture({ data_base64: makePng({ width: 0x7fffffff, height: 1 }) }), {
    ok: true,
    value: { format: "png", width: 0x7fffffff, height: 1, mismatch: false },
  });
  for (const [width, height] of [
    [0, 1],
    [1, 0],
    [0x80000000, 1],
    [1, 0xffffffff],
  ]) {
    assert.equal(inspectCapture({ data_base64: makePng({ width, height }) }).reason, "invalid_dimensions", `${width}x${height}`);
  }
  const badHeaders = [
    makePng({ colorType: 3, bitDepth: 16 }),
    makePng({ colorType: 7 }),
    makePng({ chunkLength: 12 }),
    makePng({ type: "IDAT" }),
  ];
  for (const data of badHeaders) {
    assert.equal(inspectCapture({ data_base64: data }).reason, "invalid_png_header");
  }
  // シグネチャだけで 33 バイトに満たない
  const sigOnly = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).toString("base64");
  assert.equal(inspectCapture({ data_base64: sigOnly }).reason, "invalid_png_header");
});

// 目的: JPEG の不正（セグメント長 0・幅や高さ 0・SOF 無し・FF だけ・SOS の早着）を正しい reason で返すこと
test("JPEG の不正なマーカーと寸法", () => {
  const seg0 = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x00]).toString("base64");
  assert.equal(inspectCapture({ data_base64: seg0 }).reason, "invalid_jpeg_marker");
  assert.equal(inspectCapture({ data_base64: makeJpeg({ width: 0, height: 16 }) }).reason, "invalid_dimensions");
  assert.equal(inspectCapture({ data_base64: makeJpeg({ width: 32, height: 0 }) }).reason, "invalid_dimensions");
  const padOnly = Buffer.concat([Buffer.from([0xff, 0xd8]), Buffer.alloc(1000, 0xff)]).toString("base64");
  assert.equal(inspectCapture({ data_base64: padOnly }).reason, "jpeg_sof_not_found");
  const sos = Buffer.from([0xff, 0xd8, 0xff, 0xda, 0x00, 0x02]).toString("base64");
  assert.equal(inspectCapture({ data_base64: sos }).reason, "jpeg_sof_not_found");
});

// 目的: 宣言 MIME の食い違いを判定し、型違い（数値・配列・オブジェクト）は invalid_mime、null・空・octet-stream は食い違いなしとすること
test("mime の扱い", () => {
  const png = makePng();
  const jpeg = makeJpeg();
  assert.equal(inspectCapture({ data_base64: jpeg, mime: "image/jpeg" }).value.mismatch, false);
  assert.equal(inspectCapture({ data_base64: jpeg, mime: "IMAGE/JPEG; charset=x" }).value.mismatch, false);
  assert.equal(inspectCapture({ data_base64: jpeg, mime: "image/png" }).value.mismatch, true);
  assert.equal(inspectCapture({ data_base64: png, mime: "text/plain" }).value.mismatch, true);
  for (const mime of ["", "application/octet-stream", null]) {
    assert.equal(inspectCapture({ data_base64: png, mime }).value.mismatch, false, String(mime));
  }
  for (const mime of [5, ["image/png"], {}]) {
    assert.equal(inspectCapture({ data_base64: png, mime }).reason, "invalid_mime");
  }
});
