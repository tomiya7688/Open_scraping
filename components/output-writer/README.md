# 出力ライター（開発版 v0.1）

抽出レコードを TXT・Markdown・CSV・JSONL の文字列に変換する純粋関数の部品です。Issue #27 のうち ZIP を除く文字列生成部分にあたります。ファイル書込と ZIP 化は対象外です。

## 仕様

- 入口は `renderOutput(format, records)` です（`output-writer.mjs`）。
- 入力 `format` は `txt`・`markdown`・`md`（`markdown` の別名）・`csv`・`jsonl` のいずれかです。
- 入力 `records` は `{ value, source }` の配列です。`source` は出典URLを含む文字列またはオブジェクトです。
- 出典は全形式で欠落させません。
  - TXT は `出典: URL` の行、Markdown は `## 出典: URL` の見出し行に入ります。見出しは改行を空白に置き換えます。
  - CSV は `source` 列、JSONL は `source` フィールドに入ります。
- CSV は RFC 4180 に従い、カンマ・改行・ダブルクォートを含むフィールドを囲んでエスケープします。レコード区切りは CRLF です。
- JSONL は1行1JSONです。値に改行があっても JSON 文字列内でエスケープされるため1行に収まります。
- 例外は投げません。戻り値は次のいずれかです。
  - 成功：`{ ok: true, text }`
  - 未知の形式：`{ ok: false, reason: "unsupported_format" }`
  - `records` が配列でない：`{ ok: false, reason: "invalid_records" }`
  - 出典の無いレコード（`source` が未定義・null・空文字）：`{ ok: false, reason: "invalid_record", index }`
- Node 標準のみを使い、ファイルへの書込は行いません。

## 注意

`manifest.json` の `runtime` が指す `worker.mjs` は未実装です。Host統合は後続作業です。

## テスト

`node --test components/output-writer/test/*.test.mjs`
