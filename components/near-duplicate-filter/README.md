# 近似重複フィルター（開発版 v0.1）

テキストの Jaccard 類似度で近似重複を判定する部品です。完全一致は `exact-duplicate-filter` が担当します（Issue #35）。

## 仕様

- 入力：`detectNearDuplicates({ items: [{ id, text }], threshold, shingleSize? })`。`shingleSize` の既定は 3 です。
- shingle：空白・句読点で分けた語のうち、日本語を含む語は文字 n-gram、それ以外は小文字化した語の n 連続です。日本語の語分割は行いません。
- 類似度：共通 shingle 数 / 和集合の数。`threshold` は 0 より大きく 1 以下で、類似度 >= threshold を重複とします。
- 最初に現れた項目が代表です。重複は `{ id, of, score }` で返し、元データは消しません。複数の代表に該当する場合は先の代表を採ります。
- 不正入力は例外にしません。項目単位は `rejected`、全体（items・threshold・shingleSize）は `{ ok:false, reason }` です。
- 外部ライブラリは使いません。

## 出力

```json
{ "ok": true, "kept": ["a"], "duplicates": [{ "id": "b", "of": "a", "score": 0.8 }], "rejected": [] }
```

`kept` と `duplicates` と `rejected` の合計は入力件数と一致します。入力順を保ちます。
