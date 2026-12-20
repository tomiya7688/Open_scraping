import assert from "node:assert/strict";
import test from "node:test";

import { readMp4Metadata } from "../mp4-metadata.mjs";

/*
{
  "責務": { "box": "型と中身から通常サイズ（32bit）の箱を作る" },
  "処理": [ "8 バイトのヘッダーに全長と型を書く", "中身を後ろに連結する" ],
  "引数": { "type": "4 文字の箱の型", "body": "中身の Buffer" },
  "戻り値": { "buf": "箱の Buffer" }
}
*/
function box(type, body) {
  const out = Buffer.alloc(8 + body.length);
  out.writeUInt32BE(out.length, 0);
  out.write(type, 4, "latin1");
  body.copy(out, 8);
  return out;
}

/*
{
  "責務": { "largeBox": "64bit の largesize を使う箱を作る" },
  "処理": [ "サイズ欄に 1 を書く", "16 バイトのヘッダーに全長を書く", "中身を連結する" ],
  "引数": { "type": "4 文字の箱の型", "body": "中身の Buffer" },
  "戻り値": { "buf": "箱の Buffer" }
}
*/
function largeBox(type, body) {
  const out = Buffer.alloc(16 + body.length);
  out.writeUInt32BE(1, 0);
  out.write(type, 4, "latin1");
  out.writeBigUInt64BE(BigInt(out.length), 8);
  body.copy(out, 16);
  return out;
}

// 整数を 4 バイトの Buffer にする
const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32BE(n >>> 0, 0); return b; };
// 整数を 8 バイトの Buffer にする
const u64 = (n) => { const b = Buffer.alloc(8); b.writeBigUInt64BE(BigInt(n), 0); return b; };
// 0 で埋めた Buffer
const zeros = (n) => Buffer.alloc(n);

// ftyp の中身（major brand, minor version, compatible brands）
const ftypBody = (major, compat) => Buffer.concat([Buffer.from(major, "latin1"), u32(512), ...compat.map((b) => Buffer.from(b, "latin1"))]);

// mvhd（version 0）の中身。timescale と duration だけを意味のある値にする
const mvhdV0 = (timescale, duration) => Buffer.concat([zeros(4), u32(0), u32(0), u32(timescale), u32(duration), zeros(80)]);

// mvhd（version 1）の中身
const mvhdV1 = (timescale, duration) => Buffer.concat([Buffer.from([1, 0, 0, 0]), u64(0), u64(0), u32(timescale), u64(duration), zeros(80)]);

// tkhd（version 0）の中身。幅と高さは整数（16.16 固定小数点に変換して書く）
const tkhdV0 = (width, height) => Buffer.concat([zeros(4), zeros(72), u32(width << 16), u32(height << 16)]);

// tkhd（version 1）の中身
const tkhdV1 = (width, height) => Buffer.concat([Buffer.from([1, 0, 0, 0]), zeros(84), u32(width << 16), u32(height << 16)]);

// トラックの箱。tkhd だけを持つ
const trak = (tkhd) => box("trak", box("tkhd", tkhd));

/*
{
  "責務": { "buildMp4": "検査用の最小 MP4（ftyp, moov(mvhd, trak), mdat）を組む" },
  "処理": [
    "ftyp は isom, iso2, mp41 の brand を持つ",
    "moov は mvhd（timescale 1000, duration 2500）と映像トラック（320x240）を持つ",
    "mdat は読まれない中身（壊れた箱らしき bytes を含む）を持つ"
  ],
  "引数": { "options": "{ moovBody, mdatBody } を上書きする任意の値" },
  "戻り値": { "buf": "MP4 の Buffer" }
}
*/
function buildMp4(options = {}) {
  const ftyp = box("ftyp", ftypBody("isom", ["isom", "iso2", "mp41"]));
  const moov = box("moov", options.moovBody ?? Buffer.concat([box("mvhd", mvhdV0(1000, 2500)), trak(tkhdV0(320, 240))]));
  // mdat の中身は読まれないはずなので、箱らしき不正な並びを入れておく
  const mdat = box("mdat", options.mdatBody ?? Buffer.from([0, 0, 0, 2, 0xff, 0xff, 0xff, 0xff]));
  return Buffer.concat([ftyp, moov, mdat]);
}

// 結果の metadata を取り出す。失敗なら reason を返す
const metadataOf = (buf) => {
  const r = readMp4Metadata(new Uint8Array(buf));
  return r.ok ? r.metadata : { reason: r.reason };
};

test("最小の合成 MP4 から brands・秒数・トラックの幅と高さを読む", () => {
  const r = readMp4Metadata(new Uint8Array(buildMp4()));
  assert.deepEqual(r, {
    ok: true,
    metadata: { brands: ["isom", "iso2", "mp41"], duration_seconds: 2.5, tracks: [{ width: 320, height: 240 }] }
  });
});

test("mdat の中身（不正な箱らしき bytes）は読まれない", () => {
  const buf = buildMp4({ mdatBody: Buffer.from("this is not a box at all") });
  assert.equal(readMp4Metadata(new Uint8Array(buf)).ok, true);
});

test("mvhd version 1 の 64bit duration を読む", () => {
  const buf = buildMp4({ moovBody: box("mvhd", mvhdV1(90000, 270000)) });
  assert.equal(metadataOf(buf).duration_seconds, 3);
});

