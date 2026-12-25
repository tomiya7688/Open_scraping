import assert from "node:assert/strict";
import test from "node:test";
import { gzipSync } from "node:zlib";

import { readWarc } from "../warc-reader.mjs";

/*
{
  "責務": "WARC 1.0 の記録を 1 件含む CRLF 形式のバイト列を作る（テスト用）",
  "引数": { "payload": "ペイロードの文字列", "extraHeader": "追加するヘッダー行（省略可）" },
  "戻り値": "WARC 全体の Buffer"
}
*/
function buildWarc(payload, extraHeader) {
  const body = Buffer.from(payload, "utf8");
  const lines = [
    "WARC/1.0",
    "WARC-Type: response",
    "WARC-Target-URI: https://example.test/",
    "WARC-Date: 2026-01-01T00:00:00Z",
    "WARC-Record-ID: <urn:uuid:00000000-0000-0000-0000-000000000002>",
  ];
  if (extraHeader !== undefined) lines.push(extraHeader);
  lines.push(`Content-Length: ${body.length}`);
  const head = lines.join("\r\n");
  return Buffer.concat([Buffer.from(head + "\r\n\r\n", "utf8"), body, Buffer.from("\r\n\r\n", "utf8")]);
}

/*
{
  "責務": "バイト列を base64 文字列にする（テスト用）",
  "引数": { "bytes": "変換するバイト列" },
  "戻り値": "base64 文字列"
}
*/
function toBase64(bytes) {
  return Buffer.from(bytes).toString("base64");
}

// 目的: gzip のマジックバイト 1f 8b だけの入力で例外を投げず、ok が真偽値で返ること
test("gzip の先頭 2 バイトだけでも例外なく ok:false を返す", () => {
  const result = readWarc(toBase64(Buffer.from([0x1f, 0x8b])));
  assert.equal(typeof result.ok, "boolean");
  assert.equal(result.ok, false);
  assert.equal(result.reason, "invalid_gzip");
});

// 目的: 展開後のサイズがちょうど上限のとき成功し、上限 - 1 のとき too_large になること（境界）
test("展開後サイズが上限ちょうどなら成功し、1 バイト足りなければ too_large になる", () => {
  const warc = buildWarc("boundary payload");
  const compressed = toBase64(gzipSync(warc));

  const atLimit = readWarc(compressed, { maxDecompressedBytes: warc.length });
  assert.equal(typeof atLimit.ok, "boolean");
  assert.equal(atLimit.ok, true);
  assert.equal(atLimit.records.length, 1);

  const belowLimit = readWarc(compressed, { maxDecompressedBytes: warc.length - 1 });
  assert.equal(typeof belowLimit.ok, "boolean");
  assert.deepEqual(belowLimit, { ok: false, reason: "too_large" });
});

// 目的: 展開後のサイズが上限を 1 バイト超えるとき too_large になり、例外を投げないこと（上限 + 1）
test("展開後サイズが上限 + 1 なら too_large を返す", () => {
  const warc = buildWarc("over by one");
  const compressed = toBase64(gzipSync(warc));
  const result = readWarc(compressed, { maxDecompressedBytes: warc.length - 1 });
  assert.equal(typeof result.ok, "boolean");
  assert.equal(result.ok, false);
  assert.equal(result.reason, "too_large");
});

// 目的: 壊れた gzip（ヘッダーの後がランダムなバイト・末尾欠落）で例外を投げず ok:false を返すこと
test("壊れた gzip は例外なく ok:false を返す", () => {
  const compressed = gzipSync(buildWarc("broken gzip"));
  const corrupted = Buffer.from(compressed);
  for (let i = 10; i < corrupted.length - 8; i += 3) corrupted[i] ^= 0xff;
  const corruptedResult = readWarc(toBase64(corrupted));
  assert.equal(typeof corruptedResult.ok, "boolean");
  assert.equal(corruptedResult.ok, false);

  const trailerMissing = compressed.subarray(0, compressed.length - 4);
  const truncatedResult = readWarc(toBase64(trailerMissing));
  assert.equal(typeof truncatedResult.ok, "boolean");
  assert.equal(truncatedResult.ok, false);
});

// 目的: 1 MiB を超える 1 行（長い header 値）の WARC でも例外なく ok が真偽値で返ること
test("非常に長い行を含む WARC でも例外なく ok が真偽値で返る", () => {
  const longValue = "x".repeat(1024 * 1024);
  const warc = buildWarc("long line", `X-Long: ${longValue}`);
  const plain = readWarc(toBase64(warc));
  assert.equal(typeof plain.ok, "boolean");
  assert.equal(plain.ok, true);

  const compressed = readWarc(toBase64(gzipSync(warc)));
  assert.equal(typeof compressed.ok, "boolean");
  assert.equal(compressed.ok, true);
});

// 目的: 長さだけ巨大な 1 行（区切りのない長いヘッダー行）でも例外なく ok:false を返すこと
test("区切りのない長い 1 行は例外なく失敗結果を返す", () => {
  const line = "A".repeat(1024 * 1024);
  const result = readWarc(toBase64(Buffer.from(line, "utf8")));
  assert.equal(typeof result.ok, "boolean");
  assert.equal(result.ok, false);
});
