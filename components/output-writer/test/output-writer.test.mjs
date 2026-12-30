import assert from "node:assert/strict";
import test from "node:test";

import { renderOutput } from "../output-writer.mjs";

const URL_A = "https://example.com/a";
const URL_B = "https://example.com/b?x=1&y=2";

/*
{
  "責務": "テスト用のRFC 4180 CSV解析",
  "処理": "ダブルクォートで囲まれたフィールド内のカンマ・改行・二重ダブルクォートを解釈し、行と列の二次元配列にする",
  "引数": "text: CSV 文字列",
  "戻り値": "string[][]"
}
*/
function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') {
      quoted = true;
    } else if (c === ",") {
      row.push(field); field = "";
    } else if (c === "\r" && text[i + 1] === "\n") {
      row.push(field); rows.push(row); row = []; field = ""; i++;
    } else {
      field += c;
    }
  }
  return rows;
}

test("TXT は出典の見出し行と値を含む", () => {
  const r = renderOutput("txt", [{ value: "本文1", source: URL_A }, { value: "本文2", source: URL_B }]);
  assert.equal(r.ok, true);
  assert.equal(r.text, `出典: ${URL_A}\n本文1\n\n出典: ${URL_B}\n本文2\n\n`);
});

test("Markdown は出典を見出しにする", () => {
  const r = renderOutput("markdown", [{ value: "# 中身", source: URL_A }]);
  assert.equal(r.ok, true);
  assert.equal(r.text, `## 出典: ${URL_A}\n\n# 中身\n\n`);
});

test("md は markdown と同じ結果になる", () => {
  const recs = [{ value: "x", source: URL_A }];
  assert.deepEqual(renderOutput("md", recs), renderOutput("markdown", recs));
});

test("Markdown の見出しは出典の改行で割れない", () => {
  const r = renderOutput("md", [{ value: "v", source: "https://e.com/\nx" }]);
  assert.equal(r.text.split("\n")[0], "## 出典: https://e.com/ x");
});

test("CSV はヘッダーと CRLF 区切りで出力される", () => {
  const r = renderOutput("csv", [{ value: "a", source: URL_A }]);
  assert.equal(r.text, `value,source\r\na,${URL_A}\r\n`);
});

test("CSV はカンマ・改行・ダブルクォートを RFC 4180 でエスケープし往復できる", () => {
  const recs = [
    { value: 'said "hi", then\nleft', source: URL_A },
    { value: "plain", source: "https://e.com/?q=a,b" }
  ];
  const r = renderOutput("csv", recs);
  assert.equal(r.ok, true);
  const rows = parseCsv(r.text);
  assert.deepEqual(rows, [
    ["value", "source"],
    ['said "hi", then\nleft', URL_A],
    ["plain", "https://e.com/?q=a,b"]
  ]);
});

test("CSV の出典は必ず source 列に入る", () => {
  const r = renderOutput("csv", [{ value: "v", source: { url: URL_A, title: "t" } }]);
  const rows = parseCsv(r.text);
  assert.equal(rows.length, 2);
  assert.equal(JSON.parse(rows[1][1]).url, URL_A);
});

test("JSONL は1行1JSONで出典フィールドを持つ", () => {
  const recs = [{ value: "line1\nline2", source: URL_A }, { value: 3, source: URL_B }];
  const r = renderOutput("jsonl", recs);
  assert.equal(r.ok, true);
  const lines = r.text.split("\n");
  assert.equal(lines.length, 3);
  assert.equal(lines[2], "");
  assert.deepEqual(JSON.parse(lines[0]), { value: "line1\nline2", source: URL_A });
  assert.deepEqual(JSON.parse(lines[1]), { value: 3, source: URL_B });
});

test("JSONL は出典オブジェクトを欠落させない", () => {
  const src = { url: URL_A, fetchedAt: "2026-01-01" };
  const r = renderOutput("jsonl", [{ value: "v", source: src }]);
  assert.deepEqual(JSON.parse(r.text.trim()).source, src);
});

test("レコードが空でも各形式は成功する", () => {
  assert.equal(renderOutput("txt", []).text, "");
  assert.equal(renderOutput("md", []).text, "");
  assert.equal(renderOutput("jsonl", []).text, "");
  assert.equal(renderOutput("csv", []).text, "value,source\r\n");
});

test("未知の形式は例外なく unsupported_format を返す", () => {
  for (const f of ["xlsx", "", undefined, null, 1, "__proto__", "constructor", "TXT"]) {
    assert.deepEqual(renderOutput(f, []), { ok: false, reason: "unsupported_format" });
  }
});

test("配列でない入力は invalid_records を返す", () => {
  assert.deepEqual(renderOutput("csv", "x"), { ok: false, reason: "invalid_records" });
});

test("出典の無いレコードは invalid_record を返す", () => {
  for (const bad of [{ value: "v" }, { value: "v", source: null }, { value: "v", source: "" }, null, "x"]) {
    const r = renderOutput("jsonl", [{ value: "ok", source: URL_A }, bad]);
    assert.deepEqual(r, { ok: false, reason: "invalid_record", index: 1 });
  }
});
