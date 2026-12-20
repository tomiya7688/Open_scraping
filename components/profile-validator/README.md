# プロファイル検証（開発版 v0.1）

プロファイル（`components` の配列）を既知の部品カタログと照らし、未知の `component_id`、未知の operation、同じ `component_id` の重複を一覧で返す内製部品です（Issue #37 の標準構成の検証用）。

## 要約

- 入力は `profile` と `catalog` です。出力は `valid`、`unknown_component_ids`、`unknown_operations`、`duplicate_component_ids` です。
- 純粋関数です。ネットワークとファイル書込みはありません（Node 標準ライブラリのみ）。
- `components` は 200 件までです。超えた入力は `too_many_components` で失敗します。

## 仕様

- `validateProfile(inputs)`（`profile-validator.mjs`）は純粋関数です。
- 入力：`profile`（必須。`{ components: [{ component_id, operations }] }`）、`catalog`（必須。`{ component_id: [operation 名] }`）。
- `catalog` は既知の範囲の定義です。無い場合は既知の範囲を推測せず `missing_catalog` で失敗します。
- 未知の `component_id` は `unknown_component_ids` に入ります。未知の部品に属する operation は判定しないため、`unknown_operations` には入りません。
- 既知の部品の未知の operation は `{ component_id, operation }` の組で `unknown_operations` に入ります。同じ組は 1 回だけ載せます。
- 2 回以上現れる `component_id` は `duplicate_component_ids` に入ります。
- `valid` は 3 つの一覧がすべて空の時に `true` です。

## 出力

```json
{ "valid": false, "unknown_component_ids": ["mystery"], "unknown_operations": [], "duplicate_component_ids": ["render-capture-decoder"] }
```

## 失敗コード（reason）

`invalid_input`、`missing_profile`、`invalid_profile`、`too_many_components`、`invalid_component`、`missing_catalog`、`invalid_catalog`。

## Operation

- `validate_profile`：入力 `profile`・`catalog`、出力 `valid`・`unknown_component_ids`・`unknown_operations`・`duplicate_component_ids`。

## テスト

`node --test components/profile-validator/test/*.test.mjs`
