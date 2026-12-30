import assert from "node:assert/strict";
import test from "node:test";

import { decodeDataUrl } from "../data-url-decoder.mjs";

// 目的: 文字列でない input（null・undefined・Buffer・数値）を例外なく invalid_input とすること
test("文字列でない input は例外なく invalid_input", () => {
  for (const input of [null, undefined, Buffer.from("data:,a"), 42]) {
    assert.deepEqual(decodeDataUrl(input, { maxBytes: 10 }), { ok: false, reason: "invalid_input" });
  }
});

// 目的: options の不正（省略・null・0・小数・文字列・NaN・Infinity）を invalid_max_bytes とすること
test("maxBytes の不正は invalid_max_bytes", () => {
  for (const options of [undefined, null, {}, { maxBytes: 0 }, { maxBytes: 1.5 }, { maxBytes: "10" }, { maxBytes: NaN }, { maxBytes: Infinity }]) {
    assert.deepEqual(decodeDataUrl("data:,a", options), { ok: false, reason: "invalid_max_bytes" });
  }
});

// 目的: scheme と区切りの不正（空・data: 以外・カンマ無し・不正な %XX）を拒否し、大文字の DATA: は受け付けること
test("scheme と区切りと percent の不正", () => {
  const opts = { maxBytes: 10 };
  assert.deepEqual(decodeDataUrl("", opts), { ok: false, reason: "not_data_url" });
  assert.deepEqual(decodeDataUrl("http://x,a", opts), { ok: false, reason: "not_data_url" });
  assert.deepEqual(decodeDataUrl("data:", opts), { ok: false, reason: "invalid_input" });
  assert.deepEqual(decodeDataUrl("data:,%", opts), { ok: false, reason: "invalid_input" });
  assert.deepEqual(decodeDataUrl("data:,%G1", opts), { ok: false, reason: "invalid_input" });
  const upper = decodeDataUrl("DATA:,a", opts);
  assert.equal(upper.ok, true);
  assert.equal(upper.mime, "text/plain;charset=US-ASCII");
});

// 目的: 非 base64 の上限境界（論理長ちょうどは通り、1 超えは too_large）と、1MB のデータでも例外なく拒否すること
test("非 base64 のサイズ上限の境界", () => {
  const ok = decodeDataUrl("data:," + "a".repeat(10), { maxBytes: 10 });
  assert.equal(ok.ok, true);
  assert.equal(ok.bytes.length, 10);
  assert.deepEqual(decodeDataUrl("data:," + "a".repeat(10), { maxBytes: 9 }), { ok: false, reason: "too_large" });
  assert.deepEqual(decodeDataUrl("data:," + "a".repeat(1 << 20), { maxBytes: 10 }), { ok: false, reason: "too_large" });
});

// 目的: base64 の早期拒否（符号化長が上限を超える場合は復号前に too_large）と、ちょうど上限は通ることを確かめること
test("base64 の早期拒否と境界", () => {
  assert.deepEqual(decodeDataUrl("data:;base64," + "A".repeat(5), { maxBytes: 3 }), { ok: false, reason: "too_large" });
  const ok = decodeDataUrl("data:;base64," + "A".repeat(4), { maxBytes: 3 });
  assert.equal(ok.ok, true);
  assert.equal(ok.bytes.length, 3);
});

// 目的: base64 の厳格検査（末尾パディングの位置違反・非正規の末尾ビット・非 ASCII）を invalid_base64 で拒否すること
test("base64 の厳格検査", () => {
  for (const data of ["QR==", "QQ==QQ==", "QQ=", "あ"]) {
    assert.deepEqual(decodeDataUrl("data:;base64," + data, { maxBytes: 10 }), { ok: false, reason: "invalid_base64" }, data);
  }
});

// 目的: percent 復号後の実バイト数で上限を判定すること（絵文字は論理長 1 でも 4 バイト）と、mediatype の小文字化とパラメータの保持
test("復号後のバイト数の上限と mediatype の正規化", () => {
  assert.deepEqual(decodeDataUrl("data:,%F0%9F%98%80", { maxBytes: 3 }), { ok: false, reason: "too_large" });
  const four = decodeDataUrl("data:,%F0%9F%98%80", { maxBytes: 4 });
  assert.equal(four.ok, true);
  assert.deepEqual(four.bytes, Buffer.from([0xf0, 0x9f, 0x98, 0x80]));
  assert.deepEqual(decodeDataUrl("data:,😀", { maxBytes: 3 }), { ok: false, reason: "too_large" });
  assert.equal(decodeDataUrl("data:TEXT/HTML;CHARSET=utf-8,x", { maxBytes: 10 }).mime, "text/html;CHARSET=utf-8");
  assert.equal(decodeDataUrl("data:;,x", { maxBytes: 10 }).mime, "text/plain;charset=US-ASCII");
});
