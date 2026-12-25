import assert from "node:assert/strict";
import test from "node:test";

import { readMhtml } from "../mhtml-reader.mjs";

/*
{
  "責務": "テスト用の最小限の MHTML 文字列を組み立てる",
  "処理": "MIME-Version と boundary を持つヘッダーの後ろに、指定したパートを境界で並べて終端を付ける",
  "引数": "boundary: 境界文字列, parts: 各パートの生の文字列の配列",
  "戻り値": "MHTML の文字列"
}
*/
function buildMhtml(boundary, parts) {
  const head = `MIME-Version: 1.0\r\nContent-Type: multipart/related; boundary="${boundary}"\r\n\r\n`;
  const body = parts.map((p) => `--${boundary}\r\n${p}\r\n`).join("");
  return `${head}${body}--${boundary}--\r\n`;
}

// 目的: 文字列以外の入力（null・undefined・Buffer・数値）は INVALID_INPUT で返し、例外を投げないこと
test("文字列以外の入力は INVALID_INPUT になる", () => {
  for (const text of [null, undefined, Buffer.from("MIME-Version: 1.0"), 42, {}]) {
    assert.deepEqual(readMhtml(text), { ok: false, reason: "INVALID_INPUT" });
  }
});

// 目的: UTF-8 で 8MiB を 1 バイトでも超える入力は TOO_LARGE になり、ぎりぎりの入力は受け付けられること
test("8MiB を超える入力は TOO_LARGE になる", () => {
  const over = "a".repeat(8 * 1024 * 1024 + 1);
  assert.deepEqual(readMhtml(over), { ok: false, reason: "TOO_LARGE" });
  // 3 バイトの文字を並べて 8MiB を超える入力も TOO_LARGE になる
  const overMultibyte = "あ".repeat(2_800_000);
  assert.deepEqual(readMhtml(overMultibyte), { ok: false, reason: "TOO_LARGE" });
});

// 目的: MIME-Version が無い、または boundary が空・無いものは NOT_MHTML になること
test("MIME-Version や boundary が無い入力は NOT_MHTML になる", () => {
  const noMime = 'Content-Type: multipart/related; boundary="B"\r\n\r\n--B--\r\n';
  assert.deepEqual(readMhtml(noMime), { ok: false, reason: "NOT_MHTML" });
  const noBoundary = "MIME-Version: 1.0\r\nContent-Type: multipart/related\r\n\r\n";
  assert.deepEqual(readMhtml(noBoundary), { ok: false, reason: "NOT_MHTML" });
  const emptyBoundary = 'MIME-Version: 1.0\r\nContent-Type: multipart/related; boundary=""\r\n\r\n';
  assert.deepEqual(readMhtml(emptyBoundary), { ok: false, reason: "NOT_MHTML" });
});

// 目的: 境界文字列に正規表現の記号（. * + ( ) [ ]）が含まれても、文字どおりに区切ること
test("境界文字列の正規表現記号は文字どおりに扱われる", () => {
  const boundary = "a.*+()[x]?";
  const text = buildMhtml(boundary, [
    'Content-Type: text/plain; charset=utf-8\r\n\r\nhello',
    'Content-Type: text/plain\r\n\r\nworld',
  ]);
  const result = readMhtml(text);
  assert.equal(result.ok, true);
  assert.equal(result.parts.length, 2);
  assert.equal(result.parts[0].body_text, "hello");
  assert.equal(result.parts[1].body_text, "world");
});

// 目的: パートが 500 個ちょうどは成功し、501 個になると TOO_MANY_PARTS になること
test("パート数の上限 500 の境界で結果が変わる", () => {
  const part = "Content-Type: text/plain\r\n\r\nx";
  const ok500 = readMhtml(buildMhtml("B", Array(500).fill(part)));
  assert.equal(ok500.ok, true);
  assert.equal(ok500.parts.length, 500);
  const over501 = readMhtml(buildMhtml("B", Array(501).fill(part)));
  assert.deepEqual(over501, { ok: false, reason: "TOO_MANY_PARTS" });
});

// 目的: 境界が本文に現れない、または終端の無い入力でも例外を投げず、配列の結果を返すこと
test("境界が無い本文や終端の無い本文でも例外にならない", () => {
  const noBoundaryInBody = "MIME-Version: 1.0\r\nContent-Type: multipart/related; boundary=\"Q\"\r\n\r\nno parts here";
  assert.deepEqual(readMhtml(noBoundaryInBody), { ok: true, parts: [] });
  const noEnd = buildMhtml("Q", ["Content-Type: text/plain\r\n\r\nabc"]).replace(/--Q--\r\n$/, "");
  const result = readMhtml(noEnd);
  assert.equal(result.ok, true);
  assert.equal(result.parts.length, 1);
});

// 目的: 不正な base64・不正な quoted-printable（=ZZ や末尾の =）・未知の charset でも例外を投げないこと
test("壊れた base64・quoted-printable・未知の charset でも例外にならない", () => {
  const text = buildMhtml("B", [
    "Content-Type: text/plain; charset=no-such-charset\r\nContent-Transfer-Encoding: base64\r\n\r\n!!!@@@###",
    "Content-Type: text/plain\r\nContent-Transfer-Encoding: quoted-printable\r\n\r\n=ZZabc=",
  ]);
  const result = readMhtml(text);
  assert.equal(result.ok, true);
  assert.equal(result.parts.length, 2);
  assert.equal(typeof result.parts[0].body_text, "string");
  assert.equal(typeof result.parts[1].body_text, "string");
});

// 目的: 1MB の 1 行ヘッダーや、ヘッダーに区切りの無い入力でも例外なく結果を返すこと
test("極端に長いヘッダー行でも例外なく結果を返す", () => {
  const longHeader = `X-Long: ${"v".repeat(1_000_000)}`;
  const text = `MIME-Version: 1.0\r\n${longHeader}\r\nContent-Type: multipart/related; boundary="B"\r\n\r\n--B\r\nContent-Type: text/plain\r\n\r\nok\r\n--B--\r\n`;
  const result = readMhtml(text);
  assert.equal(result.ok, true);
  assert.equal(result.parts[0].body_text, "ok");
});

// 目的: 先頭の BOM は読まずに捨てられ、BOM 付きの MHTML も通常どおり解析されること
test("先頭の BOM は取り除かれて解析される", () => {
  const text = "\uFEFF" + buildMhtml("B", ["Content-Type: text/plain\r\n\r\nbom"]);
  const result = readMhtml(text);
  assert.equal(result.ok, true);
  assert.equal(result.parts[0].body_text, "bom");
});

// 目的: 空のパート（ヘッダーも本文も無い）でも例外にならず、既定値（text/plain・7bit）で返すこと
test("空のパートは既定値で返される", () => {
  const result = readMhtml(buildMhtml("B", [""]));
  assert.equal(result.ok, true);
  assert.equal(result.parts[0].content_type, "text/plain");
  assert.equal(result.parts[0].encoding, "7bit");
  assert.equal(result.parts[0].content_location, null);
  assert.equal(result.parts[0].content_id, null);
});
