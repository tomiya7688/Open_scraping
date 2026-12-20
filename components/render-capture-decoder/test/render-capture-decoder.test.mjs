import assert from "node:assert/strict";
import test from "node:test";

import { inspectCapture } from "../render-capture-decoder.mjs";

/*
{
  "責務": { "pngBase64": "合成した最小の PNG の先頭バイトを base64 にする" },
  "処理": [ "シグネチャと長さ 13 の IHDR（幅・高さ・ビット深度・色種・圧縮・フィルタ・インターレース）を並べる", "CRC は本部品が検査しないため 0 にする", "base64 文字列にする" ],
  "引数": { "width": "幅", "height": "高さ", "bitDepth": "ビット深度", "colorType": "色種" },
  "戻り値": { "result": "base64 文字列" }
}
*/
function pngBase64(width, height, bitDepth = 8, colorType = 2) {
  const ihdr = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(ihdr, 0);
  ihdr.writeUInt32BE(13, 8);
  ihdr.write("IHDR", 12, "ascii");
  ihdr.writeUInt32BE(width, 16);
  ihdr.writeUInt32BE(height, 20);
  ihdr[24] = bitDepth;
  ihdr[25] = colorType;
  return ihdr.toString("base64");
}

/*
{
  "責務": { "jpegBase64": "合成した最小の JPEG の先頭バイトを base64 にする" },
  "処理": [ "SOI・任意の APP0 セグメント・SOF0（精度・高さ・幅）を並べる", "base64 文字列にする" ],
  "引数": { "width": "幅", "height": "高さ", "withApp1": "EXIF 風の APP1 セグメントを SOF の前に入れるか" },
  "戻り値": { "result": "base64 文字列" }
}
*/
function jpegBase64(width, height, withApp1 = false) {
  const parts = [Buffer.from([0xff, 0xd8])];
  if (withApp1) {
    // APP1 セグメント（長さ 8、本体 6 バイト）
    parts.push(Buffer.from([0xff, 0xe1, 0x00, 0x08, 0x45, 0x78, 0x69, 0x66, 0x00, 0x00]));
  }
  // SOF0（長さ 11、精度 8、高さ、幅、成分数 1 と成分の 3 バイト）
  const sof = Buffer.alloc(2 + 11);
  sof[0] = 0xff;
  sof[1] = 0xc0;
  sof.writeUInt16BE(11, 2);
  sof[4] = 8;
  sof.writeUInt16BE(height, 5);
  sof.writeUInt16BE(width, 7);
  sof[9] = 1;
  sof[10] = 1;
  sof[11] = 0x11;
  sof[12] = 0;
  parts.push(sof);
  return Buffer.concat(parts).toString("base64");
}

test("PNG の寸法と形式を読む", () => {
  const r = inspectCapture({ data_base64: pngBase64(640, 480), mime: "image/png" });
  assert.deepEqual(r, { ok: true, value: { format: "png", width: 640, height: 480, mismatch: false } });
});

test("JPEG の寸法を SOF から読む（APP1 を挟んでも可）", () => {
  const r = inspectCapture({ data_base64: jpegBase64(300, 200, true), mime: "image/jpeg" });
  assert.deepEqual(r, { ok: true, value: { format: "jpeg", width: 300, height: 200, mismatch: false } });
});

test("mime が無い・空・octet-stream なら食い違いは false", () => {
  const data = pngBase64(1, 1);
  for (const mime of [undefined, null, "", "application/octet-stream", "  "]) {
    const r = inspectCapture({ data_base64: data, mime });
    assert.equal(r.ok, true, String(mime));
    assert.equal(r.value.mismatch, false, String(mime));
  }
});

test("mime のパラメータと大文字小文字は無視する", () => {
  const r = inspectCapture({ data_base64: pngBase64(1, 1), mime: "IMAGE/PNG; charset=binary" });
  assert.equal(r.value.mismatch, false);
});

test("PNG データに image/jpeg を宣言すると mismatch になる", () => {
  const r = inspectCapture({ data_base64: pngBase64(10, 10), mime: "image/jpeg" });
  assert.equal(r.ok, true);
  assert.equal(r.value.format, "png");
  assert.equal(r.value.mismatch, true);
});

test("JPEG データに image/png や image/webp を宣言すると mismatch になる", () => {
  assert.equal(inspectCapture({ data_base64: jpegBase64(10, 10), mime: "image/png" }).value.mismatch, true);
  assert.equal(inspectCapture({ data_base64: jpegBase64(10, 10), mime: "image/webp" }).value.mismatch, true);
});

test("image/jpg と image/pjpeg は JPEG として一致とみなす", () => {
  assert.equal(inspectCapture({ data_base64: jpegBase64(10, 10), mime: "image/jpg" }).value.mismatch, false);
  assert.equal(inspectCapture({ data_base64: jpegBase64(10, 10), mime: "image/pjpeg" }).value.mismatch, false);
});

test("PNG でも JPEG でもなければ unsupported_format", () => {
  const r = inspectCapture({ data_base64: Buffer.from("hello world").toString("base64") });
  assert.deepEqual(r, { ok: false, reason: "unsupported_format" });
});

