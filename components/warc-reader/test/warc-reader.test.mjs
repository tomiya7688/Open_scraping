import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { readWarc } from "../warc-reader.mjs";

// 部品ディレクトリ（このファイルは components/warc-reader/test/ にある）
const componentDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
// 契約パッケージのビルド成果物（wiring テストと同じ参照先）
const contractsIndex = resolve(componentDir, "..", "..", "packages", "contracts", "dist", "index.js");

/*
{
  "責務": { "toBase64": "テキストを UTF-8 の base64 文字列にする（テスト用）" },
  "引数": { "text": "変換する文字列" },
  "戻り値": { "result": "base64 文字列" }
}
*/
function toBase64(text) {
  return Buffer.from(text, "utf8").toString("base64");
}

/*
{
  "責務": { "buildRecord": "WARC 1.0 の 1 記録を CRLF 形式の文字列にする（テスト用）" },
  "処理": [
    "版行と各ヘッダー行を CRLF で連結する",
    "Content-Length は payload の実バイト数（override が無い時）にする",
    "ヘッダー終端、ペイロード、CRLF CRLF の順に連結する"
  ],
  "引数": {
    "headers": "ヘッダー名と値の配列（Content-Length は自動付与されるので含めない）",
    "payload": "ペイロード文字列",
    "contentLength": "省略可能。Content-Length の値を明示的に指定する（不正値の検査用）"
  },
  "戻り値": { "result": "1 記録分の文字列" }
}
*/
function buildRecord(headers, payload = "", contentLength) {
  const length = contentLength ?? Buffer.byteLength(payload, "utf8");
  const lines = ["WARC/1.0", ...headers.map(([name, value]) => name + ": " + value)];
  lines.push("Content-Length: " + length);
  return lines.join("\r\n") + "\r\n\r\n" + payload + "\r\n\r\n";
}

// 標準的な記録（warcinfo）
const WARCINFO = buildRecord(
  [
    ["WARC-Type", "warcinfo"],
    ["WARC-Date", "2026-01-01T00:00:00Z"],
    ["WARC-Record-ID", "<urn:uuid:11111111-1111-1111-1111-111111111111>"],
    ["Content-Type", "application/warc-fields"]
  ],
  "software: test\r\n"
);

// 標準的な記録（response）
const RESPONSE = buildRecord(
  [
    ["WARC-Type", "response"],
    ["WARC-Target-URI", "https://example.com/a"],
    ["WARC-Date", "2026-01-01T00:00:01Z"],
    ["WARC-Record-ID", "<urn:uuid:22222222-2222-2222-2222-222222222222>"],
    ["Content-Type", "application/http;msgtype=response"]
  ],
  "HTTP/1.1 200 OK\r\n\r\n<html>日本語</html>"
);

test("複数レコードを順に読み、ヘッダーとペイロードを取り出す", () => {
  const r = readWarc(toBase64(WARCINFO + RESPONSE));
  assert.equal(r.ok, true);
  assert.equal(r.records.length, 2);

  assert.equal(r.records[0].warc_type, "warcinfo");
  assert.equal(r.records[0].target_uri, null);
  assert.equal(r.records[0].date, "2026-01-01T00:00:00Z");
  assert.equal(r.records[0].record_id, "<urn:uuid:11111111-1111-1111-1111-111111111111>");
  assert.equal(
    Buffer.from(r.records[0].payload_base64, "base64").toString("utf8"),
    "software: test\r\n"
  );

  assert.equal(r.records[1].warc_type, "response");
  assert.equal(r.records[1].target_uri, "https://example.com/a");
  assert.equal(r.records[1].content_length, Buffer.byteLength("HTTP/1.1 200 OK\r\n\r\n<html>日本語</html>", "utf8"));
  assert.equal(
    Buffer.from(r.records[1].payload_base64, "base64").toString("utf8"),
    "HTTP/1.1 200 OK\r\n\r\n<html>日本語</html>"
  );
});

test("未知の WARC-Type は文字列のまま通す", () => {
  const r = readWarc(toBase64(buildRecord([["WARC-Type", "x-custom-kind"]], "abc")));
  assert.equal(r.ok, true);
  assert.equal(r.records[0].warc_type, "x-custom-kind");
});

test("任意ヘッダーが無ければ null、ヘッダー名は大文字小文字を区別しない", () => {
  const r = readWarc(toBase64(buildRecord([["warc-type", "metadata"]], "")));
  assert.equal(r.ok, true);
  assert.equal(r.records[0].warc_type, "metadata");
  assert.equal(r.records[0].target_uri, null);
  assert.equal(r.records[0].date, null);
  assert.equal(r.records[0].record_id, null);
  assert.equal(r.records[0].content_length, 0);
  assert.equal(r.records[0].payload_base64, "");
});

test("空の入力は記録 0 件の成功", () => {
  const r = readWarc("");
  assert.equal(r.ok, true);
  assert.deepEqual(r.records, []);
});

test("Content-Length が数字でない場合は INVALID_CONTENT_LENGTH", () => {
  for (const bad of ["abc", "-1", "+5", "1.5", "0x10"]) {
    const r = readWarc(toBase64(buildRecord([["WARC-Type", "resource"]], "hello", bad)));
    assert.equal(r.ok, false, "値 " + JSON.stringify(bad));
    assert.equal(r.reason, "INVALID_CONTENT_LENGTH");
    assert.equal(r.record_index, 0);
  }
});

