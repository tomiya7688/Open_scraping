import assert from "node:assert/strict";
import test from "node:test";

import { classifyMedia } from "../media-format-registry.mjs";

// 目的: candidate がオブジェクトでない入力（null・undefined・文字列・配列・数値）は TypeError になること
test("candidate がオブジェクトでなければ TypeError になる", () => {
  for (const input of [null, undefined, "a.mp4", [], 42]) {
    assert.throws(() => classifyMedia(input), TypeError, String(input));
  }
});

// 目的: 空のオブジェクトは形式不明として unsupported-format になり、data_kind が null になること
test("空のオブジェクトは unsupported-format になる", () => {
  const result = classifyMedia({});
  assert.equal(result.format, "unknown");
  assert.equal(result.supported, false);
  assert.equal(result.data_kind, null);
  assert.equal(result.reason, "unsupported-format");
});

// 目的: 10万文字の URL の末尾が .mp4 でも例外なく mp4 として判定されること
test("10万文字の URL でも拡張子から mp4 を判定する", () => {
  const url = "https://e.com/" + "a".repeat(100_000) + ".mp4";
  const result = classifyMedia({ url });
  assert.equal(result.format, "mp4");
  assert.equal(result.reason, "supported");
});

// 目的: 拡張子・MIME・URL の形式が食い違う時は mismatch になり、安全側で supported が false になること
test("形式の食い違いは mismatch になり supported は false", () => {
  const result = classifyMedia({ url: "https://e.com/a.mp4", extension: "webm", mime: "video/mp4" });
  assert.equal(result.mismatch, true);
  assert.equal(result.reason, "mismatch");
  assert.equal(result.supported, false);
});

// 目的: codecs に文字列・配列・空の値を入れても型で落ちず、対応外のコーデックは unsupported-codec になること
test("codecs の型と値の扱いが安全である", () => {
  assert.equal(classifyMedia({ url: "a.mp4", codecs: "avc1.640028, mp4a.40.2" }).supported, true);
  assert.equal(classifyMedia({ url: "a.mp4", codecs: [] }).supported, true);
  assert.equal(classifyMedia({ url: "a.mp4", codecs: "" }).supported, true);
  assert.equal(classifyMedia({ url: "a.mp4", codecs: "theora" }).reason, "unsupported-codec");
  assert.equal(classifyMedia({ url: "a.mp4", codecs: 42 }).reason, "unsupported-codec");
});

// 目的: codecs が Object.create(null) のような文字列化できない値でも例外にならないこと
test("文字列化できない codecs でも例外にならない", () => {
  const hostile = Object.create(null);
  assert.doesNotThrow(() => classifyMedia({ url: "a.mp4", codecs: hostile }));
});

// 目的: DRM の語（大文字・小文字の混在を含む）が codecs や key_system にあれば drm-out-of-scope になること
test("DRM の指定は大文字小文字によらず対象外になる", () => {
  assert.equal(classifyMedia({ url: "a.mp4", codecs: "avc1, WideVine" }).reason, "drm-out-of-scope");
  assert.equal(classifyMedia({ url: "a.mp4", key_system: "com.apple.fps.1_0" }).reason, "drm-out-of-scope");
});

// 目的: 拡張子の前の点・空白・大文字を正規化し、__proto__・constructor などの MIME は形式不明として扱うこと
test("拡張子の正規化と危険な MIME 名の扱い", () => {
  assert.equal(classifyMedia({ extension: "  .MP4 " }).format, "mp4");
  for (const mime of ["__proto__", "constructor", "toString"]) {
    assert.equal(classifyMedia({ mime }).format, "unknown", mime);
  }
  const longMime = "video/mp4; " + "x=1; ".repeat(50_000);
  assert.equal(classifyMedia({ mime: longMime }).format, "mp4");
});
