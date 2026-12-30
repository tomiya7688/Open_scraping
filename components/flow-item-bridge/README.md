# フロー項目ブリッジ（開発版 v0.1）

フロー内で隣り合う部品の型の差を埋める変換部品です。商品比較フローで、重複除去・レコード射影・品質確認を直列につなぐために使います。

## 操作

| operation | 入力 | 出力 | 内容 |
|---|---|---|---|
| `bytes_to_records` | `items`（byte-items/v1） | `records`（record-items/v1） | `bytes`（base64）を UTF-8 の JSON として復号し、`id` 付きの項目にする。JSON オブジェクトでなければ `{ id, text }` にする |
| `extract_kept_ids` | `result`（exact-duplicate-result/v1） | `ids`（record-ids/v1） | `kept` の ID 配列を取り出す |
| `records_to_quality_items` | `records`（record-items/v1） | `items`（quality-items/v1） | `id` を保ち、`text`（無ければ `name`）を `text` にする |

失敗は `reason` 付きで返します（例: `items_not_array`、`kept_not_array`、`missing_text`）。純粋関数のみで、ネットワークとファイル書込みは行いません。

## テスト

`node --test components/flow-item-bridge/test/*.test.mjs`