test("Content-Length が無ければ INVALID_CONTENT_LENGTH", () => {
  const text = "WARC/1.0\r\nWARC-Type: resource\r\n\r\n\r\n\r\n";
  const r = readWarc(toBase64(text));
  assert.equal(r.ok, false);
  assert.equal(r.reason, "INVALID_CONTENT_LENGTH");
});

test("Content-Length が実際より大きい場合はペイロード不足として失敗", () => {
  const r = readWarc(toBase64(buildRecord([["WARC-Type", "resource"]], "hello", 999)));
  assert.equal(r.ok, false);
  assert.equal(r.reason, "PAYLOAD_TRUNCATED");
});

test("Content-Length が実際より小さい場合はレコード末尾の CRLF が無く失敗", () => {
  const r = readWarc(toBase64(buildRecord([["WARC-Type", "resource"]], "hello", 2)));
  assert.equal(r.ok, false);
  assert.equal(r.reason, "INVALID_RECORD_END");
});

test("2 件目の Content-Length 不正は record_index 1 で報告", () => {
  const bad = buildRecord([["WARC-Type", "resource"]], "xx", "zz");
  const r = readWarc(toBase64(WARCINFO + bad));
  assert.equal(r.ok, false);
  assert.equal(r.reason, "INVALID_CONTENT_LENGTH");
  assert.equal(r.record_index, 1);
});

test("gzip ヘッダーだけの入力は展開に失敗し invalid_gzip になる（gzip は展開して読む）", () => {
  const gzipHeader = Buffer.from([0x1f, 0x8b, 0x08, 0x00]);
  const r = readWarc(gzipHeader.toString("base64"));
  assert.equal(r.ok, false);
  assert.equal(r.reason, "invalid_gzip");
});

test("2 件目以降が gzip の場合も GZIP_NOT_SUPPORTED", () => {
  const bytes = Buffer.concat([
    Buffer.from(WARCINFO, "utf8"),
    Buffer.from([0x1f, 0x8b, 0x08, 0x00])
  ]);
  const r = readWarc(bytes.toString("base64"));
  assert.equal(r.ok, false);
  assert.equal(r.reason, "GZIP_NOT_SUPPORTED");
  assert.equal(r.record_index, 1);
});

test("版行が WARC/1.0 でなければ失敗", () => {
  const other = readWarc(toBase64("WARC/1.1\r\nWARC-Type: x\r\nContent-Length: 0\r\n\r\n\r\n\r\n"));
  assert.equal(other.reason, "UNSUPPORTED_VERSION");
  const junk = readWarc(toBase64("HELLO\r\nWARC-Type: x\r\nContent-Length: 0\r\n\r\n\r\n\r\n"));
  assert.equal(junk.reason, "INVALID_VERSION_LINE");
});

test("WARC-Type が無い、または空なら MISSING_WARC_TYPE", () => {
  const missing = readWarc(toBase64("WARC/1.0\r\nContent-Length: 0\r\n\r\n\r\n\r\n"));
  assert.equal(missing.reason, "MISSING_WARC_TYPE");
  const empty = readWarc(toBase64(buildRecord([["WARC-Type", ""]], "")));
  assert.equal(empty.reason, "MISSING_WARC_TYPE");
});

test("同じ名前のヘッダーが重複したら DUPLICATE_HEADER", () => {
  const r = readWarc(toBase64(buildRecord([["WARC-Type", "a"], ["warc-type", "b"]], "")));
  assert.equal(r.ok, false);
  assert.equal(r.reason, "DUPLICATE_HEADER");
});

test("コロンの無いヘッダー行は INVALID_HEADER", () => {
  const r = readWarc(toBase64("WARC/1.0\r\nWARC-Type resource\r\nContent-Length: 0\r\n\r\n\r\n\r\n"));
  assert.equal(r.ok, false);
  assert.equal(r.reason, "INVALID_HEADER");
});

test("ヘッダー終端が無ければ INCOMPLETE_HEADER", () => {
  const r = readWarc(toBase64("WARC/1.0\r\nWARC-Type: resource\r\n"));
  assert.equal(r.ok, false);
  assert.equal(r.reason, "INCOMPLETE_HEADER");
});

test("base64 でない入力は INVALID_BASE64、文字列でなければ INVALID_INPUT", () => {
  assert.equal(readWarc("abc").reason, "INVALID_BASE64");
  assert.equal(readWarc("@@@@").reason, "INVALID_BASE64");
  assert.equal(readWarc(null).reason, "INVALID_INPUT");
  assert.equal(readWarc(undefined).reason, "INVALID_INPUT");
});

test("manifest は validateComponentManifest で ok、operation は read_warc", async () => {
  const { validateComponentManifest } = await import(pathToFileURL(contractsIndex).href);
  const manifest = JSON.parse(readFileSync(resolve(componentDir, "manifest.json"), "utf8"));
  const v = validateComponentManifest(manifest);
  assert.equal(v.ok, true, JSON.stringify(v.errors ?? v));
  assert.equal(manifest.contracts[0].operations[0].name, "read_warc");
  assert.equal(manifest.contracts[0].id, "open-scraping.warc-reader/v1");
});
