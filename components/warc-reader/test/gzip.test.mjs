import test from "node:test";
import assert from "node:assert/strict";
import { gzipSync } from "node:zlib";
import { readWarc } from "../warc-reader.mjs";

/*
{
  "責務": { "buildWarc": "WARC 1.0 の記録を 1 件含む CRLF 形式のバイト列を作る（テスト用）" },
  "引数": { "payload": "ペイロードの文字列" },
  "戻り値": { "result": "WARC 全体の Buffer" }
}
*/
function buildWarc(payload) {
  const body = Buffer.from(payload, "utf8");
  const head = [
    "WARC/1.0",
    "WARC-Type: response",
    "WARC-Target-URI: https://example.test/",
    "WARC-Date: 2026-01-01T00:00:00Z",
    "WARC-Record-ID: <urn:uuid:00000000-0000-0000-0000-000000000001>",
    `Content-Length: ${body.length}`
  ].join("\r\n");
  return Buffer.concat([Buffer.from(head + "\r\n\r\n", "utf8"), body, Buffer.from("\r\n\r\n", "utf8")]);
}

/*
{
  "責務": { "toBase64": "バイト列を base64 文字列にする（テスト用）" },
  "引数": { "bytes": "変換するバイト列" },
  "戻り値": { "result": "base64 文字列" }
}
*/
function toBase64(bytes) {
  return Buffer.from(bytes).toString("base64");
}

test("gzip で圧縮した WARC を展開して読める", () => {
  const warc = buildWarc("hello gzip");
  const compressed = gzipSync(warc);
  assert.equal(compressed[0], 0x1f);
  assert.equal(compressed[1], 0x8b);

  const plain = readWarc(toBase64(warc));
  const fromGzip = readWarc(toBase64(compressed));
  assert.equal(fromGzip.ok, true);
  assert.deepEqual(fromGzip.records, plain.records);
  assert.equal(fromGzip.records.length, 1);
  assert.equal(fromGzip.records[0].warc_type, "response");
  assert.equal(
    Buffer.from(fromGzip.records[0].payload_base64, "base64").toString("utf8"),
    "hello gzip"
  );
});

test("壊れた gzip は invalid_gzip を返し、例外を投げない", () => {
  const compressed = gzipSync(buildWarc("broken"));
  // 途中で切れた gzip（先頭の 1f 8b は残す）
  const truncated = compressed.subarray(0, Math.floor(compressed.length / 2));
  assert.deepEqual(readWarc(toBase64(truncated)), { ok: false, reason: "invalid_gzip" });

  // 先頭だけ gzip で、中身が不正なバイト列
  const garbage = Buffer.from([0x1f, 0x8b, 0x08, 0x00, 0xff, 0xff, 0xff, 0xff]);
  assert.deepEqual(readWarc(toBase64(garbage)), { ok: false, reason: "invalid_gzip" });
});

test("展開後のサイズが上限を超えると too_large を返す", () => {
  // 圧縮すると小さいが、展開すると大きいデータ（圧縮爆弾の模擬）
  const big = buildWarc("A".repeat(200 * 1024));
  const compressed = gzipSync(big);
  assert.ok(compressed.length < big.length);

  // 既定の 64 MiB 未満なので成功する
  assert.equal(readWarc(toBase64(compressed)).ok, true);

  // 上限を小さくすると too_large になる
  assert.deepEqual(
    readWarc(toBase64(compressed), { maxDecompressedBytes: 1024 }),
    { ok: false, reason: "too_large" }
  );
});

test("既定の上限（64 MiB）を超える展開は too_large を返す", () => {
  // 64 MiB + 1 バイトの 0 埋めデータ。gzip にすると非常に小さい
  const oversize = Buffer.alloc(64 * 1024 * 1024 + 1);
  const compressed = gzipSync(oversize);
  assert.deepEqual(readWarc(toBase64(compressed)), { ok: false, reason: "too_large" });
});

test("非圧縮の入力は従来どおり読める（上限オプションの影響を受けない）", () => {
  const warc = buildWarc("plain");
  const result = readWarc(toBase64(warc), { maxDecompressedBytes: 1 });
  assert.equal(result.ok, true);
  assert.equal(result.records.length, 1);
});
