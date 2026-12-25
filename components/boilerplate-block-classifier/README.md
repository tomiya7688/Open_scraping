# 定型文ブロック分類器（開発版 v0.1）

テキストブロックを、リンク密度・文字数・タグから「本文」「定型文（ナビ・フッター等）」「不明」に分類する純粋な部品です。Issue #49 の classical 部分（jusText の考え方）に対応します。標準ライブラリだけを使い、I/O は行いません。

## 仕様

- 入力は `{ text, link_text_length, tag }` の配列です。`text` は本文文字列、`link_text_length` はリンク文字数、`tag` はタグ名です。
- 文字数は文字（コードポイント）単位で数えます。
- リンク密度は `link_text_length / 文字数` です。リンク文字数は文字数を超えないように丸めます。
- 判定は次の順に行い、最初に当てはまった理由を `reason` として返します。

| 順 | 条件 | label | reason |
| --- | --- | --- | --- |
| 1 | ブロックがオブジェクトでない | unknown | `INVALID_BLOCK` |
| 2 | 文字数が 0 | unknown | `EMPTY_TEXT` |
| 3 | リンク密度 > `maxLinkDensity` | boilerplate | `LINK_DENSITY_HIGH` |
| 4 | 文字数 >= `longLength` | main | `LONG_TEXT` |
| 5 | 定型文のタグ（nav・footer・header・aside・menu・form） | boilerplate | `BOILERPLATE_TAG` |
| 6 | 本文のタグ（p・article・blockquote）かつ文字数 >= `shortLength` | main | `MAIN_TAG` |
| 7 | 文字数 < `shortLength` | unknown | `SHORT_TEXT` |
| 8 | それ以外 | unknown | `MEDIUM_TEXT` |

- 既定の閾値は `maxLinkDensity` 0.2、`shortLength` 70、`longLength` 200 です（jusText の既定値に合わせています）。
- 境界は、リンク密度は「超えた時」だけ定型文、文字数は `longLength` 以上で本文、`shortLength` 以上で本文タグの判定に使います。

## 閾値の上書き

- 上書きは `{ maxLinkDensity, shortLength, longLength }` の一部を渡します。省略や `null` は既定値として扱います。
- 不正な値（範囲外・NaN・非数値）は既定値に戻し、項目名を `rejected_overrides` に入れます。
- `shortLength` が `longLength` より大きい組み合わせは意味を持たないため、両方を既定値に戻して却下します。
- 有効な上書きは `thresholds` に反映して返します。

## 入出力（operation `classify_blocks`）

- 入力：`blocks`（配列）、`thresholds`（上書き。省略可）。
- 出力：
  - `labels`：入力と同じ順序の `{ label, reason }` の配列。`label` は `main`・`boilerplate`・`unknown` のいずれかです。
  - `thresholds`：検査後の閾値。
  - `rejected_overrides`：却下された上書きの項目名の配列。
  - `truncated`：入力が 10000 件を超えて打ち切った時に true です。

## 制限

- 例外は投げません。不正な入力は既定値または不明（`INVALID_BLOCK` 等）として扱います。
- 1 回で分類するのは先頭 10000 件までです。超えた分は結果に含めず、`truncated` を true にします。
- 入力の HTML 解析は行いません。ブロックへの分割とリンク文字数の計算は呼び出し側で行ってください。
- 同じページ内の他のブロックとの比較（jusText の文脈判定）は行いません。

## テスト

`node --test components/boilerplate-block-classifier/test/*.test.mjs`
