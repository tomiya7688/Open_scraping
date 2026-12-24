# ラッパー指紋マッチャー（開発版 v0.1）

複数の指紋（fingerprint）で抽出の目印（セレクタ）が壊れたかを判定し、最も近い候補要素を選ぶ純粋関数の部品です。Issue #53 の一部です。

## 仕様

- 入力：`{ fingerprints, candidates, minScore? }`
  - `fingerprints`：`{ tag, id?, classes?, attrs?, text?, path? }` の配列（1件以上）。
  - `candidates`：同じ形の要素の配列。
  - `minScore`：0〜1の数。省略時は `0.6`。
- 類似度は次の重みで求めます。指紋に無い項目は重みに入れず、割合で正規化します。
  - `tag` 0.3（大文字小文字を区別しない完全一致）
  - `id` 0.2（完全一致）
  - `classes` 0.2（Jaccard 係数）
  - `attrs` 0.1（指紋の各属性のうち、同名かつ同じ値を持つ割合）
  - `text` 0.1（正規化後の完全一致または包含）
  - `path` 0.1（末尾からの共通要素数 ÷ 指紋の path 長）
- 候補ごとに、全指紋との類似度の最大値を候補の類似度とします。
- テキストの正規化：NFKC、小文字化、連続する空白の1つへの統合、前後の空白の除去。

## 出力

| 結果 | 戻り値 |
| --- | --- |
| 最良候補が `minScore` 以上 | `{ ok: true, best: {index, score}, scores: [{index, score}] }` |
| 最良候補が `minScore` 未満 | `{ ok: false, reason: "no_match", best, scores }` |
| 候補が空 | `{ ok: false, reason: "no_candidates" }` |
| 入力が不正 | `{ ok: false, reason: "invalid_input" }` |

- 不正な入力では例外を投げません。
- 同点の場合は先頭の候補を選びます。
- 類似度は小数第4位に丸めます。

## 制約

- Node 標準のみを使い、外部ライブラリは使いません。
- 副作用はありません。HTML の解析や取得は行いません。

## 試験

```sh
node --test components/wrapper-fingerprint-matcher/test/*.test.mjs
```
