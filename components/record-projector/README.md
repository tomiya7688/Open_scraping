# レコード射影（開発版 v0.1）

ID の配列で項目の配列から項目を選ぶ変換部品です。商品比較フローで、重複除去（`kept` は ID の配列）の出力を品質フィルターの入力（項目の配列）へ直列につなぐために使います。

## 仕様

- 入力：`records`（項目の配列、`{ id, ... }`）と `ids`（ID の配列）。
- 出力：`selected`（ID が一致する項目。`records` の元の順序を保つ）と `missing`（`records` に無かった ID。`ids` の順序で重複なし）。
- ID は既定で項目の `id` フィールドです。純粋関数 `projectRecords` の `options.idField` で変更できます。worker の入力では既定の `id` を使います。
- `records` が配列でない、または `ids` が配列でない場合は `reason`（`records_not_array` / `ids_not_array`）付きで失敗します。`records` に無い ID は失敗にせず `missing` に入ります。
- 入力は変更しません。外部ライブラリは使わず、ネットワークとファイル書込みも行いません。

## 出力例

```json
{ "selected": [{ "id": "a" }], "missing": ["z"] }
```

## 注意

Host 統合（host-invoke への登録）は後続作業です。

## テスト

`node --test components/record-projector/test/*.test.mjs`
