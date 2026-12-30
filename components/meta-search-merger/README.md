# メタ検索結果の統合（開発版 v0.1）

複数の検索エンジンの結果を、Reciprocal Rank Fusion（RRF）で1つの一覧にまとめる純粋関数の部品です（Issue #23 相当）。

## 仕様

- 入力：`lists`（エンジンごとの結果配列）。各項目は `{ rank, title, url, snippet }` です。
- スコア：URL ごとに、出現したリストの `1 / (k + rank)` を合計します。`k` の既定は 60 です。
- 同じリスト内の同一 URL は最も良い順位だけを使います。
- URL の同一判定：`http` と `https` のみを対象にし、スキーム・フラグメント・パス末尾のスラッシュを除いて比べます。クエリは区別します。
- 同一 URL は1件にまとめ、`sources`（出現したリストの 0 始まりの番号）を保持します。
- 出力 `merged` はスコアの降順、同点は正規化した URL の辞書順です。空の `lists` は成功で空配列になります。
- URL として扱えない項目、`http`/`https` 以外の項目、オブジェクトでない項目は読み飛ばし、件数を `skipped` に入れます。
- 失敗：`lists` が配列でない（`lists_not_array`）、要素が配列でない（`list_not_array`）、`k` が正の有限数でない（`invalid_k`）。
- Node 標準ライブラリのみを使い、ネットワークやファイルへの書込みはしません。

## 出力

```json
{ "ok": true, "merged": [{ "url": "https://a.example/", "title": "A", "snippet": "…", "score": 0.0325, "sources": [0, 1] }], "skipped": 0 }
```

## 注意

- 入力にエンジン名は無いため、`sources` はリストの番号です。呼び出し側で番号とエンジンの対応を持ってください。
- `title` と `snippet` は、その URL を最初に出現させたリストの値を使います。

## operation

- 契約：`open-scraping.meta-search-merger/v1`
- operation：`merge_results`（入力 `lists`、`k`（任意）。出力 `merged`）

## テスト

`node --test components/meta-search-merger/test/*.test.mjs`
