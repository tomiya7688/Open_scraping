# セレクタ破損検出器（開発版 v0.1）

保存済みの要素指紋（fingerprint）と現在の DOM 候補を比べ、各指紋がまだ一致するか、壊れたかを判定する純粋関数の部品です。Issue #53 の検出部分に当たります。

## 仕様

- 入力：`{ fingerprints?, candidates?, threshold? }`
  - `fingerprints`：`{ tag, classes?, text_hash?, path? }` の配列。省略と `null` は空配列として扱います。
  - `candidates`：同じ形の要素の配列。省略と `null` は空配列として扱います。候補が0件なら全部壊れた扱いです。
  - `threshold`：0〜1 の有限数。省略と `null` は `0.6` として扱います。
- 類似度は次の重みの和で求めます（合計 1）。
  - `tag` 0.4：大文字小文字を区別しない完全一致なら 1、違えば 0。
  - `classes` 0.3：Jaccard 係数。両方が空なら 1、片方だけ空なら 0。
  - `path` 0.3：末尾から一致する要素数 ÷ 長い方の path 長。両方が空なら 1、片方だけ空なら 0。
- 各指紋について、全候補との類似度を求め、最も高い候補を選びます。同点なら先頭の候補を選びます。
- 類似度が `threshold` 以上なら `matched`、未満なら `broken` にします。閾値ちょうどは `matched` です。
- `text_hash` は形式（文字列か）だけを検査し、類似度には使いません。
- 類似度は小数第4位に丸めます。

## 出力

| 結果 | 戻り値 |
| --- | --- |
| 判定できた | `{ ok: true, results: [{ index, status, candidate_index, score }], broken: [壊れた指紋の index] }` |
| 入力が不正 | `{ ok: false, reason: "invalid_input" }` |
| 指紋が1000件を超える | `{ ok: false, reason: "too_many_fingerprints" }` |
| 候補が10000件を超える | `{ ok: false, reason: "too_many_candidates" }` |

- `status` は `matched` か `broken` です。候補が0件の場合は `candidate_index` が `null`、`score` が `0` になります。
- `classes` と `path` は要素数 256 以下の文字列配列である必要があります。
- 例外は投げません。想定外の例外も `invalid_input` として返します。

## 入出力（operation `detect_breakage`）

- 入力：`fingerprints`、`candidates`、`threshold`（すべて省略可）。
- 出力：`result`（`{ results, broken }`）。入力不正や件数超過は失敗として返します。
- 壊れた指紋が含まれていても失敗にはなりません。

## 制約

- Node 標準のみを使い、外部ライブラリは使いません。
- 副作用はありません。HTML の取得や解析は行いません。

## 試験

```sh
node --test components/selector-breakage-detector/test/*.test.mjs
```
