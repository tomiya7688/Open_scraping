import assert from "node:assert/strict";
import test from "node:test";

import { classifyImages } from "../image-candidate-classifier.mjs";

/*
{
  "責務": "正常な画像候補を 1 件作る（テスト用の基準値）",
  "処理": "寸法 800x600、MIME image/png、URL の拡張子 png の候補を返す。上書き項目を引数で受け取り、マージする",
  "引数": "overrides: 上書きする候補のフィールド（省略可）",
  "戻り値": "画像候補オブジェクト"
}
*/
function makeCandidate(overrides = {}) {
  return {
    url: "https://example.com/a.png",
    width: 800,
    height: 600,
    mime: "image/png",
    source_kind: "img",
    is_derivative: false,
    ...overrides,
  };
}

// 目的: 配列でない入力（null・undefined・オブジェクト・文字列）は呼び出し側の誤用として TypeError になること
test("配列でない入力は TypeError になる", () => {
  for (const input of [null, undefined, {}, "candidates", 42]) {
    assert.throws(() => classifyImages(input), TypeError, String(input));
  }
});

// 目的: 要素が null・数値・配列・文字列の場合は TypeError になり、要素の型を黙って通さないこと
test("要素がオブジェクトでなければ TypeError になる", () => {
  for (const element of [null, 7, [makeCandidate()], "x.png"]) {
    assert.throws(() => classifyImages([makeCandidate(), element]), TypeError);
  }
});

// 目的: 空配列は空の classified を返し、10万件の入力では件数が入力と一致すること
test("空配列と10万件の入力で件数が一致する", () => {
  assert.deepEqual(classifyImages([]), { classified: [] });
  const big = Array.from({ length: 100_000 }, () => makeCandidate());
  const { classified } = classifyImages(big);
  assert.equal(classified.length, 100_000);
  assert.equal(classified[99_999].role, "original");
});

// 目的: 寸法に小数・負数・0・NaN・Infinity・文字列を入れても例外なく unknown になること
test("不正な寸法は unknown として扱われる", () => {
  const bad = [0, -5, 1.5, NaN, Infinity, "800", null];
  for (const value of bad) {
    const [result] = classifyImages([makeCandidate({ width: value })]).classified;
    assert.equal(result.role, "unknown", String(value));
  }
});

// 目的: 非常に大きい寸法（2^53 超）や 1 px の極端な候補でも role が例外なく決まること
test("極端な寸法の境界値で role が決まる", () => {
  const huge = classifyImages([makeCandidate({ width: Number.MAX_SAFE_INTEGER + 2, height: 1000 })]).classified[0];
  assert.equal(huge.role, "original");
  const tiny = classifyImages([makeCandidate({ width: 32, height: 10_000 })]).classified[0];
  assert.equal(tiny.role, "icon");
  const boundary = classifyImages([makeCandidate({ width: 33, height: 33, is_derivative: false })]).classified[0];
  assert.equal(boundary.role, "preview");
});

// 目的: 10万文字の URL・MIME と、URL・MIME の型違い（数値・配列・null）でも例外にならず、警告が正しく出ること
test("巨大な URL・MIME と型違いの値で例外が出ない", () => {
  const longUrl = "https://example.com/" + "a".repeat(100_000) + ".png";
  const longMime = "image/png; " + "x=1; ".repeat(20_000);
  const [a] = classifyImages([makeCandidate({ url: longUrl, mime: longMime })]).classified;
  assert.deepEqual(a.warnings, []);
  const [b] = classifyImages([makeCandidate({ url: 12345, mime: ["image/jpeg"] })]).classified;
  assert.deepEqual(b.warnings, []);
  const [c] = classifyImages([makeCandidate({ url: null, mime: null })]).classified;
  assert.deepEqual(c.warnings, []);
});

// 目的: MIME と拡張子が食い違う時だけ mime_extension_mismatch が付き、大文字とパラメータは正規化されること
test("MIME と拡張子の食い違いを正しく警告する", () => {
  const [mismatch] = classifyImages([makeCandidate({ url: "https://e.com/x.JPG", mime: "image/png" })]).classified;
  assert.deepEqual(mismatch.warnings, ["mime_extension_mismatch"]);
  const [same] = classifyImages([makeCandidate({ url: "https://e.com/x.jpg", mime: "IMAGE/JPEG; charset=x" })]).classified;
  assert.deepEqual(same.warnings, []);
});

// 目的: 循環参照を持つ候補と __proto__ の鍵を持つ候補でも例外にならず、Object.prototype が汚染されないこと
test("循環参照と __proto__ の鍵を持つ候補を安全に扱う", () => {
  const circular = makeCandidate();
  circular.self = circular;
  const { classified } = classifyImages([circular]);
  assert.equal(classified[0].role, "original");
  const payload = JSON.parse('{"url":"https://e.com/a.png","width":800,"height":600,"__proto__":{"polluted":"yes"}}');
  classifyImages([payload]);
  assert.equal({}.polluted, undefined);
});
