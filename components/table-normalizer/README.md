# 表の分類・正規化部品（開発版 v0.1）

取得済みの表データ（文字列の二次元配列）を分類し、ヘッダ付きのレコードへ正規化する部品です。HTMLの解析は行いません（Issue #50）。

## 仕様

- 入力：`rows`（`string[][]`）。先頭行をヘッダとみなします。
- `classifyTable(rows)` は `{ kind, reason }` を返します。
  - `empty`：空、1列のみ、全セル空。理由は `invalid_input`・`no_content`・`single_column`。
  - `data`：ヘッダの後の内容のある行のうち、空でないセルの過半数が数値・日付の行が、本文行の過半数を占める。理由は `numeric_rows`。
  - `layout`：それ以外。本文行が無い場合は `no_data_rows`、文字列が短い場合は `short_text`、長い場合は `long_text`。
- 日付は年を含む表記（`2024-01-05`、`2024/1/5`、`2024年1月5日` など）のみ判定します。`3/14` のような年の無い表記は文字列扱いです。
- `normalizeTable(rows, { headerRow })` は `{ ok: true, header, records }` を返します。`headerRow` の省略時は 0 です。
  - 空の列名は `column_N`（1始まり）にします。重複する列名には `_2`、`_3` を付けます。
  - ヘッダ行より上の行（表題などの前置き）はレコードにしません。
  - 行の長さが不揃いな場合は空文字で列数まで埋めます。
  - 各セルは `{ raw, value }` です。`raw` は元の文字列、`value` は数値（解釈できた場合）、欠損表記や空は `null`、その他は前後の空白を除いた文字列です。
  - 数値の解釈は `components/numeric-normalizer/numeric-normalizer.mjs` の `normalizeCell` に委ねます。
- 失敗時は `{ ok: false, reason }` を返します。`reason` は `invalid_rows`・`invalid_header_row`・`empty` のいずれかです。
- Node 標準のみを使います。通信・ファイル書込は行いません。

## 注意

`manifest.json` の `runtime` が指す `worker.mjs` は未実装です。Host統合は後続作業です。

## テスト

`node --test components/table-normalizer/test/*.test.mjs`
