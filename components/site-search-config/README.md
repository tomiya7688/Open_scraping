# サイト内検索設定の検証部品（開発版 v0.1）

ユーザーが追加するサイト内検索の設定配列を検証し、正規化する部品です。通信もファイル書込も行いません。

## 仕様

- 入力：`{ id, baseUrl, searchPath, enabled? }` の配列。
- `id`：英数字とハイフンのみ。同じ配列内での重複は拒否します。
- `baseUrl`：`http` または `https` の絶対URLのみ。
- `searchPath`：`{q}` を必ず含む相対パス。絶対URLや `//` 始まりは拒否します。
- `enabled`：省略時は `true`。指定する場合は真偽値のみ。
- 検査は項目ごとに行い、違反は `index` 付きでまとめて返します。
- 検索URLは `buildSearchUrl(config, query)` で作ります。`query` は `encodeURIComponent` で符号化します。

## 出力

成功時：

```json
{ "ok": true, "configs": [{ "id": "docs", "baseUrl": "https://example.com", "searchPath": "/search?q={q}", "enabled": true }] }
```

失敗時：

```json
{ "ok": false, "errors": [{ "index": 1, "reason": "duplicate_id" }] }
```

`reason` の主な値：`entries_not_array`（`index` は -1）、`entry_not_object`、`invalid_id`、`invalid_base_url`、`invalid_search_path`、`missing_query_placeholder`、`invalid_enabled`、`duplicate_id`。

## 注意

- 外部ライブラリは使わず、Node標準のみ使用します。
- `manifest.json` の `runtime` が指す `worker.mjs` は未実装です。Host統合は後続作業です。

## テスト

`node --test components/site-search-config/test/*.test.mjs`
