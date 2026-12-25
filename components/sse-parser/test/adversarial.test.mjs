import assert from "node:assert/strict";
import test from "node:test";

import { createSseParser, parseSse } from "../sse-parser.mjs";

// 目的: 空文字や改行だけの入力でイベントが 0 件になり、例外にならないこと
test("空文字や改行だけの入力はイベント 0 件を返す", () => {
  assert.deepEqual(parseSse(""), []);
  assert.deepEqual(parseSse("\n\n\r\r\n"), []);
});

// 目的: push に文字列以外（null・数値・undefined・Buffer）を渡した時に TypeError を投げること
test("push に文字列以外を渡すと TypeError になる", () => {
  const parser = createSseParser();
  for (const chunk of [null, undefined, 42, Buffer.from("data: a\n\n")]) {
    assert.throws(() => parser.push(chunk), TypeError);
  }
});

// 目的: CR で切れたチャンクの次の先頭に LF があっても、1 つの改行として扱うこと
test("CR と LF がチャンク境界で分かれても 1 つの区切りになる", () => {
  const parser = createSseParser();
  const first = parser.push("data: a\r");
  const second = parser.push("\ndata: b\r\n\r\n");
  assert.deepEqual(first, []);
  assert.equal(second.length, 1);
  assert.equal(second[0].data, "a\nb");
});

// 目的: 1 文字ずつ分割して送っても、結果が一括の入力と同じ 1 件になること
test("1 文字ずつ分割したチャンクでも同じイベントになる", () => {
  const parser = createSseParser();
  const text = "event: go\ndata: abc\nid: 7\n\n";
  const events = [];
  for (const ch of text) events.push(...parser.push(ch));
  assert.equal(events.length, 1);
  assert.deepEqual(events[0], { event: "go", data: "abc", id: "7" });
});

// 目的: id に NUL を含む値は無視され、直前の有効な ID を保つこと
test("NUL を含む id は無視され ID は空のまま残る", () => {
  const events = parseSse("id: a\u0000b\ndata: x\n\n");
  assert.equal(events.length, 1);
  assert.equal(events[0].id, "");
});

// 目的: retry に数字以外（負数・小数・巨大な桁数）を渡した時の扱いが例外にならないこと
test("retry の不正な値で例外にならず retry は数値か undefined になる", () => {
  const parser = createSseParser();
  parser.push("retry: -1\n\n");
  assert.equal(parser.retry, undefined);
  parser.push("retry: 1.5\n\n");
  assert.equal(parser.retry, undefined);
  parser.push("retry: 99999999999999999999999999\n\n");
  assert.equal(typeof parser.retry, "number");
});

// 目的: JSON 由来の __proto__ や constructor という行名で Object.prototype を汚染しないこと
test("__proto__ などのフィールド名で汚染されない", () => {
  const events = parseSse("__proto__: x\nconstructor: y\ndata: z\n\n");
  assert.equal(events.length, 1);
  assert.equal(events[0].data, "z");
  assert.equal({}.x, undefined);
  assert.equal({}.y, undefined);
});

// 目的: 先頭の BOM 付きでも最初のイベントの data が正しく読めること
test("先頭の BOM を取り除いて data を読む", () => {
  const events = parseSse("\uFEFFdata: a\n\n");
  assert.equal(events[0].data, "a");
});

// 目的: 10万個のイベントや 10万行のデータを含む入力でも例外を投げず、件数が正しいこと
test("10万件の連続イベントと大量のデータ行を解析できる", () => {
  const many = parseSse("data: 1\n\n".repeat(100_000));
  assert.equal(many.length, 100_000);
  const longData = parseSse("data: a\n".repeat(100_000) + "\n");
  assert.equal(longData.length, 1);
  assert.equal(longData[0].data.split("\n").length, 100_000);
});