test("tkhd version 1 の幅と高さを読む", () => {
  const buf = buildMp4({ moovBody: Buffer.concat([box("mvhd", mvhdV0(1000, 1000)), trak(tkhdV1(1920, 1080))]) });
  assert.deepEqual(metadataOf(buf).tracks, [{ width: 1920, height: 1080 }]);
});

test("トラックが複数ある時は入力の順に並ぶ", () => {
  const buf = buildMp4({ moovBody: Buffer.concat([box("mvhd", mvhdV0(1000, 1000)), trak(tkhdV0(640, 360)), trak(tkhdV0(0, 0))]) });
  assert.deepEqual(metadataOf(buf).tracks, [{ width: 640, height: 360 }, { width: 0, height: 0 }]);
});

test("largesize（64bit）の箱と、サイズ 0 の末尾の箱を読める", () => {
  const ftyp = box("ftyp", ftypBody("qt  ", []));
  const moov = box("moov", box("mvhd", mvhdV0(10, 25)));
  // mdat は largesize で、末尾の箱はサイズ 0（親の終端まで）
  const mdat = largeBox("mdat", Buffer.alloc(32, 0xab));
  const free = Buffer.concat([u32(0), Buffer.from("free", "latin1"), Buffer.alloc(8, 1)]);
  const r = readMp4Metadata(new Uint8Array(Buffer.concat([ftyp, moov, mdat, free])));
  assert.equal(r.ok, true);
  assert.deepEqual(r.metadata.brands, ["qt  "]);
  assert.equal(r.metadata.duration_seconds, 2.5);
});

test("largesize が入力の範囲を超えると box_out_of_range になる", () => {
  const mdat = largeBox("mdat", Buffer.alloc(16));
  // largesize を入力より大きい値に書き換える（mdat のサイズ欄は箱の先頭から 8 バイト目）
  mdat.writeBigUInt64BE(1000n, 8);
  const buf = Buffer.concat([box("ftyp", ftypBody("isom", [])), mdat]);
  assert.equal(metadataOf(buf).reason, "box_out_of_range");
});

test("largesize が 16 より小さいと invalid_box_size になる", () => {
  const buf = largeBox("mdat", Buffer.alloc(16));
  buf.writeBigUInt64BE(8n, 8);
  assert.equal(metadataOf(buf).reason, "invalid_box_size");
});

test("サイズが 8 より小さい箱は invalid_box_size になる", () => {
  const buf = Buffer.concat([box("ftyp", ftypBody("isom", [])), Buffer.from([0, 0, 0, 4, 0x6d, 0x6f, 0x6f, 0x76])]);
  assert.equal(metadataOf(buf).reason, "invalid_box_size");
});

test("サイズが入力の範囲を超える箱は box_out_of_range になる（部分的な入力）", () => {
  const full = buildMp4();
  // moov の本体を途中で切ると、moov のサイズが入力を超える
  const cut = full.subarray(0, 40);
  assert.equal(metadataOf(cut).reason, "box_out_of_range");
});

test("親の範囲を超える子箱は box_out_of_range になる", () => {
  // moov の中の mvhd のサイズを、moov の終端より大きくする
  const mvhd = box("mvhd", mvhdV0(1000, 2500));
  mvhd.writeUInt32BE(200, 0);
  const buf = buildMp4({ moovBody: mvhd });
  assert.equal(metadataOf(buf).reason, "box_out_of_range");
});

test("ヘッダーの途中で入力が終わると truncated_box_header になる", () => {
  assert.equal(metadataOf(Buffer.from([0, 0, 0])).reason, "truncated_box_header");
});

test("空の入力は empty_input になる", () => {
  assert.equal(metadataOf(Buffer.alloc(0)).reason, "empty_input");
});

test("Uint8Array でない入力は input_not_bytes になる", () => {
  assert.equal(readMp4Metadata("abc").reason, "input_not_bytes");
});

test("timescale が 0 の mvhd は invalid_timescale になる", () => {
  const buf = buildMp4({ moovBody: box("mvhd", mvhdV0(0, 2500)) });
  assert.equal(metadataOf(buf).reason, "invalid_timescale");
});

test("中身が足りない mvhd は invalid_mvhd になる", () => {
  const buf = buildMp4({ moovBody: box("mvhd", zeros(12)) });
  assert.equal(metadataOf(buf).reason, "invalid_mvhd");
});

test("未対応の mvhd version は unsupported_box_version になる", () => {
  const body = mvhdV0(1000, 2500);
  body[0] = 2;
  assert.equal(metadataOf(buildMp4({ moovBody: box("mvhd", body) })).reason, "unsupported_box_version");
});

test("中身が足りない tkhd は invalid_tkhd になる", () => {
  const buf = buildMp4({ moovBody: Buffer.concat([box("mvhd", mvhdV0(1000, 1000)), box("trak", box("tkhd", zeros(40)))]) });
  assert.equal(metadataOf(buf).reason, "invalid_tkhd");
});

test("サイズが 8 の倍数でない ftyp は invalid_ftyp になる", () => {
  const buf = Buffer.concat([box("ftyp", Buffer.from("isom\0\0\0\0\0\0", "latin1")), box("moov", box("mvhd", mvhdV0(1000, 1000)))]);
  assert.equal(metadataOf(buf).reason, "invalid_ftyp");
});

test("moov が無くても ftyp だけで成功し、秒数は null、トラックは空になる", () => {
  const buf = box("ftyp", ftypBody("isom", ["mp42"]));
  assert.deepEqual(metadataOf(buf), { brands: ["isom", "mp42"], duration_seconds: null, tracks: [] });
});
