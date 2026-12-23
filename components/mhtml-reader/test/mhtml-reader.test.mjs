import assert from "node:assert/strict";
import test from "node:test";

import { readMhtml } from "../mhtml-reader.mjs";

// テスト用に、2 パートを持つ MHTML を組み立てる（改行は CRLF）
const twoPartMhtml = () =>
  [
    "MIME-Version: 1.0",
    'Content-Type: multipart/related; boundary="----B"',
    "",
    "------B",
    "Content-Type: text/plain; charset=utf-8",
    "Content-Transfer-Encoding: 7bit",
    "Content-Location: https://example.com/a.txt",
    "",
    "hello",
    "------B",
    "Content-Type: image/png",
    "Content-Transfer-Encoding: base64",
    "Content-Location: https://example.com/a.png",
    "Content-ID: <img@example.com>",
    "",
    "iVBORw0KGgo=",
    "------B--",
    ""
  ].join("\r\n");

test("2 パートを読み、各フィールドを返す", () => {
  const result = readMhtml(twoPartMhtml());
  assert.equal(result.ok, true);
  assert.equal(result.parts.length, 2);
  assert.deepEqual(result.parts[0], {
    content_type: "text/plain",
    content_location: "https://example.com/a.txt",
    content_id: null,
    encoding: "7bit",
    body_text: "hello"
  });
});

test("バイナリ型は body_base64 を返し、body_text を含めない", () => {
  const part = readMhtml(twoPartMhtml()).parts[1];
  assert.deepEqual(part, {
    content_type: "image/png",
    content_location: "https://example.com/a.png",
    content_id: "<img@example.com>",
    encoding: "base64",
    body_base64: "iVBORw0KGgo="
  });
  assert.equal("body_text" in part, false);
});

test("quoted-printable のテキストは復号し、軟改行を除く", () => {
  const text = [
    "MIME-Version: 1.0",
    'Content-Type: multipart/related; boundary="b"',
    "",
    "--b",
    "Content-Type: text/html; charset=utf-8",
    "Content-Transfer-Encoding: quoted-printable",
    "",
    "<p>caf=C3=A9 long=",
    " line</p>",
    "--b--"
  ].join("\n");
  const part = readMhtml(text).parts[0];
  assert.equal(part.encoding, "quoted-printable");
  assert.equal(part.body_text, "<p>café long line</p>");
});

test("base64 のテキストは復号して文字列にする", () => {
  const encoded = Buffer.from("日本語のテキスト", "utf8").toString("base64");
  const text = [
    "MIME-Version: 1.0",
    'Content-Type: multipart/related; boundary="b"',
    "",
    "--b",
    "Content-Type: text/plain; charset=utf-8",
    "Content-Transfer-Encoding: base64",
    "",
    encoded,
    "--b--"
  ].join("\r\n");
  assert.equal(readMhtml(text).parts[0].body_text, "日本語のテキスト");
});

test("quoted-printable のバイナリ型は base64 にして返す", () => {
  const text = [
    "MIME-Version: 1.0",
    'Content-Type: multipart/related; boundary="b"',
    "",
    "--b",
    "Content-Type: application/octet-stream",
    "Content-Transfer-Encoding: quoted-printable",
    "",
    "=00=FF",
    "--b--"
  ].join("\r\n");
  assert.equal(readMhtml(text).parts[0].body_base64, Buffer.from([0x00, 0xff]).toString("base64"));
});

test("Content-Type と転送エンコーディングが無い時は text/plain と 7bit にする", () => {
  const text = [
    "MIME-Version: 1.0",
    'Content-Type: multipart/related; boundary="b"',
    "",
    "--b",
    "",
    "plain body",
    "--b--"
  ].join("\n");
  const part = readMhtml(text).parts[0];
  assert.deepEqual(part, {
    content_type: "text/plain",
    content_location: null,
    content_id: null,
    encoding: "7bit",
    body_text: "plain body"
  });
});

test("折り返したヘッダーを連結して読む", () => {
  const text = [
    "MIME-Version: 1.0",
    'Content-Type: multipart/related;',
    '  boundary="b"',
    "",
    "--b",
    "Content-Type: text/html;",
    "  charset=utf-8",
    "Content-Location: https://example.com/",
    "",
    "<html></html>",
    "--b--"
  ].join("\n");
  const result = readMhtml(text);
  assert.equal(result.ok, true);
  assert.equal(result.parts[0].body_text, "<html></html>");
});

test("未知の転送エンコーディングは binary として扱う", () => {
  const text = [
    "MIME-Version: 1.0",
    'Content-Type: multipart/related; boundary="b"',
    "",
    "--b",
    "Content-Type: text/plain",
    "Content-Transfer-Encoding: x-unknown",
    "",
    "raw",
    "--b--"
  ].join("\n");
  const part = readMhtml(text).parts[0];
  assert.equal(part.encoding, "binary");
  assert.equal(part.body_text, "raw");
});

test("MIME-Version が無い入力は NOT_MHTML", () => {
  const text = 'Content-Type: multipart/related; boundary="b"\r\n\r\n--b\r\n\r\nx\r\n--b--';
  assert.deepEqual(readMhtml(text), { ok: false, reason: "NOT_MHTML" });
});

test("boundary が無い入力は NOT_MHTML", () => {
  const text = "MIME-Version: 1.0\r\nContent-Type: multipart/related\r\n\r\nx";
  assert.deepEqual(readMhtml(text), { ok: false, reason: "NOT_MHTML" });
});

test("文字列でない入力は INVALID_INPUT", () => {
  assert.deepEqual(readMhtml(undefined), { ok: false, reason: "INVALID_INPUT" });
  assert.deepEqual(readMhtml(123), { ok: false, reason: "INVALID_INPUT" });
});

test("8MiB を超える入力は TOO_LARGE", () => {
  const text = "a".repeat(8 * 1024 * 1024 + 1);
  assert.deepEqual(readMhtml(text), { ok: false, reason: "TOO_LARGE" });
});

test("パートが 500 個までは読め、501 個で TOO_MANY_PARTS", () => {
  const build = (count) => {
    const lines = ["MIME-Version: 1.0", 'Content-Type: multipart/related; boundary="b"', ""];
    for (let index = 0; index < count; index += 1) {
      lines.push("--b", "Content-Type: text/plain", "", "x");
    }
    lines.push("--b--");
    return lines.join("\n");
  };
  const ok = readMhtml(build(500));
  assert.equal(ok.ok, true);
  assert.equal(ok.parts.length, 500);
  assert.deepEqual(readMhtml(build(501)), { ok: false, reason: "TOO_MANY_PARTS" });
});
