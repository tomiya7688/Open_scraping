import assert from "node:assert/strict";
import test from "node:test";

import { renderOutput } from "../output-writer.mjs";

// 目的: 未対応の形式名（null・未定義・数値・配列・__proto__・大文字・空文字）は例外なく unsupported_format になること
test("未対応の形式名は unsupported_format を返す", () => {
  for (const format of [null, undefined, 42, ["txt"], "__proto__", "constructor", "MARKDOWN", ""]) {
    const r = renderOutput(format, []);
    assert.equal(r.ok, false, String(format));
    assert.equal(r.reason, "unsupported_format", String(format));
  }
});

// 目的: records が配列でない（null・未定義・配列風オブジェクト・文字列・数値）時は invalid_records になること
test("records が配列でなければ invalid_records", () => {
  for (const records of [null, undefined, "abc", { length: 1, 0: { value: "a", source: "s" } }, 42]) {
    const r = renderOutput("txt", records);
    assert.equal(r.ok, false);
    assert.equal(r.reason, "invalid_records");
  }
});

// 目的: 要素が null・文字列・出典なし・出典が空文字の時は、全形式で invalid_record と位置を返すこと
test("不正なレコードは全形式で位置付きで拒否される", () => {
  const badRecords = [
    [null],
    ["str"],
    [{ value: "a" }],
    [{ value: "a", source: "" }],
  ];
  for (const format of ["txt", "markdown", "csv", "jsonl"]) {
    for (const bad of badRecords) {
      const r = renderOutput(format, [{ value: "ok", source: "s" }, ...bad]);
      assert.deepEqual(r, { ok: false, reason: "invalid_record", index: 1 }, format);
    }
  }
});

// 目的: 循環参照と BigInt の value を jsonl に入れても例外なく、1行1レコードの JSON になること
test("循環参照と BigInt の value は jsonl で文字列化される", () => {
  const circular = {};
  circular.self = circular;
  const r = renderOutput("jsonl", [
    { value: circular, source: "https://example.com/a" },
    { value: 10n, source: "https://example.com/b" },
  ]);
  assert.equal(r.ok, true);
  const lines = r.text.split("\n");
  assert.equal(lines.length, 3); // 2 行と末尾の空文字
  assert.equal(JSON.parse(lines[0]).value, "[object Object]");
  assert.equal(JSON.parse(lines[1]).value, "10");
});

// 目的: undefined と Symbol の値、undefined の値を jsonl に入れても例外なく変換されること
test("undefined と Symbol の値は例外なく変換される", () => {
  const records = [
    { value: undefined, source: "s" },
    { value: Symbol("x"), source: "t" },
  ];
  for (const format of ["txt", "markdown", "csv", "jsonl"]) {
    const r = renderOutput(format, records);
    assert.equal(r.ok, true, format);
    assert.equal(typeof r.text, "string", format);
  }
  assert.equal(renderOutput("jsonl", [{ value: undefined, source: "s" }]).text, '{"value":null,"source":"s"}\n');
});

// 目的: 改行・引用符・カンマを含む出典と値が、各形式の規則どおりに1行・エスケープされること。出典 0 は欠落扱いにしないこと
test("改行・引用符・数値 0 の出典の扱い", () => {
  assert.equal(renderOutput("txt", [{ value: "v", source: "a\r\nb\nc" }]).text, "出典: a b c\nv\n\n");
  assert.equal(
    renderOutput("csv", [{ value: 'say "hi", ok', source: "s" }]).text,
    'value,source\r\n"say ""hi"", ok",s\r\n',
  );
  assert.equal(renderOutput("csv", [{ value: "v", source: 0 }]).text, "value,source\r\nv,0\r\n");
});

// 目的: レコード 0 件は形式ごとの空の出力になり（CSV はヘッダーのみ）、md は markdown の別名として同じ出力になること
test("レコード 0 件と md の別名", () => {
  assert.equal(renderOutput("txt", []).text, "");
  assert.equal(renderOutput("jsonl", []).text, "");
  assert.equal(renderOutput("csv", []).text, "value,source\r\n");
  const records = [{ value: "v", source: "s" }];
  assert.equal(renderOutput("md", records).text, renderOutput("markdown", records).text);
});

// 目的: 10万文字の値を markdown に入れても例外なく、全文が出力に含まれること
test("10万文字の value も全文が出力される", () => {
  const big = "x".repeat(100_000);
  const r = renderOutput("markdown", [{ value: big, source: "s" }]);
  assert.equal(r.ok, true);
  assert.ok(r.text.includes(big));
});