test("PNG の IHDR が無い、長さが違う、色種と深度が合わないなら invalid_png_header", () => {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  // IHDR ではない最初のチャンク
  const notIhdr = Buffer.from(pngBase64(1, 1), "base64");
  notIhdr.write("IDAT", 12, "ascii");
  assert.equal(inspectCapture({ data_base64: notIhdr.toString("base64") }).reason, "invalid_png_header");
  // 長さが 13 ではない
  const badLength = Buffer.from(pngBase64(1, 1), "base64");
  badLength.writeUInt32BE(12, 8);
  assert.equal(inspectCapture({ data_base64: badLength.toString("base64") }).reason, "invalid_png_header");
  // 色種 2（RGB）にビット深度 4 は仕様外
  assert.equal(inspectCapture({ data_base64: pngBase64(1, 1, 4, 2) }).reason, "invalid_png_header");
  // 色種 9 は存在しない
  assert.equal(inspectCapture({ data_base64: pngBase64(1, 1, 8, 9) }).reason, "invalid_png_header");
  // シグネチャ部分だけで IHDR が途切れている
  assert.equal(inspectCapture({ data_base64: sig.toString("base64") }).reason, "invalid_png_header");
});

test("PNG の幅または高さが 0 なら invalid_dimensions", () => {
  assert.equal(inspectCapture({ data_base64: pngBase64(0, 10) }).reason, "invalid_dimensions");
  assert.equal(inspectCapture({ data_base64: pngBase64(10, 0) }).reason, "invalid_dimensions");
});

test("JPEG の SOF の寸法が 0 なら invalid_dimensions", () => {
  assert.equal(inspectCapture({ data_base64: jpegBase64(0, 10) }).reason, "invalid_dimensions");
  assert.equal(inspectCapture({ data_base64: jpegBase64(10, 0) }).reason, "invalid_dimensions");
});

test("SOF に届く前に終わる JPEG は jpeg_sof_not_found", () => {
  // SOI と APP1 だけ（SOS に入る前に終わる）
  const data = Buffer.from([0xff, 0xd8, 0xff, 0xe1, 0x00, 0x08, 0x45, 0x78, 0x69, 0x66, 0x00, 0x00]).toString("base64");
  assert.equal(inspectCapture({ data_base64: data }).reason, "jpeg_sof_not_found");
  // SOS（FF DA）で SOF 無しに終わる
  const sos = Buffer.from([0xff, 0xd8, 0xff, 0xda, 0x00, 0x02]).toString("base64");
  assert.equal(inspectCapture({ data_base64: sos }).reason, "jpeg_sof_not_found");
});

test("セグメントの先頭が FF でない JPEG は invalid_jpeg_marker", () => {
  // SOI の後の APP0 セグメント（長さ 4）の次が FF でない
  const data = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0xaa, 0xbb, 0xcc]).toString("base64");
  assert.equal(inspectCapture({ data_base64: data }).reason, "invalid_jpeg_marker");
});

test("data_base64 の長さが上限を超えたら capture_too_large", () => {
  const r = inspectCapture({ data_base64: pngBase64(1, 1), max_base64_length: 4 });
  assert.deepEqual(r, { ok: false, reason: "capture_too_large" });
});

test("上限は既定で 50MiB 相当の base64 長、それを超えると capture_too_large", () => {
  const limit = 50 * 1024 * 1024;
  // 上限ちょうどは上限判定を通る（その後の base64 検査で不正になる）
  assert.equal(inspectCapture({ data_base64: "A".repeat(limit) }).reason, "unsupported_format");
  assert.equal(inspectCapture({ data_base64: "A".repeat(limit + 1) }).reason, "capture_too_large");
});

test("上限は入力で変更でき、既定値より大きくも小さくもできる", () => {
  const data = pngBase64(2, 2);
  assert.equal(inspectCapture({ data_base64: data, max_base64_length: data.length }).ok, true);
  assert.equal(inspectCapture({ data_base64: data, max_base64_length: data.length - 1 }).reason, "capture_too_large");
});

test("max_base64_length が正の整数でなければ invalid_max_length", () => {
  for (const v of [0, -1, 1.5, "10", null, Number.NaN]) {
    assert.equal(inspectCapture({ data_base64: "AAAA", max_base64_length: v }).reason, "invalid_max_length", String(v));
  }
});

test("base64 の形式が不正なら invalid_base64", () => {
  assert.equal(inspectCapture({ data_base64: "@@@@" }).reason, "invalid_base64");
  // 4 の倍数でない
  assert.equal(inspectCapture({ data_base64: "QUJ" }).reason, "invalid_base64");
});

test("入力の欠落と型の誤りは理由付きで失敗する", () => {
  assert.equal(inspectCapture(null).reason, "invalid_input");
  assert.equal(inspectCapture("text").reason, "invalid_input");
  assert.equal(inspectCapture({}).reason, "missing_data_base64");
  assert.equal(inspectCapture({ data_base64: 12 }).reason, "missing_data_base64");
  assert.equal(inspectCapture({ data_base64: "" }).reason, "empty_data_base64");
  assert.equal(inspectCapture({ data_base64: pngBase64(1, 1), mime: 5 }).reason, "invalid_mime");
});
