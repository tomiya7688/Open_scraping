import assert from "node:assert/strict";
import test from "node:test";

import { createSseParser, parseSse } from "../sse-parser.mjs";

// 文字列を 1 チャンクずつ流し、全イベントを集める
const feedChunks = (chunks) => {
  const parser = createSseParser();
  const events = [];
  for (const chunk of chunks) events.push(...parser.push(chunk));
  parser.end();
  return events;
};

test("event と data と id を読み、空行でイベントを確定する", () => {
  const events = parseSse("event: update\ndata: hello\nid: 7\n\n");
  assert.deepEqual(events, [{ event: "update", data: "hello", id: "7" }]);
});

test("event が無ければ message になる", () => {
  assert.deepEqual(parseSse("data: x\n\n"), [{ event: "message", data: "x", id: "" }]);
});

test("複数行の data は改行で連結される", () => {
  // 3 行目は値が空の data なので、末尾に空の行が連結される
  assert.deepEqual(parseSse("data: a\ndata: b\ndata\n\n"), [
    { event: "message", data: "a\nb\n", id: "" }
  ]);
});

test("data が空の行だけでも 1 件として確定する", () => {
  assert.deepEqual(parseSse("data\n\n"), [{ event: "message", data: "", id: "" }]);
});

test("LF と CRLF と CR を行区切りとして扱う", () => {
  const expected = [{ event: "message", data: "a", id: "" }, { event: "message", data: "b", id: "" }];
  assert.deepEqual(parseSse("data: a\n\ndata: b\n\n"), expected);
  assert.deepEqual(parseSse("data: a\r\n\r\ndata: b\r\n\r\n"), expected);
  assert.deepEqual(parseSse("data: a\r\rdata: b\r\r"), expected);
  assert.deepEqual(parseSse("data: a\r\n\ndata: b\r\r"), expected);
});

test("複数行の data は CRLF でも改行 1 個で連結される", () => {
  assert.deepEqual(parseSse("data: one\r\ndata: two\r\n\r\n"), [
    { event: "message", data: "one\ntwo", id: "" }
  ]);
});

test("コロンで始まる行はコメントとして無視する", () => {
  assert.deepEqual(parseSse(": keep-alive\n\ndata: x\n: note\n\n"), [
    { event: "message", data: "x", id: "" }
  ]);
});

test("コロンの後の空白は 1 個だけ取り除く", () => {
  assert.deepEqual(parseSse("data:  x\n\n"), [{ event: "message", data: " x", id: "" }]);
  assert.deepEqual(parseSse("data:x\n\n"), [{ event: "message", data: "x", id: "" }]);
});

test("id は次のイベントにも引き継がれ、NUL を含む id は無視する", () => {
  const events = parseSse("id: 1\ndata: a\n\ndata: b\n\nid: 2\u00003\ndata: c\n\n");
  assert.deepEqual(events.map((e) => e.id), ["1", "1", "1"]);
});

test("不明なフィールドは無視し、データが無い空行はイベントにならない", () => {
  assert.deepEqual(parseSse("foo: bar\n\nevent: ignored\n\ndata: x\n\n"), [
    { event: "message", data: "x", id: "" }
  ]);
});

test("空行の前に data が無ければ種別を次のイベントへ持ち越さない", () => {
  assert.deepEqual(parseSse("event: old\n\ndata: x\n\n"), [
    { event: "message", data: "x", id: "" }
  ]);
});

test("末尾の未確定イベントは捨てる", () => {
  assert.deepEqual(parseSse("data: a\n\ndata: b\n"), [{ event: "message", data: "a", id: "" }]);
  assert.deepEqual(parseSse("data: a\n\ndata: b"), [{ event: "message", data: "a", id: "" }]);
});

test("末尾の CR だけで行が閉じられてイベントが確定する", () => {
  assert.deepEqual(parseSse("data: x\r\r"), [{ event: "message", data: "x", id: "" }]);
});

test("retry は数字だけの値を有効にし、それ以外は無視する", () => {
  const parser = createSseParser();
  parser.push("retry: 3000\n\n");
  assert.equal(parser.retry, 3000);
  parser.push("retry: 12ms\n\n");
  assert.equal(parser.retry, 3000);
  parser.push("retry:\n\n");
  assert.equal(parser.retry, 3000);
  parser.push("retry: -1\n\n");
  assert.equal(parser.retry, 3000);
  parser.push("retry: 500\n\n");
  assert.equal(parser.retry, 500);
});

test("retry が無ければ undefined", () => {
  assert.equal(createSseParser().retry, undefined);
});

test("先頭の BOM は取り除く", () => {
  assert.deepEqual(parseSse("\uFEFFdata: x\n\n"), [{ event: "message", data: "x", id: "" }]);
});

test("チャンク境界が任意の位置でも全体解析と同じ結果になる（2 分割）", () => {
  const text = "id: 9\r\nevent: tick\r\ndata: first\r\ndata: line\r\n\r\n: c\n\rdata: second\r\r";
  const whole = parseSse(text);
  assert.equal(whole.length, 2);
  for (let cut = 0; cut <= text.length; cut++) {
    assert.deepEqual(feedChunks([text.slice(0, cut), text.slice(cut)]), whole, "cut=" + cut);
  }
});

test("1 文字ずつ渡しても同じ結果になる（CRLF の途中分割を含む）", () => {
  const text = "data: a\r\n\r\ndata: b\r\ndata: c\r\n\r\nevent: e\r\ndata: d\r\r";
  assert.deepEqual(feedChunks(text.split("")), parseSse(text));
});

test("CRLF の CR と LF が別チャンクに分かれても 1 行区切りになる", () => {
  const parser = createSseParser();
  assert.deepEqual(parser.push("data: x\r"), []);
  assert.deepEqual(parser.push("\n\r"), [{ event: "message", data: "x", id: "" }]);
  assert.deepEqual(parser.push("\n"), []);
  assert.deepEqual(parser.push("data: y\r"), []);
  assert.deepEqual(parser.push("\n\n"), [{ event: "message", data: "y", id: "" }]);
});

test("チャンクに文字列以外を渡すと TypeError になる", () => {
  assert.throws(() => createSseParser().push(Buffer.from("data: x\n\n")), TypeError);
  assert.throws(() => parseSse(null), TypeError);
});
