import assert from "node:assert/strict";
import test from "node:test";

import { extractText } from "../text-extractor.mjs";

// 目的: inputs が null・非オブジェクトの時に invalid_input を返すこと
test("inputs が null や非オブジェクトなら invalid_input を返す", () => {
  for (const inputs of [null, undefined, "<p>x</p>", 42]) {
    const r = extractText(inputs);
    assert.equal(r.ok, false, String(inputs));
    assert.equal(r.reason, "invalid_input", String(inputs));
  }
});

// 目的: html が無い・型違いの時に missing_html または invalid_html を返すこと
test("html の欠落や型違いを区別して返す", () => {
  assert.equal(extractText({}).reason, "missing_html");
  assert.equal(extractText({ html: null }).reason, "missing_html");
  for (const html of [42, ["<p>"], { x: 1 }]) {
    assert.equal(extractText({ html }).reason, "invalid_html", String(html));
  }
});

// 目的: UTF-8 で 256KiB ちょうどは受け付け、1 バイトでも超えると input_too_large になること
test("256KiB の境界で受付と拒否が切り替わる", () => {
  const limit = 256 * 1024;
  assert.equal(extractText({ html: "a".repeat(limit) }).ok, true);
  assert.equal(extractText({ html: "a".repeat(limit + 1) }).reason, "input_too_large");
});

// 目的: マルチバイト文字で文字数は少なくてもバイト数が上限を超えたら拒否すること
test("マルチバイト文字はバイト数で上限判定される", () => {
  // 「あ」は UTF-8 で 3 バイト。87382 文字で 262146 バイトになり上限を超える
  const r = extractText({ html: "あ".repeat(87_382) });
  assert.equal(r.reason, "input_too_large");
  assert.equal(extractText({ html: "あ".repeat(87_381) }).ok, true);
});

// 目的: 5万段の深いネストでも例外（スタック溢れ）を投げず、結果を返すこと
test("深いネストの HTML でも例外にならない", () => {
  const html = "<div>".repeat(50_000) + "x" + "</div>".repeat(50_000);
  const r = extractText({ html });
  assert.equal(typeof r.ok, "boolean");
});

// 目的: 閉じていないコメント・script・末尾の "</" でも例外にならず ok が真であること
test("閉じていないコメントや script で例外にならない", () => {
  for (const html of ["<!--", "<script>alert(1)", "text </", "<", "<a href='x"]) {
    const r = extractText({ html });
    assert.equal(r.ok, true, html);
  }
});

// 目的: 範囲外や不正な数値文字参照（&#x110000; や巨大な 10 進数）で RangeError を投げないこと
test("範囲外の文字参照で例外にならない", () => {
  const html = "<p>&#x110000;&#99999999999;&#0;&#xD800;&amp</p>";
  const r = extractText({ html });
  assert.equal(r.ok, true);
  assert.equal(typeof JSON.stringify(r.value), "string");
});
