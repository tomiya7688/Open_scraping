import assert from "node:assert/strict";
import test from "node:test";

import { decodeDataUrl } from "../data-url-decoder.mjs";

const BIG = { maxBytes: 1024 };

test("base64 のデータを復号する", () => {
  const r = decodeDataUrl("data:text/plain;base64,aGVsbG8=", BIG);
  assert.equal(r.ok, true);
  assert.equal(r.mime, "text/plain");
  assert.equal(r.bytes.toString("utf8"), "hello");
});

test("percent-encoding を復号する", () => {
  const r = decodeDataUrl("data:text/plain,a%20b%E3%81%82", BIG);
  assert.equal(r.ok, true);
  assert.equal(r.bytes.toString("utf8"), "a bあ");
});

test("percent-encoding の base64 も復号してから検査する", () => {
  // %2B は + に復号される
  const r = decodeDataUrl("data:application/octet-stream;base64,%2B%2F8=", BIG);
  assert.equal(r.ok, true);
  assert.deepEqual([...r.bytes], [0xfb, 0xff]);
});

test("mediatype 省略時は text/plain;charset=US-ASCII", () => {
  const r = decodeDataUrl("data:,hi", BIG);
  assert.equal(r.ok, true);
  assert.equal(r.mime, "text/plain;charset=US-ASCII");
  assert.equal(r.bytes.toString(), "hi");
});

test("base64 指定で mediatype も省略できる", () => {
  const r = decodeDataUrl("data:;base64,aGk=", BIG);
  assert.equal(r.ok, true);
  assert.equal(r.mime, "text/plain;charset=US-ASCII");
  assert.equal(r.bytes.toString(), "hi");
});

test("mediatype の型は小文字化し、パラメータは保つ", () => {
  const r = decodeDataUrl("data:Text/HTML;charset=UTF-8,x", BIG);
  assert.equal(r.ok, true);
  assert.equal(r.mime, "text/html;charset=UTF-8");
});

test("空のデータは空のバイト列になる", () => {
  const r = decodeDataUrl("data:;base64,", BIG);
  assert.equal(r.ok, true);
  assert.equal(r.bytes.length, 0);
});

test("data: 以外の scheme は not_data_url", () => {
  assert.deepEqual(decodeDataUrl("https://example.com/a,b", BIG), { ok: false, reason: "not_data_url" });
  assert.deepEqual(decodeDataUrl("datax:,a", BIG), { ok: false, reason: "not_data_url" });
  assert.deepEqual(decodeDataUrl("", BIG), { ok: false, reason: "not_data_url" });
});

test("大文字の DATA: も受け付ける", () => {
  const r = decodeDataUrl("DATA:text/plain;BASE64,aGk=", BIG);
  assert.equal(r.ok, true);
  assert.equal(r.mime, "text/plain");
  assert.equal(r.bytes.toString(), "hi");
});

test("不正な base64 文字は invalid_base64", () => {
  assert.deepEqual(decodeDataUrl("data:;base64,aGVs!G8=", BIG), { ok: false, reason: "invalid_base64" });
  // 空白や非ASCII（percent-encoded で入ってきた場合を含む）
  assert.deepEqual(decodeDataUrl("data:;base64,aGVs bG8=", BIG), { ok: false, reason: "invalid_base64" });
  assert.deepEqual(decodeDataUrl("data:;base64,%C3%A9AAA", BIG), { ok: false, reason: "invalid_base64" });
});

test("パディングの誤りは invalid_base64", () => {
  // 長さが4の倍数でない
  assert.deepEqual(decodeDataUrl("data:;base64,aGVsbG8", BIG), { ok: false, reason: "invalid_base64" });
  // 途中の = や余分な =
  assert.deepEqual(decodeDataUrl("data:;base64,aG=sbG8=", BIG), { ok: false, reason: "invalid_base64" });
  assert.deepEqual(decodeDataUrl("data:;base64,aGVsbG8===", BIG), { ok: false, reason: "invalid_base64" });
  // 末尾ビットが0でない非正規形
  assert.deepEqual(decodeDataUrl("data:;base64,aGk/", BIG).ok, true);
  assert.deepEqual(decodeDataUrl("data:;base64,aGl=", BIG), { ok: false, reason: "invalid_base64" });
});

test("不正な percent-encoding は invalid_input", () => {
  assert.deepEqual(decodeDataUrl("data:,abc%zz", BIG), { ok: false, reason: "invalid_input" });
  assert.deepEqual(decodeDataUrl("data:,abc%", BIG), { ok: false, reason: "invalid_input" });
});

test("カンマが無い入力は invalid_input", () => {
  assert.deepEqual(decodeDataUrl("data:text/plain", BIG), { ok: false, reason: "invalid_input" });
});

test("復号後のサイズが maxBytes を超えたら too_large", () => {
  // 3バイト（aGVsbG8= は5バイト）
  assert.deepEqual(decodeDataUrl("data:;base64,aGVsbG8=", { maxBytes: 4 }), { ok: false, reason: "too_large" });
  assert.equal(decodeDataUrl("data:;base64,aGVsbG8=", { maxBytes: 5 }).ok, true);
  assert.deepEqual(decodeDataUrl("data:,abcd", { maxBytes: 3 }), { ok: false, reason: "too_large" });
  assert.equal(decodeDataUrl("data:,abc", { maxBytes: 3 }).ok, true);
});

test("percent-encoding の復号後サイズも上限で判定する", () => {
  // %E3%81%82 は3バイトに復号される
  assert.deepEqual(decodeDataUrl("data:,%E3%81%82", { maxBytes: 2 }), { ok: false, reason: "too_large" });
  assert.equal(decodeDataUrl("data:,%E3%81%82", { maxBytes: 3 }).ok, true);
});

test("復号前に長さで早期に too_large を返す", () => {
  // 不正文字を含んでいても、長さ超過なら復号前に too_large
  const long = "!".repeat(100000);
  assert.deepEqual(decodeDataUrl(`data:;base64,${long}`, { maxBytes: 10 }), { ok: false, reason: "too_large" });
  assert.deepEqual(decodeDataUrl(`data:,${"a".repeat(100)}`, { maxBytes: 10 }), { ok: false, reason: "too_large" });
});

test("maxBytes が不正なら invalid_max_bytes", () => {
  for (const maxBytes of [0, -1, 1.5, NaN, Infinity, "10", null, undefined]) {
    assert.deepEqual(decodeDataUrl("data:,a", { maxBytes }), { ok: false, reason: "invalid_max_bytes" }, String(maxBytes));
  }
  assert.deepEqual(decodeDataUrl("data:,a"), { ok: false, reason: "invalid_max_bytes" });
  assert.deepEqual(decodeDataUrl("data:,a", null), { ok: false, reason: "invalid_max_bytes" });
});

test("入力が文字列でなければ invalid_input、例外は投げない", () => {
  for (const input of [null, undefined, 1, Buffer.from("data:,a"), {}]) {
    assert.deepEqual(decodeDataUrl(input, BIG), { ok: false, reason: "invalid_input" });
  }
});
